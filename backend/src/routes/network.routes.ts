// backend/src/routes/network.routes.ts
// Spektr RMM — Wake-on-LAN (Peer Proxy) + Monitoramento de Rede & Impressoras (TCP/SNMP RFC 3805)
import { FastifyPluginAsync } from 'fastify';
import { randomUUID } from 'crypto';
import {
  db,
  requireAuth,
  agentSockets,
  agentRequest,
  insertAudit,
  validate,
  signCommand,
  CODE_AGENT_VERSION,
  NetworkDeviceCreateSchema,
  WolRequestSchema,
} from '../lib/context';
import { emitWebhookEvent } from '../lib/webhooks';

function versionAtLeast(ver: string | null | undefined, minPatch: number): boolean {
  if (!ver) return false;
  const parts = String(ver).replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);
  if (parts[0] > 2 || (parts[0] === 2 && parts[1] > 50)) return true;
  return parts[0] === 2 && parts[1] === 50 && (parts[2] ?? 0) >= minPatch;
}

async function ensureAgentSupportsNetTools(machineId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const [rows]: any = await db.execute(`SELECT hostname, agent_version FROM machines WHERE id=? LIMIT 1`, [machineId]).catch(() => [[]]);
  const row = rows?.[0];
  if (row && !versionAtLeast(row.agent_version, 61)) {
    const sock = agentSockets.get(machineId);
    if (sock && sock.readyState === sock.OPEN) {
      try { sock.send(JSON.stringify(signCommand('check_update', {}))); } catch {}
    }
    return {
      ok: false,
      error: `Agente ${row.hostname || machineId} ainda está na v${row.agent_version || 'antiga'} (requer >= v2.50.61). Comando de atualização para v${CODE_AGENT_VERSION} enviado — aguarde ~15s e tente novamente.`,
    };
  }
  return { ok: true };
}

async function findOnlineProxyAgent(clientId: string | null, preferredId?: string | null, excludeId?: string | null): Promise<string | null> {
  if (preferredId && preferredId !== excludeId) {
    const s = agentSockets.get(preferredId);
    if (s && s.readyState === s.OPEN) {
      const [pRows]: any = await db.execute(`SELECT agent_version FROM machines WHERE id=? LIMIT 1`, [preferredId]).catch(() => [[]]);
      if (versionAtLeast(pRows?.[0]?.agent_version, 61)) {
        return preferredId;
      }
    }
  }
  const [rows]: any = clientId && clientId !== 'default'
    ? await db.execute(`SELECT id, agent_version FROM machines WHERE client_id=? AND status='online' ORDER BY agent_version DESC, last_seen DESC LIMIT 30`, [clientId])
    : await db.execute(`SELECT id, agent_version FROM machines WHERE status='online' ORDER BY agent_version DESC, last_seen DESC LIMIT 30`);
  // 1ª passada: prefere agentes com suporte nativo a net_probe/net_discover/wol_wake (>= 2.50.61)
  for (const r of rows || []) {
    if (excludeId && r.id === excludeId) continue;
    if (!versionAtLeast(r.agent_version, 61)) continue;
    const s = agentSockets.get(r.id);
    if (s && s.readyState === s.OPEN) return r.id;
  }
  // 2ª passada: fallback para preferredId mesmo se versão antiga, ou qualquer agente online
  if (preferredId && preferredId !== excludeId) {
    const s = agentSockets.get(preferredId);
    if (s && s.readyState === s.OPEN) return preferredId;
  }
  for (const r of rows || []) {
    if (excludeId && r.id === excludeId) continue;
    const s = agentSockets.get(r.id);
    if (s && s.readyState === s.OPEN) return r.id;
  }
  for (const [mid, sock] of agentSockets.entries()) {
    if (excludeId && mid === excludeId) continue;
    if (sock && sock.readyState === sock.OPEN) return mid;
  }
  return null;
}

