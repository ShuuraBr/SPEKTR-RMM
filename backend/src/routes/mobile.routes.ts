// backend/src/routes/mobile.routes.ts
// Spektr RMM — Mobile Agent Backend (Android & iOS Companion + Pareamento via QR Code)
import { FastifyPluginAsync } from 'fastify';
import { createHash, randomBytes, randomUUID } from 'crypto';
import { existsSync, createReadStream, statSync } from 'fs';
import { resolve } from 'path';
import QRCode from 'qrcode';
import {
  db,
  requireAuth,
  verifyToken,
  validate,
  insertAudit,
  getClientIp,
  MobileEnrollSchema,
  MobileHeartbeatSchema,
  MobileTicketSchema,
} from '../lib/context';
import { emitWebhookEvent } from '../lib/webhooks';

// Relay WebSocket em memória para controle remoto Android (APK MediaProjection + AccessibilityService)
const mobileAgentSockets = new Map<string, { socket: any; clientId: string; screenReady: boolean; controlReady: boolean }>();
const mobileViewerSockets = new Map<string, Set<any>>();
const MOBILE_APK_PATH = resolve(process.cwd(), 'agent-binary', 'spektr-mobile.apk');

function sha256(s: string): string {
  return createHash('sha256').update(s).digest('hex');
}

async function authMobileDevice(req: any): Promise<any | null> {
  const token = String(req.headers['x-mobile-token'] ?? '').trim();
  if (!token) return null;
  const hash = sha256(token);
  const [rows]: any = await db.execute(
    `SELECT id, client_id, device_name, owner_name, platform, os_version, device_model, battery_pct, battery_charging, storage_used_gb, storage_total_gb, network_type, ip_address, latitude, longitude, app_version, last_seen, created_at
     FROM mobile_devices WHERE device_token_hash=? LIMIT 1`,
    [hash]
  ).catch(() => [[]]);
  return rows?.[0] ?? null;
}

