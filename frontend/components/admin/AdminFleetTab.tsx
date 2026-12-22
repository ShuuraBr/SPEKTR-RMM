'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Monitor, Wifi, WifiOff, Search, RefreshCw, Building2, Download,
  AlertTriangle, CheckCircle2, ExternalLink, Clock,
} from 'lucide-react';
import { apiFetch } from '@/lib/auth';
import { Badge, KpiCard } from './admin-shared';
import { formatIntBR } from '@/lib/utils';

interface AdminFleetTabProps {
  onSelectClient: (clientId: string) => void;
}

interface FleetMachine {
  id: string;
  client_id: string | null;
  client_name: string;
  client_plan: string;
  hostname: string;
  os_name: string | null;
  os_version: string | null;
  ip_local: string | null;
  ip_public: string | null;
  agent_version: string | null;
  status: string;
  last_seen: string | null;
  uptime_seconds: number | null;
  current_user: string | null;
}

interface ClientFleetSummary {
  client_id: string;
  client_name: string;
  client_plan: string;
  is_active: number;
  total: number;
  online: number;
  offline: number;
  outdated: number;
}

function fmtUptimeShort(sec: number | null | undefined): string {
  const s = Number(sec ?? 0);
  if (!s || s < 60) return '—';
  const days = Math.floor(s / 86400);
  const hours = Math.floor((s % 86400) / 3600);
  if (days > 0) return `${days}d ${hours}h`;
  return `${hours}h ${Math.floor((s % 3600) / 60)}m`;
}

