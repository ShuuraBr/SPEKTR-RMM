// backend/src/lib/asaas.ts
// Spektr RMM — Asaas v3 Billing Integration (PIX Recorrente, Boleto & Cartão BR)
import { timingSafeEqual } from 'crypto';

export type AsaasBillingType = 'PIX' | 'BOLETO' | 'CREDIT_CARD' | 'UNDEFINED';
export type AsaasCycle = 'MONTHLY' | 'QUARTERLY' | 'SEMIANNUALLY' | 'YEARLY';

export interface AsaasConfig {
  apiKey: string;
  env: 'sandbox' | 'production';
}

export function getAsaasBaseUrl(env: 'sandbox' | 'production' = 'sandbox'): string {
  return env === 'production'
    ? 'https://api.asaas.com/v3'
    : 'https://sandbox.asaas.com/api/v3';
}

export function getAsaasConfigFromEnv(): AsaasConfig | null {
  const apiKey = process.env.ASAAS_API_KEY?.trim();
  if (!apiKey) return null;
  const env = process.env.ASAAS_ENV === 'production' ? 'production' : 'sandbox';
  return { apiKey, env };
}

export function verifyAsaasWebhookToken(received: string | undefined, expected: string | undefined): boolean {
  if (!received || !expected) return false;
  const a = Buffer.from(received.trim());
  const b = Buffer.from(expected.trim());
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export type BillingWebhookAction =
  | 'activate_and_mark_paid'
  | 'mark_overdue'
  | 'void_invoice'
  | 'cancel_subscription'
  | 'record_pending'
  | 'ignore';

export function mapAsaasEventToBillingAction(event: string): BillingWebhookAction {
  switch (event) {
    case 'PAYMENT_CONFIRMED':
    case 'PAYMENT_RECEIVED':
    case 'PAYMENT_RECEIVED_IN_CASH':
      return 'activate_and_mark_paid';
    case 'PAYMENT_OVERDUE':
      return 'mark_overdue';
    case 'PAYMENT_REFUNDED':
    case 'PAYMENT_DELETED':
    case 'PAYMENT_CHARGEBACK_REQUESTED':
      return 'void_invoice';
    case 'SUBSCRIPTION_DELETED':
    case 'SUBSCRIPTION_INACTIVATED':
      return 'cancel_subscription';
    case 'PAYMENT_CREATED':
    case 'PAYMENT_UPDATED':
      return 'record_pending';
    default:
      return 'ignore';
  }
}

export function sanitizeCpfCnpj(raw: string | null | undefined): string {
  return (raw ?? '').replace(/\D/g, '');
}

export class AsaasClient {
  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly fetchImpl: typeof fetch;

  constructor(config: AsaasConfig, fetchImpl: typeof fetch = fetch) {
    this.baseUrl = getAsaasBaseUrl(config.env);
    this.apiKey = config.apiKey;
    this.fetchImpl = fetchImpl;
  }

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const resp = await this.fetchImpl(`${this.baseUrl}${path}`, {
        ...init,
        headers: {
          'Content-Type': 'application/json',
          'access_token': this.apiKey,
          'User-Agent': 'Spektr-RMM-Billing/2.50',
          ...(init.headers ?? {}),
        },
        signal: controller.signal,
      });
      const data = await resp.json().catch(() => ({})) as any;
      if (!resp.ok) {
        const msg = data?.errors?.[0]?.description || data?.message || `Asaas HTTP ${resp.status}`;
        throw new Error(msg);
      }
      return data as T;
    } finally {
      clearTimeout(timer);
    }
  }

  async createCustomer(input: {
    name: string;
    email: string;
    cpfCnpj: string;
    phone?: string;
    externalReference: string;
  }): Promise<{ id: string }> {
    return this.request<{ id: string }>('/customers', {
      method: 'POST',
      body: JSON.stringify({
        name: input.name,
        email: input.email,
        cpfCnpj: sanitizeCpfCnpj(input.cpfCnpj),
        phone: input.phone ? sanitizeCpfCnpj(input.phone) : undefined,
        externalReference: input.externalReference,
      }),
    });
  }

  async createSubscription(input: {
    customer: string;
    billingType: AsaasBillingType;
    value: number;
    nextDueDate: string; // YYYY-MM-DD
    cycle: AsaasCycle;
    description: string;
    externalReference: string;
  }): Promise<{ id: string; status: string; nextDueDate: string }> {
    return this.request('/subscriptions', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  async listSubscriptionPayments(subscriptionId: string): Promise<{ data: Array<{ id: string; invoiceUrl?: string; bankSlipUrl?: string; status: string; dueDate: string; value: number }> }> {
    return this.request(`/subscriptions/${encodeURIComponent(subscriptionId)}/payments?limit=5`);
  }

  async getPixQrCode(paymentId: string): Promise<{ encodedImage: string; payload: string; expirationDate: string }> {
    return this.request(`/payments/${encodeURIComponent(paymentId)}/pixQrCode`);
  }

  async cancelSubscription(subscriptionId: string): Promise<{ deleted: boolean; id: string }> {
    return this.request(`/subscriptions/${encodeURIComponent(subscriptionId)}`, {
      method: 'DELETE',
    });
  }
}
