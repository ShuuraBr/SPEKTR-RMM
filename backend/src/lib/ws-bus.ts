// backend/src/lib/ws-bus.ts
// Spektr RMM — Multi-Instance WebSocket Relay Bus over Redis Pub/Sub (with Single-Node Fallback)
import IORedis from 'ioredis';
import { randomUUID } from 'crypto';
import type { CacheClient } from './redis';

export const INSTANCE_ID = (process.env.INSTANCE_ID?.trim() || randomUUID().slice(0, 8));

const OWNER_KEY_PREFIX = 'ws:owner:';
const OWNER_TTL_SECONDS = 120;

export interface WsCommandEnvelope {
  kind: 'command' | 'rpc';
  machineId: string;
  commandType: string;
  payload: Record<string, any>;
  requestId?: string;
  replyTo?: string;
}

export interface WsRpcReplyEnvelope {
  requestId: string;
  payload?: any;
  error?: string;
}

export interface PubSubTransport {
  publish(channel: string, message: string): Promise<number>;
  subscribe(channels: string[], onMessage: (channel: string, message: string) => void): Promise<void>;
  isReady(): boolean;
  close(): Promise<void>;
}

export interface WsBusHandlers {
  onRemoteCommand: (env: WsCommandEnvelope) => Promise<void> | void;
  onRemoteRpcReply: (reply: WsRpcReplyEnvelope) => void;
  log?: { info: (m: string) => void; warn: (m: string) => void };
}

export function cmdChannelFor(instanceId: string): string {
  return `spektr:ws:cmd:${instanceId}`;
}

export function rpcChannelFor(instanceId: string): string {
  return `spektr:ws:rpc:${instanceId}`;
}

export class WsClusterBus {
  readonly instanceId: string;
  private transport: PubSubTransport | null = null;
  private cache: CacheClient;
  private started = false;
  // Tracks RPC requestIds originating from remote instances so owning instance routes responses back
  private remoteRpcWaiters = new Map<string, { replyTo: string; timer: ReturnType<typeof setTimeout> }>();

  constructor(cache: CacheClient, instanceId = INSTANCE_ID, transport: PubSubTransport | null = null) {
    this.cache = cache;
    this.instanceId = instanceId;
    this.transport = transport;
  }

  get mode(): 'redis-pubsub' | 'single-node' {
    return this.transport && this.transport.isReady() ? 'redis-pubsub' : 'single-node';
  }

  isClusterReady(): boolean {
    return this.mode === 'redis-pubsub';
  }

  async start(handlers: WsBusHandlers): Promise<void> {
    if (this.started) return;
    this.started = true;

    if (!this.transport) {
      const redisUrl =
        process.env.REDIS_URL ??
        (process.env.REDIS_HOST ? `redis://${process.env.REDIS_HOST}:${process.env.REDIS_PORT ?? 6379}` : null);
      if (!redisUrl) {
        handlers.log?.info(`[WS-BUS] Single-node mode (instance=${this.instanceId})`);
        return;
      }
      this.transport = createIoRedisTransport(redisUrl, handlers.log);
    }

    const myCmd = cmdChannelFor(this.instanceId);
    const myRpc = rpcChannelFor(this.instanceId);

    try {
      await this.transport.subscribe([myCmd, myRpc], (channel, raw) => {
        try {
          const parsed = JSON.parse(raw);
          if (channel === myCmd) {
            void handlers.onRemoteCommand(parsed as WsCommandEnvelope);
          } else if (channel === myRpc) {
            handlers.onRemoteRpcReply(parsed as WsRpcReplyEnvelope);
          }
        } catch (err: any) {
          handlers.log?.warn(`[WS-BUS] Invalid message on ${channel}: ${err?.message || err}`);
        }
      });
      handlers.log?.info(`[WS-BUS] Cluster Pub/Sub active (instance=${this.instanceId})`);
    } catch (err: any) {
      handlers.log?.warn(`[WS-BUS] Failed to subscribe Redis Pub/Sub, staying single-node: ${err?.message || err}`);
    }
  }

