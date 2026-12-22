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
  assert.equal(mapAsaasEventToBillingAction('PAYMENT_DELETED'), 'cancel_invoice');
  assert.equal(mapAsaasEventToBillingAction('PAYMENT_REFUNDED'), 'void_invoice');
  assert.equal(mapAsaasEventToBillingAction('SUBSCRIPTION_DELETED'), 'cancel_subscription');
  assert.equal(mapAsaasEventToBillingAction('INVOICE_AUTHORIZED'), 'nfse_updated');
  assert.equal(mapAsaasEventToBillingAction('UNKNOWN_EVENT'), 'ignore');

  assert.equal(sanitizeCpfCnpj('12.345.678/0001-90'), '12345678000190');
});

test('AsaasClient creates one-off Boleto/PIX payment, Payment Link, and schedules/authorizes NFS-e', async () => {
  const fakeFetch: typeof fetch = (async (url: any, init: any) => {
    const u = String(url);
    if (u.endsWith('/payments') && init?.method === 'POST') {
      return new Response(JSON.stringify({ id: 'pay_99', billingType: 'BOLETO', value: 599, dueDate: '2026-12-30', status: 'PENDING', bankSlipUrl: 'https://asaas/boleto.pdf' }), { status: 200 });
    }
    if (u.includes('/identificationField')) {
      return new Response(JSON.stringify({ identificationField: '00190.00009 01234.567890', nossoNumero: '12345' }), { status: 200 });
    }
    if (u.endsWith('/paymentLinks')) {
      return new Response(JSON.stringify({ id: 'lnk_1', name: 'Setup', url: 'https://sandbox.asaas.com/c/abc', billingType: 'UNDEFINED', chargeType: 'DETACHED', active: true }), { status: 200 });
    }
    if (u.endsWith('/invoices') && init?.method === 'POST') {
      return new Response(JSON.stringify({ id: 'inv_1', status: 'SCHEDULED' }), { status: 200 });
    }
    if (u.endsWith('/invoices/inv_1/authorize')) {
      return new Response(JSON.stringify({ id: 'inv_1', status: 'AUTHORIZED', number: '2026001', pdfUrl: 'https://asaas/nfse.pdf', xmlUrl: 'https://asaas/nfse.xml' }), { status: 200 });
    }
    return new Response(JSON.stringify({ data: [] }), { status: 200 });
  }) as any;

  const client = new AsaasClient({ apiKey: 'k_test', env: 'sandbox' }, fakeFetch);

  const pay = await client.createPayment({
    customer: 'cus_1',
    billingType: 'BOLETO',
    value: 599,
    dueDate: '2026-12-30',
    description: 'Spektr Mensalidade',
    externalReference: 'c1',
  });
  assert.equal(pay.id, 'pay_99');

  const idField = await client.getPaymentIdentificationField('pay_99');
  assert.match(idField.identificationField, /^00190/);

  const link = await client.createPaymentLink({
    name: 'Setup',
    billingType: 'UNDEFINED',
    chargeType: 'DETACHED',
    value: 599,
  });
  assert.equal(link.url, 'https://sandbox.asaas.com/c/abc');

  const scheduled = await client.scheduleInvoice({
    payment: 'pay_99',
    serviceDescription: 'Licenciamento Spektr RMM',
    municipalServiceName: '1.05 Licenciamento',
    value: 599,
    effectiveDate: '2026-12-22',
  });
  assert.equal(scheduled.status, 'SCHEDULED');

  const authorized = await client.authorizeInvoice(scheduled.id);
  assert.equal(authorized.status, 'AUTHORIZED');
  assert.equal(authorized.number, '2026001');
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
