// Spektr RMM â€” Database connection pool (mysql2)
import { createPool, Pool } from 'mysql2/promise';

let pool: Pool;

export function getDB(): Pool {
  if (!pool) {
    pool = createPool({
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
  return pool;
}