  async registerOwner(machineId: string): Promise<void> {
    try {
      await this.cache.setex(`${OWNER_KEY_PREFIX}${machineId}`, OWNER_TTL_SECONDS, this.instanceId);
    } catch {
      // Non-fatal
    }
  }

  async clearOwner(machineId: string): Promise<void> {
    try {
      const current = await this.cache.get(`${OWNER_KEY_PREFIX}${machineId}`);
      if (current === this.instanceId) {
        await this.cache.del(`${OWNER_KEY_PREFIX}${machineId}`);
      }
    } catch {
      // Non-fatal
    }
  }

  async getOwner(machineId: string): Promise<string | null> {
    try {
      return await this.cache.get(`${OWNER_KEY_PREFIX}${machineId}`);
    } catch {
      return null;
    }
  }

  async publishCommand(ownerInstanceId: string, env: WsCommandEnvelope): Promise<boolean> {
    if (!this.transport || !this.transport.isReady()) return false;
    try {
      const receivers = await this.transport.publish(cmdChannelFor(ownerInstanceId), JSON.stringify(env));
      return receivers > 0;
    } catch {
      return false;
    }
  }

  trackRemoteRpc(requestId: string, replyTo: string, timeoutMs = 20_000): void {
    const existing = this.remoteRpcWaiters.get(requestId);
    if (existing) clearTimeout(existing.timer);
    const timer = setTimeout(() => {
      this.remoteRpcWaiters.delete(requestId);
    }, timeoutMs);
    this.remoteRpcWaiters.set(requestId, { replyTo, timer });
  }

  async forwardRpcReplyIfRemote(requestId: string | undefined, payload: any): Promise<boolean> {
    if (!requestId) return false;
    const waiter = this.remoteRpcWaiters.get(requestId);
    if (!waiter) return false;
    clearTimeout(waiter.timer);
    this.remoteRpcWaiters.delete(requestId);
    if (!this.transport || !this.transport.isReady()) return false;
    try {
      await this.transport.publish(
        rpcChannelFor(waiter.replyTo),
        JSON.stringify({ requestId, payload } satisfies WsRpcReplyEnvelope)
      );
      return true;
    } catch {
      return false;
    }
  }

  async publishRpcError(replyTo: string, requestId: string, error: string): Promise<void> {
    if (!this.transport || !this.transport.isReady()) return;
    try {
      await this.transport.publish(
        rpcChannelFor(replyTo),
        JSON.stringify({ requestId, error } satisfies WsRpcReplyEnvelope)
      );
    } catch {
      // Non-fatal
    }
  }

  async stop(): Promise<void> {
    for (const waiter of this.remoteRpcWaiters.values()) {
      clearTimeout(waiter.timer);
    }
    this.remoteRpcWaiters.clear();
    if (this.transport) {
      await this.transport.close().catch(() => {});
    }
  }
}

function createIoRedisTransport(
  redisUrl: string,
  log?: { info: (m: string) => void; warn: (m: string) => void }
): PubSubTransport {
  const opts = {
    lazyConnect: true,
    maxRetriesPerRequest: 2,
    retryStrategy: (times: number) => (times > 5 ? null : Math.min(times * 200, 2000)),
  };
  const pub = new IORedis(redisUrl, opts);
  const sub = new IORedis(redisUrl, opts);

  pub.on('error', (err) => log?.warn(`[WS-BUS pub] ${err.message}`));
  sub.on('error', (err) => log?.warn(`[WS-BUS sub] ${err.message}`));

  return {
    publish: (channel, msg) => pub.publish(channel, msg),
    subscribe: async (channels, onMessage) => {
      await Promise.all([pub.connect(), sub.connect()]);
      sub.on('message', (channel, message) => onMessage(channel, message));
      await sub.subscribe(...channels);
    },
    isReady: () => pub.status === 'ready' && sub.status === 'ready',
    close: async () => {
      await Promise.allSettled([pub.quit(), sub.quit()]);
    },
  };
}
