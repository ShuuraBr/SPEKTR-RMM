/**
 * Spektr RMM â€” Next.js 14 App Router API Routes
 *
 * Covers two dashboard tabs:
 *   â†’ /api/ai/*          IA Preditiva (AI predictions feed)
 *   â†’ /api/lifecycle/*   Ciclo de Vida e ManutenÃ§Ã£o (hardware timeline)
 *
 * All routes are server-side authenticated via getSession().
 * WebSocket push (Redis â†’ WS gateway) handles real-time updates.
 *
 * File structure:
 *   app/
 *   â”œâ”€â”€ api/
 *   â”‚   â”œâ”€â”€ ai/
 *   â”‚   â”‚   â”œâ”€â”€ predictions/route.ts      GET  â€” prediction feed with filters
 *   â”‚   â”‚   â”œâ”€â”€ predictions/[id]/route.ts PATCH â€” resolve a prediction
 *   â”‚   â”‚   â””â”€â”€ trigger/route.ts          POST  â€” manual AI analysis trigger
 *   â”‚   â””â”€â”€ lifecycle/
 *   â”‚       â”œâ”€â”€ [machineId]/route.ts      GET  â€” full timeline for a machine
 *   â”‚       â””â”€â”€ [machineId]/event/route.ts POST â€” add manual maintenance event
 *   â””â”€â”€ (dashboard)/
 *       â”œâ”€â”€ ai/page.tsx                   IA Preditiva tab
 *       â””â”€â”€ lifecycle/[machineId]/page.tsx Ciclo de Vida tab
 */

// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
// SHARED UTILITIES
// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•

import { NextRequest, NextResponse } from 'next/server';
import { createPool, Pool, RowDataPacket } from 'mysql2/promise';
import { Redis } from 'ioredis';
import { createHash } from 'crypto';
import { cookies } from 'next/headers';
import { jwtVerify } from 'jose';

// Singleton DB pool (reused across requests in the same Lambda/container)
let _db: Pool;
function getDB(): Pool {
  if (!_db) {
    _db = createPool({
      host:     process.env.DB_HOST!,
      port:     Number(process.env.DB_PORT ?? 3306),
      user:     process.env.DB_USER!,
      password: process.env.DB_PASSWORD!,
      database: process.env.DB_NAME ?? 'spektr',
      waitForConnections: true,
      connectionLimit: 10,
      timezone: '+00:00',
    });
  }
  return _db;
}

let _redis: Redis;
function getRedis(): Redis {
  if (!_redis) {
    _redis = new Redis(process.env.REDIS_URL ?? 'redis://localhost:6379');
  }
  return _redis;
}

// â”€â”€ Session â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

interface Session {
  userId:   string;
  clientId: string;
  role:     'owner' | 'admin' | 'technician' | 'viewer';
  name:     string;
  ip:       string;
}

async function getSession(req: NextRequest): Promise<Session | null> {
  const token = cookies().get('spektr_session')?.value
    ?? req.headers.get('authorization')?.replace('Bearer ', '');
  if (!token) return null;
  try {
    const secret = new TextEncoder().encode(process.env.JWT_SECRET!);
    const { payload } = await jwtVerify(token, secret);
    return {
      userId:   String(payload.sub),
      clientId: String(payload.clientId),
      role:     payload.role as Session['role'],
      name:     String(payload.name),
      ip:       req.headers.get('x-forwarded-for') ?? '0.0.0.0',
    };
  } catch {
    return null;
  }
}

function unauth() {
  return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
}

function forbidden() {
  return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
}

// â”€â”€ Audit Logger â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â

