// backend/src/routes/ai.routes.ts
// Spektr RMM — AI Predictive Routes
import { FastifyPluginAsync } from 'fastify';
import { db, requireAuth, validate, AiResolveSchema, getAiWorker } from '../lib/context';

export const aiRoutes: FastifyPluginAsync = async (app) => {
  app.get('/api/ai/predictions', { preHandler: requireAuth }, async (req: any) => {
    const cid = req.user.role === 'superadmin' ? null : req.user.client_id;
    const priority = (req.query as any).priority;
    const resolved = (req.query as any).resolved === 'true';
    let q = `SELECT ap.*, m.hostname, m.status as machine_status FROM ai_predictions ap INNER JOIN machines m ON m.id = ap.machine_id WHERE ap.is_resolved = ?`;
    const p: any[] = [resolved ? 1 : 0];
    if (cid) {
      q += ' AND m.client_id COLLATE utf8mb4_unicode_ci = ?';
      p.push(cid);
    }
    if (priority) {
      q += ' AND ap.priority = ?';
      p.push(priority);
    }
    q += ' ORDER BY ap.risk_score DESC, ap.generated_at DESC LIMIT 100';
    const [rows] = await db.execute(q, p) as any;
    return { predictions: rows, total: rows.length };
  });

  app.patch('/api/ai/predictions/:id/resolve', { preHandler: requireAuth }, async (req: any, reply) => {
    const v = validate(AiResolveSchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const { notes } = v.data;
    const cid = req.user.role === 'superadmin' ? null : req.user.client_id;
    if (cid) {
      const [res]: any = await db.execute(
        `UPDATE ai_predictions ap
         INNER JOIN machines m ON m.id = ap.machine_id
         SET ap.is_resolved = 1, ap.resolved_at = NOW(), ap.resolution_notes = ?
         WHERE ap.id = ? AND m.client_id COLLATE utf8mb4_unicode_ci = ?`,
        [notes ?? null, req.params.id, cid]
      );
      if (res.affectedRows === 0) {
        return reply.status(404).send({ error: 'Previsão não encontrada ou sem permissão.' });
      }
    } else {
      await db.execute('UPDATE ai_predictions SET is_resolved = 1, resolved_at = NOW(), resolution_notes = ? WHERE id = ?', [notes ?? null, req.params.id]);
    }
    return { success: true };
  });

  app.post('/api/ai/trigger', { preHandler: requireAuth }, async (req: any, reply) => {
    const worker = getAiWorker();
    if (!worker) return reply.status(503).send({ error: 'Worker de IA preditiva indisponível.' });
    worker.runNow().catch((err: any) => app.log.error(`[AI] Ciclo manual falhou: ${err}`));
    return { message: 'Análise iniciada — os resultados aparecem em instantes.' };
  });
};
