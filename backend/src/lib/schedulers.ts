// backend/src/lib/schedulers.ts
// Spektr RMM — Background Workers & Scheduled Cron Jobs (America/Sao_Paulo)
import { FastifyInstance } from 'fastify';
import { CronJob } from 'cron';
import { AIPredictiveWorker, setDbPool } from '../workers/ai-worker';
import { db, insertAudit, setAiWorker } from './context';
import { checkMaintenanceWindows } from './maintenance';
import { pollAllNetworkDevices } from '../routes/network.routes';
import { runMonthlyExecutiveReportsCron } from './executive-email';
import { checkHighUptimeAlerts } from './uptime-monitor';
import { advanceEligibleRingRollouts } from './patch-rings';

export function startSchedulers(app: FastifyInstance): void {
  // Background Workers & Tasks (Autonomous AI & Predictive Health)
  setDbPool(db);
  const aiWorker = new AIPredictiveWorker();
  aiWorker.start();
  setAiWorker(aiWorker);
  if (process.env.GEMINI_API_KEY) {
    app.log.info('[AI] Worker preditivo iniciado com Google Gemini');
  } else {
    app.log.info('[AI] Worker preditivo ativo em modo heurístico autônomo (GEMINI_API_KEY opcional)');
  }

  // Maintenance Windows Scheduler (tick a cada minuto no horário de Brasília)
  new CronJob('* * * * *', async () => {
    await checkMaintenanceWindows(app.log);
  }, null, true, 'America/Sao_Paulo');

  // Network & Printers SNMP Poll (a cada 10 minutos)
  new CronJob('*/10 * * * *', async () => {
    await pollAllNetworkDevices(app.log);
  }, null, true, 'America/Sao_Paulo');

  // Relatório Executivo Mensal Automático por E-mail (todo dia às 08:00)
  new CronJob('0 8 * * *', async () => {
    await runMonthlyExecutiveReportsCron(app.log);
  }, null, true, 'America/Sao_Paulo');

  // LGPD Data Retention Cron: expunge raw telemetry older than retention period (default 90 days)
  const RETENTION_DAYS = Number(process.env.TELEMETRY_RETENTION_DAYS ?? 90);
  new CronJob('0 3 * * *', async () => {
    try {
      const [result] = await db.execute(
        `DELETE FROM telemetry WHERE recorded_at < NOW() - INTERVAL ? DAY`,
        [RETENTION_DAYS]
      ) as any;
      if (result.affectedRows) {
        app.log.info(`[LGPD] Expurgo de telemetria: ${result.affectedRows} linhas removidas (retenção ${RETENTION_DAYS}d)`);
        await insertAudit({
          userId: 'system',
          clientId: 'system',
          action: 'lgpd_telemetry_purge',
          resource: 'telemetry',
          details: { purged_rows: result.affectedRows, retention_days: RETENTION_DAYS },
          ip: '127.0.0.1',
        }).catch(() => {});
      }
    } catch (err) {
      app.log.error(`[LGPD] Expurgo falhou: ${err}`);
    }
  }, null, true, 'America/Sao_Paulo');

  // Ghost Endpoints Protection (Orphan Purging): Auto-archive machines inactive for > 30 days
  new CronJob('0 4 * * *', async () => {
    try {
      const [res]: any = await db.execute(`
        UPDATE machines
        SET status='archived', deleted_at=NOW(), updated_at=NOW()
        WHERE deleted_at IS NULL
          AND status != 'archived'
          AND last_seen < NOW() - INTERVAL 30 DAY
      `);
      if (res.affectedRows) {
        app.log.info(`[GHOST_ENDPOINTS] Auto-arquivadas ${res.affectedRows} máquinas inativas há mais de 30 dias (faturamento cessado).`);
      }
    } catch (err) {
      app.log.error(`[GHOST_ENDPOINTS] Falha no expurgo diário: ${err}`);
    }
  }, null, true, 'America/Sao_Paulo');

  // Alerta proativo de uptime contínuo > 14 dias (todo dia às 09:00)
  new CronJob('0 9 * * *', async () => {
    await checkHighUptimeAlerts(app.log);
  }, null, true, 'America/Sao_Paulo');

  // Patching em Anéis (Canary -> Piloto -> Produção): avaliação automática a cada 5 min
  new CronJob('*/5 * * * *', async () => {
    await advanceEligibleRingRollouts(app.log);
  }, null, true, 'America/Sao_Paulo');
}
