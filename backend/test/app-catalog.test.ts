import test from 'node:test';
import assert from 'node:assert/strict';
import { WINGET_APP_CATALOG } from '../src/lib/app-catalog';

test('WINGET_APP_CATALOG has unique non-empty winget package IDs and metadata', () => {
  assert.ok(WINGET_APP_CATALOG.length > 0, 'catalog must not be empty');
  const seen = new Set<string>();
  for (const app of WINGET_APP_CATALOG) {
    assert.ok(app.id.trim().length > 0, 'app.id must be non-empty');
    assert.ok(!seen.has(app.id), `duplicate app id: ${app.id}`);
    seen.add(app.id);
    assert.match(app.id, /^[A-Za-z0-9._+-]+$/, `invalid winget id format: ${app.id}`);
    assert.ok(app.name.trim().length > 0);
    assert.ok(app.publisher.trim().length > 0);
    assert.ok(app.description.trim().length > 0);
  }
});