async function resolveMachineMacAddress(machineId: string): Promise<string> {
  let nicRows: any[] = [];
  try {
    const [rows]: any = await db.execute(
      `SELECT mac_address, adapter_type, description FROM network_inventory WHERE machine_id=? AND mac_address IS NOT NULL AND mac_address != ''`,
      [machineId]
    );
    nicRows = rows || [];
  } catch {
    const [rows]: any = await db.execute(
      `SELECT mac_address, description FROM network_inventory WHERE machine_id=? AND mac_address IS NOT NULL AND mac_address != ''`,
      [machineId]
    ).catch(() => [[]]);
    nicRows = rows || [];
  }
  // Prioriza adaptadores Ethernet/Cabo físicos sobre Wi-Fi/Virtuais
  nicRows.sort((a, b) => {
    const score = (n: any) => {
      const t = `${n.adapter_type ?? ''} ${n.description ?? ''}`.toLowerCase();
      if (t.includes('virtual') || t.includes('hyper-v') || t.includes('vmware') || t.includes('vbox') || t.includes('wsl') || t.includes('loopback')) return 0;
      if (t.includes('ethernet') || t.includes('cabo') || t.includes('realtek') || t.includes('intel') || t.includes('gigabit')) return 3;
      if (t.includes('wi-fi') || t.includes('wifi') || t.includes('wireless')) return 1;
      return 2;
    };
    return score(b) - score(a);
  });
  for (const n of nicRows) {
    const candidate = String(n.mac_address || '').trim();
    if (candidate && candidate !== '00:00:00:00:00:00' && candidate !== '00-00-00-00-00-00') {
      return candidate;
    }
  }
  return '';
}

export async function tryWakeMachineSilently(machineId: string, clientId: string | null): Promise<boolean> {
  try {
    const mac = await resolveMachineMacAddress(machineId);
    if (!mac) return false;
    const proxyId = await findOnlineProxyAgent(clientId, null, machineId);
    if (!proxyId) return false;
    const res = await agentRequest(proxyId, 'wol_wake', { mac, broadcast: '' }, 8000);
    return Boolean(res?.ok);
  } catch {
    return false;
  }
}

async function applyProbeResults(
  devices: any[],
  results: any[],
  logger?: { info: (m: string) => void; error: (m: string) => void }
): Promise<number> {
  const byId = new Map<string, any>();
  for (const r of results || []) {
    if (r?.id) byId.set(r.id, r);
  }
  let updated = 0;
  for (const dev of devices) {
    const r = byId.get(dev.id);
    if (!r) continue;
    const toners = Array.isArray(r.toners) ? r.toners : [];
    const lowToner = toners.find((t: any) => typeof t?.pct === 'number' && t.pct >= 0 && t.pct <= 15);
    const nextStatus = !r.online ? 'offline' : lowToner ? 'warning' : 'online';
    const prevStatus = dev.status;
    const nextSysDescr = String(r.sys_descr ?? '').trim().slice(0, 250) || dev.sys_descr || null;
    const nextPageCount = Number(r.page_count ?? 0) > 0 ? Number(r.page_count) : (dev.page_count ?? null);
    const nextTonerJson = toners.length > 0 ? JSON.stringify(toners) : (dev.toner_json ?? null);
    const nextRx = typeof r.rx_mbps === 'number' ? r.rx_mbps : (dev.rx_mbps ?? null);
    const nextTx = typeof r.tx_mbps === 'number' ? r.tx_mbps : (dev.tx_mbps ?? null);
    const nextPorts = typeof r.active_ports === 'number' && r.active_ports > 0 ? r.active_ports : (dev.active_ports ?? null);

    try {
      await db.execute(
        `UPDATE network_devices
         SET status=?, latency_ms=?, sys_descr=?, page_count=?, toner_json=?, rx_mbps=?, tx_mbps=?, active_ports=?, last_checked_at=NOW()
         WHERE id=?`,
        [
          nextStatus,
          r.online ? Number(r.latency_ms ?? 1) : null,
          nextSysDescr,
          nextPageCount,
          nextTonerJson,
          nextRx,
          nextTx,
          nextPorts,
          dev.id,
        ]
      );
      updated++;
    } catch (err: any) {
      logger?.error(`[NETWORK] Falha ao atualizar ${dev.name} (${dev.id}): ${err?.message || err}`);
    }

    // Alerta Webhook quando dispositivo cai (online -> offline) ou toner crítico (<=15%)
    if (prevStatus === 'online' && nextStatus === 'offline') {
      emitWebhookEvent({
        clientId: dev.client_id || 'default',
        event: 'machine_offline',
        title: `Dispositivo de Rede Offline: ${dev.name}`,
        message: `${dev.device_type.toUpperCase()} "${dev.name}" (${dev.ip_address}) parou de responder.`,
        severity: 'critical',
        machineId: dev.id,
        hostname: dev.name,
        metadata: { ip: dev.ip_address, device_type: dev.device_type },
      }).catch(() => {});
    } else if (lowToner && prevStatus !== 'warning') {
      emitWebhookEvent({
        clientId: dev.client_id || 'default',
        event: 'resilience_event',
        title: `Toner Baixo (${lowToner.pct}%): ${dev.name}`,
        message: `Impressora "${dev.name}" (${dev.ip_address}) está com ${lowToner.name} em ${lowToner.pct}%.`,
        severity: 'warning',
        machineId: dev.id,
        hostname: dev.name,
        metadata: { ip: dev.ip_address, supply: lowToner.name, pct: lowToner.pct },
      }).catch(() => {});
    }
  }
  logger?.info(`[NETWORK] Probe concluído: ${updated}/${devices.length} dispositivo(s) atualizado(s)`);
  return updated;
}

