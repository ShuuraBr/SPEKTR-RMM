// backend/src/lib/migrations.ts
// Spektr RMM — Versioned SQL Migration Engine (schema_migrations + SHA-256 drift detection)
import { createHash } from 'crypto';
import { existsSync, readdirSync, readFileSync } from 'fs';
import { join } from 'path';

export interface MigrationFile {
  version: string;
  prefix: string;
  filename: string;
  fullPath: string;
  checksum: string;
  sql: string;
}

export interface AppliedMigration {
  version: string;
  checksum: string;
  applied_at?: Date | string;
}

export interface SqlExecutor {
  execute(sql: string, params?: Array<string | number | boolean | null>): Promise<[unknown, unknown]>;
}

const MIGRATION_FILE_RE = /^(\d{4})_[a-z0-9_]+\.sql$/;

export const CREATE_SCHEMA_MIGRATIONS_SQL = `
CREATE TABLE IF NOT EXISTS schema_migrations (
  version     VARCHAR(120) NOT NULL,
  checksum    CHAR(64)     NOT NULL,
  applied_at  DATETIME(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (version)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
`.trim();

export function computeSqlChecksum(sql: string): string {
  // Normalize CRLF -> LF so Windows and Linux produce identical hashes
  const normalized = sql.replace(/\r\n/g, '\n');
  return createHash('sha256').update(normalized, 'utf8').digest('hex');
}

export function loadMigrations(migrationsDir: string): MigrationFile[] {
  if (!existsSync(migrationsDir)) return [];

  const files = readdirSync(migrationsDir)
    .filter((f) => MIGRATION_FILE_RE.test(f))
    .sort((a, b) => a.localeCompare(b));

  const seenPrefixes = new Set<string>();
  return files.map((filename) => {
    const match = filename.match(MIGRATION_FILE_RE)!;
    const prefix = match[1];
    if (seenPrefixes.has(prefix)) {
      throw new Error(`Duplicate migration prefix detected: ${prefix} (${filename})`);
    }
    seenPrefixes.add(prefix);

    const fullPath = join(migrationsDir, filename);
    const sql = readFileSync(fullPath, 'utf8');
    return {
      version: filename.replace(/\.sql$/, ''),
      prefix,
      filename,
      fullPath,
      checksum: computeSqlChecksum(sql),
      sql,
    };
  });
}

/**
 * Splits a multi-statement SQL script on top-level semicolons, respecting
 * single/double/backtick quotes and -- / /* *\/ comments.
 */
export function splitSqlStatements(sql: string): string[] {
  const statements: string[] = [];
  let buf = '';
  let quote: "'" | '"' | '`' | null = null;
  let inLineComment = false;
  let inBlockComment = false;

  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    const next = sql[i + 1] ?? '';

    if (inLineComment) {
      if (ch === '\n') {
        inLineComment = false;
        buf += '\n';
      }
      continue;
    }

    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false;
        i++;
      }
      continue;
    }

    if (quote) {
      buf += ch;
      if (ch === '\\' && next) {
        buf += next;
        i++;
        continue;
      }
      if (ch === quote) {
        if (next === quote) {
          buf += next;
          i++;
        } else {
          quote = null;
        }
      }
      continue;
    }

    if (ch === '-' && next === '-') {
      inLineComment = true;
      i++;
      continue;
    }
    if (ch === '/' && next === '*') {
      inBlockComment = true;
      i++;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      quote = ch;
      buf += ch;
      continue;
    }
    if (ch === ';') {
      const trimmed = buf.trim();
      if (trimmed) statements.push(trimmed);
      buf = '';
      continue;
    }
    buf += ch;
  }

  const tail = buf.trim();
  if (tail) statements.push(tail);
  return statements;
}

export interface MigrationPlan {
  applied: MigrationFile[];
  pending: MigrationFile[];
  drifted: Array<{ version: string; expected: string; actual: string }>;
}

export function planMigrations(loaded: MigrationFile[], appliedRows: AppliedMigration[]): MigrationPlan {
  const appliedMap = new Map<string, AppliedMigration>();
  for (const row of appliedRows) {
    appliedMap.set(row.version, row);
  }

  const applied: MigrationFile[] = [];
  const pending: MigrationFile[] = [];
  const drifted: Array<{ version: string; expected: string; actual: string }> = [];

  for (const mig of loaded) {
    const existing = appliedMap.get(mig.version);
    if (!existing) {
      pending.push(mig);
    } else if (existing.checksum !== mig.checksum) {
      drifted.push({
        version: mig.version,
        expected: existing.checksum,
        actual: mig.checksum,
      });
    } else {
      applied.push(mig);
    }
  }

  return { applied, pending, drifted };
}

export async function ensureMigrationsTable(exec: SqlExecutor): Promise<void> {
  await exec.execute(CREATE_SCHEMA_MIGRATIONS_SQL);
}

export async function listAppliedMigrations(exec: SqlExecutor): Promise<AppliedMigration[]> {
  const [rows] = await exec.execute(
    'SELECT version, checksum, applied_at FROM schema_migrations ORDER BY version ASC'
  );
  return Array.isArray(rows) ? (rows as AppliedMigration[]) : [];
}

export interface ApplyOptions {
  dryRun?: boolean;
  baseline?: boolean;
}

export interface ApplyResult {
  appliedVersions: string[];
  statementsExecuted: number;
}

export async function applyPendingMigrations(
  exec: SqlExecutor,
  loaded: MigrationFile[],
  options: ApplyOptions = {}
): Promise<ApplyResult> {
  await ensureMigrationsTable(exec);
  const existing = await listAppliedMigrations(exec);
  const plan = planMigrations(loaded, existing);

  if (plan.drifted.length > 0) {
    const detail = plan.drifted
      .map((d) => `${d.version} (db=${d.expected.slice(0, 12)}, file=${d.actual.slice(0, 12)})`)
      .join(', ');
    throw new Error(`Migration checksum drift detected: ${detail}`);
  }

  const appliedVersions: string[] = [];
  let statementsExecuted = 0;

  for (const mig of plan.pending) {
    const stmts = splitSqlStatements(mig.sql);
    if (options.dryRun) {
      appliedVersions.push(mig.version);
      statementsExecuted += stmts.length;
      continue;
    }

    if (!options.baseline) {
      for (const stmt of stmts) {
        await exec.execute(stmt);
        statementsExecuted++;
      }
    }

    await exec.execute(
      'INSERT INTO schema_migrations (version, checksum) VALUES (?, ?)',
      [mig.version, mig.checksum]
    );
    appliedVersions.push(mig.version);
  }

  return { appliedVersions, statementsExecuted };
}
