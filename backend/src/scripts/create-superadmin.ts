// backend/src/scripts/create-superadmin.ts
// Spektr RMM — Create / Seed Root SuperAdmin User & Master Tenant
import dotenv from 'dotenv';
dotenv.config();

import mysql from 'mysql2/promise';
import bcrypt from 'bcrypt';
import { randomUUID, createHash } from 'crypto';

async function main() {
  const host = process.env.DB_HOST;
  const port = parseInt(process.env.DB_PORT || '3306', 10);
  const user = process.env.DB_USER;
  const password = process.env.DB_PASSWORD;
  const database = process.env.DB_NAME;

  if (!host || !user || !password || !database) {
    throw new Error('[SEED] Defina DB_HOST, DB_USER, DB_PASSWORD e DB_NAME no ambiente antes de executar.');
  }

  console.log(`[SEED] Conectando ao MySQL em ${host}:${port}/${database}...`);
  const conn = await mysql.createConnection({ host, port, user, password, database });

  const adminEmail = process.env.ADMIN_EMAIL || 'admin@apispektr.objetivaatacadista.com.br';
  const adminName = process.env.ADMIN_NAME || 'Diretoria Objetiva (SuperAdmin)';
  const adminPass = process.env.ADMIN_PASSWORD;
  if (!adminPass) {
    throw new Error('[SEED] Defina ADMIN_PASSWORD no ambiente antes de executar.');
  }

  // 1. Verificar se o tenant mestre existe
  const [existingClients] = await conn.execute<any[]>(
    `SELECT id FROM clients WHERE contact_email = ? LIMIT 1`,
    [adminEmail]
  );

  let masterClientId = existingClients?.[0]?.id;
  if (!masterClientId) {
    masterClientId = randomUUID();
    const apiKey = 'spektr_master_key_' + randomUUID().replace(/-/g, '').slice(0, 16);
    const apiKeyHash = createHash('sha256').update(apiKey).digest('hex');

    await conn.execute(
      `INSERT INTO clients (
        id, name, cnpj, plan, max_devices, api_key_hash, contact_email, is_active
      ) VALUES (?, ?, ?, 'empresarial', 10000, ?, ?, 1)`,
      [masterClientId, 'Objetiva Atacadista (Master)', '00.000.000/0001-00', apiKeyHash, adminEmail]
    );
    console.log(`[SEED] ✅ Tenant mestre criado: Objetiva Atacadista (ID: ${masterClientId})`);
  }

  // 2. Verificar se o superadmin existe
  const [existingUsers] = await conn.execute<any[]>(
    `SELECT id, email, role FROM users WHERE email = ? LIMIT 1`,
    [adminEmail]
  );

  const hash = await bcrypt.hash(adminPass, 10);

  if (existingUsers?.length > 0) {
    await conn.execute(
      `UPDATE users SET pwd_hash = ?, role = 'superadmin', is_active = 1, must_change_password = 0 WHERE email = ?`,
      [hash, adminEmail]
    );
    console.log(`[SEED] ✅ Usuário existente atualizado para SUPERADMIN: ${adminEmail}`);
  } else {
    const userId = randomUUID();
    await conn.execute(
      `INSERT INTO users (
        id, client_id, email, name, role, pwd_hash, is_active, must_change_password, lgpd_consent_at, tos_accepted_at
      ) VALUES (?, ?, ?, ?, 'superadmin', ?, 1, 0, NOW(), NOW())`,
      [userId, masterClientId, adminEmail, adminName, hash]
    );
    console.log(`[SEED] ✅ SuperAdmin criado com sucesso: ${adminEmail} (ID: ${userId})`);
  }

  console.log(`----------------------------------------------------------------`);
  console.log(`Credenciais de Acesso SuperAdmin:`);
  console.log(`URL do Painel : https://spektr.objetivaatacadista.com.br/login`);
  console.log(`E-mail        : ${adminEmail}`);
  console.log(`Senha         : ${adminPass}`);
  console.log(`Rota Admin    : https://spektr.objetivaatacadista.com.br/admin`);
  console.log(`----------------------------------------------------------------`);

  await conn.end();
}

main().catch((err) => {
  console.error('[SEED] ❌ Erro ao criar superadmin:', err);
  process.exit(1);
});
