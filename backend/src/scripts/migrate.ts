// backend/src/scripts/migrate.ts
// Spektr RMM — CLI for Versioned Database Migrations (status | dry-run | up | baseline)
import 'dotenv/config';
import { resolve } from 'path';
import { getDB } from '../lib/database';
import {
  applyPendingMigrations,
  ensureMigrationsTable,
  listAppliedMigrations,
  loadMigrations,
  planMigrations,
} from '../lib/migrations';

const MIGRATIONS_DIR = process.env.MIGRATIONS_DIR
  ? resolve(process.env.MIGRATIONS_DIR)
  : resolve(process.cwd(), '..', 'db', 'migrations');

async function main() {
  const cmd = (process.argv[2] ?? 'status').toLowerCase();
  if (!['status', 'dry-run', 'up', 'baseline'].includes(cmd)) {
    console.error(`Uso: migrate.ts <status|dry-run|up|baseline> (recebido: "${cmd}")`);
    process.exit(2);
  }

  const loaded = loadMigrations(MIGRATIONS_DIR);
  const db = getDB();

  try {
    await ensureMigrationsTable(db);
    const applied = await listAppliedMigrations(db);
    const plan = planMigrations(loaded, applied);

    if (cmd === 'status') {
      console.log(`[MIGRATE] Diretório: ${MIGRATIONS_DIR}`);
      console.log(`[MIGRATE] Aplicadas: ${plan.applied.length} | Pendentes: ${plan.pending.length} | Drift: ${plan.drifted.length}`);
      for (const m of plan.applied) console.log(`  [OK]      ${m.version}`);
      for (const m of plan.pending) console.log(`  [PENDING] ${m.version}`);
      for (const d of plan.drifted) {
        console.error(`  [DRIFT]   ${d.version} (db=${d.expected.slice(0, 12)} != file=${d.actual.slice(0, 12)})`);
      }
      if (plan.drifted.length > 0) process.exit(1);
      return;
    }

    if (cmd === 'dry-run') {
      const res = await applyPendingMigrations(db, loaded, { dryRun: true });
      console.log(`[MIGRATE:DRY-RUN] ${res.appliedVersions.length} migração(ões), ${res.statementsExecuted} statement(s)`);
      for (const v of res.appliedVersions) console.log(`  [WOULD APPLY] ${v}`);
      return;
    }

    if (cmd === 'baseline') {
      const res = await applyPendingMigrations(db, loaded, { baseline: true });
      console.log(`[MIGRATE:BASELINE] ${res.appliedVersions.length} versão(ões) registradas sem executar DDL.`);
      return;
    }

    const res = await applyPendingMigrations(db, loaded);
    console.log(`[MIGRATE:UP] Aplicadas ${res.appliedVersions.length} migração(ões) (${res.statementsExecuted} statements).`);
    for (const v of res.appliedVersions) console.log(`  [APPLIED] ${v}`);
  } finally {
    await db.end();
  }
}

main().catch((err) => {
  console.error('[MIGRATE] Erro:', err instanceof Error ? err.message : err);
  process.exit(1);
});
