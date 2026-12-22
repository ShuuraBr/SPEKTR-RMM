import test from 'node:test';
import assert from 'node:assert/strict';
import { computeHmacMessage, signCommand, verifyCommand } from '../src/lib/hmac';

const TEST_SECRET = 'unit-test-hmac-secret-key';

test('computeHmacMessage serializes object, string and undefined payloads deterministically', () => {
  assert.equal(
    computeHmacMessage('reboot', { force: true }, 1700000000000),
    'reboot:1700000000000:{"force":true}'
  );
  assert.equal(
    computeHmacMessage('ping', 'raw-body', 1700000000000),
    'ping:1700000000000:raw-body'
  );
  assert.equal(
    computeHmacMessage('noop', undefined, 1700000000000),
    'noop:1700000000000:{}'
  );
});

test('signCommand and verifyCommand accept valid freshly signed commands', () => {
  const signed = signCommand('run_script', { script_id: 'abc-123' }, TEST_SECRET);
  assert.equal(signed.type, 'run_script');
  assert.deepEqual(signed.payload, { script_id: 'abc-123' });
  assert.match(signed.signature, /^[0-9a-f]{64}$/);
  assert.equal(verifyCommand(signed, TEST_SECRET), true);
});

test('verifyCommand rejects tampered payload, wrong secret and malformed signature', () => {
  const signed = signCommand('kill_process', { pid: 4242 }, TEST_SECRET);

  assert.equal(verifyCommand({ ...signed, payload: { pid: 9999 } }, TEST_SECRET), false);
  assert.equal(verifyCommand({ ...signed, type: 'shutdown' }, TEST_SECRET), false);
  assert.equal(verifyCommand(signed, 'wrong-secret'), false);
  assert.equal(verifyCommand({ ...signed, signature: 'deadbeef' }, TEST_SECRET), false);
  assert.equal(verifyCommand({ ...signed, signature: '' }, TEST_SECRET), false);
});

test('verifyCommand enforces replay protection window (maxAgeMs)', () => {
  const signed = signCommand('reboot', { delay: 0 }, TEST_SECRET);
  const expired = { ...signed, timestamp: Date.now() - 10 * 60 * 1000 };
  assert.equal(verifyCommand(expired, TEST_SECRET, 300_000), false);
});
