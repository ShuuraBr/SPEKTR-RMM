import test from 'node:test';
import assert from 'node:assert/strict';
import type { CacheClient } from '../src/lib/redis';
import {
  WsClusterBus,
  type PubSubTransport,
  type WsCommandEnvelope,
  type WsRpcReplyEnvelope,
} from '../src/lib/ws-bus';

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

function makeInMemoryBroker() {
  const subscribers = new Map<string, Array<(channel: string, message: string) => void>>();

  const createTransport = (): PubSubTransport => ({
    async publish(channel, message) {
      const list = subscribers.get(channel) ?? [];
      for (const fn of list) fn(channel, message);
      return list.length;
    },
    async subscribe(channels, onMessage) {
      for (const ch of channels) {
        const list = subscribers.get(ch) ?? [];
        list.push(onMessage);
        subscribers.set(ch, list);
      }
    },
    isReady() { return true; },
    async close() {},
  });

  return { createTransport };
}

test('WsClusterBus routes commands and RPC replies across peer instances and guards owner cleanup', async () => {
  const sharedCache = makeMemoryCache();
  const broker = makeInMemoryBroker();

  const receivedByA: WsCommandEnvelope[] = [];
  const repliesToB: WsRpcReplyEnvelope[] = [];

  const nodeA = new WsClusterBus(sharedCache, 'node-a', broker.createTransport());
  const nodeB = new WsClusterBus(sharedCache, 'node-b', broker.createTransport());

  await nodeA.start({
    onRemoteCommand: (env) => {
      receivedByA.push(env);
      if (env.kind === 'rpc' && env.requestId && env.replyTo) {
        nodeA.trackRemoteRpc(env.requestId, env.replyTo);
      }
    },
    onRemoteRpcReply: () => {},
  });

  await nodeB.start({
    onRemoteCommand: () => {},
    onRemoteRpcReply: (reply) => { repliesToB.push(reply); },
  });

  assert.equal(nodeA.mode, 'redis-pubsub');
  assert.equal(nodeB.isClusterReady(), true);

  // Machine connects to nodeA
  await nodeA.registerOwner('m-100');
  assert.equal(await nodeB.getOwner('m-100'), 'node-a');

  // Stale disconnect on nodeB must NOT wipe nodeA's ownership
  await nodeB.clearOwner('m-100');
  assert.equal(await nodeB.getOwner('m-100'), 'node-a');

  // nodeB sends fire-and-forget command to machine on nodeA
  const sentCmd = await nodeB.publishCommand('node-a', {
    kind: 'command',
    machineId: 'm-100',
    commandType: 'run_script',
    payload: { script_id: 's1' },
  });
  assert.equal(sentCmd, true);
  assert.equal(receivedByA.length, 1);
  assert.equal(receivedByA[0].commandType, 'run_script');

  // nodeB sends RPC to machine on nodeA, and nodeA relays agent's reply back to nodeB
  const sentRpc = await nodeB.publishCommand('node-a', {
    kind: 'rpc',
    machineId: 'm-100',
    commandType: 'get_processes',
    payload: {},
    requestId: 'req-77',
    replyTo: 'node-b',
  });
  assert.equal(sentRpc, true);

  const forwarded = await nodeA.forwardRpcReplyIfRemote('req-77', { processes: ['chrome.exe'] });
  assert.equal(forwarded, true);
  assert.equal(repliesToB.length, 1);
  assert.equal(repliesToB[0].requestId, 'req-77');
  assert.deepEqual(repliesToB[0].payload, { processes: ['chrome.exe'] });

  // Owner cleanup from nodeA succeeds
  await nodeA.clearOwner('m-100');
  assert.equal(await nodeB.getOwner('m-100'), null);

  await nodeA.stop();
  await nodeB.stop();
});
