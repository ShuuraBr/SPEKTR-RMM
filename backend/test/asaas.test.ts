import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AsaasClient,
  getAsaasBaseUrl,
  verifyAsaasWebhookToken,
  mapAsaasEventToBillingAction,
  sanitizeCpfCnpj,
} from '../src/lib/asaas';

test('Asaas helpers resolve environment URLs, verify webhook tokens in constant time, and map events', () => {
  assert.equal(getAsaasBaseUrl('sandbox'), 'https://sandbox.asaas.com/api/v3');
  assert.equal(getAsaasBaseUrl('production'), 'https://api.asaas.com/v3');

  assert.equal(verifyAsaasWebhookToken('tok_secret_123', 'tok_secret_123'), true);
  assert.equal(verifyAsaasWebhookToken('tok_secret_124', 'tok_secret_123'), false);
  assert.equal(verifyAsaasWebhookToken('', 'tok_secret_123'), false);

  assert.equal(mapAsaasEventToBillingAction('PAYMENT_CONFIRMED'), 'activate_and_mark_paid');
  assert.equal(mapAsaasEventToBillingAction('PAYMENT_RECEIVED'), 'activate_and_mark_paid');
  assert.equal(mapAsaasEventToBillingAction('PAYMENT_OVERDUE'), 'mark_overdue');
  assert.equal(mapAsaasEventToBillingAction('SUBSCRIPTION_DELETED'), 'cancel_subscription');
  assert.equal(mapAsaasEventToBillingAction('UNKNOWN_EVENT'), 'ignore');

  assert.equal(sanitizeCpfCnpj('12.345.678/0001-90'), '12345678000190');
});

test('AsaasClient creates customer, recurring PIX subscription and fetches PIX QR code', async () => {
  const calls: Array<{ url: string; method: string; accessToken?: string }> = [];
  const fakeFetch: typeof fetch = (async (url: any, init: any) => {
    const headers = (init?.headers ?? {}) as Record<string, string>;
    calls.push({ url: String(url), method: init?.method ?? 'GET', accessToken: headers['access_token'] });
    if (String(url).endsWith('/customers')) {
      return new Response(JSON.stringify({ id: 'cus_001' }), { status: 200 });
    }
    if (String(url).endsWith('/subscriptions')) {
      return new Response(JSON.stringify({ id: 'sub_001', status: 'ACTIVE', nextDueDate: '2026-12-25' }), { status: 200 });
    }
    if (String(url).includes('/pixQrCode')) {
      return new Response(JSON.stringify({ encodedImage: 'BASE64IMG', payload: '000201PIX...', expirationDate: '2026-12-26' }), { status: 200 });
    }
    return new Response(JSON.stringify({ data: [] }), { status: 200 });
  }) as any;

  const client = new AsaasClient({ apiKey: 'asaas_key_test', env: 'sandbox' }, fakeFetch);
  const cus = await client.createCustomer({
    name: 'Objetiva Ltda',
    email: 'fin@objetiva.com.br',
    cpfCnpj: '12.345.678/0001-90',
    externalReference: 'client-1',
  });
  assert.equal(cus.id, 'cus_001');

  const sub = await client.createSubscription({
    customer: cus.id,
    billingType: 'PIX',
    value: 990,
    nextDueDate: '2026-12-25',
    cycle: 'MONTHLY',
    description: 'Spektr Premium',
    externalReference: 'client-1',
  });
  assert.equal(sub.id, 'sub_001');

  const pix = await client.getPixQrCode('pay_001');
  assert.equal(pix.payload, '000201PIX...');
  assert.equal(calls.every((c) => c.accessToken === 'asaas_key_test'), true);
});
