// backend/src/routes/ws.routes.ts
// Spektr RMM — Agent WebSocket Gateway (/ws) & RDP Binary Fast-Path
import { FastifyPluginAsync } from 'fastify';
import { randomUUID } from 'crypto';
import {
  db,
  cache,
  wsBus,
  agentSockets,
  sessionCallbacks,
  rdpBinarySockets,
  rdpLastKeyframe,
  agentRequests,
  scheduleOfflineAlert,
  cancelOfflineAlert,
  sendResilienceAlert,
  flushQueuedCommands,
} from '../lib/context';
import { saveInventory, saveTelemetry } from '../lib/agent-ingest';
import { verifyAgentMtls } from '../lib/mtls';

export const wsRoutes: FastifyPluginAsync = async (app) => {
  app.get('/ws', { websocket: true }, async (socket, req) => {
    const machineId = ((req.headers['x-machine-id'] as string) || (req.query as any)?.machine_id || (req.query as any)?.['x-machine-id'])?.trim();
    const apiKey = ((req.headers['x-api-key'] as string) || (req.query as any)?.api_key || (req.query as any)?.['x-api-key'])?.trim();
    if (!machineId || !apiKey) {
      socket.close(1008, 'Missing credentials');
      return;
    }

    const [keys] = await db.execute(
      `SELECT ak.id, ak.client_id, ak.is_active, c.is_active as client_active
       FROM agent_keys ak
       INNER JOIN clients c ON c.id=ak.client_id
       WHERE ak.key_value=? AND ak.is_active=1`,
      [apiKey]
    ) as any;

    let clientId = 'default';
    if (keys.length) {
      clientId = keys[0].client_id;
      if (!keys[0].client_active) {
        socket.close(1008, 'Client inactive');
        return;
      }
    } else if (process.env.NODE_ENV !== 'production' && apiKey === 'dev-key-123') {
      clientId = 'default';
    } else {
      socket.close(1008, 'Invalid API key');
      return;
    }

    if (socket.readyState !== socket.OPEN) {
      app.log.info(`[WS] Agent socket closed before auth completed: ${machineId}`);
      return;
    }

    const mtls = verifyAgentMtls(req as any, machineId);
    if (!mtls.allowed) {
      app.log.warn(`[MTLS] Rejected ${machineId}: ${mtls.reason ?? 'unverified'} (source=${mtls.source})`);
      socket.close(1008, 'mTLS client certificate required');
      return;
    }
    if (mtls.mode !== 'off') {
      app.log.info(`[MTLS] ${machineId}: verified=${mtls.verified} source=${mtls.source} cn=${mtls.subjectCN ?? '-'}`);
    }

    app.log.info(`[WS] Agent connected: ${machineId} (client: ${clientId})`);
    setTimeout(() => {
      if (socket.readyState === socket.OPEN) {
        try { socket.send(JSON.stringify({ type: 'check_update' })); } catch {}
      }
    }, 3000);

    const prevSocket = agentSockets.get(machineId);
    agentSockets.set(machineId, socket);
    if (prevSocket && prevSocket !== socket) {
      app.log.info(`[WS] Replacing previous socket for ${machineId}`);
      try { prevSocket.terminate(); } catch {}
    }
    db.execute('UPDATE machines SET status=?, last_seen=NOW() WHERE id=?', ['online', machineId]).catch(() => {});
    await cache.setex(`machine:online:${machineId}`, 120, 'online');
    await wsBus.registerOwner(machineId);
    cancelOfflineAlert(machineId);

    // Descarregar comandos represados na fila offline (deploy, patches, scripts, winget)
    setTimeout(() => {
      if (agentSockets.get(machineId) === socket && socket.readyState === socket.OPEN) {
        flushQueuedCommands(machineId, socket, app.log).catch(() => {});
      }
    }, 2000);

    let lastSeen = Date.now();
    socket.on('message', async (raw: Buffer) => {
      lastSeen = Date.now();
      if (socket.readyState === socket.OPEN && agentSockets.get(machineId) !== socket) {
        agentSockets.set(machineId, socket);
      }
      // Fast-path: WebSocket Binário RDP (zero JSON / zero Base64)
      // Agent -> Backend: [0x53 'S'][frameType(1)][flags(1)][sidLen(1)][sessionID...][width(2)][height(2)][payload...]
      if (Buffer.isBuffer(raw) && raw.length >= 10 && raw[0] === 0x53 && (raw[1] === 0x01 || raw[1] === 0x02)) {
        const sidLen = raw[3];
        if (4 + sidLen + 4 <= raw.length) {
          const sid = raw.subarray(4, 4 + sidLen).toString('utf8');
          const bodySlice = raw.subarray(4 + sidLen);
          const out = Buffer.allocUnsafe(3 + bodySlice.length);
          out[0] = 0x53;
          out[1] = raw[1]; // 0x01=keyframe, 0x02=delta
          out[2] = raw[2]; // flags (bit0=dxgi)
          bodySlice.copy(out, 3);
          if (raw[1] === 0x01) {
            rdpLastKeyframe.set(sid, out);
          }
          const clientWs = rdpBinarySockets.get(sid);
          if (clientWs && clientWs.readyState === 1) {
            try {
              // Backpressure rígido (128 KB): sem fila acumulada em links WAN lentos + compress:false (JPEG já é comprimido)
              if ((clientWs.bufferedAmount ?? 0) < 131072 || raw[1] === 0x01) {
                clientWs.send(out, { compress: false });
              }
            } catch {}
          }
        }
        return;
      }
      try {
        const msg = JSON.parse(raw.toString());
        switch (msg.type) {
          case 'inventory':
            await saveInventory(machineId, msg.payload, clientId, app.log);
            app.log.info(`[INV] ${machineId}`);
            break;
          case 'agent_update_available':
            await db.execute('UPDATE machines SET agent_version=?, agent_update_target=? WHERE id=?', [msg.payload?.current ?? '', msg.payload?.latest ?? null, machineId]);
            app.log.info(`[UPDATE_AVAIL] ${machineId}: ${msg.payload?.current} -> ${msg.payload?.latest}`);
            break;
          case 'telemetry':
            await saveTelemetry(machineId, msg.payload);
            break;
          case 'batch_telemetry': {
            const events = Array.isArray(msg.payload) ? msg.payload : [];
            app.log.info(`[STORE_AND_FORWARD] ${machineId} descarregou ${events.length} eventos represados`);
            for (const ev of events) {
              try {
                if (ev.type === 'telemetry') {
                  await saveTelemetry(machineId, ev.payload);
                } else if (ev.type === 'inventory') {
                  await saveInventory(machineId, ev.payload, clientId, app.log);
                }
              } catch (e) {
                app.log.error(`[STORE_AND_FORWARD] Erro ao processar evento offline: ${e}`);
              }
            }
            break;
          }
          case 'debug_heartbeat':
            await db.execute('UPDATE machines SET debug_heartbeat=? WHERE id=?', [JSON.stringify(msg.payload), machineId]);
            break;
          case 'security_posture': {
            const sp = msg.payload ?? {};
            await db.execute(
              `INSERT INTO machine_security_posture
               (machine_id, score, bitlocker_enabled, bitlocker_status, antivirus_name, antivirus_enabled, antivirus_up_to_date,
                firewall_domain, firewall_private, firewall_public, uac_enabled, rdp_nla_enabled, open_ports_json, risk_flags_json, collected_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())
               ON DUPLICATE KEY UPDATE
                 score=VALUES(score), bitlocker_enabled=VALUES(bitlocker_enabled), bitlocker_status=VALUES(bitlocker_status),
                 antivirus_name=VALUES(antivirus_name), antivirus_enabled=VALUES(antivirus_enabled), antivirus_up_to_date=VALUES(antivirus_up_to_date),
                 firewall_domain=VALUES(firewall_domain), firewall_private=VALUES(firewall_private), firewall_public=VALUES(firewall_public),
                 uac_enabled=VALUES(uac_enabled), rdp_nla_enabled=VALUES(rdp_nla_enabled),
                 open_ports_json=VALUES(open_ports_json), risk_flags_json=VALUES(risk_flags_json), collected_at=NOW()`,
              [
                machineId,
                Number(sp.score ?? 0),
                sp.bitlocker_enabled ? 1 : 0,
                String(sp.bitlocker_status ?? '').slice(0, 80),
                String(sp.antivirus_name ?? '').slice(0, 160),
                sp.antivirus_enabled ? 1 : 0,
                sp.antivirus_up_to_date ? 1 : 0,
                sp.firewall_domain ? 1 : 0,
                sp.firewall_private ? 1 : 0,
                sp.firewall_public ? 1 : 0,
                sp.uac_enabled ? 1 : 0,
                sp.rdp_nla_enabled === false ? 0 : 1,
                JSON.stringify(Array.isArray(sp.open_ports) ? sp.open_ports : []),
                JSON.stringify(Array.isArray(sp.risk_flags) ? sp.risk_flags : []),
              ]
            ).catch((err) => app.log.error(`[SECURITY_POSTURE] Erro ao persistir ${machineId}: ${err}`));
            break;
          }
          case 'print_jobs_report': {
            const jobs = Array.isArray(msg.payload?.jobs) ? msg.payload.jobs : [];
            if (jobs.length > 0) {
              const [mRow]: any = await db.execute(`SELECT client_id FROM machines WHERE id=? LIMIT 1`, [machineId]).catch(() => [[]]);
              const cid = mRow?.[0]?.client_id || 'default';
              for (const j of jobs.slice(0, 200)) {
                const recId = Number(j?.event_record_id ?? 0);
                if (!recId) continue;
                await db.execute(
                  `INSERT INTO printer_print_jobs
                   (id, client_id, reporter_machine_id, event_record_id, printer_ip, printer_name, user_name, source_machine, document_name, pages, printed_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                   ON DUPLICATE KEY UPDATE
                     printer_ip = COALESCE(NULLIF(VALUES(printer_ip), ''), printer_ip),
                     printer_name = IF(printer_name LIKE '{%}' OR printer_name = 'Impressora' OR printer_name LIKE '\\\\%', VALUES(printer_name), printer_name)`,
                  [
                    randomUUID(),
                    cid,
                    machineId,
                    recId,
                    j.printer_ip ? String(j.printer_ip).slice(0, 45) : null,
                    String(j.printer_name || 'Impressora').slice(0, 160),
                    String(j.user_name || 'Desconhecido').slice(0, 120),
                    String(j.source_machine || machineId).slice(0, 120),
                    String(j.document_name || '').slice(0, 200),
                    Math.max(1, Number(j.pages ?? 1) || 1),
                    String(j.printed_at || new Date().toISOString().slice(0, 19).replace('T', ' ')),
                  ]
                ).catch(() => {});
              }
            }
            break;
          }
          case 'remote_shell_ready':
          case 'remote_shell_auth_result':
          case 'remote_command_output': {
            const sid = msg.payload?.session_id;
            if (sid) {
              const cb = sessionCallbacks.get(sid);
              if (cb) cb(msg);
            }
            if (msg.type === 'remote_command_output') {
              await db.execute(
                `UPDATE remote_commands SET output=?,exit_code=?,duration_ms=? WHERE session_id=? AND sequence=?`,
                [msg.payload?.output ?? '', msg.payload?.exit_code ?? 0, msg.payload?.duration_ms ?? 0, msg.payload?.session_id, msg.payload?.sequence]
              ).catch(() => {});
            }
            break;
          }
          case 'deploy_result':
            await db.execute(
              `UPDATE deploy_targets SET status=?,exit_code=?,error_msg=?,finished_at=NOW() WHERE job_id=? AND machine_id=?`,
              [msg.payload.status, msg.payload.exit_code ?? null, msg.payload.error_msg ?? null, msg.payload.job_id, machineId]
            );
            break;
          case 'deploy_progress':
            await db.execute(
              `UPDATE deploy_targets SET status=?,started_at=IF(started_at IS NULL,NOW(),started_at) WHERE job_id=? AND machine_id=?`,
              [msg.payload.status, msg.payload.job_id, machineId]
            );
            break;
          case 'script_result':
            await db.execute(
              'UPDATE script_executions SET status=?,output=?,exit_code=?,finished_at=NOW() WHERE id=? AND machine_id=?',
              [msg.payload.status, msg.payload.output ?? '', msg.payload.exit_code ?? 0, msg.payload.exec_id, machineId]
            );
            break;
          case 'script_progress':
            await db.execute(
              "UPDATE script_executions SET status='running',started_at=IF(started_at IS NULL,NOW(),started_at) WHERE id=? AND machine_id=?",
              [msg.payload.exec_id, machineId]
            );
            break;
          case 'usb_blocked':
          case 'usb_unblocked':
            app.log.info(`[USB] ${machineId} → ${msg.type}`);
            break;
          case 'patch_inventory': {
            const { patches } = msg.payload;
            await db.execute('DELETE FROM patch_inventory WHERE machine_id=?', [machineId]);
            for (const p of patches) {
              await db.execute(
                `INSERT INTO patch_inventory (id,machine_id,kb_number,title,severity,size_mb,category,description,is_mandatory)
                 VALUES (?,?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE title=VALUES(title),severity=VALUES(severity),detected_at=NOW()`,
                [randomUUID(), machineId, p.kb, p.title, p.severity ?? 'Unspecified', p.size_mb ?? null, p.category ?? null, p.description ?? null, p.is_mandatory ? 1 : 0]
              );
            }
            app.log.info(`[PATCH] ${machineId} — ${patches.length} patches`);
            break;
          }
          case 'patch_result': {
            const { job_id, kb_number, status, output, exit_code, reboot_required } = msg.payload;
            await db.execute(
              `UPDATE patch_results SET status=?,output=?,exit_code=?,reboot_required=?,installed_at=NOW() WHERE job_id=? AND machine_id=? AND kb_number=?`,
              [status, output ?? '', exit_code ?? 0, reboot_required ? 1 : 0, job_id, machineId, kb_number]
            );
            if (status === 'success') {
              await db.execute('DELETE FROM patch_inventory WHERE machine_id=? AND kb_number=?', [machineId, kb_number]);
            }
            break;
          }
          case 'third_party_patch_inventory': {
            const apps = Array.isArray(msg.payload?.apps) ? msg.payload.apps : [];
            await db.execute('DELETE FROM third_party_patches WHERE machine_id=?', [machineId]);
            for (const item of apps) {
              if (!item?.package_id) continue;
              await db.execute(
                `INSERT INTO third_party_patches (id,machine_id,package_id,name,installed_version,available_version,source)
                 VALUES (?,?,?,?,?,?,?)
                 ON DUPLICATE KEY UPDATE name=VALUES(name),installed_version=VALUES(installed_version),available_version=VALUES(available_version),detected_at=NOW()`,
                [
                  randomUUID(),
                  machineId,
                  String(item.package_id).slice(0, 150),
                  String(item.name || item.package_id).slice(0, 255),
                  item.installed_version ? String(item.installed_version).slice(0, 100) : null,
                  item.available_version ? String(item.available_version).slice(0, 100) : null,
                  item.source ? String(item.source).slice(0, 40) : 'winget',
                ]
              );
            }
            app.log.info(`[WINGET_INV] ${machineId} — ${apps.length} app(s) de terceiros com atualização disponível`);
            break;
          }
          case 'third_party_patch_result': {
            const { job_id, package_id, status, output, exit_code } = msg.payload ?? {};
            if (job_id && package_id) {
              await db.execute(
                `UPDATE third_party_patch_results SET status=?,output=?,exit_code=?,updated_at=NOW() WHERE job_id=? AND machine_id=? AND package_id=?`,
                [status ?? 'error', output ?? '', exit_code ?? 0, job_id, machineId, package_id]
              );
              if (status === 'success') {
                if (package_id === '*') {
                  await db.execute('DELETE FROM third_party_patches WHERE machine_id=?', [machineId]);
                } else {
                  await db.execute('DELETE FROM third_party_patches WHERE machine_id=? AND package_id=?', [machineId, package_id]);
                }
              }
            }
            break;
          }
          case 'rdp_auth_result':
          case 'rdp_ready': {
            const sid = msg.payload?.session_id;
            app.log.info(`[RDP] ${machineId} ${msg.type} session=${sid}`);
            if (sid) {
              const cb = sessionCallbacks.get(sid);
              if (cb) cb(msg);
            }
            break;
          }
          case 'rdp_debug': {
            const d = msg.payload;
            if (d?.status === 'helper_ok') {
              app.log.info(`[RDP] ${machineId} helper_ok session=${d.session_id}`);
            } else if (d?.status === 'helper_failed') {
              app.log.warn(`[RDP] ${machineId} helper_FAILED session=${d.session_id} error=${d.error}`);
            } else {
              app.log.info(`[RDP] ${machineId} debug: ${JSON.stringify(d)}`);
            }
            break;
          }
          case 'rdp_frame': {
            const cb = sessionCallbacks.get(msg.payload?.session_id + ':frame');
            if (cb) cb(msg.payload);
            break;
          }
          case 'rdp_clipboard':
          case 'rdp_chat': {
            const sid = msg.payload?.session_id;
            if (sid) {
              const cb = sessionCallbacks.get(sid);
              if (cb) cb(msg);
            }
            break;
          }
          case 'rdp_stopped': {
            const sid = msg.payload?.session_id;
            app.log.info(`[RDP] ${machineId} rdp_stopped session=${sid} reason=${msg.payload?.reason}`);
            if (sid) {
              const cb = sessionCallbacks.get(sid);
              if (cb) cb({ type: 'rdp_stopped', payload: msg.payload });
              sessionCallbacks.delete(sid);
              sessionCallbacks.delete(sid + ':frame');
              rdpBinarySockets.delete(sid);
              rdpLastKeyframe.delete(sid);
              db.execute(`UPDATE remote_sessions SET ended_at=NOW(), status='completed' WHERE id=?`, [sid]).catch(() => {});
            }
            break;
          }
          case 'process_list':
          case 'kill_ack':
          case 'rdp_file_result':
          case 'backstage_result': {
            const reqId = msg.payload?.req_id ?? msg.payload?.request_id;
            const pending = reqId ? agentRequests.get(reqId) : null;
            if (pending) {
              clearTimeout(pending.timer);
              agentRequests.delete(reqId);
              pending.resolve(msg.payload);
            } else if (reqId) {
              await wsBus.forwardRpcReplyIfRemote(reqId, msg.payload);
            }
            break;
          }
          case 'pong':
            break;
          case 'ping':
            try { socket.send(JSON.stringify({ type: 'pong' })); } catch {}
            break;
          case 'resilience_event': {
            const { service, event } = msg.payload ?? {};
            app.log.info(`[RESILIENCE] ${machineId} ${service} -> ${event}`);
            if (service && event) {
              sendResilienceAlert(machineId, service, event).catch(() => {});
            }
            break;
          }
          default:
            app.log.warn(`[WS] Unknown: ${msg.type}`);
        }
      } catch (err) {
        app.log.error(`[WS] Error: ${err}`);
      }
    });

    const ping = setInterval(() => {
      if (socket.readyState !== socket.OPEN) return;
      if (Date.now() - lastSeen > 70_000) {
        app.log.warn(`[WS] ${machineId} sem atividade há mais de 70s — encerrando conexão zumbi`);
        socket.terminate();
        return;
      }
      socket.send(JSON.stringify({ type: 'ping' }));
      cache.setex(`machine:online:${machineId}`, 120, 'online').catch(() => {});
      wsBus.registerOwner(machineId).catch(() => {});
    }, 30_000);

    socket.on('close', async () => {
      clearInterval(ping);
      // Guard against race condition: if a newer WS already replaced this socket,
      // do NOT delete the active socket from agentSockets or mark the machine offline.
      if (agentSockets.get(machineId) !== socket) {
        app.log.info(`[WS] Stale socket closed for ${machineId} (newer connection active)`);
        return;
      }
      app.log.info(`[WS] Disconnected: ${machineId}`);
      agentSockets.delete(machineId);
      await cache.del(`machine:online:${machineId}`).catch(() => {});
      await wsBus.clearOwner(machineId).catch(() => {});
      db.execute('UPDATE machines SET status=? WHERE id=?', ['offline', machineId]).catch(() => {});
      scheduleOfflineAlert(machineId);

      // Notifica e encerra qualquer sessão RDP ativa desta máquina
      try {
        const [activeSessions]: any = await db.execute(
          `SELECT id FROM remote_sessions WHERE machine_id=? AND status='active'`,
          [machineId]
        );
        for (const sess of (activeSessions || [])) {
          const cb = sessionCallbacks.get(sess.id);
          if (cb) cb({ type: 'rdp_stopped', payload: { session_id: sess.id, reason: 'agent_disconnected' } });
          sessionCallbacks.delete(sess.id);
          sessionCallbacks.delete(sess.id + ':frame');
        }
        if (activeSessions && activeSessions.length > 0) {
          await db.execute(`UPDATE remote_sessions SET ended_at=NOW(), status='completed' WHERE machine_id=? AND status='active'`, [machineId]);
        }
      } catch {}
    });
  });
};
