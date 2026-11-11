// Spektr RMM — Database connection pool (mysql2)
import { createPool, Pool } from 'mysql2/promise';

let pool: Pool;

export function getDB(): Pool {
  if (!pool) {
    const host = process.env.DB_HOST || '193.203.175.70';
    const port = Number(process.env.DB_PORT ?? 3306);
    const user = process.env.DB_USER ?? 'u437346867_spektr';
    const password = process.env.DB_PASSWORD!;
    const database = process.env.DB_NAME ?? 'u437346867_spektr';

    console.log(`[DB] Conectando ao MySQL em ${host}:${port} (banco: ${database})...`);

    pool = createPool({
      host,
      port,
      user,
      password,
      database,
      waitForConnections: true,
      connectionLimit: 10,
      timezone: '+00:00',
      connectTimeout: 10000,
      charset: 'utf8mb4',
    });
  }
  return pool;
}
