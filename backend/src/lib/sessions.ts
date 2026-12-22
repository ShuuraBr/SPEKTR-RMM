// backend/src/lib/sessions.ts
// Spektr RMM — Refresh Token Rotation (with Reuse Detection) & Immediate Session Revocation
import { createHash, randomBytes, randomUUID } from 'crypto';
import type { CacheClient } from './redis';
import { recordAuthEvent } from './metrics';

export const REFRESH_TOKEN_TTL_DAYS = Math.max(1, Number(process.env.REFRESH_TOKEN_TTL_DAYS ?? 14));
const USER_REVOCATION_CACHE_TTL_SEC = 90_000; // > 24h default access token lifetime

export interface MinimalDbExecutor {
  execute(sql: string, params?: any[]): Promise<any>;
}

export function hashRefreshToken(rawToken: string): string {
  return createHash('sha256').update(rawToken).digest('hex');
}

export function generateRawRefreshToken(): string {
  return randomBytes(32).toString('base64url');
}

export async function revokeTokenJti(
  jti: string | undefined,
  expUnix: number | undefined,
  cacheClient: CacheClient
): Promise<void> {
  if (!jti) return;
  const nowSec = Math.floor(Date.now() / 1000);
  const ttlSec = expUnix && expUnix > nowSec ? Math.min(expUnix - nowSec + 30, USER_REVOCATION_CACHE_TTL_SEC) : 86_400;
  try {
    await cacheClient.setex(`auth:revoked:jti:${jti}`, Math.max(60, ttlSec), '1');
  } catch {
    // Non-fatal if cache is momentarily unreachable
  }
}

export async function revokeAllUserSessions(
  userId: string,
  deps: { cacheClient: CacheClient; dbClient?: MinimalDbExecutor },
  minValidIatSeconds?: number
): Promise<number> {
  const cutoff = minValidIatSeconds ?? Math.floor(Date.now() / 1000) + 1;
  try {
    await deps.cacheClient.setex(`auth:revoked:user:${userId}`, USER_REVOCATION_CACHE_TTL_SEC, String(cutoff));
  } catch {
    // Non-fatal
  }
  if (deps.dbClient) {
    await deps.dbClient.execute(
      `UPDATE user_refresh_tokens SET revoked_at=NOW() WHERE user_id=? AND revoked_at IS NULL`,
      [userId]
    ).catch(() => {});
  }
  return cutoff;
}

export async function isTokenRevoked(
  payload: { jti?: string; id?: string; iat?: number } | null | undefined,
  cacheClient: CacheClient
): Promise<boolean> {
  if (!payload) return true;
  try {
    if (payload.jti) {
      const revokedJti = await cacheClient.get(`auth:revoked:jti:${payload.jti}`);
      if (revokedJti) return true;
    }
    if (payload.id) {
      const revokedBefore = await cacheClient.get(`auth:revoked:user:${payload.id}`);
      if (revokedBefore) {
        const cutoff = Number(revokedBefore);
        const tokenIat = Number(payload.iat ?? 0);
        if (Number.isFinite(cutoff) && tokenIat < cutoff) {
          return true;
        }
      }
    }
  } catch {
    // Fail open on transient cache error so an outage doesn't break active logins
  }
  return false;
}

