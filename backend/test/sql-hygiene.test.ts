import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

function walkTs(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkTs(full));
    else if (entry.isFile() && entry.name.endsWith('.ts')) out.push(full);
  }
  return out;
}

test('backend/src contains zero SELECT * queries (explicit column projection enforced)', () => {
  const srcRoot = join(__dirname, '..', 'src');
  const violations: string[] = [];

  for (const file of walkTs(srcRoot)) {
    const lines = readFileSync(file, 'utf8').split(/\r?\n/);
    lines.forEach((line, idx) => {
      if (/\bSELECT\s+\*\s+FROM\b/i.test(line)) {
        violations.push(`${relative(srcRoot, file)}:${idx + 1}: ${line.trim()}`);
      }
    });
  }

  assert.deepEqual(
    violations,
    [],
    `Found forbidden SELECT * queries:\n${violations.join('\n')}`
  );
});
