'use client';
import { useCallback, useEffect, useState } from 'react';
import {
  Activity, AlertTriangle, Calendar, CheckCircle2, Cpu, Database, Radio, RefreshCw, TrendingUp, UploadCloud,
} from 'lucide-react';
import { apiFetch } from '@/lib/auth';
import { Badge, fmt, fmtDate } from './admin-shared';

interface PlatformOpsTabProps {
  onSelectClient: (clientId: string) => void;
}

export function PlatformOpsTab({ onSelectClient }: PlatformOpsTabProps) {
  const [health, setHealth] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [updatingAgents, setUpdatingAgents] = useState(false);
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<any>('/api/admin/platform-health');
      setHealth(res);
    } catch {
      setHealth(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const forceUpdateAll = async () => {
    setUpdatingAgents(true);
    setNotice('');
    try {
      const res = await apiFetch<any>('/api/admin/agents/force-update', { method: 'POST', body: '{}' });
      setNotice(`Comando check_update enviado para ${res?.notified ?? 0} agente(s) conectados via WebSocket.`);
    } catch (e: any) {
      setNotice(e?.message || 'Erro ao disparar atualização global.');
    } finally {
      setUpdatingAgents(false);
    }
  };

  const svc = health?.services;
  const fleet = health?.fleet;
  const targetVer = svc?.target_agent_version ?? '—';

  return (
    <div className="p-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-white flex items-center gap-2">
            <Activity size={18} className="text-[#1D9E75]" /> Saúde da Plataforma &amp; NOC Global
          </h1>
          <p className="text-xs text-gray-500 mt-0.5">
            Monitoramento central da infraestrutura, versões de agente, radar de upsell e renovações de contrato.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={load}
            className="px-3 py-2 rounded-lg bg-gray-900 border border-gray-800 hover:border-gray-700 text-xs text-gray-300 flex items-center gap-1.5"
          >
            <RefreshCw size={12} className={loading ? 'animate-spin' : ''} /> Atualizar
          </button>
          <button
            onClick={forceUpdateAll}
            disabled={updatingAgents}
            className="px-3.5 py-2 rounded-lg bg-[#EF9F27] hover:bg-[#F9CA72] text-[#050810] text-xs font-bold flex items-center gap-1.5 disabled:opacity-50"
          >
            <UploadCloud size={13} /> {updatingAgents ? 'Disparando…' : `Atualizar Agentes (v${targetVer})`}
          </button>
        </div>
      </div>

      {notice && (
        <div className="px-4 py-2.5 rounded-xl bg-[#1D9E75]/15 border border-[#1D9E75]/40 text-xs text-emerald-300">
          {notice}
        </div>
      )}

      {/* Infraestrutura ao vivo */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-gray-900 border border-gray-800 rounded-xl p-4 flex items-center gap-3">
          <Database size={18} className={svc?.mysql ? 'text-[#1D9E75]' : 'text-red-400'} />
          <div>
            <p className="text-xs text-gray-500">MySQL Principal</p>
            <p className={`text-sm font-bold ${svc?.mysql ? 'text-[#5DCAA5]' : 'text-red-400'}`}>
              {svc ? (svc.mysql ? 'Operacional' : 'Indisponível') : '—'}
            </p>
          </div>
        </div>
        <div className="bg-gray-900 border border-gray-800 rounded-xl p-4 flex items-center gap-3">
          <Cpu size={18} className={svc?.redis ? 'text-[#1D9E75]' : 'text-amber-400'} />
          <div>
            <p className="text-xs text-gray-500">Cache / Redis</p>
            <p className={`text-sm font-bold ${svc?.redis ? 'text-[#5DCAA5]' : 'text-amber-400'}`}>
              {svc ? (svc.redis ? 'Conectado' : 'Fallback Memória') : '—'}
            </p>
          </div>
        </div>
        <div className="bg-gray-900 border border-gray-800 rounded-xl p-4 flex items-center gap-3">
          <Radio size={18} className="text-sky-400" />
          <div>
            <p className="text-xs text-gray-500">Sockets WS Ativos</p>
            <p className="text-lg font-bold text-sky-400">{svc?.ws_connected_agents ?? 0}</p>
          </div>
        </div>
        <div className="bg-gray-900 border border-gray-800 rounded-xl p-4 flex items-center gap-3">
          <AlertTriangle size={18} className="text-amber-400" />
          <div>
            <p className="text-xs text-gray-500">Desatualizados / Uptime &gt;14d</p>
            <p className="text-sm font-bold text-amber-400">
              {fleet?.outdated_machines ?? 0} desat. · {fleet?.high_uptime_machines ?? 0} &gt;14d
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Distribuição de versões de agente */}
        <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-gray-800 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-gray-300">Versões de Agente na Frota</h2>
            <span className="text-[11px] font-mono text-[#5DCAA5]">Alvo: v{targetVer}</span>
          </div>
          <div className="p-4 space-y-2.5">
            {(health?.agent_versions ?? []).map((v: any) => {
              const isLatest = v.version === targetVer;
              return (
                <div key={v.version} className="flex items-center justify-between bg-gray-950 border border-gray-800 rounded-lg px-3.5 py-2.5">
                  <div className="flex items-center gap-2">
                    {isLatest ? <CheckCircle2 size={14} className="text-[#1D9E75]" /> : <AlertTriangle size={14} className="text-amber-400" />}
                    <span className="text-xs font-mono text-gray-200">v{v.version}</span>
                  </div>
                  <span className="text-xs text-gray-400">
                    <span className="text-emerald-400 font-semibold">{v.online_count ?? 0}</span> online / {v.total} total
                  </span>
                </div>
              );
            })}
            {(health?.agent_versions ?? []).length === 0 && (
              <p className="text-xs text-gray-500 text-center py-4">Sem dados de versão de agente.</p>
            )}
          </div>
        </div>

        {/* Radar de Upsell (Limite de máquinas >= 80%) */}
        <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-gray-800 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-gray-300 flex items-center gap-2">
              <TrendingUp size={14} className="text-amber-400" /> Radar de Upsell (Uso &ge; 80% do Plano)
            </h2>
          </div>
          <div className="p-4 space-y-2.5">
            {(health?.upsell_radar ?? []).map((c: any) => {
              const ratio = Math.round((Number(c.machines_count) / Math.max(1, Number(c.max_devices))) * 100);
              return (
                <div
                  key={c.id}
                  onClick={() => onSelectClient(c.id)}
                  className="flex items-center justify-between bg-gray-950 border border-gray-800 hover:border-amber-500/40 rounded-lg px-3.5 py-2.5 cursor-pointer"
                >
                  <div>
                    <p className="text-xs font-semibold text-gray-200">{c.name}</p>
                    <div className="mt-1"><Badge plan={c.plan} /></div>
                  </div>
                  <div className="text-right">
                    <p className={`text-xs font-bold ${ratio >= 100 ? 'text-red-400' : 'text-amber-400'}`}>
                      {c.machines_count} / {c.max_devices} ({ratio}%)
                    </p>
                    <p className="text-[11px] text-gray-500">R$ {fmt(c.monthly_value)}/mês</p>
                  </div>
                </div>
              );
            })}
            {(health?.upsell_radar ?? []).length === 0 && (
              <p className="text-xs text-gray-500 text-center py-4">Nenhum cliente acima de 80% do limite contratado.</p>
            )}
          </div>
        </div>
      </div>

      {/* Radar de Contratos Vencendo (<= 45 dias) */}
      <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-gray-800 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-gray-300 flex items-center gap-2">
            <Calendar size={14} className="text-sky-400" /> Renovações &amp; Contratos Vencendo (&le; 45 dias)
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr className="border-b border-gray-800">
                {['Cliente', 'Plano', 'MRR', 'Vencimento', 'Prazo'].map((h) => (
                  <th key={h} className="text-left text-xs text-gray-500 px-4 py-2.5 font-medium">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {(health?.expiring_contracts ?? []).map((c: any) => (
                <tr
                  key={c.id}
                  onClick={() => onSelectClient(c.id)}
                  className="border-b border-gray-800/50 hover:bg-gray-800/40 cursor-pointer"
                >
                  <td className="px-4 py-2.5 text-sm text-gray-200">{c.name}</td>
                  <td className="px-4 py-2.5"><Badge plan={c.plan} /></td>
                  <td className="px-4 py-2.5 text-xs text-amber-400 font-semibold">R$ {fmt(c.monthly_value)}</td>
                  <td className="px-4 py-2.5 text-xs text-gray-400">{fmtDate(c.contract_end)}</td>
                  <td className="px-4 py-2.5">
                    <span className={`text-xs font-semibold ${Number(c.days_to_end) <= 0 ? 'text-red-400' : Number(c.days_to_end) <= 15 ? 'text-amber-400' : 'text-sky-400'}`}>
                      {Number(c.days_to_end) <= 0 ? `Vencido há ${Math.abs(Number(c.days_to_end))}d` : `${c.days_to_end} dias`}
                    </span>
                  </td>
                </tr>
              ))}
              {(health?.expiring_contracts ?? []).length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-gray-500 text-xs">
                    Nenhum contrato vencendo nos próximos 45 dias.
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
