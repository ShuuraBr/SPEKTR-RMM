// backend/src/lib/asaas.ts
// Spektr RMM — Asaas v3 Complete Billing & Fiscal Client
// Supports Customers, One-Off Charges (PIX/Boleto/Card), Recurring Subscriptions,
// Payment Links & NFS-e Electronic Service Invoices.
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
  | 'cancel_invoice'
  | 'void_invoice'
  | 'cancel_subscription'
  | 'record_pending'
  | 'nfse_updated'
  | 'ignore';

export function mapAsaasEventToBillingAction(event: string): BillingWebhookAction {
  switch (event) {
    case 'PAYMENT_CONFIRMED':
    case 'PAYMENT_RECEIVED':
    case 'PAYMENT_RECEIVED_IN_CASH':
      return 'activate_and_mark_paid';
    case 'PAYMENT_OVERDUE':
      return 'mark_overdue';
    case 'PAYMENT_DELETED':
      return 'cancel_invoice';
    case 'PAYMENT_REFUNDED':
    case 'PAYMENT_CHARGEBACK_REQUESTED':
      return 'void_invoice';
    case 'SUBSCRIPTION_DELETED':
    case 'SUBSCRIPTION_INACTIVATED':
      return 'cancel_subscription';
    case 'PAYMENT_CREATED':
    case 'PAYMENT_UPDATED':
      return 'record_pending';
    case 'INVOICE_AUTHORIZED':
    case 'INVOICE_SYNCHRONIZED':
    case 'INVOICE_CANCELED':
    case 'INVOICE_ERROR':
    case 'INVOICE_PROCESSING_CANCELLATION':
      return 'nfse_updated';
    default:
      return 'ignore';
  }
}

export function sanitizeCpfCnpj(raw: string | null | undefined): string {
  return (raw ?? '').replace(/\D/g, '');
}

export interface AsaasPaymentResponse {
  id: string;
  customer: string;
  billingType: AsaasBillingType;
  value: number;
  dueDate: string;
  status: string;
  invoiceUrl?: string;
  bankSlipUrl?: string;
  invoiceNumber?: string;
  nossoNumero?: string;
}

export interface AsaasPaymentLinkResponse {
  id: string;
  name: string;
  url: string;
  value?: number;
  billingType: AsaasBillingType;
  chargeType: 'DETACHED' | 'RECURRENT' | 'INSTALLMENT';
  active: boolean;
}

export interface AsaasNfseResponse {
  id: string;
  status: string;
  customer?: string;
  payment?: string;
  serviceDescription?: string;
  value?: number;
  effectiveDate?: string;
  number?: string;
  rpsNumber?: string;
  pdfUrl?: string;
  xmlUrl?: string;
  statusDescription?: string;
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