const NETWORK_DEVICE_COLS =
  'id, client_id, name, device_type, ip_address, mac_address, snmp_community, check_port, proxy_machine_id, status, latency_ms, sys_descr, page_count, toner_json, rx_mbps, tx_mbps, active_ports, last_checked_at, created_at';

export async function pollAllNetworkDevices(logger?: { info: (m: string) => void; error: (m: string) => void }) {
  try {
    const [rows]: any = await db.execute(`SELECT ${NETWORK_DEVICE_COLS} FROM network_devices ORDER BY client_id`);
    if (!Array.isArray(rows) || rows.length === 0) return;

    const byClient = new Map<string, any[]>();
    for (const d of rows) {
      const cid = d.client_id || 'default';
      if (!byClient.has(cid)) byClient.set(cid, []);
      byClient.get(cid)!.push(d);
    }

    for (const [cid, devs] of byClient.entries()) {
      const proxyId = await findOnlineProxyAgent(cid, devs[0]?.proxy_machine_id);
      if (!proxyId) continue;
      try {
        const targets = devs.map((d) => ({
          id: d.id,
          ip_address: d.ip_address,
          device_type: d.device_type,
          check_port: Number(d.check_port ?? 0),
          snmp_community: d.snmp_community || 'public',
        }));
        const res = await agentRequest(proxyId, 'net_probe', { targets }, 30000);
        if (res?.ok && Array.isArray(res.results)) {
          await applyProbeResults(devs, res.results, logger);
        }
      } catch (e) {
        logger?.error(`[NETWORK] Erro no poll do cliente ${cid}: ${e}`);
      }
    }
  } catch (e) {
    logger?.error(`[NETWORK] Erro geral no cron de rede: ${e}`);
  }
}

