'use client';
import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Building2, CheckCircle2, DollarSign, Plus, RefreshCw, TrendingUp } from 'lucide-react';
import { apiFetch } from '@/lib/auth';
import { Badge, fmt, fmtDate, KpiCard, PAY_COLOR, PAY_LABEL } from './admin-shared';

interface FinancialTabProps {
  dash: any;
  clients: any[];
  onSelectClient: (clientId: string) => void;
  onRefreshAll: () => void;
}

export function FinancialTab({ dash, clients, onSelectClient, onRefreshAll }: FinancialTabProps) {
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'overdue' | 'paid'>('all');
  const [data, setData] = useState<{ payments: any[]; summary: any; monthly: any[] }>({
    payments: [],
    summary: { paid: 0, pending: 0, overdue: 0, paid_count: 0, pending_count: 0, overdue_count: 0 },
    monthly: [],
  });
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const loadPayments = useCallback(async () => {
    setLoading(true);
    try {
      const qs = statusFilter !== 'all' ? `?status=${statusFilter}` : '';
      const res = await apiFetch<any>(`/api/admin/payments${qs}`);
      setData({
        payments: Array.isArray(res?.payments) ? res.payments : [],
        summary: res?.summary ?? { paid: 0, pending: 0, overdue: 0, paid_count: 0, pending_count: 0, overdue_count: 0 },
        monthly: Array.isArray(res?.monthly) ? res.monthly : [],
      });
    } catch (e: any) {
      setNotice({ ok: false, text: e?.message || 'Falha ao carregar cobranças' });
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    loadPayments();
  }, [loadPayments]);

  const generateMonthly = async () => {
    setGenerating(true);
    setNotice(null);
    try {
      const res = await apiFetch<any>('/api/admin/payments/generate-monthly', {
        method: 'POST',
        body: '{}',
      });
      setNotice({
        ok: true,
        text: `Ciclo ${res.reference}: ${res.created} cobrança(s) gerada(s) (${res.skipped} já existente(s)).`,
      });
      await loadPayments();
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
      await loadPayments();
      onRefreshAll();
    } catch (e: any) {
      setNotice({ ok: false, text: e?.message || 'Erro ao marcar pagamento.' });
    }
  };

  const mrr = Number(dash?.revenue?.mrr ?? 0);
  const arr = mrr * 12;

  return (
    <div className="p-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-white">Financeiro &amp; Faturamento Global</h1>
          <p className="text-xs text-gray-500 mt-0.5">Visão consolidada de MRR, ARR, cobranças em aberto e inadimplência.</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={loadPayments}
            className="px-3 py-2 rounded-lg bg-gray-900 border border-gray-800 hover:border-gray-700 text-xs text-gray-300 flex items-center gap-1.5"
          >
            <RefreshCw size={12} className={loading ? 'animate-spin' : ''} /> Atualizar
          </button>
          <button
            onClick={generateMonthly}
            disabled={generating}
            className="px-3.5 py-2 rounded-lg bg-[#1D9E75] hover:bg-emerald-600 text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
          >
            <Plus size={13} /> {generating ? 'Gerando…' : 'Gerar Cobranças do Mês'}
          </button>
        </div>
      </div>

      {notice && (
        <div className={`px-4 py-2.5 rounded-xl text-xs border ${notice.ok ? 'bg-[#1D9E75]/15 border-[#1D9E75]/40 text-emerald-300' : 'bg-red-500/10 border-red-500/30 text-red-300'}`}>
          {notice.text}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard icon={DollarSign} label="MRR Ativo" value={`R$ ${fmt(mrr)}`} sub={`${dash?.clients?.active ?? 0} clientes ativos`} color="emerald" />
        <KpiCard icon={TrendingUp} label="ARR Projetado" value={`R$ ${fmt(arr)}`} sub="Receita recorrente anual" color="sky" />
        <KpiCard icon={CheckCircle2} label="Faturas Pagas" value={`R$ ${fmt(data.summary.paid)}`} sub={`${data.summary.paid_count} liquidadas`} color="amber" />
        <KpiCard icon={AlertTriangle} label="Inadimplente / Vencido" value={`R$ ${fmt(data.summary.overdue)}`} sub={`${data.summary.overdue_count} faturas vencidas`} color="red" />
      </div>

      {/* Evolução últimos meses */}
      {data.monthly.length > 0 && (
        <div className="bg-gray-900 border border-gray-800 rounded-xl p-4 space-y-3">
          <h2 className="text-sm font-semibold text-gray-300">Evolução por Competência (Últimos 6 meses)</h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2.5">
            {data.monthly.map((m: any) => (
              <div key={m.reference} className="bg-gray-950 border border-gray-800 rounded-lg p-3 space-y-1">
                <p className="text-[11px] font-mono text-gray-400">{m.reference}</p>
                <p className="text-sm font-bold text-[#5DCAA5]">R$ {fmt(m.paid_amount)}</p>
                <p className="text-[10px] text-amber-400">Aberto: R$ {fmt(m.open_amount)}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Tabela global de cobranças */}
      <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-gray-800 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-gray-300">Cobranças Cross-Tenant ({data.payments.length})</h2>
          <div className="flex items-center gap-1.5">
            {([
              ['all', 'Todas'],
              ['overdue', 'Vencidas'],
              ['pending', 'Pendentes'],
              ['paid', 'Pagas'],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                onClick={() => setStatusFilter(key)}
                className={`px-2.5 py-1 rounded-lg text-xs border transition-colors ${
                  statusFilter === key
                    ? 'bg-[#EF9F27]/20 border-[#EF9F27]/60 text-amber-300 font-semibold'
                    : 'bg-gray-950 border-gray-800 text-gray-400 hover:text-white'
                }`}
              >
                {label}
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
                      <button
                        onClick={() => markPaid(p.client_id, p.id)}
                        className="text-xs px-2.5 py-1 rounded bg-[#1D9E75]/20 text-emerald-300 hover:bg-[#1D9E75]/35 font-medium"
                      >
                        Marcar Pago
                      </button>
                    ) : (
                      <span className="text-xs text-gray-500">{p.paid_date ? `Pago ${fmtDate(p.paid_date)}` : '—'}</span>
                    )}
                  </td>
                </tr>
              ))}
              {!loading && data.payments.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-gray-600 text-sm">
                    Nenhuma cobrança encontrada neste filtro. Clique em &ldquo;Gerar Cobranças do Mês&rdquo; para criar o ciclo atual.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Receita recorrente por cliente ativo */}
      <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-gray-800 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-gray-300 flex items-center gap-2">
            <Building2 size={14} className="text-amber-400" /> Receita Recorrente por Cliente Ativo
          </h2>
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
            {clients
              .filter((c) => c.is_active)
              .sort((a, b) => Number(b.monthly_value ?? 0) - Number(a.monthly_value ?? 0))
              .map((c: any) => (
                <tr
                  key={c.id}
                  onClick={() => onSelectClient(c.id)}
                  className="border-b border-gray-800/50 hover:bg-gray-800/50 cursor-pointer transition-colors"
                >
                  <td className="px-4 py-3">
                    <p className="text-sm text-gray-200">{c?.name ?? '—'}</p>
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
  );
}
