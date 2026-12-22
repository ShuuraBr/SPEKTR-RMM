'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { LifeBuoy, RefreshCw, CheckCircle2, Clock, AlertTriangle, Search } from 'lucide-react';
import { authFetch } from '@/lib/auth';
import { formatIntBR, formatPercentBR } from '@/lib/utils';

const PRIO_BADGE: Record<string, { label: string; cls: string }> = {
  critical: { label: 'Crítica', cls: 'bg-red-500/20 text-red-300 border-red-500/40' },
  high:     { label: 'Alta',    cls: 'bg-amber-500/20 text-amber-300 border-amber-500/40' },
  normal:   { label: 'Normal',  cls: 'bg-blue-500/20 text-blue-300 border-blue-500/40' },
  low:      { label: 'Baixa',   cls: 'bg-gray-700/60 text-gray-300 border-gray-600' },
};

const STATUS_LABEL: Record<string, string> = {
  open: 'Aberto',
  in_progress: 'Em Atendimento',
  resolved: 'Resolvido',
  closed: 'Fechado',
};

export function AdminTicketsTab({
  clients,
  onSelectClient,
}: {
  clients: any[];
  onSelectClient: (clientId: string) => void;
}) {
  const [tickets, setTickets] = useState<any[]>([]);
  const [sla, setSla] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('');
  const [clientFilter, setClientFilter] = useState('');
  const [search, setSearch] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const clientNameMap = useMemo(() => {
    const m = new Map<string, string>();
    for (const c of clients) m.set(c.id, c.name);
    return m;
  }, [clients]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const qs = statusFilter ? `?status=${encodeURIComponent(statusFilter)}` : '';
      const [tRes, sRes] = await Promise.all([
        authFetch(`/api/tickets${qs}`).then((r) => r.json()).catch(() => []),
        authFetch('/api/tickets/sla-summary').then((r) => r.json()).catch(() => null),
      ]);
      setTickets(Array.isArray(tRes) ? tRes : []);
      if (sRes && typeof sRes.compliance_pct === 'number') setSla(sRes);
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => { loadAll(); }, [loadAll]);

  const updateStatus = async (id: string, nextStatus: 'in_progress' | 'resolved') => {
    setBusyId(id);
    try {
      await authFetch(`/api/tickets/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      await loadAll();
    } finally {
      setBusyId(null);
    }
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tickets.filter((t) => {
      if (clientFilter && t.client_id !== clientFilter) return false;
      if (!q) return true;
      return `${t.ticket_number} ${t.subject} ${t.requester_name} ${t.hostname ?? ''}`.toLowerCase().includes(q);
    });
  }, [tickets, clientFilter, search]);

  return (
    <div className="p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-white flex items-center gap-2">
            <LifeBuoy size={20} className="text-amber-400" />
            Service Desk Global (Chamados &amp; SLA Multi-Tenant)
          </h1>
          <p className="text-xs text-gray-500 mt-0.5">
            Fila unificada de suporte de todos os clientes com acompanhamento de SLA (Crítica 1h · Alta 4h · Normal 24h · Baixa 72h).
          </p>
        </div>
        <button
          onClick={loadAll}
          className="px-3 py-2 rounded-lg bg-gray-900 border border-gray-800 hover:border-gray-700 text-xs text-gray-300 flex items-center gap-1.5"
        >
          <RefreshCw size={12} className={loading ? 'animate-spin' : ''} /> Atualizar
        </button>
      </div>

      {sla && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-gray-900 border border-gray-800 rounded-xl p-4">
            <p className="text-[11px] text-gray-500 uppercase">Conformidade SLA</p>
            <p className={`text-2xl font-bold mt-1 tabular-nums ${sla.compliance_pct >= 90 ? 'text-[#5DCAA5]' : 'text-amber-400'}`}>
              {formatPercentBR(sla.compliance_pct, 1)}
            </p>
          </div>
          <div className="bg-gray-900 border border-gray-800 rounded-xl p-4">
            <p className="text-[11px] text-gray-500 uppercase">Em Aberto</p>
            <p className="text-2xl font-bold text-amber-400 mt-1 tabular-nums">{formatIntBR(sla.open_count)}</p>
          </div>
          <div className="bg-gray-900 border border-gray-800 rounded-xl p-4">
            <p className="text-[11px] text-gray-500 uppercase flex items-center gap-1"><AlertTriangle size={11} className="text-red-400" /> SLA Violado</p>
            <p className="text-2xl font-bold text-red-400 mt-1 tabular-nums">{formatIntBR(sla.breached_open)}</p>
          </div>
          <div className="bg-gray-900 border border-gray-800 rounded-xl p-4">
            <p className="text-[11px] text-gray-500 uppercase flex items-center gap-1"><Clock size={11} className="text-amber-400" /> Em Risco (&lt;25%)</p>
            <p className="text-2xl font-bold text-sky-400 mt-1 tabular-nums">{formatIntBR(sla.at_risk_open)}</p>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar número, assunto, solicitante ou máquina..."
            className="w-full bg-gray-900 border border-gray-800 rounded-lg pl-9 pr-3 py-2 text-xs text-white focus:outline-none focus:border-[#0E2E9B]"
          />
        </div>
        <select value={clientFilter} onChange={(e) => setClientFilter(e.target.value)} className="bg-gray-900 border border-gray-800 rounded-lg px-3 py-2 text-xs text-gray-200">
          <option value="">Todas as empresas</option>
          {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="bg-gray-900 border border-gray-800 rounded-lg px-3 py-2 text-xs text-gray-200">
          <option value="">Todos os status</option>
          <option value="open">Abertos</option>
          <option value="in_progress">Em Atendimento</option>
          <option value="resolved">Resolvidos</option>
          <option value="closed">Fechados</option>
        </select>
      </div>

      <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-gray-800 text-gray-500 uppercase text-[11px]">
                <th className="text-left px-4 py-3">Chamado</th>
                <th className="text-left px-4 py-3">Empresa / Máquina</th>
                <th className="text-left px-4 py-3">Solicitante</th>
                <th className="text-left px-4 py-3">Prioridade</th>
                <th className="text-left px-4 py-3">Status</th>
                <th className="text-right px-4 py-3">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-800/60">
              {filtered.map((t) => {
                const prio = PRIO_BADGE[t.priority] ?? PRIO_BADGE.normal;
                return (
                  <tr key={t.id} className="hover:bg-gray-800/35">
                    <td className="px-4 py-3">
                      <p className="font-mono text-amber-400 text-[11px]">{t.ticket_number}</p>
                      <p className="text-white font-medium">{t.subject}</p>
                    </td>
                    <td className="px-4 py-3">
                      {t.client_id && (
                        <button onClick={() => onSelectClient(t.client_id)} className="text-gray-200 hover:text-amber-400 font-medium block">
                          {clientNameMap.get(t.client_id) || t.client_id}
                        </button>
                      )}
                      <span className="text-gray-500 font-mono text-[11px]">{t.hostname || '—'}</span>
                    </td>
                    <td className="px-4 py-3 text-gray-300">{t.requester_name}</td>
                    <td className="px-4 py-3">
                      <span className={`px-2 py-0.5 rounded-full text-[11px] border ${prio.cls}`}>{prio.label}</span>
                    </td>
                    <td className="px-4 py-3 text-gray-300">{STATUS_LABEL[t.status] ?? t.status}</td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex gap-1.5">
                        {t.status === 'open' && (
                          <button
                            disabled={busyId === t.id}
                            onClick={() => updateStatus(t.id, 'in_progress')}
                            className="px-2.5 py-1 rounded bg-[#0E2E9B] hover:bg-blue-700 text-white text-[11px]"
                          >
                            Assumir
                          </button>
                        )}
                        {(t.status === 'open' || t.status === 'in_progress') && (
                          <button
                            disabled={busyId === t.id}
                            onClick={() => updateStatus(t.id, 'resolved')}
                            className="px-2.5 py-1 rounded bg-[#00965E] hover:bg-emerald-600 text-white text-[11px] inline-flex items-center gap-1"
                          >
                            <CheckCircle2 size={11} /> Resolver
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {!loading && filtered.length === 0 && (
                <tr><td colSpan={6} className="px-4 py-8 text-center text-gray-500">Nenhum chamado encontrado.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