  async findCustomerByExternalRef(externalReference: string): Promise<{ id: string } | null> {
    const res = await this.request<{ data?: Array<{ id: string }> }>(
      `/customers?externalReference=${encodeURIComponent(externalReference)}&limit=1`
    );
    return res.data?.[0] ?? null;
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

  async findOrCreateCustomer(input: {
    name: string;
    email: string;
    cpfCnpj: string;
    phone?: string;
    externalReference: string;
  }): Promise<{ id: string }> {
    const existing = await this.findCustomerByExternalRef(input.externalReference).catch(() => null);
    if (existing?.id) return existing;
    return this.createCustomer(input);
  }

  // ── Cobrança Avulsa (PIX / Boleto / Cartão / UNDEFINED) ─────
  async createPayment(input: {
    customer: string;
    billingType: AsaasBillingType;
    value: number;
    dueDate: string; // YYYY-MM-DD
    description: string;
    externalReference: string;
  }): Promise<AsaasPaymentResponse> {
    return this.request<AsaasPaymentResponse>('/payments', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  async getPaymentIdentificationField(paymentId: string): Promise<{
    identificationField: string;
    nossoNumero?: string;
    barCode?: string;
  }> {
    return this.request(`/payments/${encodeURIComponent(paymentId)}/identificationField`);
  }

  async getPixQrCode(paymentId: string): Promise<{ encodedImage: string; payload: string; expirationDate: string }> {
    return this.request(`/payments/${encodeURIComponent(paymentId)}/pixQrCode`);
  }

  async deletePayment(paymentId: string): Promise<{ deleted: boolean; id: string }> {
    return this.request(`/payments/${encodeURIComponent(paymentId)}`, {
      method: 'DELETE',
    });
  }

  async refundPayment(paymentId: string): Promise<AsaasPaymentResponse> {
    return this.request(`/payments/${encodeURIComponent(paymentId)}/refund`, {
      method: 'POST',
      body: '{}',
    });
  }

  // ── Assinaturas Recorrentes ──────────────────────────────────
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

  async listSubscriptionPayments(subscriptionId: string): Promise<{ data: AsaasPaymentResponse[] }> {
    return this.request(`/subscriptions/${encodeURIComponent(subscriptionId)}/payments?limit=5`);
  }

  async cancelSubscription(subscriptionId: string): Promise<{ deleted: boolean; id: string }> {
    return this.request(`/subscriptions/${encodeURIComponent(subscriptionId)}`, {
      method: 'DELETE',
    });
  }

  // ── Links de Pagamento ───────────────────────────────────────
  async createPaymentLink(input: {
    name: string;
    description?: string;
    value?: number;
    billingType: AsaasBillingType;
    chargeType: 'DETACHED' | 'RECURRENT';
    subscriptionCycle?: AsaasCycle;
    dueDateLimitDays?: number;
  }): Promise<AsaasPaymentLinkResponse> {
    return this.request<AsaasPaymentLinkResponse>('/paymentLinks', {
      method: 'POST',
      body: JSON.stringify({
        name: input.name,
        description: input.description,
        value: input.value,
        billingType: input.billingType,
        chargeType: input.chargeType,
        ...(input.chargeType === 'RECURRENT' ? { subscriptionCycle: input.subscriptionCycle ?? 'MONTHLY' } : {}),
        dueDateLimitDays: input.dueDateLimitDays ?? 10,
      }),
    });
  }

  async deletePaymentLink(linkId: string): Promise<{ deleted: boolean; id: string }> {
    return this.request(`/paymentLinks/${encodeURIComponent(linkId)}`, {
      method: 'DELETE',
    });
  }

  // ── Nota Fiscal de Serviço Eletrônica (NFS-e) ────────────────
  async scheduleInvoice(input: {
    payment?: string;
    customer?: string;
    serviceDescription: string;
    observations?: string;
    value: number;
    deductions?: number;
    effectiveDate: string; // YYYY-MM-DD
    municipalServiceCode?: string;
    municipalServiceName: string;
    taxes?: {
      retainIss?: boolean;
      iss?: number;
      cofins?: number;
      csll?: number;
      inss?: number;
      ir?: number;
      pis?: number;
    };
  }): Promise<AsaasNfseResponse> {
    return this.request<AsaasNfseResponse>('/invoices', {
      method: 'POST',
      body: JSON.stringify({
        ...(input.payment ? { payment: input.payment } : {}),
        ...(input.customer ? { customer: input.customer } : {}),
        serviceDescription: input.serviceDescription,
        observations: input.observations,
        value: input.value,
        deductions: input.deductions ?? 0,
        effectiveDate: input.effectiveDate,
        municipalServiceCode: input.municipalServiceCode || undefined,
        municipalServiceName: input.municipalServiceName,
        taxes: input.taxes ?? { retainIss: false, iss: 2, cofins: 0, csll: 0, inss: 0, ir: 0, pis: 0 },
      }),
    });
  }

  async authorizeInvoice(invoiceId: string): Promise<AsaasNfseResponse> {
    return this.request<AsaasNfseResponse>(`/invoices/${encodeURIComponent(invoiceId)}/authorize`, {
      method: 'POST',
      body: '{}',
    });
  }

  async getInvoice(invoiceId: string): Promise<AsaasNfseResponse> {
    return this.request<AsaasNfseResponse>(`/invoices/${encodeURIComponent(invoiceId)}`);
  }

  async cancelInvoice(invoiceId: string): Promise<AsaasNfseResponse> {
    return this.request<AsaasNfseResponse>(`/invoices/${encodeURIComponent(invoiceId)}/cancel`, {
      method: 'POST',
      body: '{}',
    });
  }
}
