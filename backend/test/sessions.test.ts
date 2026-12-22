import test from 'node:test';
import assert from 'node:assert/strict';
import type { CacheClient } from '../src/lib/redis';
import {
  hashRefreshToken,
  revokeTokenJti,
  revokeAllUserSessions,
  isTokenRevoked,
  issueRefreshToken,
  rotateRefreshToken,
  type MinimalDbExecutor,
} from '../src/lib/sessions';

function makeMemoryCache(): CacheClient {
  const store = new Map<string, string>();
  return {
    async get(k) { return store.get(k) ?? null; },
    async set(k, v) { store.set(k, v); return 'OK'; },
    async del(...keys) {
      let c = 0;
      for (const k of keys) if (store.delete(k)) c++;
      return c;
    },
    async setex(k, _s, v) { store.set(k, v); return 'OK'; },
    async keys() { return Array.from(store.keys()); },
    isAvailable() { return true; },
  };
}

interface RefreshRow {
  id: string;
  user_id: string;
  client_id: string | null;
  family_id: string;
  token_hash: string;
  expires_at: Date;
  revoked_at: Date | null;
  replaced_by: string | null;
}

function makeFakeRefreshDb(): { db: MinimalDbExecutor; rows: RefreshRow[] } {
  const rows: RefreshRow[] = [];
  const db: MinimalDbExecutor = {
    async execute(sql: string, params: any[] = []) {
      const s = sql.replace(/\s+/g, ' ').trim();
      if (s.startsWith('INSERT INTO user_refresh_tokens')) {
        rows.push({
          id: params[0],
          user_id: params[1],
          client_id: params[2],
          family_id: params[3],
          token_hash: params[4],
          expires_at: params[7],
          revoked_at: null,
          replaced_by: null,
        });
        return [{ affectedRows: 1 }];
      }
      if (s.startsWith('SELECT id, user_id, client_id, family_id, expires_at, revoked_at FROM user_refresh_tokens')) {
        const found = rows.filter((r) => r.token_hash === params[0]);
        return [found];
      }
      if (s.startsWith('UPDATE user_refresh_tokens SET revoked_at=NOW(), replaced_by=? WHERE id=? AND revoked_at IS NULL')) {
        const [replacedBy, id] = params;
        const target = rows.find((r) => r.id === id && r.revoked_at === null);
        if (!target) return [{ affectedRows: 0 }];
        target.revoked_at = new Date();
        target.replaced_by = replacedBy;
        return [{ affectedRows: 1 }];
      }
      if (s.startsWith('UPDATE user_refresh_tokens SET revoked_at=NOW() WHERE family_id=?')) {
        let count = 0;
        for (const r of rows) {
          if (r.family_id === params[0] && r.revoked_at === null) {
            r.revoked_at = new Date();
            count++;
          }
        }
        return [{ affectedRows: count }];
      }
      if (s.startsWith('UPDATE user_refresh_tokens SET revoked_at=NOW() WHERE user_id=?')) {
        let count = 0;
        for (const r of rows) {
          if (r.user_id === params[0] && r.revoked_at === null) {
            r.revoked_at = new Date();
            count++;
          }
        }
        return [{ affectedRows: count }];
      }
      return [[]];
    },
  };
  return { db, rows };
}

test('revokeTokenJti and revokeAllUserSessions block revoked tokens immediately', async () => {
  const cache = makeMemoryCache();
  const nowSec = Math.floor(Date.now() / 1000);

  assert.equal(await isTokenRevoked({ jti: 'jti-1', id: 'u1', iat: nowSec }, cache), false);

  await revokeTokenJti('jti-1', nowSec + 3600, cache);
  assert.equal(await isTokenRevoked({ jti: 'jti-1', id: 'u1', iat: nowSec }, cache), true);
  assert.equal(await isTokenRevoked({ jti: 'jti-2', id: 'u1', iat: nowSec }, cache), false);

  // Global revocation with cutoff at nowSec: older tokens (iat < nowSec) rejected, fresh token (iat >= nowSec) allowed
  await revokeAllUserSessions('u1', { cacheClient: cache }, nowSec);
  assert.equal(await isTokenRevoked({ jti: 'jti-old', id: 'u1', iat: nowSec - 10 }, cache), true);
  assert.equal(await isTokenRevoked({ jti: 'jti-fresh', id: 'u1', iat: nowSec }, cache), false);
});

test('rotateRefreshToken rotates validly and revokes entire family + sessions on reuse', async () => {
  const cache = makeMemoryCache();
  const { db, rows } = makeFakeRefreshDb();

  const first = await issueRefreshToken({ userId: 'u-42', clientId: 'c-1', ip: '10.0.0.1' }, db);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].token_hash, hashRefreshToken(first.refreshToken));

  // First rotation succeeds and preserves familyId
  const second = await rotateRefreshToken(first.refreshToken, { ip: '10.0.0.1' }, { dbClient: db, cacheClient: cache });
  assert.equal(second.ok, true);
  if (!second.ok) return;
  assert.equal(second.familyId, first.familyId);
  assert.notEqual(second.refreshToken, first.refreshToken);

  // Replaying the already-rotated first token triggers reuse detection!
  const replay = await rotateRefreshToken(first.refreshToken, { ip: '198.51.100.9' }, { dbClient: db, cacheClient: cache });
  assert.equal(replay.ok, false);
  if (replay.ok) return;
  assert.equal(replay.reason, 'reuse_detected');

  // Entire family (including the legitimate second token) is now revoked
  assert.equal(rows.every((r) => r.revoked_at !== null), true);
  // And existing access tokens for the user are now immediately rejected
  const pastIat = Math.floor(Date.now() / 1000) - 5;
  assert.equal(await isTokenRevoked({ jti: 'any-active-jwt', id: 'u-42', iat: pastIat }, cache), true);
});
