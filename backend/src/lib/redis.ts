// backend/src/lib/redis.ts
// Spektr RMM — Unified Redis Client with In-Memory Fallback
import IORedis from 'ioredis';
import { Redis as UpstashRedis } from '@upstash/redis';

export interface CacheClient {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, mode?: string, duration?: number): Promise<unknown>;
  del(...keys: string[]): Promise<number>;
  setex(key: string, seconds: number, value: string): Promise<unknown>;
  keys(pattern: string): Promise<string[]>;
  isAvailable(): boolean;
}

class InMemoryCache implements CacheClient {
  private store = new Map<string, { value: string; expires?: number }>();

  async get(key: string): Promise<string | null> {
    const item = this.store.get(key);
    if (!item) return null;
    if (item.expires && Date.now() > item.expires) {
      this.store.delete(key);
      return null;
    }
    return item.value;
  }

  async set(key: string, value: string, mode?: string, duration?: number): Promise<'OK'> {
    let expires: number | undefined;
    if (mode === 'EX' && duration) {
      expires = Date.now() + duration * 1000;
    } else if (mode === 'PX' && duration) {
      expires = Date.now() + duration;
    }
    this.store.set(key, { value, expires });
    return 'OK';
  }

  async setex(key: string, seconds: number, value: string): Promise<'OK'> {
    return this.set(key, value, 'EX', seconds);
  }

  async del(...keys: string[]): Promise<number> {
    let count = 0;
    for (const k of keys) {
      if (this.store.delete(k)) count++;
    }
    return count;
  }

  async keys(pattern: string): Promise<string[]> {
    const now = Date.now();
    const result: string[] = [];
    const regex = new RegExp('^' + pattern.replace(/\*/g, '.*') + '$');
    for (const [k, item] of this.store.entries()) {
      if (item.expires && now > item.expires) {
        this.store.delete(k);
        continue;
      }
      if (regex.test(k)) result.push(k);
    }
    return result;
  }

  isAvailable(): boolean { return true; }
}

let redisClient: CacheClient | null = null;

export function getCache(): CacheClient {
  if (redisClient) return redisClient;

  // 1. Check TCP Redis (ioredis) — standard docker or cloud redis
  const redisUrl = process.env.REDIS_URL ?? (process.env.REDIS_HOST ? `redis://${process.env.REDIS_HOST}:${process.env.REDIS_PORT ?? 6379}` : null);
  if (redisUrl) {
    try {
      const io = new IORedis(redisUrl, {
        lazyConnect: true,
        maxRetriesPerRequest: 2,
        retryStrategy: (times) => (times > 3 ? null : Math.min(times * 100, 1000)),
      });
      io.on('error', (err) => console.warn('[Redis] Connection warning:', err.message));
      io.connect().catch((err) => console.warn('[Redis] Failed to connect initially:', err.message));
      
      redisClient = {
        get: (k) => io.get(k),
        set: (k, v, m, d) => (m && d ? (io as any).set(k, v, m, d) : io.set(k, v)),
        del: (...k) => io.del(...k),
        setex: (k, s, v) => io.setex(k, s, v),
        keys: (p) => io.keys(p),
        isAvailable: () => io.status === 'ready',
      };
      console.log('[Redis] Connected via IORedis');
      return redisClient;
    } catch (e: any) {
      console.warn('[Redis] IORedis init failed, trying Upstash or fallback:', e.message);
    }
  }

  // 2. Check Upstash Redis (REST HTTP)
  if (process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN) {
    try {
      const upstash = new UpstashRedis({
        url: process.env.UPSTASH_REDIS_REST_URL,
        token: process.env.UPSTASH_REDIS_REST_TOKEN,
      });
      redisClient = {
        get: async (k) => {
          const res = await upstash.get(k);
          return typeof res === 'string' ? res : res ? JSON.stringify(res) : null;
        },
        set: (k, v, m, d) => (m === 'EX' && d ? upstash.set(k, v, { ex: d }) : upstash.set(k, v)),
        del: (...k) => upstash.del(...k),
        setex: (k, s, v) => upstash.set(k, v, { ex: s }),
        keys: (p) => upstash.keys(p),
        isAvailable: () => true,
      };
      console.log('[Redis] Connected via Upstash');
      return redisClient;
    } catch (e: any) {
      console.warn('[Redis] Upstash init failed:', e.message);
    }
  }

  // 3. Fallback to In-Memory Cache
  console.log('[Redis] Running with in-memory cache adapter');
  redisClient = new InMemoryCache();
  return redisClient;
}

// Keep legacy export for backwards compatibility
export const getRedis = getCache;
