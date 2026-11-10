// Spektr RMM — Database connection pool (mysql2)
import { createPool, Pool } from 'mysql2/promise';

let pool: Pool;

export function getDB(): Pool {
  if (!pool) {
    let host = process.env.DB_HOST || 'localhost';
    
    // Alerta de diagnóstico se estiver usando IP externo na Hostinger
    if (host.includes('195.203.175.') || host.startsWith('185.')) {
      console.warn(`[DB] ⚠️ AVISO: DB_HOST está configurado com o IP público (${host}). Na Hostinger, aplicações locais devem usar DB_HOST=localhost ou DB_HOST=127.0.0.1.`);
    }

    pool = createPool({
      host,
      port:     Number(process.env.DB_PORT ?? 3306),
      user:     process.env.DB_USER!,
      password: process.env.DB_PASSWORD!,
      database: process.env.DB_NAME ?? 'spektr',
      waitForConnections: true,
      connectionLimit: 10,
      timezone: '+00:00',
      connectTimeout: 5000,
    });
  }
  return pool;
}
