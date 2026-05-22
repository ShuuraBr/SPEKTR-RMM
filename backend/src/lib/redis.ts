// Spektr RMM â€” Redis (Upstash HTTP client)
import { Redis } from '@upstash/redis';

let client: Redis;

export function getRedis(): Redis {
  if (!client) {
    client = new Redis({
      url:   process.env.UPSTASH_REDIS_REST_URL!,
      token: process.env.UPSTASH_REDIS_REST_TOKEN!,
    });
    console.log('[Redis] Upstash client initialized');
  }
  return client;
}
