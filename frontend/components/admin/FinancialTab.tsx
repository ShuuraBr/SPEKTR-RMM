'use client';
import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle, Building2, CheckCircle2, DollarSign, Plus, RefreshCw, TrendingUp,
  QrCode, Barcode, Link2, FileText, Copy, Check, ExternalLink, Loader2, XCircle,
  History, Download, Search,
} from 'lucide-react';
import { apiFetch, authFetch } from '@/lib/auth';
import { Badge, fmt, fmtDate, KpiCard, PAY_COLOR, PAY_LABEL } from './admin-shared';
import {
  maskCpfCnpj, maskCurrencyBRL, unmaskCurrencyToNumber, formatBRLNumber,
  maskPercentBR, parsePercentBR, maskServiceCode, formatIntBR,
} from '@/lib/utils';

interface FinancialTabProps {
  dash: any;
  clients: any[];
  onSelectClient: (clientId: string) => void;
  onRefreshAll: () => void;
}

type SubTab = 'overview' | 'history' | 'charge' | 'links' | 'nfse';

interface ArtifactResult {
  title: string;
  asaas_payment_id?: string;
  invoice_url?: string | null;
  bank_slip_url?: string | null;
  pix?: { encodedImage: string; payload: string; expirationDate: string } | null;
  boleto?: { identificationField: string; nossoNumero?: string; barCode?: string } | null;
}

