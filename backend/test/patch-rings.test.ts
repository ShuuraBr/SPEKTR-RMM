import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateRingHealth,
  partitionMachinesIntoRings,
  nextRing,
} from '../src/lib/patch-rings';

test('evaluateRingHealth waits while pending or baking, halts on failure spike, and promotes when healthy', () => {
  const now = Date.now();
  const twoHoursAgo = now - 120 * 60_000;
  const tenMinAgo = now - 10 * 60_000;

  // Still pending
  const waiting = evaluateRingHealth({ total: 10, success: 7, failed: 0, pending: 3 }, 10, twoHoursAgo, 60, now);
  assert.equal(waiting.decision, 'wait');

  // Failure rate > threshold halts immediately even while other machines are pending
  const halted = evaluateRingHealth({ total: 10, success: 5, failed: 2, pending: 3 }, 10, twoHoursAgo, 60, now);
  assert.equal(halted.decision, 'halt');
  assert.equal(halted.failureRatePct, 20);

  // Completed with 0 failures, but bake period still running
  const baking = evaluateRingHealth({ total: 10, success: 10, failed: 0, pending: 0 }, 10, tenMinAgo, 60, now);
  assert.equal(baking.decision, 'wait');

  // Completed, failure <= threshold, bake elapsed -> promote
  const promoted = evaluateRingHealth({ total: 10, success: 9, failed: 1, pending: 0 }, 10, twoHoursAgo, 60, now);
  assert.equal(promoted.decision, 'promote');
  assert.equal(promoted.failureRatePct, 10);
});

test('partitionMachinesIntoRings respects explicit assignments and partitions remainder across Canary/Pilot/Production', () => {
  const ids = Array.from({ length: 10 }, (_, i) => `m-${i + 1}`);
  const partitioned = partitionMachinesIntoRings(
    ids,
    { 'm-1': 'canary', 'm-2': 'pilot' },
    { canaryPct: 10, pilotPct: 25 }
  );

  assert.ok(partitioned.canary.includes('m-1'));
  assert.ok(partitioned.pilot.includes('m-2'));
  assert.equal(
    partitioned.canary.length + partitioned.pilot.length + partitioned.production.length,
    10
  );
  assert.ok(partitioned.canary.length >= 2);
  assert.ok(partitioned.production.length >= 4);

  assert.equal(nextRing('canary'), 'pilot');
  assert.equal(nextRing('pilot'), 'production');
  assert.equal(nextRing('production'), null);
});
