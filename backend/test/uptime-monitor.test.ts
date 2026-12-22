import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_UPTIME_ALERT_HOURS,
  formatUptimeDays,
  selectAlertableMachines,
} from '../src/lib/uptime-monitor';

test('formatUptimeDays formats continuous uptime in pt-BR days and rounded hours', () => {
  assert.equal(formatUptimeDays(336), '14,0 dias (336h)');
  assert.equal(formatUptimeDays(341.4), '14,2 dias (341h)');
  assert.equal(formatUptimeDays(-5), '0,0 dias (0h)');
});

test('selectAlertableMachines filters by >= 14d threshold, respects 24h cooldown, and groups by client sorted desc', () => {
  const now = 1_700_000_000_000;
  const cooldownMap = new Map<string, number>([
    ['m-recent', now - 2 * 60 * 60 * 1000], // alerted 2h ago -> skip
    ['m-old', now - 25 * 60 * 60 * 1000],   // alerted 25h ago -> alert again
  ]);

  const rows = [
    { id: 'm-ok', hostname: 'PC-OK', client_id: 'c1', uptime_hours: 100 },
    { id: 'm-recent', hostname: 'PC-RECENT', client_id: 'c1', uptime_hours: 500 },
    { id: 'm-old', hostname: 'PC-OLD', client_id: 'c1', uptime_hours: 400 },
    { id: 'm-top', hostname: 'SRV-01', client_id: 'c1', uptime_hours: 720 },
    { id: 'm-c2', hostname: 'PC-C2', client_id: 'c2', uptime_hours: 336 },
  ];

  const grouped = selectAlertableMachines(rows, DEFAULT_UPTIME_ALERT_HOURS, cooldownMap, now);
  assert.equal(grouped.size, 2);
  assert.deepEqual(
    grouped.get('c1')?.map((m) => m.id),
    ['m-top', 'm-old']
  );
  assert.deepEqual(
    grouped.get('c2')?.map((m) => m.id),
    ['m-c2']
  );
});