export const networkRoutes: FastifyPluginAsync = async (app) => {
  // ══════════════════════════════════════════════════════════════
  // A. WAKE-ON-LAN (WoL) VIA AGENTE VIZINHO NA MESMA LAN
  // ══════════════════════════════════════════════════════════════
  app.post('/api/machines/:id/wol', { preHandler: requireAuth }, async (req: any, reply) => {
    const { id } = req.params;
    const isSuper = req.user?.role === 'superadmin';
    const [mRows]: any = await db.execute(`SELECT id, hostname, client_id, status FROM machines WHERE id=?`, [id]);
    const machine = mRows?.[0];
    if (!machine) return reply.status(404).send({ error: 'Máquina não encontrada' });
    if (!isSuper && machine.client_id !== req.user?.client_id) {
      return reply.status(403).send({ error: 'Acesso negado' });
    }

    const v = validate(WolRequestSchema, req.body ?? {});
    if ('error' in v) return reply.status(400).send({ error: v.error });

    let mac = v.data.mac_address?.trim() || '';
    if (!mac) {
      mac = await resolveMachineMacAddress(id);
    }
    if (!mac) {
      return reply.status(400).send({ error: 'Nenhum endereço MAC registrado para esta máquina.' });
    }

    const proxyId = await findOnlineProxyAgent(machine.client_id, v.data.proxy_machine_id, id);
    if (!proxyId) {
      return reply.status(409).send({ error: 'Nenhum agente vizinho online encontrado na rede para disparar o Magic Packet.' });
    }

    try {
      const result = await agentRequest(proxyId, 'wol_wake', { mac, broadcast: v.data.broadcast ?? '' }, 12000);
      await insertAudit({
        userId: req.user?.id ?? 'system',
        clientId: machine.client_id ?? req.user?.client_id ?? 'default',
        action: 'wol_wake',
        resource: id,
        details: { hostname: machine.hostname, mac, proxy_machine_id: proxyId, ok: Boolean(result?.ok) },
        ip: req.ip,
      }).catch(() => {});
      return reply.send({ ok: Boolean(result?.ok), mac, proxy_machine_id: proxyId, broadcasts: result?.broadcasts ?? [] });
    } catch (e: any) {
      return reply.status(504).send({ error: e.message });
    }
  });

  // ══════════════════════════════════════════════════════════════
  // B. MONITORAMENTO DE REDE & IMPRESSORAS (SNMP / TCP / DISCOVERY)
  // ══════════════════════════════════════════════════════════════
  app.get('/api/network/devices', { preHandler: requireAuth }, async (req: any) => {
    const isSuper = req.user?.role === 'superadmin';
    const [rows]: any = isSuper
      ? await db.execute(`SELECT ${NETWORK_DEVICE_COLS} FROM network_devices ORDER BY device_type='printer' DESC, name ASC`)
      : await db.execute(
          `SELECT ${NETWORK_DEVICE_COLS} FROM network_devices WHERE client_id=? ORDER BY device_type='printer' DESC, name ASC`,
          [req.user?.client_id ?? 'default']
        );
    return (rows || []).map((r: any) => {
      let toners: any[] = [];
      try { toners = r.toner_json ? JSON.parse(r.toner_json) : []; } catch {}
      return { ...r, toners };
    });
  });

  app.post('/api/network/devices', { preHandler: requireAuth }, async (req: any, reply) => {
    const v = validate(NetworkDeviceCreateSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const d = v.data;
    const id = randomUUID();
    const clientId = req.user?.client_id ?? 'default';

    await db.execute(
      `INSERT INTO network_devices
       (id, client_id, name, device_type, ip_address, mac_address, snmp_community, check_port, proxy_machine_id, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'unknown')`,
      [
        id,
        clientId,
        d.name,
        d.device_type,
        d.ip_address,
        d.mac_address ?? null,
        d.snmp_community || 'public',
        d.check_port ?? (d.device_type === 'printer' ? 9100 : 80),
        d.proxy_machine_id ?? null,
      ]
    );

    // Probe síncrono imediato (até 12s) para o dispositivo já nascer ONLINE com páginas e toner na tela
    const proxyId = await findOnlineProxyAgent(clientId, d.proxy_machine_id);
    let probed = false;
    let probeError = '';
    if (proxyId) {
      try {
        const res = await agentRequest(
          proxyId,
          'net_probe',
          {
            targets: [{
              id,
              ip_address: d.ip_address,
              device_type: d.device_type,
              check_port: d.check_port ?? (d.device_type === 'printer' ? 9100 : 80),
              snmp_community: d.snmp_community || 'public',
            }],
          },
          15000
        );
        if (res?.ok && Array.isArray(res.results)) {
          const upd = await applyProbeResults([{ id, client_id: clientId, name: d.name, device_type: d.device_type, ip_address: d.ip_address, status: 'unknown' }], res.results, app.log);
          probed = upd > 0;
        } else {
          probeError = 'Agente respondeu sem resultados SNMP/TCP.';
        }
      } catch (e: any) {
        probeError = e?.message || 'Timeout ao consultar agente';
        app.log.warn(`[NETWORK] Probe inicial falhou para ${d.ip_address} via ${proxyId}: ${probeError}`);
      }
    }

    return reply.status(201).send({ id, ok: true, probed, probe_error: probeError || undefined, proxy_machine_id: proxyId });
  });

  app.get('/api/network/devices/:id/details', { preHandler: requireAuth }, async (req: any, reply) => {
    const isSuper = req.user?.role === 'superadmin';
    const [rows]: any = isSuper
      ? await db.execute(`SELECT ${NETWORK_DEVICE_COLS} FROM network_devices WHERE id=? LIMIT 1`, [req.params.id])
      : await db.execute(`SELECT ${NETWORK_DEVICE_COLS} FROM network_devices WHERE id=? AND client_id=? LIMIT 1`, [req.params.id, req.user?.client_id ?? 'default']);
    const dev = rows?.[0];
    if (!dev) return reply.status(404).send({ error: 'Dispositivo não encontrado' });

    const matchWhere = `(printer_ip = ? OR LOWER(printer_name) = LOWER(?) OR LOWER(SUBSTRING_INDEX(printer_name, '\\\\', -1)) = LOWER(?)) AND printed_at >= NOW() - INTERVAL 30 DAY ${isSuper ? '' : 'AND client_id=?'}`;
    const matchParams = isSuper ? [dev.ip_address, dev.name, dev.name] : [dev.ip_address, dev.name, dev.name, dev.client_id];

    const [[topUsers], [topMachines], [recentJobs], [totals]]: any = await Promise.all([
      db.execute(
        `SELECT user_name, SUM(pages) AS total_pages, COUNT(*) AS job_count
         FROM printer_print_jobs WHERE ${matchWhere}
         GROUP BY user_name ORDER BY total_pages DESC LIMIT 15`,
        matchParams
      ).catch(() => [[]]),
      db.execute(
        `SELECT source_machine, SUM(pages) AS total_pages, COUNT(*) AS job_count
         FROM printer_print_jobs WHERE ${matchWhere}
         GROUP BY source_machine ORDER BY total_pages DESC LIMIT 15`,
        matchParams
      ).catch(() => [[]]),
      db.execute(
        `SELECT user_name, source_machine, document_name, pages, printed_at
         FROM printer_print_jobs WHERE ${matchWhere}
         ORDER BY printed_at DESC LIMIT 30`,
        matchParams
      ).catch(() => [[]]),
      db.execute(
        `SELECT COALESCE(SUM(pages), 0) AS total_pages_30d, COUNT(*) AS total_jobs_30d
         FROM printer_print_jobs WHERE ${matchWhere}`,
        matchParams
      ).catch(() => [[{ total_pages_30d: 0, total_jobs_30d: 0 }]]),
    ]);

    let toners: any[] = [];
    try { toners = dev.toner_json ? JSON.parse(dev.toner_json) : []; } catch {}

    return {
      device: { ...dev, toners },
      summary: {
        total_pages_30d: Number(totals?.[0]?.total_pages_30d ?? 0),
        total_jobs_30d: Number(totals?.[0]?.total_jobs_30d ?? 0),
      },
      top_users: (topUsers || []).map((u: any) => ({
        user_name: u.user_name,
        total_pages: Number(u.total_pages ?? 0),
        job_count: Number(u.job_count ?? 0),
      })),
      top_machines: (topMachines || []).map((m: any) => ({
        source_machine: m.source_machine,
        total_pages: Number(m.total_pages ?? 0),
        job_count: Number(m.job_count ?? 0),
      })),
      recent_jobs: recentJobs || [],
    };
  });

  app.post('/api/network/collect-print-jobs', { preHandler: requireAuth }, async (req: any) => {
    const isSuper = req.user?.role === 'superadmin';
    const [rows]: any = isSuper
      ? await db.execute(`SELECT id FROM machines WHERE status='online'`)
      : await db.execute(`SELECT id FROM machines WHERE client_id=? AND status='online'`, [req.user?.client_id ?? 'default']);
    let triggered = 0;
    for (const r of rows || []) {
      const s = agentSockets.get(r.id);
      if (s && s.readyState === s.OPEN) {
        try {
          s.send(JSON.stringify(signCommand('collect_print_jobs', {})));
          triggered++;
        } catch {}
      }
    }
    return { ok: true, triggered };
  });

  app.patch('/api/network/devices/:id', { preHandler: requireAuth }, async (req: any, reply) => {
    const isSuper = req.user?.role === 'superadmin';
    const hasName = req.body?.name !== undefined;
    const hasCommunity = req.body?.snmp_community !== undefined;
    const hasPort = req.body?.check_port !== undefined;

    if (!hasName && !hasCommunity && !hasPort) {
      return reply.status(400).send({ error: 'Nenhum campo para atualizar.' });
    }

    const newName = hasName ? String(req.body.name ?? '').trim().slice(0, 120) : null;
    if (hasName && !newName) {
      return reply.status(400).send({ error: 'Informe um nome válido.' });
    }

    const newCommunity = hasCommunity ? String(req.body.snmp_community ?? '').trim().slice(0, 64) : null;
    if (hasCommunity && !newCommunity) {
      return reply.status(400).send({ error: 'Informe uma community SNMP válida.' });
    }

    const newPort = hasPort ? Number(req.body.check_port) : null;
    if (hasPort && (!Number.isInteger(newPort) || (newPort as number) < 1 || (newPort as number) > 65535)) {
      return reply.status(400).send({ error: 'Porta inválida (1-65535).' });
    }

    const [rows]: any = isSuper
      ? await db.execute(`SELECT ${NETWORK_DEVICE_COLS} FROM network_devices WHERE id=? LIMIT 1`, [req.params.id])
      : await db.execute(`SELECT ${NETWORK_DEVICE_COLS} FROM network_devices WHERE id=? AND client_id=? LIMIT 1`, [req.params.id, req.user?.client_id ?? 'default']);
    const existing = rows?.[0];
    if (!existing) return reply.status(404).send({ error: 'Dispositivo não encontrado' });

    const finalName = newName ?? existing.name;
    const finalCommunity = newCommunity ?? existing.snmp_community ?? 'public';
    const finalPort = newPort ?? Number(existing.check_port ?? 80);

    await db.execute(
      `UPDATE network_devices SET name=?, snmp_community=?, check_port=? WHERE id=?`,
      [finalName, finalCommunity, finalPort, req.params.id]
    );

    await insertAudit({
      userId: req.user?.id ?? 'system',
      clientId: existing.client_id ?? req.user?.client_id ?? 'default',
      action: hasCommunity || hasPort ? 'network_device_updated' : 'network_device_renamed',
      resource: req.params.id,
      details: {
        old_name: existing.name,
        new_name: finalName,
        old_snmp_community: existing.snmp_community,
        new_snmp_community: finalCommunity,
        old_check_port: existing.check_port,
        new_check_port: finalPort,
      },
      ip: req.ip,
    }).catch(() => {});

    // Se alterou SNMP/porta (ou solicitou reprobe), reconsulta imediatamente via agente proxy
    let probed = false;
    let probeError = '';
    if (hasCommunity || hasPort || req.body?.reprobe) {
      const proxyId = await findOnlineProxyAgent(existing.client_id, req.body?.proxy_machine_id || existing.proxy_machine_id);
      if (proxyId) {
        try {
          const res = await agentRequest(
            proxyId,
            'net_probe',
            {
              targets: [{
                id: existing.id,
                ip_address: existing.ip_address,
                device_type: existing.device_type,
                check_port: finalPort,
                snmp_community: finalCommunity,
              }],
            },
            15000
          );
          if (res?.ok && Array.isArray(res.results)) {
            const upd = await applyProbeResults(
              [{ ...existing, name: finalName, snmp_community: finalCommunity, check_port: finalPort }],
              res.results,
              app.log
            );
            probed = upd > 0;
          } else {
            probeError = 'Agente respondeu sem resultados SNMP/TCP.';
          }
        } catch (e: any) {
          probeError = e?.message || 'Timeout ao consultar agente';
        }
      } else {
        probeError = 'Nenhum agente online na LAN para testar SNMP.';
      }
    }

    return reply.send({
      ok: true,
      id: req.params.id,
      name: finalName,
      snmp_community: finalCommunity,
      check_port: finalPort,
      probed,
      probe_error: probeError || undefined,
    });
  });

  app.delete('/api/network/devices/:id', { preHandler: requireAuth }, async (req: any, reply) => {
    const isSuper = req.user?.role === 'superadmin';
    if (isSuper) {
      await db.execute(`DELETE FROM network_devices WHERE id=?`, [req.params.id]);
    } else {
      await db.execute(`DELETE FROM network_devices WHERE id=? AND client_id=?`, [req.params.id, req.user?.client_id ?? 'default']);
    }
    return reply.send({ ok: true });
  });

  app.post('/api/network/probe-all', { preHandler: requireAuth }, async (req: any, reply) => {
    const isSuper = req.user?.role === 'superadmin';
    const cid = isSuper ? null : (req.user?.client_id ?? 'default');
    const [devs]: any = cid
      ? await db.execute(`SELECT ${NETWORK_DEVICE_COLS} FROM network_devices WHERE client_id=?`, [cid])
      : await db.execute(`SELECT ${NETWORK_DEVICE_COLS} FROM network_devices`);
    if (!devs?.length) return reply.send({ ok: true, probed: 0 });

    const proxyId = await findOnlineProxyAgent(cid, req.body?.proxy_machine_id || devs[0]?.proxy_machine_id);
    if (!proxyId) return reply.status(409).send({ error: 'Nenhum agente online disponível na LAN para executar o probe.' });
    const cap = await ensureAgentSupportsNetTools(proxyId);
    if (!cap.ok) return reply.status(409).send({ ok: false, error: cap.error, proxy_machine_id: proxyId });

    try {
      const targets = devs.map((d: any) => ({
        id: d.id,
        ip_address: d.ip_address,
        device_type: d.device_type,
        check_port: Number(d.check_port ?? 0),
        snmp_community: d.snmp_community || 'public',
      }));
      const res = await agentRequest(proxyId, 'net_probe', { targets }, 30000);
      let updated = 0;
      if (res?.ok && Array.isArray(res.results)) {
        updated = await applyProbeResults(devs, res.results, app.log);
      }
      return reply.send({ ok: true, probed: devs.length, updated, proxy_machine_id: proxyId });
    } catch (e: any) {
      return reply.status(504).send({ error: e.message });
    }
  });

  app.post('/api/network/discover', { preHandler: requireAuth }, async (req: any, reply) => {
    const cid = req.user?.role === 'superadmin' ? null : (req.user?.client_id ?? 'default');
    const proxyId = await findOnlineProxyAgent(cid, req.body?.proxy_machine_id);
    if (!proxyId) {
      return reply.status(409).send({ error: 'Selecione ou aguarde ao menos 1 agente online na LAN para descoberta.' });
    }
    const cap = await ensureAgentSupportsNetTools(proxyId);
    if (!cap.ok) {
      return reply.status(409).send({ ok: false, error: cap.error, proxy_machine_id: proxyId });
    }
    try {
      const res = await agentRequest(proxyId, 'net_discover', { subnet: String(req.body?.subnet ?? '').trim() }, 40000);
      return reply.send({ ...res, proxy_machine_id: proxyId });
    } catch (e: any) {
      return reply.status(504).send({ ok: false, error: e.message });
    }
  });
};