export function AdminFleetTab({ onSelectClient }: AdminFleetTabProps) {
  const [machines, setMachines] = useState<FleetMachine[]>([]);
  const [clientsSummary, setClientsSummary] = useState<ClientFleetSummary[]>([]);
  const [targetVer, setTargetVer] = useState('2.50.66');
  const [loading, setLoading] = useState(true);
  const [selectedClient, setSelectedClient] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'online' | 'offline'>('all');
  const [onlyOutdated, setOnlyOutdated] = useState(false);
  const [search, setSearch] = useState('');

  const loadFleet = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (selectedClient) qs.set('client_id', selectedClient);
      if (statusFilter !== 'all') qs.set('status', statusFilter);
      const res = await apiFetch<any>(`/api/admin/fleet${qs.toString() ? `?${qs.toString()}` : ''}`);
      setMachines(Array.isArray(res?.machines) ? res.machines : []);
      setClientsSummary(Array.isArray(res?.clients_summary) ? res.clients_summary : []);
      if (res?.target_agent_version) setTargetVer(res.target_agent_version);
    } finally {
      setLoading(false);
    }
  }, [selectedClient, statusFilter]);

  useEffect(() => { loadFleet(); }, [loadFleet]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return machines.filter((m) => {
      if (onlyOutdated && m.agent_version === targetVer) return false;
      if (!q) return true;
      const hay = `${m.hostname} ${m.client_name} ${m.ip_local ?? ''} ${m.ip_public ?? ''} ${m.os_name ?? ''} ${m.current_user ?? ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [machines, search, onlyOutdated, targetVer]);

  const totals = useMemo(() => {
    const total = clientsSummary.reduce((a, c) => a + Number(c.total ?? 0), 0);
    const online = clientsSummary.reduce((a, c) => a + Number(c.online ?? 0), 0);
    const offline = clientsSummary.reduce((a, c) => a + Number(c.offline ?? 0), 0);
    const outdated = clientsSummary.reduce((a, c) => a + Number(c.outdated ?? 0), 0);
    return { total, online, offline, outdated };
  }, [clientsSummary]);

  const exportCsv = () => {
    const header = ['Empresa', 'Hostname', 'Usuario', 'Status', 'SO', 'IP_Local', 'IP_Publico', 'Agente', 'Uptime', 'Ultimo_Contato'];
    const rows = filtered.map((m) => [
      `"${m.client_name.replace(/"/g, '""')}"`,
      `"${m.hostname}"`,
      `"${m.current_user ?? ''}"`,
      m.status,
      `"${m.os_name ?? ''}"`,
      m.ip_local ?? '',
      m.ip_public ?? '',
      m.agent_version ?? '',
      fmtUptimeShort(m.uptime_seconds),
      m.last_seen ? new Date(m.last_seen).toLocaleString('pt-BR') : '',
    ].join(';'));
    const blob = new Blob(['\uFEFF' + [header.join(';'), ...rows].join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `spektr-frota-global-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="p-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-white flex items-center gap-2">
            <Monitor size={20} className="text-[#00965E]" />
            Frota Global Multi-Tenant (Clientes &amp; Endpoints)
          </h1>
          <p className="text-xs text-gray-500 mt-0.5">
            Visão MSP centralizada de todas as organizações e suas estações/servidores sem sair do painel gerencial.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={loadFleet}
            className="px-3 py-2 rounded-lg bg-gray-900 border border-gray-800 hover:border-gray-700 text-xs text-gray-300 flex items-center gap-1.5"
          >
            <RefreshCw size={12} className={loading ? 'animate-spin' : ''} /> Atualizar
          </button>
          <button
            onClick={exportCsv}
            className="px-3.5 py-2 rounded-lg bg-[#0E2E9B] hover:bg-blue-700 text-white text-xs font-semibold flex items-center gap-1.5"
          >
            <Download size={13} /> Exportar Frota CSV
          </button>
        </div>
      </div>

      {/* KPIs Globais da Frota */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard icon={Monitor} label="Total de Máquinas" value={formatIntBR(totals.total)} sub={`${formatIntBR(clientsSummary.length)} empresas na base`} color="sky" />
        <KpiCard icon={Wifi} label="Online Agora" value={formatIntBR(totals.online)} sub={`${totals.total > 0 ? Math.round((totals.online / totals.total) * 100) : 100}% disponíveis`} color="emerald" />
        <KpiCard icon={WifiOff} label="Offline" value={formatIntBR(totals.offline)} sub="Monitoradas em contingência" color="red" />
        <KpiCard icon={AlertTriangle} label="Agentes Desatualizados" value={formatIntBR(totals.outdated)} sub={`Versão alvo: v${targetVer}`} color="amber" />
      </div>

      {/* Cards de Empresas (Clique para filtrar máquinas daquele cliente) */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-gray-400 flex items-center gap-1.5">
            <Building2 size={13} className="text-amber-400" /> Máquinas por Cliente (clique para filtrar)
          </h2>
          {selectedClient && (
            <button onClick={() => setSelectedClient('')} className="text-xs text-amber-400 hover:underline">
              Mostrar todas as empresas
            </button>
          )}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {clientsSummary.map((c) => {
            const active = selectedClient === c.client_id;
            return (
              <button
                key={c.client_id}
                onClick={() => setSelectedClient(active ? '' : c.client_id)}
                className={`text-left rounded-xl p-3.5 border transition-all ${
                  active
                    ? 'bg-[#0E2E9B]/25 border-blue-500/60 shadow-sm'
                    : 'bg-gray-900 border-gray-800 hover:border-gray-700'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-white truncate">{c.client_name}</p>
                  <Badge plan={c.client_plan} />
                </div>
                <div className="flex items-center justify-between mt-2.5 text-xs tabular-nums">
                  <span className="text-[#5DCAA5] font-semibold">{formatIntBR(c.online)} online</span>
                  <span className="text-gray-400">{formatIntBR(c.total)} total</span>
                  {Number(c.outdated) > 0 && (
                    <span className="text-[10px] text-amber-400">{formatIntBR(c.outdated)} desat.</span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Filtros & Tabela de Máquinas */}
      <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-gray-800 flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[220px]">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar hostname, empresa, IP, usuário ou SO..."
              className="w-full bg-gray-950 border border-gray-800 rounded-lg pl-9 pr-3 py-2 text-xs text-white focus:outline-none focus:border-[#0E2E9B]"
            />
          </div>
          <div className="flex items-center gap-1.5">
            {([
              ['all', 'Todos'],
              ['online', 'Online'],
              ['offline', 'Offline'],
            ] as const).map(([k, lbl]) => (
              <button
                key={k}
                onClick={() => setStatusFilter(k)}
                className={`px-3 py-1.5 rounded-lg text-xs border ${
                  statusFilter === k ? 'bg-[#0E2E9B] border-blue-500 text-white font-semibold' : 'bg-gray-950 border-gray-800 text-gray-400'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
          <label className="flex items-center gap-1.5 text-xs text-gray-300 cursor-pointer">
            <input type="checkbox" checked={onlyOutdated} onChange={(e) => setOnlyOutdated(e.target.checked)} className="accent-amber-500" />
            Só desatualizados
          </label>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-gray-800 text-gray-500 uppercase text-[11px]">
                <th className="text-left px-4 py-3">Empresa</th>
                <th className="text-left px-4 py-3">Endpoint / Usuário</th>
                <th className="text-left px-4 py-3">SO</th>
                <th className="text-left px-4 py-3">IP Local / WAN</th>
                <th className="text-left px-4 py-3">Agente</th>
                <th className="text-left px-4 py-3">Uptime / Status</th>
                <th className="text-right px-4 py-3">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-800/60">
              {filtered.map((m) => {
                const isOnline = m.status === 'online';
                const isLatest = m.agent_version === targetVer;
                const highUptime = Number(m.uptime_seconds ?? 0) >= 14 * 86400;
                return (
                  <tr key={m.id} className="hover:bg-gray-800/35">
                    <td className="px-4 py-3">
                      {m.client_id ? (
                        <button
                          onClick={() => onSelectClient(m.client_id!)}
                          className="text-gray-200 hover:text-amber-400 font-medium text-left"
                        >
                          {m.client_name}
                        </button>
                      ) : (
                        <span className="text-gray-500">{m.client_name}</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <p className="text-white font-semibold">{m.hostname}</p>
                      <p className="text-[11px] text-gray-500">{m.current_user || '—'}</p>
                    </td>
                    <td className="px-4 py-3 text-gray-300 max-w-[180px] truncate" title={m.os_name ?? ''}>
                      {m.os_name || '—'}
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-gray-400">
                      <p>{m.ip_local || '—'}</p>
                      {m.ip_public && <p className="text-gray-600">{m.ip_public}</p>}
                    </td>
                    <td className="px-4 py-3">
                      <span className={`inline-flex items-center gap-1 font-mono text-[11px] px-2 py-0.5 rounded-full border ${
                        isLatest
                          ? 'bg-[#00965E]/15 text-emerald-300 border-[#00965E]/40'
                          : 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                      }`}>
                        {isLatest ? <CheckCircle2 size={10} /> : <AlertTriangle size={10} />}
                        v{m.agent_version || '?'}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <span className={`w-2 h-2 rounded-full ${isOnline ? 'bg-[#00965E]' : 'bg-gray-600'}`} />
                        <span className={isOnline ? 'text-emerald-300' : 'text-gray-500'}>{isOnline ? 'Online' : 'Offline'}</span>
                      </div>
                      <p className={`text-[11px] mt-0.5 inline-flex items-center gap-1 tabular-nums ${highUptime ? 'text-amber-400' : 'text-gray-500'}`}>
                        <Clock size={10} /> {fmtUptimeShort(m.uptime_seconds)}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {m.client_id && (
                          <button
                            onClick={() => onSelectClient(m.client_id!)}
                            className="px-2 py-1 rounded bg-gray-800 hover:bg-gray-700 text-gray-200 text-[11px]"
                          >
                            Cliente
                          </button>
                        )}
                        <a
                          href={`/inventory/${m.id}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-2 py-1 rounded bg-[#0E2E9B]/40 hover:bg-[#0E2E9B]/70 text-blue-200 text-[11px] inline-flex items-center gap-1"
                        >
                          Inventário <ExternalLink size={10} />
                        </a>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {!loading && filtered.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-gray-500">
                    Nenhuma máquina encontrada com os filtros atuais.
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
