import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractNetworkGroupKey,
  OfflineAlertCorrelator,
  type CorrelatedOutageIncident,
  type OfflineMachineRecord,
} from '../src/lib/alert-correlator';

function wait(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

test('extractNetworkGroupKey groups IPv4 by /24 subnet and falls back to WAN or org', () => {
  assert.deepEqual(extractNetworkGroupKey('192.168.10.45', '200.1.2.3'), {
    key: 'subnet:192.168.10.0/24',
    label: 'Sub-rede 192.168.10.0/24',
  });
  assert.deepEqual(extractNetworkGroupKey(null, '177.20.30.40'), {
    key: 'wan:177.20.30.40',
    label: 'Link WAN 177.20.30.40',
  });
  assert.deepEqual(extractNetworkGroupKey('', ''), {
    key: 'org:global',
    label: 'Site da organização',
  });
});

test('OfflineAlertCorrelator consolidates >= 3 simultaneous drops on same subnet into 1 outage alert', async () => {
  const singles: OfflineMachineRecord[] = [];
  const outages: CorrelatedOutageIncident[] = [];
  const fleet = new Map<string, OfflineMachineRecord>([
    ['m1', { machineId: 'm1', hostname: 'PDV-01', clientId: 'c1', contactEmail: 'ops@c1.com', ipLocal: '10.20.1.11' }],
    ['m2', { machineId: 'm2', hostname: 'PDV-02', clientId: 'c1', contactEmail: 'ops@c1.com', ipLocal: '10.20.1.12' }],
    ['m3', { machineId: 'm3', hostname: 'PDV-03', clientId: 'c1', contactEmail: 'ops@c1.com', ipLocal: '10.20.1.13' }],
  ]);

  const correlator = new OfflineAlertCorrelator({
    debounceMs: 15,
    correlationWindowMs: 40,
    correlationThreshold: 3,
    resolveMachine: async (id) => fleet.get(id) ?? null,
    onSingleAlert: async (m) => { singles.push(m); },
    onCorrelatedOutage: async (inc) => { outages.push(inc); },
  });

  correlator.schedule('m1');
  correlator.schedule('m2');
  correlator.schedule('m3');

  await wait(110);
  correlator.dispose();

  assert.equal(singles.length, 0);
  assert.equal(outages.length, 1);
  assert.equal(outages[0].machines.length, 3);
  assert.equal(outages[0].subnetLabel, 'Sub-rede 10.20.1.0/24');
});

test('OfflineAlertCorrelator sends individual alerts below threshold and respects cancel()', async () => {
  const singles: OfflineMachineRecord[] = [];
  const outages: CorrelatedOutageIncident[] = [];
  const fleet = new Map<string, OfflineMachineRecord>([
    ['m1', { machineId: 'm1', hostname: 'PC-01', clientId: 'c1', ipLocal: '10.20.2.10' }],
    ['m2', { machineId: 'm2', hostname: 'PC-02', clientId: 'c1', ipLocal: '10.20.2.11' }],
    ['m3', { machineId: 'm3', hostname: 'PC-03', clientId: 'c1', ipLocal: '10.20.2.12' }],
  ]);

  const correlator = new OfflineAlertCorrelator({
    debounceMs: 15,
    correlationWindowMs: 40,
    correlationThreshold: 3,
    resolveMachine: async (id) => fleet.get(id) ?? null,
    onSingleAlert: async (m) => { singles.push(m); },
    onCorrelatedOutage: async (inc) => { outages.push(inc); },
  });

  correlator.schedule('m1');
  correlator.schedule('m2');
  correlator.schedule('m3');
  // m3 reconnects before debounce fires -> only 2 remain -> individual alerts
  correlator.cancel('m3');

  await wait(110);
  correlator.dispose();

  assert.equal(outages.length, 0);
  assert.equal(singles.length, 2);
});
