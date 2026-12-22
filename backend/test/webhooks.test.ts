import test from 'node:test';
import assert from 'node:assert/strict';
import {
  signWebhookPayload,
  verifyWebhookSignature,
  isRetryableWebhookStatus,
  computeRetryDelayMs,
  deliverSingleWebhook,
} from '../src/lib/webhooks';

test('signWebhookPayload and verifyWebhookSignature validate HMAC and reject tampering or stale timestamps', () => {
  const secret = 'whsec_test_secret_123';
  const ts = '1700000000';
  const body = JSON.stringify({ event: 'machine_offline', hostname: 'SRV-01' });

  const sig = signWebhookPayload(secret, ts, body);
  assert.ok(sig.startsWith('sha256='));
  assert.equal(verifyWebhookSignature(secret, ts, body, sig, 300, 1700000100), true);
  assert.equal(verifyWebhookSignature(secret, ts, body + 'x', sig, 300, 1700000100), false);
  assert.equal(verifyWebhookSignature('wrong-secret', ts, body, sig, 300, 1700000100), false);
  assert.equal(verifyWebhookSignature(secret, ts, body, sig, 300, 1700000999), false);
});

test('isRetryableWebhookStatus and computeRetryDelayMs classify errors and backoff properly', () => {
  assert.equal(isRetryableWebhookStatus(0), true);
  assert.equal(isRetryableWebhookStatus(408), true);
  assert.equal(isRetryableWebhookStatus(429), true);
  assert.equal(isRetryableWebhookStatus(502), true);
  assert.equal(isRetryableWebhookStatus(400), false);
  assert.equal(isRetryableWebhookStatus(401), false);
  assert.equal(isRetryableWebhookStatus(404), false);

  assert.equal(computeRetryDelayMs(1, 100), 100);
  assert.equal(computeRetryDelayMs(2, 100), 200);
  assert.equal(computeRetryDelayMs(3, 100), 400);
});

test('deliverSingleWebhook retries transient 503 and sends verifiable HMAC signature', async () => {
  let calls = 0;
  let capturedHeaders: Record<string, string> = {};
  let capturedBody = '';

  const fakeFetch: typeof fetch = (async (_url: any, init: any) => {
    calls++;
    capturedHeaders = (init?.headers ?? {}) as Record<string, string>;
    capturedBody = String(init?.body ?? '');
    if (calls === 1) {
      return new Response('Service Unavailable', { status: 503 });
    }
    return new Response('OK', { status: 200 });
  }) as any;

  const res = await deliverSingleWebhook(
    {
      id: 'hook-1',
      channel: 'generic',
      webhook_url: 'https://hooks.example.com/spektr',
      secret_header: 'my-signing-key',
    },
    {
      clientId: 'c1',
      event: 'machine_offline',
      severity: 'critical',
      title: 'Servidor Offline',
      message: 'SRV-01 desconectou',
      hostname: 'SRV-01',
    },
    {
      maxAttempts: 3,
      baseDelayMs: 1,
      fetchImpl: fakeFetch,
      persistDelivery: false,
    }
  );

  assert.equal(res.ok, true);
  assert.equal(res.status, 200);
  assert.equal(res.attempts, 2);
  assert.equal(res.dead_letter, false);
  assert.equal(calls, 2);
  assert.ok(capturedHeaders['X-Spektr-Delivery']);
  assert.equal(capturedHeaders['X-Spektr-Event'], 'machine_offline');
  assert.equal(
    verifyWebhookSignature(
      'my-signing-key',
      capturedHeaders['X-Spektr-Timestamp'],
      capturedBody,
      capturedHeaders['X-Spektr-Signature']
    ),
    true
  );
});

test('deliverSingleWebhook does not retry non-retryable 400 and marks dead_letter', async () => {
  let calls = 0;
  const fakeFetch: typeof fetch = (async () => {
    calls++;
    return new Response('Bad Request', { status: 400 });
  }) as any;

  const res = await deliverSingleWebhook(
    {
      id: 'hook-2',
      channel: 'generic',
      webhook_url: 'https://hooks.example.com/bad',
    },
    {
      clientId: 'c1',
      event: 'self_healing',
      severity: 'warning',
      title: 'Auto-remediação',
      message: 'Disco limpo',
    },
    {
      maxAttempts: 3,
      baseDelayMs: 1,
      fetchImpl: fakeFetch,
      persistDelivery: false,
    }
  );

  assert.equal(res.ok, false);
  assert.equal(res.status, 400);
  assert.equal(res.attempts, 1);
  assert.equal(res.dead_letter, true);
  assert.equal(calls, 1);
});

test('deliverSingleWebhook blocks private SSRF URLs without calling fetch', async () => {
  let calls = 0;
  const fakeFetch: typeof fetch = (async () => {
    calls++;
    return new Response('OK', { status: 200 });
  }) as any;

  const res = await deliverSingleWebhook(
    {
      id: 'hook-ssrf',
      channel: 'generic',
      webhook_url: 'http://169.254.169.254/latest/meta-data/',
    },
    {
      event: 'test',
      severity: 'info',
      title: 'Test',
      message: 'Test',
    },
    { fetchImpl: fakeFetch, persistDelivery: false }
  );

  assert.equal(res.ok, false);
  assert.equal(calls, 0);
});
