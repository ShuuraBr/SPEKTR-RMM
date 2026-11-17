/**
 * Spektr-RMM — Rotina de Retenção e Expurgo de Telemetria LGPD (Art. 16)
 *
 * Exclui registros rotineiros de telemetria com mais de 90 dias
 * para prevenir acúmulo desnecessário de dados de uso dos computadores
 * corporativos e manter conformidade estrita com o princípio da necessidade.
 */

const mysql = require('mysql2/promise');

async function purgeOldTelemetry(dias = 90) {
  const host = process.env.DB_HOST || '193.203.175.70';
  const port = Number(process.env.DB_PORT ?? 3306);
  const user = process.env.DB_USER ?? 'u437346867_spektr';
  const password = process.env.DB_PASSWORD;
  const database = process.env.DB_NAME ?? 'u437346867_spektr';

  if (!password) {
    console.error('[LGPD-Purge] DB_PASSWORD não informado. Abortando execução.');
    process.exit(1);
  }

  console.log(`[LGPD-Purge] Conectando ao banco ${database} para expurgo de telemetria com mais de ${dias} dias...`);
  const conn = await mysql.createConnection({ host, port, user, password, database });

  try {
    const [result] = await conn.execute(
      `DELETE FROM telemetry WHERE recorded_at < NOW() - INTERVAL ? DAY`,
      [dias]
    );
    console.log(`[LGPD-Purge] Sucesso! ${result.affectedRows} registros de telemetria antigos foram eliminados.`);
  } catch (err) {
    console.error('[LGPD-Purge] Falha na execução do expurgo:', err.message);
  } finally {
    await conn.end();
  }
}

const diasParam = process.argv[2] ? parseInt(process.argv[2], 10) : 90;
purgeOldTelemetry(diasParam);