export const mobileRoutes: FastifyPluginAsync = async (app) => {
  // ══════════════════════════════════════════════════════════════
  // 1. PAINEL — LISTAR DISPOSITIVOS MÓVEIS (MULTI-TENANT)
  // ══════════════════════════════════════════════════════════════
  app.get('/api/mobile/devices', { preHandler: requireAuth }, async (req: any) => {
    const isSuper = req.user?.role === 'superadmin';
    const [rows]: any = isSuper
      ? await db.execute(`SELECT id, client_id, device_name, owner_name, platform, os_version, device_model, battery_pct, battery_charging, storage_used_gb, storage_total_gb, network_type, ip_address, latitude, longitude, app_version, last_seen, created_at FROM mobile_devices ORDER BY last_seen DESC`)
      : await db.execute(
          `SELECT id, client_id, device_name, owner_name, platform, os_version, device_model, battery_pct, battery_charging, storage_used_gb, storage_total_gb, network_type, ip_address, latitude, longitude, app_version, last_seen, created_at FROM mobile_devices WHERE client_id=? ORDER BY last_seen DESC`,
          [req.user?.client_id ?? 'default']
        );
    const nowMs = Date.now();
    return (rows || []).map((r: any) => {
      const lastMs = r.last_seen ? new Date(r.last_seen).getTime() : 0;
      const liveWs = mobileAgentSockets.get(r.id);
      const online = Boolean(liveWs && liveWs.socket?.readyState === 1) || (lastMs > 0 && nowMs - lastMs <= 5 * 60 * 1000);
      return {
        ...r,
        status: online ? 'online' : 'offline',
        remote_ready: Boolean(liveWs && liveWs.socket?.readyState === 1),
        control_ready: Boolean(liveWs?.controlReady),
        battery_charging: r.battery_charging === null ? null : Boolean(r.battery_charging),
        storage_used_gb: r.storage_used_gb !== null ? Number(r.storage_used_gb) : null,
        storage_total_gb: r.storage_total_gb !== null ? Number(r.storage_total_gb) : null,
        latitude: r.latitude !== null ? Number(r.latitude) : null,
        longitude: r.longitude !== null ? Number(r.longitude) : null,
      };
    });
  });

  // ══════════════════════════════════════════════════════════════
  // 2. PAINEL — GERAR QR CODE DE PAREAMENTO (EXPIRA EM 15 MIN)
  // ══════════════════════════════════════════════════════════════
  app.post('/api/mobile/enroll-token', { preHandler: requireAuth }, async (req: any) => {
    const clientId = req.user?.client_id ?? 'default';
    const token = randomBytes(12).toString('hex').toUpperCase();
    const label = String(req.body?.label ?? 'Pareamento QR Code').trim().slice(0, 100);
    const maxUses = Math.min(50, Math.max(1, Number(req.body?.max_uses ?? 10) || 10));
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000);

    await db.execute(
      `INSERT INTO mobile_enrollment_tokens (token, client_id, label, created_by, expires_at, used_count, max_uses)
       VALUES (?, ?, ?, ?, ?, 0, ?)`,
      [token, clientId, label, req.user?.id ?? 'system', expiresAt, maxUses]
    );

    const panelOrigin = (process.env.FRONTEND_URL || 'https://spektr.objetivaatacadista.com.br').replace(/\/$/, '');
    const enrollUrl = `${panelOrigin}/mobile-agent?enroll=${encodeURIComponent(token)}`;
    const qrDataUrl = await QRCode.toDataURL(enrollUrl, {
      width: 280,
      margin: 2,
      color: { dark: '#000928', light: '#FFFFFF' },
    });

    return {
      ok: true,
      token,
      enroll_url: enrollUrl,
      qr_data_url: qrDataUrl,
      expires_at: expiresAt.toISOString(),
      max_uses: maxUses,
    };
  });

  // ══════════════════════════════════════════════════════════════
  // 3. PAINEL — RENOMEAR / REMOVER APARELHO
  // ══════════════════════════════════════════════════════════════
  app.patch('/api/mobile/devices/:id', { preHandler: requireAuth }, async (req: any, reply) => {
    const isSuper = req.user?.role === 'superadmin';
    const [rows]: any = isSuper
      ? await db.execute(`SELECT id, client_id FROM mobile_devices WHERE id=? LIMIT 1`, [req.params.id])
      : await db.execute(`SELECT id, client_id FROM mobile_devices WHERE id=? AND client_id=? LIMIT 1`, [req.params.id, req.user?.client_id ?? 'default']);
    if (!rows?.length) return reply.status(404).send({ error: 'Dispositivo móvel não encontrado' });

    const deviceName = String(req.body?.device_name ?? '').trim().slice(0, 120);
    const ownerName = String(req.body?.owner_name ?? '').trim().slice(0, 120);
    if (!deviceName && !ownerName) return reply.status(400).send({ error: 'Nada para atualizar' });

    if (deviceName && ownerName) {
      await db.execute(`UPDATE mobile_devices SET device_name=?, owner_name=? WHERE id=?`, [deviceName, ownerName, req.params.id]);
    } else if (deviceName) {
      await db.execute(`UPDATE mobile_devices SET device_name=? WHERE id=?`, [deviceName, req.params.id]);
    } else {
      await db.execute(`UPDATE mobile_devices SET owner_name=? WHERE id=?`, [ownerName, req.params.id]);
    }
    return { ok: true };
  });

  app.delete('/api/mobile/devices/:id', { preHandler: requireAuth }, async (req: any, reply) => {
    const isSuper = req.user?.role === 'superadmin';
    if (isSuper) {
      await db.execute(`DELETE FROM mobile_devices WHERE id=?`, [req.params.id]);
    } else {
      await db.execute(`DELETE FROM mobile_devices WHERE id=? AND client_id=?`, [req.params.id, req.user?.client_id ?? 'default']);
    }
    return { ok: true };
  });

  // ══════════════════════════════════════════════════════════════
  // 4. APARELHO MOBILE — PAREAMENTO VIA QR CODE (PÚBLICO + TOKEN EFÊMERO)
  // ══════════════════════════════════════════════════════════════
  app.post('/api/mobile/enroll', { config: { rateLimit: { max: 15, timeWindow: '5 minutes' } } }, async (req: any, reply) => {
    const v = validate(MobileEnrollSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const d = v.data;

    const [tRows]: any = await db.execute(
      `SELECT token, client_id, label, created_by, expires_at, used_count, max_uses, created_at
       FROM mobile_enrollment_tokens WHERE token=? LIMIT 1`,
      [d.enroll_token.toUpperCase()]
    );
    const tk = tRows?.[0];
    if (!tk) return reply.status(404).send({ error: 'Código de pareamento inválido.' });
    if (new Date(tk.expires_at).getTime() < Date.now()) {
      return reply.status(410).send({ error: 'QR Code expirado. Gere um novo no painel Spektr RMM.' });
    }
    if (Number(tk.used_count) >= Number(tk.max_uses)) {
      return reply.status(409).send({ error: 'Limite de dispositivos deste QR Code atingido.' });
    }

    const deviceId = randomUUID();
    const rawToken = randomBytes(24).toString('hex');
    const tokenHash = sha256(rawToken);
    const ip = getClientIp(req);

    await db.execute(
      `INSERT INTO mobile_devices
       (id, client_id, device_name, owner_name, platform, os_version, device_model, ip_address, app_version, device_token_hash, last_seen)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())`,
      [
        deviceId,
        tk.client_id,
        d.device_name,
        d.owner_name,
        d.platform,
        d.os_version || null,
        d.device_model || null,
        ip,
        d.app_version || '1.0.0',
        tokenHash,
      ]
    );
    await db.execute(`UPDATE mobile_enrollment_tokens SET used_count = used_count + 1 WHERE token=?`, [tk.token]).catch(() => {});

    const [cRows]: any = await db.execute(`SELECT name FROM clients WHERE id=? LIMIT 1`, [tk.client_id]).catch(() => [[]]);
    const clientName = cRows?.[0]?.name || 'Spektr RMM';

    await insertAudit({
      userId: `mobile:${d.owner_name}`,
      clientId: tk.client_id,
      action: 'mobile_enrolled',
      resource: deviceId,
      details: { device_name: d.device_name, owner_name: d.owner_name, platform: d.platform, model: d.device_model },
      ip,
    }).catch(() => {});

    return reply.status(201).send({
      ok: true,
      device_id: deviceId,
      device_token: rawToken,
      client_name: clientName,
    });
  });

  // ══════════════════════════════════════════════════════════════
  // 5. APARELHO MOBILE — HEARTBEAT DE TELEMETRIA (BATERIA, GPS, ARMAZENAMENTO)
  // ══════════════════════════════════════════════════════════════
  app.post('/api/mobile/heartbeat', { config: { rateLimit: { max: 60, timeWindow: '5 minutes' } } }, async (req: any, reply) => {
    const dev = await authMobileDevice(req);
    if (!dev) return reply.status(401).send({ error: 'Aparelho não autorizado ou desvinculado.' });

    const v = validate(MobileHeartbeatSchema, req.body ?? {});
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const d = v.data;
    const ip = getClientIp(req);

    await db.execute(
      `UPDATE mobile_devices
       SET battery_pct=COALESCE(?, battery_pct),
           battery_charging=COALESCE(?, battery_charging),
           storage_used_gb=COALESCE(?, storage_used_gb),
           storage_total_gb=COALESCE(?, storage_total_gb),
           network_type=COALESCE(?, network_type),
           latitude=COALESCE(?, latitude),
           longitude=COALESCE(?, longitude),
           os_version=COALESCE(?, os_version),
           app_version=COALESCE(?, app_version),
           ip_address=?,
           last_seen=NOW()
       WHERE id=?`,
      [
        d.battery_pct ?? null,
        d.battery_charging === undefined || d.battery_charging === null ? null : (d.battery_charging ? 1 : 0),
        d.storage_used_gb ?? null,
        d.storage_total_gb ?? null,
        d.network_type || null,
        d.latitude ?? null,
        d.longitude ?? null,
        d.os_version || null,
        d.app_version || null,
        ip,
        dev.id,
      ]
    );

    if (typeof d.battery_pct === 'number' && d.battery_pct <= 15 && d.battery_charging === false && (dev.battery_pct === null || dev.battery_pct > 15)) {
      emitWebhookEvent({
        clientId: dev.client_id,
        event: 'resilience_event',
        severity: 'warning',
        title: `🪫 Bateria Crítica (${d.battery_pct}%): ${dev.device_name}`,
        message: `Celular de ${dev.owner_name} (${dev.device_name}) está com ${d.battery_pct}% de bateria.`,
        machineId: dev.id,
        hostname: dev.device_name,
      }).catch(() => {});
    }

    return { ok: true, server_time: new Date().toISOString() };
  });

  // ══════════════════════════════════════════════════════════════
  // 6. APARELHO MOBILE — ABRIR CHAMADO DE SUPORTE TI DIRETO DO CELULAR
  // ══════════════════════════════════════════════════════════════
  app.post('/api/mobile/ticket', { config: { rateLimit: { max: 10, timeWindow: '5 minutes' } } }, async (req: any, reply) => {
    const dev = await authMobileDevice(req);
    if (!dev) return reply.status(401).send({ error: 'Aparelho não autorizado.' });
    const v = validate(MobileTicketSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });

    const id = randomUUID();
    const now = new Date();
    const tNum = `TKT-${now.getFullYear().toString().slice(-2)}${String(now.getMonth() + 1).padStart(2, '0')}-${Math.floor(1000 + Math.random() * 9000)}`;
    const telemetry = {
      platform: dev.platform,
      os: dev.os_version || dev.platform,
      model: dev.device_model || dev.device_name,
      battery_pct: dev.battery_pct,
      ip: dev.ip_address,
      latitude: dev.latitude,
      longitude: dev.longitude,
    };

    await db.execute(
      `INSERT INTO support_tickets
       (id, ticket_number, client_id, machine_id, hostname, requester_name, subject, description, priority, status, telemetry_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?)`,
      [id, tNum, dev.client_id, null, `📱 ${dev.device_name}`, dev.owner_name, v.data.subject, v.data.description, v.data.priority, JSON.stringify(telemetry)]
    );

    emitWebhookEvent({
      clientId: dev.client_id,
      event: 'resilience_event',
      severity: v.data.priority === 'critical' ? 'critical' : 'warning',
      title: `📱 Chamado Mobile ${tNum}`,
      message: `${dev.owner_name} (${dev.device_name}) abriu chamado pelo celular: "${v.data.subject}"`,
      hostname: dev.device_name,
    }).catch(() => {});

    return reply.status(201).send({ ok: true, id, ticket_number: tNum });
  });

  // ══════════════════════════════════════════════════════════════
  // 7. DOWNLOAD DIRETO DO APK ANDROID CONTROLADOR (Spektr-Mobile.apk)
  // ══════════════════════════════════════════════════════════════
  app.get('/api/mobile/apk', async (_req, reply) => {
    if (!existsSync(MOBILE_APK_PATH)) {
      return reply.status(404).send({
        error: 'APK Android ainda está sendo compilado pelo GitHub Actions. Aguarde ~2 minutos e tente novamente.',
      });
    }
    const stat = statSync(MOBILE_APK_PATH);
    reply.header('Content-Type', 'application/vnd.android.package-archive');
    reply.header('Content-Disposition', 'attachment; filename="Spektr-Mobile.apk"');
    reply.header('Content-Length', stat.size);
    return reply.send(createReadStream(MOBILE_APK_PATH));
  });

  // ══════════════════════════════════════════════════════════════
  // 8. WEBSOCKET DO APK ANDROID (RECEBE VIDEO JPEG + ENCAMINHA GESTOS)
  // ══════════════════════════════════════════════════════════════
  app.get('/ws/mobile-agent', { websocket: true }, async (socket: any, req: any) => {
    const rawToken = String((req.query as any)?.token ?? req.headers['x-mobile-token'] ?? '').trim();
    if (!rawToken) {
      socket.close(1008, 'Missing token');
      return;
    }
    const [rows]: any = await db.execute(
      `SELECT id, client_id, device_name FROM mobile_devices WHERE device_token_hash=? LIMIT 1`,
      [sha256(rawToken)]
    ).catch(() => [[]]);
    const dev = rows?.[0];
    if (!dev) {
      socket.close(1008, 'Unauthorized');
      return;
    }

    const entry = { socket, clientId: dev.client_id, screenReady: true, controlReady: false };
    mobileAgentSockets.set(dev.id, entry);
    db.execute(`UPDATE mobile_devices SET last_seen=NOW() WHERE id=?`, [dev.id]).catch(() => {});

    // Se já houver operador aguardando, inicia stream imediatamente
    const existingViewers = mobileViewerSockets.get(dev.id);
    if (existingViewers && existingViewers.size > 0) {
      try { socket.send(JSON.stringify({ type: 'start_remote' })); } catch {}
    }

    socket.on('message', (data: Buffer, isBinary: boolean) => {
      if (isBinary) {
        // Relay binário zero-cópia (frame JPEG da tela Android) para operadores conectados
        const viewers = mobileViewerSockets.get(dev.id);
        if (!viewers || viewers.size === 0) return;
        for (const vSock of viewers) {
          if (vSock.readyState === 1) {
            try { vSock.send(data, { binary: true, compress: false }); } catch {}
          }
        }
        return;
      }
      try {
        const msg = JSON.parse(data.toString());
        if (msg?.type === 'mobile_hello') {
          entry.screenReady = Boolean(msg.screen_ready);
          entry.controlReady = Boolean(msg.control_ready);
          const viewers = mobileViewerSockets.get(dev.id);
          if (viewers) {
            const statusPayload = JSON.stringify({
              type: 'status',
              connected: true,
              screen_ready: entry.screenReady,
              control_ready: entry.controlReady,
            });
            for (const vSock of viewers) {
              if (vSock.readyState === 1) {
                try { vSock.send(statusPayload); } catch {}
              }
            }
          }
        }
      } catch {}
    });

    socket.on('close', () => {
      if (mobileAgentSockets.get(dev.id)?.socket === socket) {
        mobileAgentSockets.delete(dev.id);
      }
      const viewers = mobileViewerSockets.get(dev.id);
      if (viewers) {
        for (const vSock of viewers) {
          if (vSock.readyState === 1) {
            try { vSock.send(JSON.stringify({ type: 'status', connected: false })); } catch {}
          }
        }
      }
    });
  });

  // ══════════════════════════════════════════════════════════════
  // 9. WEBSOCKET DO OPERADOR (PAINEL /mobile/remote/:id)
  // ══════════════════════════════════════════════════════════════
  app.get('/ws/mobile-viewer/:deviceId', { websocket: true }, async (socket: any, req: any) => {
    const deviceId = String(req.params.deviceId || '');
    const token = String((req.query as any)?.token ?? '');
    let user: any;
    try {
      user = verifyToken(token);
    } catch {
      socket.close(1008, 'Unauthorized');
      return;
    }

    const isSuper = user?.role === 'superadmin';
    const [rows]: any = isSuper
      ? await db.execute(`SELECT id, client_id, device_name, owner_name FROM mobile_devices WHERE id=? LIMIT 1`, [deviceId]).catch(() => [[]])
      : await db.execute(`SELECT id, client_id, device_name, owner_name FROM mobile_devices WHERE id=? AND client_id=? LIMIT 1`, [deviceId, user?.client_id ?? 'default']).catch(() => [[]]);
    const dev = rows?.[0];
    if (!dev) {
      socket.close(1008, 'Not found');
      return;
    }

    let set = mobileViewerSockets.get(deviceId);
    if (!set) {
      set = new Set();
      mobileViewerSockets.set(deviceId, set);
    }
    set.add(socket);

    const agent = mobileAgentSockets.get(deviceId);
    const agentOnline = Boolean(agent && agent.socket?.readyState === 1);
    try {
      socket.send(JSON.stringify({
        type: 'status',
        connected: agentOnline,
        device_name: dev.device_name,
        owner_name: dev.owner_name,
        screen_ready: Boolean(agent?.screenReady),
        control_ready: Boolean(agent?.controlReady),
      }));
    } catch {}

    if (agentOnline) {
      try { agent!.socket.send(JSON.stringify({ type: 'start_remote' })); } catch {}
    }

    insertAudit({
      userId: user?.id ?? 'system',
      clientId: dev.client_id,
      action: 'mobile_remote_start',
      resource: deviceId,
      details: { device_name: dev.device_name, owner_name: dev.owner_name, operator: user?.name || user?.email },
      ip: getClientIp(req),
    }).catch(() => {});

    socket.on('message', (raw: Buffer) => {
      const target = mobileAgentSockets.get(deviceId);
      if (!target || target.socket?.readyState !== 1) return;
      try {
        const cmd = JSON.parse(raw.toString());
        if (['tap', 'long_press', 'swipe', 'action', 'text', 'start_remote', 'stop_remote'].includes(cmd?.type)) {
          target.socket.send(JSON.stringify(cmd));
        }
      } catch {}
    });

    socket.on('close', () => {
      const curSet = mobileViewerSockets.get(deviceId);
      if (curSet) {
        curSet.delete(socket);
        if (curSet.size === 0) {
          mobileViewerSockets.delete(deviceId);
          const target = mobileAgentSockets.get(deviceId);
          if (target && target.socket?.readyState === 1) {
            try { target.socket.send(JSON.stringify({ type: 'stop_remote' })); } catch {}
          }
        }
      }
    });
  });
};
