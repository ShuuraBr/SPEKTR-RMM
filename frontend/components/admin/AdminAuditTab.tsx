'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ScrollText, RefreshCw, Search, ShieldCheck, CheckCircle2 } from 'lucide-react';
import { authFetch } from '@/lib/auth';

interface AuditRow {
  id: string | number;
  actor_type?: string;
  actor_id?: string;
  user_id?: string;
  actor_name?: string;
  actor_ip?: string;
  ip?: string;
  action: string;
  resource_id?: string;
  resource?: string;
  client_id?: string;
  details?: any;
  integrity_hash?: string;
  created_at: string;
}

export function AdminAuditTab({ clients }: { clients: any[] }) {
  const [logs, setLogs] = useState<AuditRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [clientFilter, setClientFilter] = useState('');

  const clientNameById = useMemo(() => {
    const m = new Map<string, string>();
    for (const c of clients) m.set(c.id, c.name);
    return m;
  }, [clients]);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const r = await authFetch('/api/audit?limit=200');
      if (r.ok) {
        const d = await r.json();
        const list = Array.isArray(d)
          ? d
          : Array.isArray(d?.events)
          ? d.events
          : Array.isArray(d?.logs)
          ? d.logs
          : [];
        setLogs(list);
      } else {
        const d = await r.json().catch(() => ({}));
        setError(d?.error || `Falha ao carregar auditoria (HTTP ${r.status}).`);
      }
    } catch (e: any) {
      setError(e?.message || 'Erro de comunicação ao buscar logs de auditoria.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadLogs(); }, [loadLogs]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs.filter((l) => {
      if (clientFilter === 'system') {
        if (l.client_id && l.client_id !== 'system' && l.client_id !== 'default') return false;
      } else if (clientFilter && l.client_id !== clientFilter) {
        return false;
      }
      if (!q) return true;
      const actor = l.actor_name || l.actor_id || l.user_id || '';
      const ip = l.actor_ip || l.ip || '';
      const res = l.resource_id || l.resource || '';
      const hay = `${l.action} ${actor} ${ip} ${res} ${JSON.stringify(l.details ?? '')}`.toLowerCase();
      return hay.includes(q);
    });
  }, [logs, search, clientFilter]);

  return (
    <div className="p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-white flex items-center gap-2">
            <ScrollText size={20} className="text-amber-400" />
            Auditoria &amp; Logs Globais (Trilha Imutável SHA-256)
          </h1>
          <p className="text-xs text-gray-500 mt-0.5">
            Eventos administrativos, cobranças Asaas, impersonação de suporte, SSO e ações críticas cross-tenant.
          </p>
        </div>
        <button
          onClick={loadLogs}
          className="px-3 py-2 rounded-lg bg-gray-900 border border-gray-800 hover:border-gray-700 text-xs text-gray-300 flex items-center gap-1.5"
        >
          <RefreshCw size={12} className={loading ? 'animate-spin' : ''} /> Atualizar
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filtrar por ação, ator, IP ou detalhe..."
            className="w-full bg-gray-900 border border-gray-800 rounded-lg pl-9 pr-3 py-2 text-xs text-white focus:outline-none focus:border-amber-500"
          />
        </div>
        <select
          value={clientFilter}
          onChange={(e) => setClientFilter(e.target.value)}
          className="bg-gray-900 border border-gray-800 rounded-lg px-3 py-2 text-xs text-gray-200"
        >
          <option value="">Todas as empresas</option>
          <option value="system">Sistema / Global</option>
          {clients.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
        <div className="inline-flex items-center gap-1.5 text-[11px] text-[#5DCAA5] bg-[#00965E]/15 border border-[#00965E]/35 rounded-lg px-3 py-2">
          <ShieldCheck size={13} /> Cadeia SHA-256 ativa ({filtered.length} eventos)
        </div>
      </div>

      {error && (
        <div className="bg-red-500/10 border border-red-500/30 text-red-300 text-xs rounded-xl px-4 py-2.5">
          {error}
        </div>
      )}

      <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-gray-800 text-gray-500 uppercase text-[11px]">
                <th className="text-left px-4 py-3">Data/Hora</th>
                <th className="text-left px-4 py-3">Empresa</th>
                <th className="text-left px-4 py-3">Ação</th>
                <th className="text-left px-4 py-3">Ator / IP</th>
                <th className="text-left px-4 py-3">Detalhes</th>
                <th className="text-right px-4 py-3">Hash</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-800/60">
              {filtered.map((l) => {
                const det = typeof l.details === 'string' ? l.details : JSON.stringify(l.details ?? {});
                const actorLabel = l.actor_name || l.actor_id || l.user_id || 'system';
                const ipLabel = l.actor_ip || l.ip || '—';
                const resLabel = l.resource_id || l.resource || '—';
                const orgLabel = !l.client_id || l.client_id === 'system' || l.client_id === 'default'
                  ? 'Plataforma / Global'
                  : (clientNameById.get(l.client_id) || l.client_id);
                return (
                  <tr key={String(l.id)} className="hover:bg-gray-800/30">
                    <td className="px-4 py-2.5 text-gray-400 whitespace-nowrap font-mono">
                      {l.created_at ? new Date(l.created_at).toLocaleString('pt-BR') : '—'}
                    </td>
                    <td className="px-4 py-2.5 text-gray-300">{orgLabel}</td>
                    <td className="px-4 py-2.5">
                      <span className="px-2 py-0.5 rounded bg-[#0E2E9B]/30 border border-blue-500/30 text-blue-200 font-mono text-[11px]">
                        {l.action}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-gray-400">
                      <p className="text-gray-200 truncate max-w-[180px]">{actorLabel}</p>
                      <p className="text-[10px] font-mono text-gray-500">{ipLabel}</p>
                    </td>
                    <td className="px-4 py-2.5 text-gray-400 max-w-xs truncate" title={det}>
                      {det !== '{}' && det !== 'null' ? det : resLabel}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono text-[10px] text-emerald-400">
                      {l.integrity_hash ? (
                        <span className="inline-flex items-center gap-1" title={l.integrity_hash}>
                          <CheckCircle2 size={11} /> {l.integrity_hash.slice(0, 10)}…
                        </span>
                      ) : '—'}
                    </td>
                  </tr>
                );
              })}
              {!loading && filtered.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-gray-500">
                    Nenhum evento de auditoria encontrado.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
