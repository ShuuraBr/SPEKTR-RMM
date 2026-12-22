'use client';
import { useEffect, useState, useCallback } from 'react';
import {
  CreditCard, QrCode, Copy, Check, ExternalLink, AlertTriangle,
  CheckCircle2, XCircle, Loader2, RefreshCw,
} from 'lucide-react';
import { authFetch } from '@/lib/auth';
import {
  maskCpfCnpj, maskCurrencyBRL, unmaskCurrencyToNumber, formatBRLNumber, formatDateBR,
} from '@/lib/utils';

interface BillingSub {
  id: string;
  asaas_subscription_id: string;
  plan_slug: string;
  billing_type: 'PIX' | 'BOLETO' | 'CREDIT_CARD';
  cycle: string;
  value_brl: number;
  status: 'pending' | 'active' | 'overdue' | 'cancelled';
  next_due_date: string | null;
  last_payment_url: string | null;
}

interface BillingInvoice {
  id: string;
  asaas_payment_id: string;
  billing_type: string;
  value_brl: number;
  status: 'pending' | 'paid' | 'overdue' | 'refunded' | 'cancelled';
  due_date: string | null;
  paid_at: string | null;
  invoice_url: string | null;
}

interface PixData {
  encodedImage: string;
  payload: string;
  expirationDate: string;
}

const PLAN_PRICES: Record<string, number> = {
  'Básico': 299,
  'Intermediário': 599,
  'Premium': 990,
  'Enterprise': 1990,
};

const SUB_STATUS_BADGE: Record<string, { label: string; cls: string }> = {
  active:    { label: 'Ativa',     cls: 'bg-[#00965E]/20 text-emerald-300 border-[#00965E]/40' },
  pending:   { label: 'Pendente',  cls: 'bg-amber-500/15 text-amber-300 border-amber-500/40' },
  overdue:   { label: 'Em atraso', cls: 'bg-red-500/15 text-red-300 border-red-500/40' },
  cancelled: { label: 'Cancelada', cls: 'bg-gray-800 text-gray-400 border-gray-700' },
};