export async function issueRefreshToken(
  params: {
    userId: string;
    clientId: string | null;
    familyId?: string;
    ip?: string;
    userAgent?: string;
  },
  dbClient: MinimalDbExecutor
): Promise<{ id: string; familyId: string; refreshToken: string; expiresAt: Date }> {
  const id = randomUUID();
  const familyId = params.familyId ?? randomUUID();
  const refreshToken = generateRawRefreshToken();
  const tokenHash = hashRefreshToken(refreshToken);
  const expiresAt = new Date(Date.now() + REFRESH_TOKEN_TTL_DAYS * 86_400_000);

  await dbClient.execute(
    `INSERT INTO user_refresh_tokens (id, user_id, client_id, family_id, token_hash, ip, user_agent, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      params.userId,
      params.clientId,
      familyId,
      tokenHash,
      (params.ip ?? '').slice(0, 64) || null,
      (params.userAgent ?? '').slice(0, 255) || null,
      expiresAt,
    ]
  );

  return { id, familyId, refreshToken, expiresAt };
}

export type RotateRefreshResult =
  | {
      ok: true;
      userId: string;
      clientId: string | null;
      familyId: string;
      refreshToken: string;
      expiresAt: Date;
    }
  | {
      ok: false;
      reason: 'invalid' | 'expired' | 'reuse_detected';
      userId?: string;
      familyId?: string;
    };

export async function rotateRefreshToken(
  rawToken: string,
  meta: { ip?: string; userAgent?: string },
  deps: { dbClient: MinimalDbExecutor; cacheClient: CacheClient }
): Promise<RotateRefreshResult> {
  if (!rawToken || rawToken.length < 16) {
    return { ok: false, reason: 'invalid' };
  }
  const tokenHash = hashRefreshToken(rawToken);
  const [rows] = await deps.dbClient.execute(
    `SELECT id, user_id, client_id, family_id, expires_at, revoked_at
     FROM user_refresh_tokens
     WHERE token_hash=?
     LIMIT 1`,
    [tokenHash]
  );
  const row = rows?.[0];
  if (!row) {
    return { ok: false, reason: 'invalid' };
  }

  // Reuse detection: an already-rotated/revoked refresh token was presented again!
  if (row.revoked_at) {
    recordAuthEvent('refresh_reuse_detected');
    await deps.dbClient.execute(
      `UPDATE user_refresh_tokens SET revoked_at=NOW() WHERE family_id=? AND revoked_at IS NULL`,
      [row.family_id]
    ).catch(() => {});
    await revokeAllUserSessions(row.user_id, deps);
    return { ok: false, reason: 'reuse_detected', userId: row.user_id, familyId: row.family_id };
  }

  if (new Date(row.expires_at).getTime() <= Date.now()) {
    return { ok: false, reason: 'expired', userId: row.user_id };
  }

  const next = await issueRefreshToken(
    {
      userId: row.user_id,
      clientId: row.client_id ?? null,
      familyId: row.family_id,
      ip: meta.ip,
      userAgent: meta.userAgent,
    },
    deps.dbClient
  );

  // Atomic rotation guard: only succeed if row was still unrevoked
  const [updateRes] = await deps.dbClient.execute(
    `UPDATE user_refresh_tokens
     SET revoked_at=NOW(), replaced_by=?
     WHERE id=? AND revoked_at IS NULL`,
    [next.id, row.id]
  );

  if ((updateRes?.affectedRows ?? 0) === 0) {
    // Concurrent replay race: revoke newly issued token and whole family
    recordAuthEvent('refresh_reuse_detected');
    await deps.dbClient.execute(
      `UPDATE user_refresh_tokens SET revoked_at=NOW() WHERE family_id=? AND revoked_at IS NULL`,
      [row.family_id]
    ).catch(() => {});
    await revokeAllUserSessions(row.user_id, deps);
    return { ok: false, reason: 'reuse_detected', userId: row.user_id, familyId: row.family_id };
  }

  return {
    ok: true,
    userId: row.user_id,
    clientId: row.client_id ?? null,
    familyId: row.family_id,
    refreshToken: next.refreshToken,
    expiresAt: next.expiresAt,
  };
}

export async function revokeRefreshToken(rawToken: string | undefined, dbClient: MinimalDbExecutor): Promise<void> {
  if (!rawToken) return;
  const tokenHash = hashRefreshToken(rawToken);
  await dbClient.execute(
    `UPDATE user_refresh_tokens SET revoked_at=NOW() WHERE token_hash=? AND revoked_at IS NULL`,
    [tokenHash]
  ).catch(() => {});
}