export function FinancialTab({ dash, clients, onSelectClient, onRefreshAll }: FinancialTabProps) {
  const [subTab, setSubTab] = useState<SubTab>('overview');
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'overdue' | 'paid'>('all');
  const [data, setData] = useState<{ payments: any[]; summary: any; monthly: any[] }>({
    payments: [],
    summary: { paid: 0, pending: 0, overdue: 0, paid_count: 0, pending_count: 0, overdue_count: 0 },
    monthly: [],
  });
  const [asaas, setAsaas] = useState<{
    gateway_configured: boolean;
    env: string;
    subscriptions: any[];
    invoices: any[];
    payment_links: any[];
    nfse: any[];
  }>({
    gateway_configured: false,
    env: 'sandbox',
    subscriptions: [],
    invoices: [],
    payment_links: [],
    nfse: [],
  });
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [artifact, setArtifact] = useState<ArtifactResult | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Form: Cobrança / Assinatura Asaas
  const [chargeMode, setChargeMode] = useState<'detached' | 'subscription'>('detached');
  const [chClientId, setChClientId] = useState('');
  const [chBillingType, setChBillingType] = useState<'PIX' | 'BOLETO' | 'CREDIT_CARD' | 'UNDEFINED'>('PIX');
  const [chValue, setChValue] = useState('599,00');
  const [chDueDate, setChDueDate] = useState(() => new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10));
  const [chDesc, setChDesc] = useState('Mensalidade Spektr RMM Enterprise');
  const [chPlan, setChPlan] = useState<'Básico' | 'Intermediário' | 'Premium' | 'Enterprise'>('Premium');
  const [chCycle, setChCycle] = useState<'MONTHLY' | 'QUARTERLY' | 'SEMIANNUALLY' | 'YEARLY'>('MONTHLY');
  const [chCpfCnpj, setChCpfCnpj] = useState('');
  const [chSubmitting, setChSubmitting] = useState(false);

  // Form: Link de Pagamento
  const [lkClientId, setLkClientId] = useState('');
  const [lkName, setLkName] = useState('');
  const [lkDesc, setLkDesc] = useState('');
  const [lkValue, setLkValue] = useState('599,00');
  const [lkBillingType, setLkBillingType] = useState<'UNDEFINED' | 'PIX' | 'BOLETO' | 'CREDIT_CARD'>('UNDEFINED');
  const [lkChargeType, setLkChargeType] = useState<'DETACHED' | 'RECURRENT'>('DETACHED');
  const [lkSubmitting, setLkSubmitting] = useState(false);

  // Form: NFS-e
  const [nfClientId, setNfClientId] = useState('');
  const [nfPaymentId, setNfPaymentId] = useState('');
  const [nfValue, setNfValue] = useState('599,00');
  const [nfDate, setNfDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [nfServiceName, setNfServiceName] = useState('1.05 - Licenciamento ou cessão de direito de uso de programas de computação');
  const [nfServiceCode, setNfServiceCode] = useState('1.05');
  const [nfDesc, setNfDesc] = useState('Licenciamento de software Spektr RMM — Monitoramento e gestão remota de ativos de TI.');
  const [nfIssPct, setNfIssPct] = useState('2,00');
  const [nfRetainIss, setNfRetainIss] = useState(false);
  const [nfEmitNow, setNfEmitNow] = useState(true);
  const [nfCpfCnpj, setNfCpfCnpj] = useState('');
  const [nfSubmitting, setNfSubmitting] = useState(false);
  const [nfBusyId, setNfBusyId] = useState<string | null>(null);
  const [busyActionId, setBusyActionId] = useState<string | null>(null);

  // Filtros da aba Histórico & Extrato Unificado
  const [histClient, setHistClient] = useState('');
  const [histSource, setHistSource] = useState<'all' | 'asaas' | 'interno'>('all');
  const [histStatus, setHistStatus] = useState('');
  const [histSearch, setHistSearch] = useState('');
  const [histFrom, setHistFrom] = useState('');
  const [histTo, setHistTo] = useState('');

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const qs = statusFilter !== 'all' ? `?status=${statusFilter}` : '';
      const [payRes, asaasRes] = await Promise.all([
        apiFetch<any>(`/api/admin/payments${qs}`).catch(() => null),
        apiFetch<any>('/api/admin/billing/overview').catch(() => null),
      ]);
      if (payRes) {
        setData({
          payments: Array.isArray(payRes?.payments) ? payRes.payments : [],
          summary: payRes?.summary ?? { paid: 0, pending: 0, overdue: 0, paid_count: 0, pending_count: 0, overdue_count: 0 },
          monthly: Array.isArray(payRes?.monthly) ? payRes.monthly : [],
        });
      }
      if (asaasRes) {
        setAsaas({
          gateway_configured: Boolean(asaasRes.gateway_configured),
          env: asaasRes.env || 'sandbox',
          subscriptions: Array.isArray(asaasRes.subscriptions) ? asaasRes.subscriptions : [],
          invoices: Array.isArray(asaasRes.invoices) ? asaasRes.invoices : [],
          payment_links: Array.isArray(asaasRes.payment_links) ? asaasRes.payment_links : [],
          nfse: Array.isArray(asaasRes.nfse) ? asaasRes.nfse : [],
        });
      }
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => { loadAll(); }, [loadAll]);

  const copyText = (key: string, val: string) => {
    navigator.clipboard?.writeText(val);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  const onPickChargeClient = (cid: string) => {
    setChClientId(cid);
    const c = clients.find((x) => x.id === cid);
    if (c) {
      if (c.cnpj) setChCpfCnpj(maskCpfCnpj(c.cnpj));
      if (Number(c.monthly_value) > 0) setChValue(formatBRLNumber(c.monthly_value));
    }
  };

  const onPickNfseClient = (cid: string) => {
    setNfClientId(cid);
    const c = clients.find((x) => x.id === cid);
    if (c) {
      if (c.cnpj) setNfCpfCnpj(maskCpfCnpj(c.cnpj));
      if (Number(c.monthly_value) > 0) setNfValue(formatBRLNumber(c.monthly_value));
    }
  };

  const prefillNfseFromInvoice = (inv: any) => {
    setNfClientId(inv.client_id);
    setNfPaymentId(inv.asaas_payment_id || '');
    setNfValue(formatBRLNumber(inv.value_brl || 0));
    const c = clients.find((x) => x.id === inv.client_id);
    if (c?.cnpj) setNfCpfCnpj(maskCpfCnpj(c.cnpj));
    setSubTab('nfse');
  };

  const generateMonthly = async () => {
    setGenerating(true);
    setNotice(null);
    try {
      const res = await apiFetch<any>('/api/admin/payments/generate-monthly', { method: 'POST', body: '{}' });
      setNotice({ ok: true, text: `Ciclo ${res.reference}: ${res.created} cobrança(s) interna(s) gerada(s) (${res.skipped} já existente(s)).` });
      await loadAll();
      onRefreshAll();
    } catch (e: any) {
      setNotice({ ok: false, text: e?.message || 'Erro ao gerar cobranças do mês.' });
    } finally {
      setGenerating(false);
    }
  };

  const markPaid = async (clientId: string, paymentId: string) => {
    try {
      await apiFetch(`/api/admin/clients/${clientId}/payments/${paymentId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'paid', paid_date: new Date().toISOString().slice(0, 10) }),
      });
      await loadAll();
      onRefreshAll();
    } catch (e: any) {
      setNotice({ ok: false, text: e?.message || 'Erro ao marcar pagamento.' });
    }
  };

  const deleteInternalPayment = async (clientId: string, paymentId: string) => {
    if (!window.confirm('Remover/cancelar esta competência interna?')) return;
    setBusyActionId(paymentId);
    try {
      await apiFetch(`/api/admin/clients/${clientId}/payments/${paymentId}`, { method: 'DELETE' });
      setNotice({ ok: true, text: 'Cobrança interna removida.' });
      await loadAll();
      onRefreshAll();
    } catch (e: any) {
      setNotice({ ok: false, text: e?.message || 'Erro ao remover cobrança interna.' });
    } finally {
      setBusyActionId(null);
    }
  };

  const submitChargeOrSubscription = async (e: React.FormEvent) => {
    e.preventDefault();
    setChSubmitting(true);
    setNotice(null);
    setArtifact(null);
    try {
      const numericValue = unmaskCurrencyToNumber(chValue);
      if (numericValue < 5) {
        setNotice({ ok: false, text: 'Informe um valor mínimo de R$ 5,00.' });
        return;
      }
      const endpoint = chargeMode === 'detached' ? '/api/admin/billing/charges' : '/api/billing/asaas/subscribe';
      const body = chargeMode === 'detached'
        ? {
            client_id: chClientId,
            billing_type: chBillingType,
            value_brl: numericValue,
            due_date: chDueDate,
            description: chDesc.trim(),
            ...(chCpfCnpj.trim() ? { cpf_cnpj: chCpfCnpj.trim() } : {}),
          }
        : {
            client_id: chClientId,
            plan_slug: chPlan,
            billing_type: chBillingType === 'UNDEFINED' ? 'PIX' : chBillingType,
            cycle: chCycle,
            value_brl: numericValue,
            cpf_cnpj: chCpfCnpj.trim(),
            next_due_date: chDueDate,
          };

      const r = await authFetch(endpoint, { method: 'POST', body: JSON.stringify(body) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        setNotice({ ok: false, text: d.error || 'Falha ao gerar cobrança no Asaas.' });
        return;
      }
      setArtifact({
        title: chargeMode === 'detached' ? `Cobrança ${chBillingType} Gerada` : `Assinatura ${chPlan} (${chCycle}) Criada`,
        asaas_payment_id: d.asaas_payment_id,
        invoice_url: d.invoice_url || d.payment_url || null,
        bank_slip_url: d.bank_slip_url || null,
        pix: d.pix || null,
        boleto: d.boleto || null,
      });
      setNotice({ ok: true, text: 'Cobrança gerada com sucesso no Asaas! Use o QR Code, linha digitável ou link abaixo.' });
      await loadAll();
    } finally {
      setChSubmitting(false);
    }
  };

  const fetchExistingArtifact = async (inv: any) => {
    setNotice(null);
    const r = await authFetch(`/api/admin/billing/charges/${inv.asaas_payment_id}/artifact`);
    const d = await r.json().catch(() => ({}));
    if (!r.ok) {
      setNotice({ ok: false, text: d.error || 'Não foi possível buscar PIX/Boleto desta cobrança.' });
      return;
    }
    setArtifact({
      title: `Cobrança ${inv.client_name || inv.asaas_payment_id} (${inv.billing_type})`,
      asaas_payment_id: inv.asaas_payment_id,
      invoice_url: inv.invoice_url,
      pix: d.pix || null,
      boleto: d.boleto || null,
    });
  };

  const cancelOrRefundCharge = async (inv: any, mode: 'cancel' | 'refund') => {
    const msg = mode === 'cancel'
      ? `Cancelar a cobrança ${inv.asaas_payment_id} (R$ ${fmt(inv.value_brl)}) no Asaas?`
      : `Estornar a cobrança paga ${inv.asaas_payment_id} (R$ ${fmt(inv.value_brl)}) no Asaas?`;
    if (!window.confirm(msg)) return;
    setBusyActionId(inv.id);
    setNotice(null);
    try {
      const r = mode === 'cancel'
        ? await authFetch(`/api/admin/billing/charges/${inv.id}`, { method: 'DELETE' })
        : await authFetch(`/api/admin/billing/charges/${inv.id}/refund`, { method: 'POST', body: '{}' });
      const d = await r.json().catch(() => ({}));
      if (r.ok) {
        setNotice({ ok: true, text: mode === 'cancel' ? 'Cobrança cancelada no Asaas.' : 'Cobrança estornada no Asaas.' });
        await loadAll();
      } else {
        setNotice({ ok: false, text: d.error || 'Falha ao processar solicitação no Asaas.' });
      }
    } finally {
      setBusyActionId(null);
    }
  };

  const cancelSubscriptionById = async (sub: any) => {
    if (!window.confirm(`Cancelar a assinatura recorrente de ${sub.client_name || sub.client_id} no Asaas?`)) return;
    setBusyActionId(sub.id);
    setNotice(null);
    try {
      const r = await authFetch(`/api/admin/billing/subscriptions/${sub.id}`, { method: 'DELETE' });
      const d = await r.json().catch(() => ({}));
      if (r.ok) {
        setNotice({ ok: true, text: 'Assinatura cancelada no Asaas.' });
        await loadAll();
      } else {
        setNotice({ ok: false, text: d.error || 'Falha ao cancelar assinatura.' });
      }
    } finally {
      setBusyActionId(null);
    }
  };

  const deletePaymentLinkById = async (link: any) => {
    if (!window.confirm(`Desativar o link de pagamento "${link.name}" no Asaas?`)) return;
    setBusyActionId(link.id);
    setNotice(null);
    try {
      const r = await authFetch(`/api/admin/billing/payment-links/${link.id}`, { method: 'DELETE' });
      const d = await r.json().catch(() => ({}));
      if (r.ok) {
        setNotice({ ok: true, text: 'Link de pagamento desativado no Asaas.' });
        await loadAll();
      } else {
        setNotice({ ok: false, text: d.error || 'Falha ao desativar link.' });
      }
    } finally {
      setBusyActionId(null);
    }
  };

  const submitPaymentLink = async (e: React.FormEvent) => {
    e.preventDefault();
    setLkSubmitting(true);
    setNotice(null);
    try {
      const numericValue = unmaskCurrencyToNumber(lkValue);
      if (numericValue < 5) {
        setNotice({ ok: false, text: 'Informe um valor mínimo de R$ 5,00.' });
        return;
      }
      const r = await authFetch('/api/admin/billing/payment-links', {
        method: 'POST',
        body: JSON.stringify({
          client_id: lkClientId || null,
          name: lkName.trim(),
          description: lkDesc.trim() || undefined,
          billing_type: lkBillingType,
          charge_type: lkChargeType,
          value_brl: numericValue,
        }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        setNotice({ ok: false, text: d.error || 'Erro ao criar Link de Pagamento.' });
        return;
      }
      setLkName('');
      setLkDesc('');
      setNotice({ ok: true, text: `Link de pagamento criado: ${d.url}` });
      await loadAll();
    } finally {
      setLkSubmitting(false);
    }
  };

  const submitNfse = async (e: React.FormEvent) => {
    e.preventDefault();
    setNfSubmitting(true);
    setNotice(null);
    try {
      const numericValue = unmaskCurrencyToNumber(nfValue);
      if (numericValue < 1) {
        setNotice({ ok: false, text: 'Informe um valor válido para a NFS-e.' });
        return;
      }
      const r = await authFetch('/api/admin/billing/nfse', {
        method: 'POST',
        body: JSON.stringify({
          client_id: nfClientId,
          asaas_payment_id: nfPaymentId.trim() || null,
          service_description: nfDesc.trim(),
          municipal_service_name: nfServiceName.trim(),
          municipal_service_code: nfServiceCode.trim() || undefined,
          value_brl: numericValue,
          effective_date: nfDate,
          iss_pct: parsePercentBR(nfIssPct),
          retain_iss: nfRetainIss,
          emit_now: nfEmitNow,
          ...(nfCpfCnpj.trim() ? { cpf_cnpj: nfCpfCnpj.trim() } : {}),
        }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        setNotice({ ok: false, text: d.error || 'Erro ao emitir NFS-e no Asaas.' });
        return;
      }
      setNotice({ ok: true, text: `NFS-e ${d.asaas_invoice_id} criada com status ${d.status}.` });
      setNfPaymentId('');
      await loadAll();
    } finally {
      setNfSubmitting(false);
    }
  };

  const syncOrCancelNfse = async (id: string, action: 'sync' | 'cancel') => {
    if (action === 'cancel' && !window.confirm('Cancelar esta NFS-e no Asaas?')) return;
    setNfBusyId(id);
    setNotice(null);
    try {
      const r = await authFetch(`/api/admin/billing/nfse/${id}/${action}`, { method: 'POST', body: '{}' });
      const d = await r.json().catch(() => ({}));
      if (r.ok) {
        setNotice({ ok: true, text: `NFS-e atualizada: status ${d.status}${d.nfse_number ? ` (Nº ${d.nfse_number})` : ''}.` });
        await loadAll();
      } else {
        setNotice({ ok: false, text: d.error || 'Falha ao operar NFS-e.' });
      }
    } finally {
      setNfBusyId(null);
    }
  };

  const mrr = Number(dash?.revenue?.mrr ?? 0);
  const arr = mrr * 12;

  // Extrato Unificado (Asaas + Controle Interno)
  const unifiedHistory = [
    ...asaas.invoices.map((i: any) => ({
      uid: `asaas-${i.id}`,
      source: 'asaas' as const,
      client_id: i.client_id,
      client_name: i.client_name || i.client_id,
      ref: i.asaas_payment_id,
      due_date: String(i.due_date ?? '').slice(0, 10),
      paid_date: i.paid_at ? String(i.paid_at).slice(0, 10) : '',
      method: i.billing_type || 'PIX',
      amount: Number(i.value_brl ?? 0),
      status: String(i.status ?? 'pending').toLowerCase(),
      url: i.invoice_url || null,
    })),
    ...data.payments.map((p: any) => ({
      uid: `int-${p.id}`,
      source: 'interno' as const,
      client_id: p.client_id,
      client_name: p.client_name || p.client_id,
      ref: p.reference || p.id.slice(0, 8),
      due_date: String(p.due_date ?? '').slice(0, 10),
      paid_date: p.paid_date ? String(p.paid_date).slice(0, 10) : '',
      method: (p.payment_method || 'boleto').toUpperCase(),
      amount: Number(p.amount ?? 0),
      status: String(p.status ?? 'pending').toLowerCase(),
      url: null,
    })),
  ].sort((a, b) => (b.due_date || '').localeCompare(a.due_date || ''));

  const filteredHistory = unifiedHistory.filter((row) => {
    if (histClient && row.client_id !== histClient) return false;
    if (histSource !== 'all' && row.source !== histSource) return false;
    if (histStatus && row.status !== histStatus) return false;
    if (histFrom && row.due_date && row.due_date < histFrom) return false;
    if (histTo && row.due_date && row.due_date > histTo) return false;
    if (histSearch.trim()) {
      const q = histSearch.trim().toLowerCase();
      if (!`${row.client_name} ${row.ref} ${row.method} ${PAY_LABEL[row.status] ?? row.status}`.toLowerCase().includes(q)) {
        return false;
      }
    }
    return true;
  });

  const histTotals = filteredHistory.reduce(
    (acc, r) => {
      if (r.status === 'paid' || r.status === 'received' || r.status === 'confirmed') acc.paid += r.amount;
      else if (r.status === 'overdue') acc.overdue += r.amount;
      else if (r.status === 'pending') acc.pending += r.amount;
      else acc.cancelled += r.amount;
      return acc;
    },
    { paid: 0, pending: 0, overdue: 0, cancelled: 0 }
  );

  const exportHistoryCsv = () => {
    const header = ['Origem', 'Cliente', 'Referencia_ID', 'Vencimento', 'Pago_Em', 'Forma', 'Valor_BRL', 'Status'];
    const rows = filteredHistory.map((r) => [
      r.source === 'asaas' ? 'Asaas' : 'Interno',
      `"${String(r.client_name).replace(/"/g, '""')}"`,
      `"${r.ref}"`,
      fmtDate(r.due_date),
      fmtDate(r.paid_date),
      r.method,
      fmt(r.amount),
      PAY_LABEL[r.status] ?? r.status,
    ].join(';'));
    const blob = new Blob(['\uFEFF' + [header.join(';'), ...rows].join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `spektr-extrato-cobrancas-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportHistoryPdf = async () => {
    const [{ default: jsPDF }, { default: autoTable }] = await Promise.all([
      import('jspdf'),
      import('jspdf-autotable'),
    ]);
    const doc = new jsPDF({ orientation: 'landscape' });
    doc.setFillColor(0, 9, 40);
    doc.rect(0, 0, 297, 24, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(14);
    doc.text('Spektr RMM — Extrato Financeiro & Histórico de Cobranças', 14, 15);
    doc.setFontSize(9);
    doc.setTextColor(0, 150, 94);
    doc.text(`Emitido em ${new Date().toLocaleString('pt-BR')} · ${filteredHistory.length} registro(s)`, 200, 15);

    doc.setTextColor(30, 41, 59);
    doc.setFontSize(10);
    doc.text(
      `Recebido: R$ ${fmt(histTotals.paid)}   |   Em Aberto: R$ ${fmt(histTotals.pending)}   |   Vencido: R$ ${fmt(histTotals.overdue)}   |   Estornado/Cancelado: R$ ${fmt(histTotals.cancelled)}`,
      14,
      33
    );

    autoTable(doc, {
      startY: 39,
      head: [['Origem', 'Cliente', 'Ref. / ID', 'Vencimento', 'Pago em', 'Forma', 'Valor (R$)', 'Status']],
      body: filteredHistory.map((r) => [
        r.source === 'asaas' ? 'Asaas' : 'Interno',
        r.client_name,
        r.ref,
        fmtDate(r.due_date),
        fmtDate(r.paid_date),
        r.method,
        `R$ ${fmt(r.amount)}`,
        PAY_LABEL[r.status] ?? r.status,
      ]),
      headStyles: { fillColor: [14, 46, 155], textColor: [255, 255, 255] },
      styles: { fontSize: 8 },
    });
    doc.save(`spektr-extrato-financeiro-${new Date().toISOString().slice(0, 10)}.pdf`);
  };

  return (
    <div className="p-6 space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-xl font-bold text-white">Central Financeira &amp; Fiscal (Asaas)</h1>
            <span className={`text-[10px] font-mono uppercase px-2 py-0.5 rounded-full border ${
              asaas.gateway_configured
                ? 'bg-[#00965E]/20 text-emerald-300 border-[#00965E]/40'
                : 'bg-amber-500/15 text-amber-300 border-amber-500/40'
            }`}>
              Asaas {asaas.gateway_configured ? `${asaas.env} ativo` : 'aguardando ASAAS_API_KEY'}
            </span>
          </div>
          <p className="text-xs text-gray-500 mt-0.5">
            Emita PIX, Boleto, Link de Pagamento, Assinaturas Recorrentes e NFS-e para qualquer cliente em um só lugar.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={loadAll}
            className="px-3 py-2 rounded-lg bg-gray-900 border border-gray-800 hover:border-gray-700 text-xs text-gray-300 flex items-center gap-1.5"
          >
            <RefreshCw size={12} className={loading ? 'animate-spin' : ''} /> Atualizar
          </button>
          <button
            onClick={generateMonthly}
            disabled={generating}
            className="px-3.5 py-2 rounded-lg bg-[#00965E] hover:bg-emerald-600 text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
          >
            <Plus size={13} /> {generating ? 'Gerando…' : 'Gerar Ciclo Mensal'}
          </button>
        </div>
      </div>

      {/* Sub-navegação Financeira/Fiscal */}
      <div className="flex gap-1.5 border-b border-gray-800 overflow-x-auto pb-0.5">
        {([
          { id: 'overview', label: 'Visão Geral & Faturas', icon: DollarSign },
          { id: 'history',  label: `Histórico & Extrato (${unifiedHistory.length})`, icon: History },
          { id: 'charge',   label: 'Gerar PIX / Boleto / Assinatura', icon: QrCode },
          { id: 'links',    label: `Links de Pagamento (${asaas.payment_links.length})`, icon: Link2 },
          { id: 'nfse',     label: `Notas Fiscais NFS-e (${asaas.nfse.length})`, icon: FileText },
        ] as const).map((t) => (
          <button
            key={t.id}
            onClick={() => setSubTab(t.id)}
            className={`px-4 py-2.5 text-xs sm:text-sm whitespace-nowrap inline-flex items-center gap-2 border-b-2 -mb-px transition-colors ${
              subTab === t.id
                ? 'border-amber-400 text-amber-300 font-semibold'
                : 'border-transparent text-gray-400 hover:text-white'
            }`}
          >
            <t.icon size={14} /> {t.label}
          </button>
        ))}
      </div>

      {notice && (
        <div className={`px-4 py-2.5 rounded-xl text-xs border flex items-center justify-between gap-2 ${
          notice.ok ? 'bg-[#00965E]/15 border-[#00965E]/40 text-emerald-300' : 'bg-red-500/10 border-red-500/30 text-red-300'
        }`}>
          <span>{notice.text}</span>
          <button onClick={() => setNotice(null)} className="opacity-70 hover:opacity-100">Fechar</button>
        </div>
      )}

      {/* Drawer/Card de Artefato Gerado (QR Code PIX + Linha Digitável Boleto + Link) */}
      {artifact && (
        <div className="p-5 rounded-xl bg-[#000928] border border-[#0E2E9B]/60 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <CheckCircle2 size={16} className="text-[#00965E]" /> {artifact.title}
            </h3>
            <button onClick={() => setArtifact(null)} className="text-xs text-gray-400 hover:text-white">Fechar</button>
          </div>
          <div className="flex flex-col md:flex-row gap-5 items-start">
            {artifact.pix?.encodedImage && (
              <div className="bg-white p-2 rounded-xl shrink-0">
                <img src={`data:image/png;base64,${artifact.pix.encodedImage}`} alt="QR Code PIX" className="w-40 h-40" />
              </div>
            )}
            <div className="flex-1 space-y-3 min-w-0 w-full">
              {artifact.pix?.payload && (
                <div className="space-y-1">
                  <p className="text-[11px] text-gray-400">PIX Copia-e-Cola (válido até {artifact.pix.expirationDate}):</p>
                  <div className="flex items-center gap-2 bg-gray-950 border border-gray-800 rounded-lg px-3 py-2">
                    <code className="text-[11px] text-emerald-300 truncate flex-1">{artifact.pix.payload}</code>
                    <button
                      onClick={() => copyText('pix', artifact.pix!.payload)}
                      className="px-2.5 py-1 rounded bg-[#00965E] text-white text-xs font-semibold inline-flex items-center gap-1 shrink-0"
                    >
                      {copiedKey === 'pix' ? <Check size={12} /> : <Copy size={12} />}
                      {copiedKey === 'pix' ? 'Copiado' : 'Copiar PIX'}
                    </button>
                  </div>
                </div>
              )}
              {artifact.boleto?.identificationField && (
                <div className="space-y-1">
                  <p className="text-[11px] text-gray-400 flex items-center gap-1.5">
                    <Barcode size={13} /> Linha Digitável do Boleto:
                  </p>
                  <div className="flex items-center gap-2 bg-gray-950 border border-gray-800 rounded-lg px-3 py-2">
                    <code className="text-[11px] text-amber-300 truncate flex-1">{artifact.boleto.identificationField}</code>
                    <button
                      onClick={() => copyText('boleto', artifact.boleto!.identificationField)}
                      className="px-2.5 py-1 rounded bg-[#0E2E9B] text-white text-xs font-semibold inline-flex items-center gap-1 shrink-0"
                    >
                      {copiedKey === 'boleto' ? <Check size={12} /> : <Copy size={12} />}
                      {copiedKey === 'boleto' ? 'Copiado' : 'Copiar Linha'}
                    </button>
                  </div>
                </div>
              )}
              <div className="flex flex-wrap gap-2 pt-1">
                {artifact.invoice_url && (
                  <a
                    href={artifact.invoice_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3 py-1.5 rounded-lg bg-[#0E2E9B] hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <ExternalLink size={12} /> Abrir Fatura / Checkout
                  </a>
                )}
                {artifact.bank_slip_url && (
                  <a
                    href={artifact.bank_slip_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-black text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <Barcode size={12} /> Baixar PDF do Boleto
                  </a>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ═══ SUB-TAB 1: VISÃO GERAL & COBRANÇAS ═══ */}
      {subTab === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <KpiCard icon={DollarSign} label="MRR Ativo" value={`R$ ${fmt(mrr)}`} sub={`${formatIntBR(dash?.clients?.active ?? 0)} clientes ativos`} color="emerald" />
            <KpiCard icon={TrendingUp} label="ARR Projetado" value={`R$ ${fmt(arr)}`} sub="Receita recorrente anual" color="sky" />
            <KpiCard icon={CheckCircle2} label="Faturas Pagas" value={`R$ ${fmt(data.summary.paid)}`} sub={`${formatIntBR(data.summary.paid_count)} liquidadas`} color="amber" />
            <KpiCard icon={AlertTriangle} label="Inadimplente / Vencido" value={`R$ ${fmt(data.summary.overdue)}`} sub={`${formatIntBR(data.summary.overdue_count)} faturas vencidas`} color="red" />
          </div>

          {/* Faturas Asaas (PIX / Boleto / Cartão) */}
          <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-gray-800 flex items-center justify-between flex-wrap gap-2">
              <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                <QrCode size={14} className="text-[#00965E]" /> Cobranças Asaas ({asaas.invoices.length})
              </h2>
              <button
                onClick={() => setSubTab('charge')}
                className="text-xs px-3 py-1.5 rounded-lg bg-[#0E2E9B] hover:bg-blue-700 text-white font-semibold"
              >
                + Nova Cobrança PIX / Boleto
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-gray-800 text-gray-500">
                    {['Cliente', 'ID Asaas', 'Forma', 'Vencimento', 'Valor', 'Status', 'Ações'].map((h) => (
                      <th key={h} className="text-left px-4 py-3 font-medium">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {asaas.invoices.map((inv: any) => (
                    <tr key={inv.id} className="border-b border-gray-800/50 hover:bg-gray-800/30">
                      <td className="px-4 py-3 text-gray-200 font-medium">{inv.client_name || inv.client_id}</td>
                      <td className="px-4 py-3 font-mono text-gray-400">{inv.asaas_payment_id}</td>
                      <td className="px-4 py-3 text-gray-300">{inv.billing_type}</td>
                      <td className="px-4 py-3 text-gray-400">{fmtDate(inv.due_date)}</td>
                      <td className="px-4 py-3 text-amber-400 font-semibold">R$ {fmt(inv.value_brl)}</td>
                      <td className="px-4 py-3">
                        <span className={`px-2 py-0.5 rounded-full text-[11px] ${PAY_COLOR[inv.status] ?? 'bg-gray-800 text-gray-300'}`}>
                          {PAY_LABEL[inv.status] ?? inv.status}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <button
                            onClick={() => fetchExistingArtifact(inv)}
                            className="px-2 py-1 rounded bg-[#0E2E9B]/30 hover:bg-[#0E2E9B]/60 text-blue-200 text-[11px]"
                          >
                            PIX / Boleto
                          </button>
                          {inv.invoice_url && (
                            <a
                              href={inv.invoice_url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="px-2 py-1 rounded bg-gray-800 hover:bg-gray-700 text-gray-200 text-[11px]"
                            >
                              Fatura
                            </a>
                          )}
                          <button
                            onClick={() => prefillNfseFromInvoice(inv)}
                            className="px-2 py-1 rounded bg-[#00965E]/20 hover:bg-[#00965E]/35 text-emerald-300 text-[11px]"
                          >
                            Emitir NFS-e
                          </button>
                          {(inv.status === 'pending' || inv.status === 'overdue') && (
                            <button
                              disabled={busyActionId === inv.id}
                              onClick={() => cancelOrRefundCharge(inv, 'cancel')}
                              className="px-2 py-1 rounded bg-red-500/15 hover:bg-red-500/30 border border-red-500/30 text-red-300 text-[11px] inline-flex items-center gap-1 disabled:opacity-50"
                            >
                              <XCircle size={11} /> Cancelar
                            </button>
                          )}
                          {inv.status === 'paid' && (
                            <button
                              disabled={busyActionId === inv.id}
                              onClick={() => cancelOrRefundCharge(inv, 'refund')}
                              className="px-2 py-1 rounded bg-amber-500/15 hover:bg-amber-500/30 border border-amber-500/30 text-amber-300 text-[11px] disabled:opacity-50"
                            >
                              Estornar
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                  {!loading && asaas.invoices.length === 0 && (
                    <tr>
                      <td colSpan={7} className="px-4 py-6 text-center text-gray-500">
                        Nenhuma cobrança Asaas emitida ainda. Clique em &ldquo;+ Nova Cobrança PIX / Boleto&rdquo; acima.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Cobranças internas mensais (compatibilidade) */}
          <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-gray-800 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-gray-300">Controle Interno de Competências ({data.payments.length})</h2>
              <div className="flex items-center gap-1.5">
                {(['all', 'overdue', 'pending', 'paid'] as const).map((k) => (
                  <button
                    key={k}
                    onClick={() => setStatusFilter(k)}
                    className={`px-2.5 py-1 rounded-lg text-xs border ${
                      statusFilter === k ? 'bg-amber-500/20 border-amber-500/50 text-amber-300 font-semibold' : 'bg-gray-950 border-gray-800 text-gray-400'
                    }`}
                  >
                    {k === 'all' ? 'Todas' : k === 'overdue' ? 'Vencidas' : k === 'pending' ? 'Pendentes' : 'Pagas'}
                  </button>
                ))}
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className="border-b border-gray-800">
                    {['Cliente', 'Ref.', 'Vencimento', 'Valor', 'Forma', 'Status', 'Ação'].map((h) => (
                      <th key={h} className="text-left text-xs text-gray-500 px-4 py-3 font-medium">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.payments.map((p: any) => (
                    <tr key={p.id} className="border-b border-gray-800/50 hover:bg-gray-800/40">
                      <td className="px-4 py-3">
                        <button onClick={() => onSelectClient(p.client_id)} className="text-sm text-gray-200 hover:text-amber-400 text-left font-medium">
                          {p.client_name}
                        </button>
                      </td>
                      <td className="px-4 py-3 text-xs font-mono text-gray-300">{p.reference || '—'}</td>
                      <td className="px-4 py-3 text-xs text-gray-400">{fmtDate(p.due_date)}</td>
                      <td className="px-4 py-3 text-sm font-semibold text-amber-400">R$ {fmt(p.amount)}</td>
                      <td className="px-4 py-3 text-xs text-gray-400 capitalize">{p.payment_method || '—'}</td>
                      <td className="px-4 py-3">
                        <span className={`text-xs px-2 py-0.5 rounded-full ${PAY_COLOR[p.status] ?? 'bg-gray-700 text-gray-300'}`}>
                          {PAY_LABEL[p.status] ?? p.status}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        {p.status !== 'paid' && p.status !== 'cancelled' ? (
                          <div className="flex items-center gap-1.5">
                            <button
                              onClick={() => markPaid(p.client_id, p.id)}
                              className="text-xs px-2.5 py-1 rounded bg-[#00965E]/20 text-emerald-300 hover:bg-[#00965E]/35 font-medium"
                            >
                              Marcar Pago
                            </button>
                            <button
                              disabled={busyActionId === p.id}
                              onClick={() => deleteInternalPayment(p.client_id, p.id)}
                              className="text-xs px-2 py-1 rounded bg-red-500/15 text-red-300 hover:bg-red-500/30 disabled:opacity-50"
                            >
                              Cancelar
                            </button>
                          </div>
                        ) : (
                          <span className="text-xs text-gray-500">{p.paid_date ? `Pago ${fmtDate(p.paid_date)}` : '—'}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                  {!loading && data.payments.length === 0 && (
                    <tr><td colSpan={7} className="px-4 py-6 text-center text-gray-600 text-xs">Nenhuma cobrança neste filtro.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Receita por cliente */}
          <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-gray-800 flex items-center gap-2">
              <Building2 size={14} className="text-amber-400" />
              <h2 className="text-sm font-semibold text-gray-300">Clientes Ativos &amp; MRR</h2>
            </div>
            <table className="w-full">
              <thead>
                <tr className="border-b border-gray-800">
                  {['Cliente', 'Plano', 'Valor/mês', 'Vencimento', 'Contrato até'].map((h) => (
                    <th key={h} className="text-left text-xs text-gray-500 px-4 py-3 font-medium">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {clients.filter((c) => c.is_active).sort((a, b) => Number(b.monthly_value ?? 0) - Number(a.monthly_value ?? 0)).map((c: any) => (
                  <tr key={c.id} onClick={() => onSelectClient(c.id)} className="border-b border-gray-800/50 hover:bg-gray-800/50 cursor-pointer">
                    <td className="px-4 py-3">
                      <p className="text-sm text-gray-200">{c.name}</p>
                      <p className="text-xs text-gray-500">{c.contact_email}</p>
                    </td>
                    <td className="px-4 py-3"><Badge plan={c.plan} /></td>
                    <td className="px-4 py-3 text-sm font-semibold text-amber-400">R$ {fmt(c.monthly_value)}</td>
                    <td className="px-4 py-3 text-xs text-gray-400">Dia {c.payment_day || '—'} — {c.payment_method || '—'}</td>
                    <td className="px-4 py-3 text-xs text-gray-500">{fmtDate(c.contract_end)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ═══ SUB-TAB 1B: HISTÓRICO & EXTRATO UNIFICADO ═══ */}
      {subTab === 'history' && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-gray-900 border border-gray-800 rounded-xl p-4">
              <p className="text-[11px] text-gray-500 uppercase">Recebido no Filtro</p>
              <p className="text-xl font-bold text-[#5DCAA5] mt-1 tabular-nums">R$ {fmt(histTotals.paid)}</p>
            </div>
            <div className="bg-gray-900 border border-gray-800 rounded-xl p-4">
              <p className="text-[11px] text-gray-500 uppercase">Em Aberto</p>
              <p className="text-xl font-bold text-amber-400 mt-1 tabular-nums">R$ {fmt(histTotals.pending)}</p>
            </div>
            <div className="bg-gray-900 border border-gray-800 rounded-xl p-4">
              <p className="text-[11px] text-gray-500 uppercase">Vencido</p>
              <p className="text-xl font-bold text-red-400 mt-1 tabular-nums">R$ {fmt(histTotals.overdue)}</p>
            </div>
            <div className="bg-gray-900 border border-gray-800 rounded-xl p-4">
              <p className="text-[11px] text-gray-500 uppercase">Estornado / Cancelado</p>
              <p className="text-xl font-bold text-violet-300 mt-1 tabular-nums">R$ {fmt(histTotals.cancelled)}</p>
            </div>
          </div>

          <div className="bg-gray-900 border border-gray-800 rounded-xl p-4 space-y-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative flex-1 min-w-[200px]">
                <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
                <input
                  value={histSearch}
                  onChange={(e) => setHistSearch(e.target.value)}
                  placeholder="Buscar cliente, ID Asaas, competência ou forma..."
                  className="w-full bg-gray-950 border border-gray-800 rounded-lg pl-8 pr-3 py-1.5 text-xs text-white focus:outline-none focus:border-[#0E2E9B]"
                />
              </div>
              <select value={histClient} onChange={(e) => setHistClient(e.target.value)} className="bg-gray-950 border border-gray-800 rounded-lg px-2.5 py-1.5 text-xs text-gray-200">
                <option value="">Todos os clientes</option>
                {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              <select value={histSource} onChange={(e) => setHistSource(e.target.value as any)} className="bg-gray-950 border border-gray-800 rounded-lg px-2.5 py-1.5 text-xs text-gray-200">
                <option value="all">Todas origens</option>
                <option value="asaas">Asaas</option>
                <option value="interno">Controle Interno</option>
              </select>
              <select value={histStatus} onChange={(e) => setHistStatus(e.target.value)} className="bg-gray-950 border border-gray-800 rounded-lg px-2.5 py-1.5 text-xs text-gray-200">
                <option value="">Todos status</option>
                <option value="paid">Pago</option>
                <option value="pending">Pendente</option>
                <option value="overdue">Vencido</option>
                <option value="refunded">Estornado</option>
                <option value="cancelled">Cancelado</option>
              </select>
              <input type="date" value={histFrom} onChange={(e) => setHistFrom(e.target.value)} title="De" className="bg-gray-950 border border-gray-800 rounded-lg px-2.5 py-1.5 text-xs text-gray-200" />
              <input type="date" value={histTo} onChange={(e) => setHistTo(e.target.value)} title="Até" className="bg-gray-950 border border-gray-800 rounded-lg px-2.5 py-1.5 text-xs text-gray-200" />
            </div>

            <div className="flex items-center justify-between flex-wrap gap-2 pt-1 border-t border-gray-800">
              <span className="text-xs text-gray-400">
                Exibindo <strong className="text-white tabular-nums">{formatIntBR(filteredHistory.length)}</strong> movimentação(ões)
              </span>
              <div className="flex items-center gap-2">
                <button
                  onClick={exportHistoryCsv}
                  className="px-3 py-1.5 rounded-lg bg-gray-800 hover:bg-gray-700 text-xs text-gray-200 inline-flex items-center gap-1.5"
                >
                  <Download size={12} /> Exportar CSV
                </button>
                <button
                  onClick={exportHistoryPdf}
                  className="px-3 py-1.5 rounded-lg bg-[#0E2E9B] hover:bg-blue-700 text-xs text-white font-semibold inline-flex items-center gap-1.5"
                >
                  <FileText size={12} /> Exportar Relatório PDF
                </button>
              </div>
            </div>
          </div>

          <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-gray-800 text-gray-500 uppercase text-[11px]">
                    {['Origem', 'Cliente', 'Ref. / ID', 'Vencimento', 'Pago em', 'Forma', 'Valor', 'Status', 'Link'].map((h) => (
                      <th key={h} className="text-left px-4 py-3 font-medium">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-800/60">
                  {filteredHistory.map((r) => (
                    <tr key={r.uid} className="hover:bg-gray-800/35">
                      <td className="px-4 py-2.5">
                        <span className={`px-2 py-0.5 rounded text-[10px] font-semibold uppercase ${
                          r.source === 'asaas' ? 'bg-[#0E2E9B]/30 text-blue-200' : 'bg-gray-800 text-gray-400'
                        }`}>
                          {r.source === 'asaas' ? 'Asaas' : 'Interno'}
                        </span>
                      </td>
                      <td className="px-4 py-2.5">
                        <button onClick={() => onSelectClient(r.client_id)} className="text-gray-200 hover:text-amber-400 font-medium text-left">
                          {r.client_name}
                        </button>
                      </td>
                      <td className="px-4 py-2.5 font-mono text-gray-400">{r.ref}</td>
                      <td className="px-4 py-2.5 text-gray-300 tabular-nums">{fmtDate(r.due_date)}</td>
                      <td className="px-4 py-2.5 text-gray-400 tabular-nums">{fmtDate(r.paid_date)}</td>
                      <td className="px-4 py-2.5 text-gray-300">{r.method}</td>
                      <td className="px-4 py-2.5 text-amber-400 font-semibold tabular-nums">R$ {fmt(r.amount)}</td>
                      <td className="px-4 py-2.5">
                        <span className={`px-2 py-0.5 rounded-full text-[11px] ${PAY_COLOR[r.status] ?? 'bg-gray-800 text-gray-300'}`}>
                          {PAY_LABEL[r.status] ?? r.status}
                        </span>
                      </td>
                      <td className="px-4 py-2.5">
                        {r.url ? (
                          <a href={r.url} target="_blank" rel="noopener noreferrer" className="text-blue-400 hover:underline inline-flex items-center gap-1">
                            Fatura <ExternalLink size={10} />
                          </a>
                        ) : '—'}
                      </td>
                    </tr>
                  ))}
                  {filteredHistory.length === 0 && (
                    <tr><td colSpan={9} className="px-4 py-8 text-center text-gray-500">Nenhuma movimentação encontrada neste filtro.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ═══ SUB-TAB 2: GERAR PIX / BOLETO / ASSINATURA ═══ */}
      {subTab === 'charge' && (
        <div className="space-y-6">
          <form onSubmit={submitChargeOrSubscription} className="bg-gray-900 border border-gray-800 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between flex-wrap gap-3">
              <h2 className="text-sm font-bold text-white flex items-center gap-2">
                <QrCode size={16} className="text-[#00965E]" /> Emitir Cobrança Real no Asaas
              </h2>
              <div className="flex bg-gray-950 border border-gray-800 rounded-lg p-1 text-xs">
                <button
                  type="button"
                  onClick={() => setChargeMode('detached')}
                  className={`px-3 py-1.5 rounded-md font-medium ${chargeMode === 'detached' ? 'bg-[#0E2E9B] text-white' : 'text-gray-400'}`}
                >
                  Cobrança Avulsa (PIX / Boleto)
                </button>
                <button
                  type="button"
                  onClick={() => setChargeMode('subscription')}
                  className={`px-3 py-1.5 rounded-md font-medium ${chargeMode === 'subscription' ? 'bg-[#0E2E9B] text-white' : 'text-gray-400'}`}
                >
                  Assinatura Recorrente
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className="text-xs text-gray-400 block mb-1">Cliente</label>
                <select
                  value={chClientId}
                  onChange={(e) => onPickChargeClient(e.target.value)}
                  required
                  className="w-full bg-gray-950 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white"
                >
                  <option value="">Selecione o cliente...</option>
                  {clients.map((c) => (
                    <option key={c.id} value={c.id}>{c.name} ({c.cnpj || 'sem CNPJ'})</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs text-gray-400 block mb-1">Forma de Pagamento</label>
                <select
                  value={chBillingType}
                  onChange={(e) => setChBillingType(e.target.value as any)}
                  className="w-full bg-gray-950 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white"
                >
                  <option value="PIX">PIX (QR Code + Copia-e-Cola)</option>
                  <option value="BOLETO">Boleto Bancário (PDF + Linha Digitável)</option>
                  <option value="CREDIT_CARD">Cartão de Crédito</option>
                  {chargeMode === 'detached' && <option value="UNDEFINED">Cliente escolhe (PIX / Boleto / Cartão)</option>}
                </select>
              </div>
              <div>
                <label className="text-xs text-gray-400 block mb-1">CPF / CNPJ do Pagador</label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={18}
                  value={chCpfCnpj}
                  onChange={(e) => setChCpfCnpj(maskCpfCnpj(e.target.value))}
                  placeholder="000.000.000-00 ou 00.000.000/0001-00"
                  required={chargeMode === 'subscription'}
                  className="w-full bg-gray-950 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white font-mono focus:outline-none focus:border-[#0E2E9B]"
                />
              </div>
              <div>
                <label className="text-xs text-gray-400 block mb-1">Valor (R$)</label>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs text-gray-500 font-semibold">R$</span>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={chValue}
                    onChange={(e) => setChValue(maskCurrencyBRL(e.target.value))}
                    placeholder="0,00"
                    required
                    className="w-full bg-gray-950 border border-gray-700 rounded-lg pl-9 pr-3 py-2 text-sm text-white font-mono tabular-nums focus:outline-none focus:border-[#0E2E9B]"
                  />
                </div>
              </div>
              <div>
                <label className="text-xs text-gray-400 block mb-1">Data de Vencimento</label>
                <input
                  type="date"
                  value={chDueDate}
                  onChange={(e) => setChDueDate(e.target.value)}
                  required
                  className="w-full bg-gray-950 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white"
                />
              </div>

              {chargeMode === 'subscription' ? (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-xs text-gray-400 block mb-1">Plano</label>
                    <select value={chPlan} onChange={(e) => setChPlan(e.target.value as any)} className="w-full bg-gray-950 border border-gray-700 rounded-lg px-2 py-2 text-sm text-white">
                      <option value="Básico">Básico</option>
                      <option value="Intermediário">Intermediário</option>
                      <option value="Premium">Premium</option>
                      <option value="Enterprise">Enterprise</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-xs text-gray-400 block mb-1">Ciclo</label>
                    <select value={chCycle} onChange={(e) => setChCycle(e.target.value as any)} className="w-full bg-gray-950 border border-gray-700 rounded-lg px-2 py-2 text-sm text-white">
                      <option value="MONTHLY">Mensal</option>
                      <option value="QUARTERLY">Trimestral</option>
                      <option value="SEMIANNUALLY">Semestral</option>
                      <option value="YEARLY">Anual</option>
                    </select>
                  </div>
                </div>
              ) : (
                <div>
                  <label className="text-xs text-gray-400 block mb-1">Descrição na Fatura</label>
                  <input
                    value={chDesc}
                    onChange={(e) => setChDesc(e.target.value)}
                    required
                    className="w-full bg-gray-950 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white"
                  />
                </div>
              )}
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={chSubmitting || !asaas.gateway_configured}
                className="px-5 py-2.5 rounded-lg bg-[#0E2E9B] hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-2"
              >
                {chSubmitting ? <Loader2 size={14} className="animate-spin" /> : <QrCode size={14} />}
                {chargeMode === 'detached' ? 'Gerar Cobrança no Asaas' : 'Criar Assinatura Recorrente'}
              </button>
            </div>
          </form>

          {/* Assinaturas Recorrentes Ativas */}
          <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-gray-800">
              <h3 className="text-sm font-semibold text-gray-200">Assinaturas Recorrentes Asaas ({asaas.subscriptions.length})</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-gray-800 text-gray-500">
                    {['Cliente', 'Plano', 'Forma / Ciclo', 'Valor', 'Status', 'Próx. Vencimento', 'Link'].map((h) => (
                      <th key={h} className="text-left px-4 py-3 font-medium">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {asaas.subscriptions.map((s: any) => (
                    <tr key={s.id} className="border-b border-gray-800/50">
                      <td className="px-4 py-3 text-gray-200 font-medium">{s.client_name || s.client_id}</td>
                      <td className="px-4 py-3"><Badge plan={s.plan_slug} /></td>
                      <td className="px-4 py-3 text-gray-400">{s.billing_type} · {s.cycle}</td>
                      <td className="px-4 py-3 text-amber-400 font-semibold">R$ {fmt(s.value_brl)}</td>
                      <td className="px-4 py-3 text-emerald-300 uppercase">{s.status}</td>
                      <td className="px-4 py-3 text-gray-400">{fmtDate(s.next_due_date)}</td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          {s.last_payment_url && (
                            <a href={s.last_payment_url} target="_blank" rel="noopener noreferrer" className="text-blue-400 hover:underline inline-flex items-center gap-1">
                              Abrir <ExternalLink size={11} />
                            </a>
                          )}
                          {s.status !== 'cancelled' && (
                            <button
                              disabled={busyActionId === s.id}
                              onClick={() => cancelSubscriptionById(s)}
                              className="px-2 py-1 rounded bg-red-500/15 hover:bg-red-500/30 border border-red-500/30 text-red-300 text-[11px] inline-flex items-center gap-1 disabled:opacity-50"
                            >
                              <XCircle size={11} /> Cancelar
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                  {asaas.subscriptions.length === 0 && (
                    <tr><td colSpan={7} className="px-4 py-6 text-center text-gray-500">Nenhuma assinatura Asaas criada.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ═══ SUB-TAB 3: LINKS DE PAGAMENTO ═══ */}
      {subTab === 'links' && (
        <div className="space-y-6">
          <form onSubmit={submitPaymentLink} className="bg-gray-900 border border-gray-800 rounded-xl p-5 space-y-4">
            <h2 className="text-sm font-bold text-white flex items-center gap-2">
              <Link2 size={16} className="text-[#00965E]" /> Gerar Link de Pagamento (Checkout Asaas)
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className="text-xs text-gray-400 block mb-1">Nome do Link / Oferta</label>
                <input
                  value={lkName}
                  onChange={(e) => setLkName(e.target.value)}
                  placeholder="Ex.: Plano Premium — Setup + 1º mês"
                  required
                  className="w-full bg-gray-950 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white"
                />
              </div>
              <div>
                <label className="text-xs text-gray-400 block mb-1">Cliente (opcional)</label>
                <select value={lkClientId} onChange={(e) => setLkClientId(e.target.value)} className="w-full bg-gray-950 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white">
                  <option value="">Link avulso / qualquer cliente</option>
                  {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
              <div>
                <label className="text-xs text-gray-400 block mb-1">Valor (R$)</label>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs text-gray-500 font-semibold">R$</span>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={lkValue}
                    onChange={(e) => setLkValue(maskCurrencyBRL(e.target.value))}
                    placeholder="0,00"
                    required
                    className="w-full bg-gray-950 border border-gray-700 rounded-lg pl-9 pr-3 py-2 text-sm text-white font-mono tabular-nums focus:outline-none focus:border-[#0E2E9B]"
                  />
                </div>
              </div>
              <div>
                <label className="text-xs text-gray-400 block mb-1">Formas Aceitas</label>
                <select value={lkBillingType} onChange={(e) => setLkBillingType(e.target.value as any)} className="w-full bg-gray-950 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white">
                  <option value="UNDEFINED">Todas (PIX + Boleto + Cartão)</option>
                  <option value="PIX">Somente PIX</option>
                  <option value="BOLETO">Somente Boleto</option>
                  <option value="CREDIT_CARD">Somente Cartão</option>
                </select>
              </div>
              <div>
                <label className="text-xs text-gray-400 block mb-1">Tipo de Cobrança</label>
                <select value={lkChargeType} onChange={(e) => setLkChargeType(e.target.value as any)} className="w-full bg-gray-950 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white">
                  <option value="DETACHED">Pagamento Único</option>
                  <option value="RECURRENT">Assinatura Mensal Recorrente</option>
                </select>
              </div>
              <div>
                <label className="text-xs text-gray-400 block mb-1">Descrição (opcional)</label>
                <input value={lkDesc} onChange={(e) => setLkDesc(e.target.value)} placeholder="Detalhes exibidos no checkout" className="w-full bg-gray-950 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white" />
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={lkSubmitting || !asaas.gateway_configured}
                className="px-5 py-2.5 rounded-lg bg-[#0E2E9B] hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-2"
              >
                {lkSubmitting ? <Loader2 size={14} className="animate-spin" /> : <Link2 size={14} />}
                Criar Link de Pagamento
              </button>
            </div>
          </form>

          <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-gray-800">
              <h3 className="text-sm font-semibold text-gray-200">Links Gerados ({asaas.payment_links.length})</h3>
            </div>
            <div className="divide-y divide-gray-800/60">
              {asaas.payment_links.map((l: any) => (
                <div key={l.id} className="px-4 py-3 flex items-center justify-between flex-wrap gap-3">
                  <div>
                    <p className="text-sm font-semibold text-white">
                      {l.name} <span className="text-amber-400 font-mono text-xs ml-2">R$ {fmt(l.value_brl)}</span>
                    </p>
                    <p className="text-xs text-gray-400">{l.client_name || 'Genérico'} · {l.billing_type} · {l.charge_type}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => copyText(l.id, l.url)}
                      className="px-3 py-1.5 rounded-lg bg-gray-800 hover:bg-gray-700 text-xs text-gray-200 inline-flex items-center gap-1"
                    >
                      {copiedKey === l.id ? <Check size={12} className="text-[#00965E]" /> : <Copy size={12} />}
                      {copiedKey === l.id ? 'Copiado' : 'Copiar URL'}
                    </button>
                    <a
                      href={l.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-3 py-1.5 rounded-lg bg-[#0E2E9B] hover:bg-blue-700 text-xs text-white inline-flex items-center gap-1"
                    >
                      Abrir <ExternalLink size={12} />
                    </a>
                    {Boolean(l.active) ? (
                      <button
                        disabled={busyActionId === l.id}
                        onClick={() => deletePaymentLinkById(l)}
                        className="px-2.5 py-1.5 rounded-lg bg-red-500/15 hover:bg-red-500/30 border border-red-500/30 text-red-300 text-xs inline-flex items-center gap-1 disabled:opacity-50"
                      >
                        <XCircle size={12} /> Desativar
                      </button>
                    ) : (
                      <span className="text-[11px] text-gray-500 px-2">Inativo</span>
                    )}
                  </div>
                </div>
              ))}
              {asaas.payment_links.length === 0 && (
                <p className="px-4 py-6 text-center text-xs text-gray-500">Nenhum link de pagamento criado ainda.</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ═══ SUB-TAB 4: NOTAS FISCAIS (NFS-e) ═══ */}
      {subTab === 'nfse' && (
        <div className="space-y-6">
          <form onSubmit={submitNfse} className="bg-gray-900 border border-gray-800 rounded-xl p-5 space-y-4">
            <div>
              <h2 className="text-sm font-bold text-white flex items-center gap-2">
                <FileText size={16} className="text-[#00965E]" /> Emitir Nota Fiscal de Serviço Eletrônica (NFS-e via Asaas)
              </h2>
              <p className="text-xs text-gray-400 mt-0.5">
                Requer Certificado Digital A1 + dados municipais cadastrados no menu <strong>Notas Fiscais</strong> da sua conta Asaas.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className="text-xs text-gray-400 block mb-1">Cliente (Tomador)</label>
                <select value={nfClientId} onChange={(e) => onPickNfseClient(e.target.value)} required className="w-full bg-gray-950 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white">
                  <option value="">Selecione o cliente...</option>
                  {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
              <div>
                <label className="text-xs text-gray-400 block mb-1">ID Cobrança Asaas (opcional)</label>
                <input
                  value={nfPaymentId}
                  onChange={(e) => setNfPaymentId(e.target.value)}
                  placeholder="pay_... (deixe vazio para avulsa)"
                  className="w-full bg-gray-950 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white font-mono"
                />
              </div>
              <div>
                <label className="text-xs text-gray-400 block mb-1">CPF / CNPJ do Tomador</label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={18}
                  value={nfCpfCnpj}
                  onChange={(e) => setNfCpfCnpj(maskCpfCnpj(e.target.value))}
                  placeholder="000.000.000-00 ou 00.000.000/0001-00"
                  className="w-full bg-gray-950 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white font-mono focus:outline-none focus:border-[#0E2E9B]"
                />
              </div>
              <div>
                <label className="text-xs text-gray-400 block mb-1">Valor da Nota (R$)</label>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs text-gray-500 font-semibold">R$</span>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={nfValue}
                    onChange={(e) => setNfValue(maskCurrencyBRL(e.target.value))}
                    placeholder="0,00"
                    required
                    className="w-full bg-gray-950 border border-gray-700 rounded-lg pl-9 pr-3 py-2 text-sm text-white font-mono tabular-nums focus:outline-none focus:border-[#0E2E9B]"
                  />
                </div>
              </div>
              <div>
                <label className="text-xs text-gray-400 block mb-1">Data de Competência</label>
                <input type="date" value={nfDate} onChange={(e) => setNfDate(e.target.value)} required className="w-full bg-gray-950 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-[#0E2E9B]" />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-xs text-gray-400 block mb-1">Cód. Serviço</label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={nfServiceCode}
                    onChange={(e) => setNfServiceCode(maskServiceCode(e.target.value))}
                    placeholder="1.05"
                    className="w-full bg-gray-950 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white font-mono focus:outline-none focus:border-[#0E2E9B]"
                  />
                </div>
                <div>
                  <label className="text-xs text-gray-400 block mb-1">ISS (%)</label>
                  <div className="relative">
                    <input
                      type="text"
                      inputMode="decimal"
                      value={nfIssPct}
                      onChange={(e) => setNfIssPct(maskPercentBR(e.target.value, 10))}
                      placeholder="2,00"
                      className="w-full bg-gray-950 border border-gray-700 rounded-lg pl-3 pr-7 py-2 text-sm text-white font-mono tabular-nums focus:outline-none focus:border-[#0E2E9B]"
                    />
                    <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-gray-500">%</span>
                  </div>
                </div>
              </div>
              <div className="md:col-span-3">
                <label className="text-xs text-gray-400 block mb-1">Serviço Municipal</label>
                <input value={nfServiceName} onChange={(e) => setNfServiceName(e.target.value)} required className="w-full bg-gray-950 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white" />
              </div>
              <div className="md:col-span-3">
                <label className="text-xs text-gray-400 block mb-1">Discriminação dos Serviços na NFS-e</label>
                <textarea rows={2} value={nfDesc} onChange={(e) => setNfDesc(e.target.value)} required className="w-full bg-gray-950 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white" />
              </div>
            </div>

            <div className="flex items-center justify-between flex-wrap gap-3">
              <div className="flex items-center gap-4 text-xs text-gray-300">
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input type="checkbox" checked={nfEmitNow} onChange={(e) => setNfEmitNow(e.target.checked)} className="accent-[#00965E]" />
                  Autorizar emissão imediata na prefeitura
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input type="checkbox" checked={nfRetainIss} onChange={(e) => setNfRetainIss(e.target.checked)} className="accent-[#0E2E9B]" />
                  ISS retido pelo tomador
                </label>
              </div>
              <button
                type="submit"
                disabled={nfSubmitting || !asaas.gateway_configured}
                className="px-5 py-2.5 rounded-lg bg-[#00965E] hover:bg-emerald-600 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-2"
              >
                {nfSubmitting ? <Loader2 size={14} className="animate-spin" /> : <FileText size={14} />}
                Emitir NFS-e
              </button>
            </div>
          </form>

          {/* Lista de NFS-e */}
          <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-gray-800">
              <h3 className="text-sm font-semibold text-gray-200">Notas Fiscais Emitidas / Agendadas ({asaas.nfse.length})</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-gray-800 text-gray-500">
                    {['Cliente', 'Nº NFS-e / ID', 'Competência', 'Valor', 'Status', 'PDF / XML / Ações'].map((h) => (
                      <th key={h} className="text-left px-4 py-3 font-medium">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {asaas.nfse.map((n: any) => (
                    <tr key={n.id} className="border-b border-gray-800/50">
                      <td className="px-4 py-3 text-gray-200 font-medium">{n.client_name || n.client_id}</td>
                      <td className="px-4 py-3 font-mono text-gray-300">{n.nfse_number ? `Nº ${n.nfse_number}` : n.asaas_invoice_id}</td>
                      <td className="px-4 py-3 text-gray-400">{fmtDate(n.effective_date)}</td>
                      <td className="px-4 py-3 text-amber-400 font-semibold">R$ {fmt(n.value_brl)}</td>
                      <td className="px-4 py-3">
                        <span className={`px-2 py-0.5 rounded-full text-[11px] font-mono ${
                          n.status === 'AUTHORIZED'
                            ? 'bg-[#00965E]/20 text-emerald-300'
                            : n.status === 'ERROR' || n.status === 'CANCELED'
                              ? 'bg-red-500/15 text-red-300'
                              : 'bg-amber-500/15 text-amber-300'
                        }`}>
                          {n.status}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {n.pdf_url && (
                            <a href={n.pdf_url} target="_blank" rel="noopener noreferrer" className="px-2 py-1 rounded bg-[#0E2E9B] text-white text-[11px]">
                              PDF
                            </a>
                          )}
                          {n.xml_url && (
                            <a href={n.xml_url} target="_blank" rel="noopener noreferrer" className="px-2 py-1 rounded bg-gray-800 text-gray-200 text-[11px]">
                              XML
                            </a>
                          )}
                          <button
                            disabled={nfBusyId === n.id}
                            onClick={() => syncOrCancelNfse(n.id, 'sync')}
                            className="px-2 py-1 rounded bg-gray-800 hover:bg-gray-700 text-gray-200 text-[11px]"
                          >
                            Sincronizar
                          </button>
                          {n.status !== 'CANCELED' && (
                            <button
                              disabled={nfBusyId === n.id}
                              onClick={() => syncOrCancelNfse(n.id, 'cancel')}
                              className="px-2 py-1 rounded bg-red-500/15 hover:bg-red-500/30 text-red-300 text-[11px] inline-flex items-center gap-1"
                            >
                              <XCircle size={11} /> Cancelar
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                  {asaas.nfse.length === 0 && (
                    <tr><td colSpan={6} className="px-4 py-6 text-center text-gray-500">Nenhuma NFS-e emitida ainda.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
