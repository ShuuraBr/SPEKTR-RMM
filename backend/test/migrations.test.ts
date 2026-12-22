import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  applyPendingMigrations,
  computeSqlChecksum,
  loadMigrations,
  planMigrations,
  splitSqlStatements,
  type AppliedMigration,
  type SqlExecutor,
} from '../src/lib/migrations';

function makeMockExecutor(initialApplied: AppliedMigration[] = []) {
  const executed: Array<{ sql: string; params?: Array<string | number | boolean | null> }> = [];
  const applied: AppliedMigration[] = [...initialApplied];

  const exec: SqlExecutor = {
    async execute(sql: string, params?: Array<string | number | boolean | null>) {
      executed.push({ sql, params });
      if (sql.startsWith('SELECT version, checksum')) {
        return [applied, []];
      }
      if (sql.startsWith('INSERT INTO schema_migrations')) {
        applied.push({
          version: String(params?.[0] ?? ''),
          checksum: String(params?.[1] ?? ''),
        });
        return [{ affectedRows: 1 }, []];
      }
      return [[], []];
    },
  };

  return { exec, executed, applied };
}

test('splitSqlStatements splits statements while ignoring semicolons in strings and comments', () => {
  const sql = `
    -- comment with ; semicolon
    CREATE TABLE foo (
      id INT PRIMARY KEY,
      note VARCHAR(50) DEFAULT 'a;b'
    );
    /* multi-line ; comment */
    ALTER TABLE foo ADD COLUMN tag VARCHAR(20) DEFAULT "x;y";
  `;
  const stmts = splitSqlStatements(sql);
  assert.equal(stmts.length, 2);
  assert.match(stmts[0], /^CREATE TABLE foo/);
  assert.match(stmts[0], /DEFAULT 'a;b'/);
  assert.match(stmts[1], /^ALTER TABLE foo/);
  assert.match(stmts[1], /DEFAULT "x;y"/);
});

test('computeSqlChecksum normalizes CRLF and LF identically', () => {
  const lf = 'SELECT 1;\nSELECT 2;\n';
  const crlf = 'SELECT 1;\r\nSELECT 2;\r\n';
  assert.equal(computeSqlChecksum(lf), computeSqlChecksum(crlf));
});

test('loadMigrations sorts versioned files and rejects duplicate numeric prefixes', () => {
  const dir = mkdtempSync(join(tmpdir(), 'spektr-mig-'));
  try {
    writeFileSync(join(dir, '0002_second.sql'), 'SELECT 2;');
    writeFileSync(join(dir, '0001_first.sql'), 'SELECT 1;');
    writeFileSync(join(dir, 'README.md'), '# ignore me');
    writeFileSync(join(dir, 'legacy_migration.sql'), '-- ignored');

    const list = loadMigrations(dir);
    assert.deepEqual(
      list.map((m) => m.version),
      ['0001_first', '0002_second']
    );

    writeFileSync(join(dir, '0001_duplicate.sql'), 'SELECT 3;');
    assert.throws(() => loadMigrations(dir), /Duplicate migration prefix/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('applyPendingMigrations runs pending SQL once, is idempotent, and blocks on checksum drift', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'spektr-mig-run-'));
  try {
    writeFileSync(join(dir, '0001_init.sql'), 'CREATE TABLE t1 (id INT); CREATE TABLE t2 (id INT);');
    writeFileSync(join(dir, '0002_idx.sql'), 'CREATE INDEX idx_t1 ON t1 (id);');
    const loaded = loadMigrations(dir);

    const mock = makeMockExecutor();

    // Dry-run does not execute DDL or insert tracking rows
    const dry = await applyPendingMigrations(mock.exec, loaded, { dryRun: true });
    assert.deepEqual(dry.appliedVersions, ['0001_init', '0002_idx']);
    assert.equal(dry.statementsExecuted, 3);
    assert.equal(mock.applied.length, 0);

    // Real apply executes all 3 statements and records 2 versions
    const run1 = await applyPendingMigrations(mock.exec, loaded);
    assert.deepEqual(run1.appliedVersions, ['0001_init', '0002_idx']);
    assert.equal(run1.statementsExecuted, 3);
    assert.equal(mock.applied.length, 2);

    // Re-running is a no-op
    const run2 = await applyPendingMigrations(mock.exec, loaded);
    assert.deepEqual(run2.appliedVersions, []);
    assert.equal(run2.statementsExecuted, 0);

    // Mutating an already-applied migration triggers drift error
    writeFileSync(join(dir, '0001_init.sql'), 'CREATE TABLE t1 (id BIGINT);');
    const driftedLoaded = loadMigrations(dir);
    const plan = planMigrations(driftedLoaded, mock.applied);
    assert.equal(plan.drifted.length, 1);
    await assert.rejects(() => applyPendingMigrations(mock.exec, driftedLoaded), /checksum drift/i);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('applyPendingMigrations baseline mode records versions without executing DDL', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'spektr-mig-base-'));
  try {
    writeFileSync(join(dir, '0001_existing.sql'), 'DROP TABLE should_not_execute;');
    const loaded = loadMigrations(dir);
    const mock = makeMockExecutor();

    const res = await applyPendingMigrations(mock.exec, loaded, { baseline: true });
    assert.deepEqual(res.appliedVersions, ['0001_existing']);
    assert.equal(res.statementsExecuted, 0);
    assert.equal(mock.applied.length, 1);
    assert.ok(!mock.executed.some((e) => e.sql.includes('DROP TABLE')));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