async function auditLog(
  db:     Pool,
  sess:   Session,
  action: string,
  opts: {
    resourceType?: string;
    resourceId?:   string;
    machineId?:    string;
    details?:      Record<string, unknown>;
  } = {},
) {
  const detailsStr = JSON.stringify(opts.details ?? {});
  const hash = createHash('sha256')
    .update(`${sess.userId}|${action}|${opts.resourceId ?? ''}|${Date.now()}`)
    .digest('hex');

  await db.execute(
    `INSERT INTO audit_log
       (actor_type, actor_id, actor_name, actor_ip,
        action, resource_type, resource_id,
        client_id, machine_id, details, integrity_hash)
     VALUES ('user', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      sess.userId, sess.name, sess.ip,
      action, opts.resourceType ?? null, opts.resourceId ?? null,
      sess.clientId, opts.machineId ?? null,
      detailsStr, hash,
    ],
  );
}

// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
// /api/ai/predictions â€” GET
// Query params: priority, component, resolved, limit, offset
// Returns paginated AI predictions for the current client
// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•

export async function GET_aiPredictions(req: NextRequest) {
  const sess = await getSession(req);
  if (!sess) return unauth();

  const sp        = req.nextUrl.searchParams;
  const priority  = sp.get('priority');   // critical | high | medium | low
  const component = sp.get('component'); // disk | cpu | ram | gpu | thermal
  const resolved  = sp.get('resolved') === 'true';
  const limit     = Math.min(Number(sp.get('limit')  ?? 50), 200);
  const offset    = Number(sp.get('offset') ?? 0);

  const conditions: string[] = ['m.client_id = ?', 'm.deleted_at IS NULL'];
  const params: unknown[]    = [sess.clientId];

  conditions.push('ap.is_resolved = ?');
  params.push(resolved ? 1 : 0);

  if (priority)  { conditions.push('ap.priority = ?');  params.push(priority);  }
  if (component) { conditions.push('ap.component = ?'); params.push(component); }

  const where = conditions.join(' AND ');

  const db = getDB();
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT
       ap.id, ap.machine_id, ap.risk_score, ap.component,
       ap.prediction, ap.estimated_days_to_failure, ap.confidence,
       ap.recommended_action, ap.priority, ap.raw_evidence,
       ap.is_resolved, ap.generated_at, ap.updated_at,
       m.hostname, m.status AS machine_status, m.ip_address
     FROM ai_predictions ap
     INNER JOIN machines m ON m.id = ap.machine_id
     WHERE ${where}
     ORDER BY ap.risk_score DESC, ap.generated_at DESC
     LIMIT ? OFFSET ?`,
    [...params, limit, offset],
  );

  const [countRow] = await db.execute<RowDataPacket[]>(
    `SELECT COUNT(*) AS total
     FROM ai_predictions ap
     INNER JOIN machines m ON m.id = ap.machine_id
     WHERE ${where}`,
    params,
  );

  return NextResponse.json({
    data:   rows,
    total:  (countRow[0] as any).total,
    limit,
    offset,
  });
}

// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
// /api/ai/predictions/[id] â€” PATCH
// Body: { resolved: true, resolution_notes: string }
// Marks a prediction as resolved (technician acted on it)
// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•