export default function AsaasBillingPanel() {
  const [gatewayConfigured, setGatewayConfigured] = useState(true);
  const [subscription, setSubscription] = useState<BillingSub | null>(null);
  const [invoices, setInvoices] = useState<BillingInvoice[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [pixData, setPixData] = useState<PixData | null>(null);
  const [copiedPix, setCopiedPix] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const [planSlug, setPlanSlug] = useState<'Básico' | 'Intermediário' | 'Premium' | 'Enterprise'>('Premium');
  const [billingType, setBillingType] = useState<'PIX' | 'BOLETO' | 'CREDIT_CARD'>('PIX');
  const [cycle, setCycle] = useState<'MONTHLY' | 'QUARTERLY' | 'SEMIANNUALLY' | 'YEARLY'>('MONTHLY');
  const [valueBrl, setValueBrl] = useState<string>(formatBRLNumber(PLAN_PRICES['Premium']));
  const [cpfCnpj, setCpfCnpj] = useState('');

  const loadBilling = useCallback(async () => {
    setLoading(true);
    try {
      const r = await authFetch('/api/billing/subscription');
      if (r.ok) {
        const d = await r.json();
        setGatewayConfigured(Boolean(d.gateway_configured));
        setSubscription(d.subscription ?? null);
        setInvoices(Array.isArray(d.invoices) ? d.invoices : []);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadBilling(); }, [loadBilling]);

  const handlePlanChange = (nextPlan: 'Básico' | 'Intermediário' | 'Premium' | 'Enterprise') => {
    setPlanSlug(nextPlan);
    setValueBrl(formatBRLNumber(PLAN_PRICES[nextPlan] ?? 599));
  };

  const handleSubscribe = async (e: React.FormEvent) => {
    e.preventDefault();
    const numericVal = unmaskCurrencyToNumber(valueBrl);
    if (numericVal < 5) {
      setNotice({ ok: false, text: 'Informe um valor mínimo de R$ 5,00.' });
      return;
    }
    setSubmitting(true);
    setNotice(null);
    setPixData(null);
    try {
      const r = await authFetch('/api/billing/asaas/subscribe', {
        method: 'POST',
        body: JSON.stringify({
          plan_slug: planSlug,
          billing_type: billingType,
          cycle,
          value_brl: numericVal,
          cpf_cnpj: cpfCnpj.trim(),
        }),
      });
      const d = await r.json().catch(() => ({}));
      if (r.ok) {
        setPixData(d.pix ?? null);
        setNotice({
          ok: true,
          text: `Assinatura ${d.asaas_subscription_id} criada no Asaas! Assim que o pagamento for confirmado, o plano é ativado automaticamente.`,
        });
        await loadBilling();
      } else {
        setNotice({ ok: false, text: d.error || 'Falha ao criar assinatura no Asaas.' });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancel = async () => {
    if (!window.confirm('Deseja cancelar a assinatura recorrente atual no Asaas?')) return;
    setCancelling(true);
    setNotice(null);
    try {
      const r = await authFetch('/api/billing/asaas/cancel', { method: 'POST', body: '{}' });
      const d = await r.json().catch(() => ({}));
      if (r.ok) {
        setNotice({ ok: true, text: 'Assinatura cancelada no Asaas.' });
        await loadBilling();
      } else {
        setNotice({ ok: false, text: d.error || 'Erro ao cancelar assinatura.' });
      }
    } finally {
      setCancelling(false);
    }
  };

  const copyPix = () => {
    if (!pixData?.payload) return;
    navigator.clipboard?.writeText(pixData.payload);
    setCopiedPix(true);
    setTimeout(() => setCopiedPix(false), 2000);
  };

  const fmtBRL = (n: number) =>
    Number(n || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

  return (
    <div className="space-y-6">
      {!gatewayConfigured && (
        <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200 flex items-start gap-2.5">
          <AlertTriangle size={16} className="shrink-0 mt-0.5 text-amber-400" />
          <div>
            <p className="font-semibold">Gateway Asaas em modo aguardando configuração</p>
            <p className="text-amber-300/80 mt-0.5">
              Defina <code>ASAAS_API_KEY</code>, <code>ASAAS_ENV</code> e <code>ASAAS_WEBHOOK_TOKEN</code> no backend para gerar cobranças PIX/Boleto/Cartão em tempo real.
            </p>
          </div>
        </div>
      )}

      {notice && (
        <div className={`px-4 py-3 rounded-xl border text-xs ${
          notice.ok
            ? 'bg-[#00965E]/15 border-[#00965E]/40 text-emerald-200'
            : 'bg-red-500/10 border-red-500/30 text-red-300'
        }`}>
          {notice.text}
        </div>
      )}

      {/* Card da Assinatura Atual */}
      <div className="p-5 rounded-xl bg-[#000928]/80 border border-gray-800 space-y-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <h3 className="text-sm font-semibold text-white flex items-center gap-2">
            <CreditCard size={15} className="text-[#00965E]" />
            Assinatura Atual (Asaas)
          </h3>
          <button
            type="button"
            onClick={loadBilling}
            className="text-xs text-gray-400 hover:text-white inline-flex items-center gap-1"
          >
            <RefreshCw size={12} className={loading ? 'animate-spin' : ''} /> Atualizar
          </button>
        </div>

        {loading ? (
          <div className="h-20 rounded-lg bg-gray-900/60 animate-pulse" />
        ) : !subscription ? (
          <p className="text-xs text-gray-400">Nenhuma assinatura Asaas ativa. Configure uma assinatura recorrente abaixo.</p>
        ) : (
          <div className="flex items-center justify-between flex-wrap gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span className="text-base font-bold text-white">Plano {subscription.plan_slug}</span>
                <span className={`px-2 py-0.5 rounded-full text-[11px] border ${(SUB_STATUS_BADGE[subscription.status] ?? SUB_STATUS_BADGE.pending).cls}`}>
                  {(SUB_STATUS_BADGE[subscription.status] ?? SUB_STATUS_BADGE.pending).label}
                </span>
              </div>
              <p className="text-xs text-gray-400 tabular-nums">
                {fmtBRL(subscription.value_brl)} · {subscription.billing_type} · Ciclo {subscription.cycle}
                {subscription.next_due_date ? ` · Próx. vencimento: ${formatDateBR(subscription.next_due_date)}` : ''}
              </p>
            </div>
            <div className="flex items-center gap-2">
              {subscription.last_payment_url && (
                <a
                  href={subscription.last_payment_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0E2E9B] hover:bg-blue-700 text-white text-xs font-medium"
                >
                  <ExternalLink size={12} /> Abrir Fatura
                </a>
              )}
              {subscription.status !== 'cancelled' && (
                <button
                  type="button"
                  disabled={cancelling}
                  onClick={handleCancel}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-500/15 hover:bg-red-500/25 border border-red-500/30 text-red-300 text-xs"
                >
                  <XCircle size={12} /> Cancelar
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* PIX QR Code instantâneo quando criado */}
      {pixData && (
        <div className="p-5 rounded-xl bg-[#00965E]/10 border border-[#00965E]/40 flex flex-col sm:flex-row items-center gap-5">
          {pixData.encodedImage && (
            <img
              src={`data:image/png;base64,${pixData.encodedImage}`}
              alt="QR Code PIX Asaas"
              className="w-40 h-40 rounded-lg bg-white p-2 shrink-0"
            />
          )}
          <div className="space-y-2 flex-1 min-w-0">
            <h4 className="text-sm font-semibold text-white flex items-center gap-2">
              <QrCode size={16} className="text-[#00965E]" />
              Pague via PIX para ativação imediata
            </h4>
            <p className="text-xs text-gray-300">
              Válido até {pixData.expirationDate}. Assim que o PIX compensar, o webhook Asaas ativa o plano automaticamente.
            </p>
            <div className="flex items-center gap-2 bg-gray-950 border border-gray-800 rounded-lg px-3 py-2">
              <code className="text-[11px] text-emerald-300 truncate flex-1">{pixData.payload}</code>
              <button
                type="button"
                onClick={copyPix}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#00965E] text-white text-xs font-medium shrink-0"
              >
                {copiedPix ? <Check size={12} /> : <Copy size={12} />}
                {copiedPix ? 'Copiado' : 'Copiar PIX'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Formulário Nova Assinatura */}
      <form onSubmit={handleSubscribe} className="p-5 rounded-xl bg-gray-900/60 border border-gray-800 space-y-4">
        <h3 className="text-sm font-semibold text-white">Nova Assinatura Recorrente (PIX / Boleto / Cartão)</h3>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          <div>
            <label className="text-xs text-gray-400 block mb-1">Plano</label>
            <select
              value={planSlug}
              onChange={(e) => handlePlanChange(e.target.value as any)}
              className="w-full bg-gray-950 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white"
            >
              {Object.keys(PLAN_PRICES).map((p) => (
                <option key={p} value={p}>{p} ({fmtBRL(PLAN_PRICES[p])}/mês)</option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-xs text-gray-400 block mb-1">Forma de Pagamento</label>
            <select
              value={billingType}
              onChange={(e) => setBillingType(e.target.value as any)}
              className="w-full bg-gray-950 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white"
            >
              <option value="PIX">PIX Recorrente (Recomendado)</option>
              <option value="BOLETO">Boleto Bancário</option>
              <option value="CREDIT_CARD">Cartão de Crédito</option>
            </select>
          </div>
          <div>
            <label className="text-xs text-gray-400 block mb-1">Ciclo</label>
            <select
              value={cycle}
              onChange={(e) => setCycle(e.target.value as any)}
              className="w-full bg-gray-950 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white"
            >
              <option value="MONTHLY">Mensal</option>
              <option value="QUARTERLY">Trimestral</option>
              <option value="SEMIANNUALLY">Semestral</option>
              <option value="YEARLY">Anual</option>
            </select>
          </div>
          <div>
            <label className="text-xs text-gray-400 block mb-1">Valor (R$)</label>
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs text-gray-500 font-semibold">R$</span>
              <input
                type="text"
                inputMode="numeric"
                value={valueBrl}
                onChange={(e) => setValueBrl(maskCurrencyBRL(e.target.value))}
                placeholder="0,00"
                required
                className="w-full bg-gray-950 border border-gray-700 rounded-lg pl-9 pr-3 py-2 text-sm text-white font-mono tabular-nums focus:outline-none focus:border-[#0E2E9B]"
              />
            </div>
          </div>
          <div className="sm:col-span-2">
            <label className="text-xs text-gray-400 block mb-1">CPF ou CNPJ do Pagador</label>
            <input
              type="text"
              inputMode="numeric"
              maxLength={18}
              value={cpfCnpj}
              onChange={(e) => setCpfCnpj(maskCpfCnpj(e.target.value))}
              placeholder="000.000.000-00 ou 00.000.000/0001-00"
              required
              className="w-full bg-gray-950 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white font-mono focus:outline-none focus:border-[#0E2E9B]"
            />
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={submitting || !gatewayConfigured}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0E2E9B] hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold"
          >
            {submitting ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
            Gerar Assinatura no Asaas
          </button>
        </div>
      </form>

      {/* Histórico de Faturas */}
      <div className="bg-gray-900/60 border border-gray-800 rounded-xl p-4 space-y-3">
        <h3 className="text-sm font-semibold text-white">Histórico de Faturas ({invoices.length})</h3>
        {invoices.length === 0 ? (
          <p className="text-xs text-gray-500">Nenhuma fatura registrada até o momento.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="text-gray-500 uppercase text-[11px] border-b border-gray-800">
                <tr>
                  <th className="py-2 pr-3">Vencimento</th>
                  <th className="py-2 pr-3">Método</th>
                  <th className="py-2 pr-3">Valor</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 text-right">Link</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-800/70">
                {invoices.map((inv) => (
                  <tr key={inv.id}>
                    <td className="py-2 pr-3 text-gray-300 tabular-nums">{formatDateBR(inv.due_date)}</td>
                    <td className="py-2 pr-3 text-gray-400">{inv.billing_type}</td>
                    <td className="py-2 pr-3 text-white font-medium tabular-nums">{fmtBRL(inv.value_brl)}</td>
                    <td className="py-2 pr-3">
                      <span className={`px-2 py-0.5 rounded-full text-[11px] border ${
                        inv.status === 'paid'
                          ? 'bg-[#00965E]/20 text-emerald-300 border-[#00965E]/40'
                          : inv.status === 'overdue'
                            ? 'bg-red-500/15 text-red-300 border-red-500/40'
                            : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                      }`}>
                        {inv.status}
                      </span>
                    </td>
                    <td className="py-2 text-right">
                      {inv.invoice_url ? (
                        <a
                          href={inv.invoice_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-blue-400 hover:underline inline-flex items-center gap-1"
                        >
                          Abrir <ExternalLink size={11} />
                        </a>
                      ) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