export async function PATCH_resolvePrediction(
  req: NextRequest,
  { params }: { params: { id: string } },
) {
  const sess = await getSession(req);
  if (!sess) return unauth();
  if (sess.role === 'viewer') return forbidden();

  const body: { resolved: boolean; resolution_notes?: string } = await req.json();
  const db = getDB();

  // Verify this prediction belongs to the client
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT ap.id, ap.machine_id, ap.component, ap.priority
     FROM ai_predictions ap
     INNER JOIN machines m ON m.id = ap.machine_id
     WHERE ap.id = ? AND m.client_id = ?`,
    [params.id, sess.clientId],
  );
  if (rows.length === 0) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }

  await db.execute(
    `UPDATE ai_predictions
     SET is_resolved = ?, resolved_by = ?, resolved_at = NOW(), resolution_notes = ?
     WHERE id = ?`,
    [body.resolved ? 1 : 0, sess.userId, body.resolution_notes ?? null, params.id],
  );

  const pred = rows[0];
  await auditLog(db, sess, 'ai_prediction_resolved', {
    resourceType: 'ai_prediction',
    resourceId:   String(pred.id),
    machineId:    pred.machine_id,
    details: {
      component:        pred.component,
      priority:         pred.priority,
      resolution_notes: body.resolution_notes,
    },
  });

  return NextResponse.json({ success: true });
}

// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
// /api/ai/trigger â€” POST  (admin/owner only)
// Triggers an immediate AI analysis cycle without waiting for cron
// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•

export async function POST_triggerAI(req: NextRequest) {
  const sess = await getSession(req);
  if (!sess) return unauth();
  if (!['owner', 'admin'].includes(sess.role)) return forbidden();

  const redis = getRedis();
  // Publish to the AI worker's command channel
  await redis.publish('spektr:ai:commands', JSON.stringify({
    command:   'run_cycle',
    client_id: sess.clientId,
    triggered_by: sess.userId,
    triggered_at: new Date().toISOString(),
  }));

  await auditLog(getDB(), sess, 'ai_manual_trigger', {
    details: { triggered_by: sess.userId },
  });

  return NextResponse.json({ message: 'AI analysis triggered. Results available in ~2 minutes.' });
}

// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
// /api/lifecycle/[machineId] â€” GET
// Returns the complete hardware lifecycle timeline for a machine
// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•

export async function GET_lifecycleTimeline(
  req: NextRequest,
  { params }: { params: { machineId: string } },
) {
  const sess = await getSession(req);
  if (!sess) return unauth();

  const db  = getDB();
  const sp  = req.nextUrl.searchParams;
  const since = sp.get('since'); // ISO date string

  // Verify ownership
  const [machRows] = await db.execute<RowDataPacket[]>(
    'SELECT id, hostname, hardware_hash FROM machines WHERE id = ? AND client_id = ? AND deleted_at IS NULL',
    [params.machineId, sess.clientId],
  );
  if (machRows.length === 0) {
    return NextResponse.json({ error: 'Machine not found' }, { status: 404 });
  }

  // 1. Maintenance events
  const maintConditions = ['mh.machine_id = ?'];
  const maintParams: unknown[] = [params.machineId];
  if (since) { maintConditions.push('mh.occurred_at >= ?'); maintParams.push(since); }

  const [events] = await db.execute<RowDataPacket[]>(
    `SELECT
       mh.*,
       u.name AS technician_name,
       u.email AS technician_email
     FROM maintenance_history mh
     LEFT JOIN users u ON u.id = mh.technician_id
     WHERE ${maintConditions.join(' AND ')}
     ORDER BY mh.occurred_at DESC`,
    maintParams,
  );

  // 2. Hardware hash changes
  const [hashes] = await db.execute<RowDataPacket[]>(
    `SELECT id, hash, previous_hash, change_detected, change_details, recorded_at
     FROM hardware_hash_history
     WHERE machine_id = ?
     ORDER BY recorded_at DESC
     LIMIT 100`,
    [params.machineId],
  );

  // 3. Current AI predictions for this machine
  const [predictions] = await db.execute<RowDataPacket[]>(
    `SELECT risk_score, component, prediction, estimated_days_to_failure,
            confidence, recommended_action, priority, generated_at
     FROM ai_predictions
     WHERE machine_id = ? AND is_resolved = 0
     ORDER BY risk_score DESC`,
    [params.machineId],
  );

  // 4. Latest inventory snapshot
  const [disks] = await db.execute<RowDataPacket[]>(
    `SELECT model, serial_number, size_gb, interface_type, health_status,
            wear_pct, power_on_hours, smart_reallocated_sectors, collected_at
     FROM disk_inventory
     WHERE machine_id = ?
     ORDER BY collected_at DESC
     LIMIT 10`,
    [params.machineId],
  );

  return NextResponse.json({
    machine:     machRows[0],
    events,
    hash_history: hashes,
    predictions,
    disks,
  });
}

// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
// /api/lifecycle/[machineId]/event â€” POST
// Adds a manual maintenance event (part replacement, preventive maintenance, etc.)
// Body: { event_type, component, description, old_serial?, new_serial?,
//         old_model?, new_model?, cost_brl?, notes?, occurred_at? }
// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•

export async function POST_addLifecycleEvent(
  req: NextRequest,
  { params }: { params: { machineId: string } },
) {
  const sess = await getSession(req);
  if (!sess) return unauth();
  if (sess.role === 'viewer') return forbidden();

  const db  = getDB();
  const body = await req.json() as {
    event_type:   string;
    component?:   string;
    description:  string;
    old_serial?:  string;
    new_serial?:  string;
    old_model?:   string;
    new_model?:   string;
    cost_brl?:    number;
    notes?:       string;
    occurred_at?: string; // ISO â€” defaults to now
  };

  // Verify ownership
  const [machRows] = await db.execute<RowDataPacket[]>(
    'SELECT id, hardware_hash FROM machines WHERE id = ? AND client_id = ? AND deleted_at IS NULL',
    [params.machineId, sess.clientId],
  );
  if (machRows.length === 0) {
    return NextResponse.json({ error: 'Machine not found' }, { status: 404 });
  }

  const machine = machRows[0];
  const occurredAt = body.occurred_at ? new Date(body.occurred_at) : new Date();

  const [result] = await db.execute(
    `INSERT INTO maintenance_history
       (machine_id, technician_id, event_type, component, description,
        old_serial, new_serial, old_model, new_model,
        hash_before, cost_brl, notes, occurred_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      params.machineId,
      sess.userId,
      body.event_type,
      body.component ?? null,
      body.description,
      body.old_serial ?? null,
      body.new_serial ?? null,
      body.old_model  ?? null,
      body.new_model  ?? null,
      machine.hardware_hash,
      body.cost_brl   ?? null,
      body.notes      ?? null,
      occurredAt,
    ],
  );

  const newId = (result as any).insertId;

  await auditLog(db, sess, 'maintenance_event_created', {
    resourceType: 'maintenance_history',
    resourceId:   String(newId),
    machineId:    params.machineId,
    details: {
      event_type:  body.event_type,
      component:   body.component,
      description: body.description,
    },
  });

  return NextResponse.json({ id: newId, success: true }, { status: 201 });
}

// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
// NEXT.JS ROUTE EXPORTS
//
// Place each block below in the corresponding route.ts file.
// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•

// app/api/ai/predictions/route.ts
export const GET    = GET_aiPredictions;
// export const dynamic = 'force-dynamic'; // no caching â€” always live data

// app/api/ai/predictions/[id]/route.ts
export const PATCH  = PATCH_resolvePrediction;

// app/api/ai/trigger/route.ts
export const POST_TRIGGER = POST_triggerAI;

// app/api/lifecycle/[machineId]/route.ts
export const GET_LIFECYCLE = GET_lifecycleTimeline;

// app/api/lifecycle/[machineId]/event/route.ts
export const POST_EVENT = POST_addLifecycleEvent;

/*
 * â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
 * WEBSOCKET INTEGRATION (Redis Pub/Sub â†’ Dashboard AI Tab)
 *
 * On the backend WebSocket gateway (standalone Fastify WS server):
 *
 * redis.subscribe('spektr:ai:alerts', (message) => {
 *   const payload = JSON.parse(message);
 *   // Broadcast to all connected sessions matching the affected client_ids
 *   wss.clients.forEach(client => {
 *     if (client.clientId === matchingClientId && client.readyState === OPEN) {
 *       client.send(JSON.stringify({ type: 'ai:critical_alert', data: payload }));
 *     }
 *   });
 * });
 *
 * On the frontend (app/(dashboard)/ai/page.tsx):
 *
 * useEffect(() => {
 *   const ws = new WebSocket(process.env.NEXT_PUBLIC_WS_URL);
 *   ws.onmessage = (e) => {
 *     const msg = JSON.parse(e.data);
 *     if (msg.type === 'ai:critical_alert') {
 *       setPredictions(prev => mergePredictions(prev, msg.data.alerts));
 *       toast.error(`âš  ${msg.data.count} critical alerts detected`);
 *     }
 *   };
 *   return () => ws.close();
 * }, []);
 * â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
 */
