'use client';
import { useCallback, useEffect, useState } from 'react';
import { Clock, Monitor, RefreshCw, Rocket, Sparkles } from 'lucide-react';
import { apiFetch } from '@/lib/auth';
import { Badge, fmtDate } from './admin-shared';
import { formatIntBR } from '@/lib/utils';

interface TrialsTabProps {
  onSelectClient: (clientId: string) => void;
  onRefreshAll: () => void;
}

export function TrialsTab({ onSelectClient, onRefreshAll }: TrialsTabProps) {
  const [trials, setTrials] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<any[]>('/api/admin/trials');
      setTrials(Array.isArray(res) ? res : []);
    } catch {
      setTrials([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const suspendClient = async (id: string, name: string) => {
    if (!window.confirm(`Suspender a conta em trial "${name}"?`)) return;
    setBusyId(id);
    setNotice(null);
    try {
      await apiFetch(`/api/admin/clients/${id}`, { method: 'DELETE' });
      setNotice({ ok: true, text: `Conta "${name}" suspensa com sucesso.` });
      await load();
      onRefreshAll();
    } catch (e: any) {
      setNotice({ ok: false, text: e?.message || 'Erro ao suspender conta.' });
    } finally {
      setBusyId(null);
    }
  };

  const activeCount = trials.filter((t) => t.trial_status === 'active').length;
  const expiredCount = trials.filter((t) => t.trial_status === 'expired').length;

  return (
    <div className="p-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-white flex items-center gap-2">
            <Rocket size={18} className="text-amber-400" /> Funil de Pilotos &amp; Trials (14 dias)
          </h1>
          <p className="text-xs text-gray-500 mt-0.5">
            Acompanhe contas em avaliação, engajamento de endpoints instalados e converta em contratos pagos.
          </p>
        </div>
        <button
          onClick={load}
          className="px-3 py-2 rounded-lg bg-gray-900 border border-gray-800 hover:border-gray-700 text-xs text-gray-300 flex items-center gap-1.5"
        >
          <RefreshCw size={12} className={loading ? 'animate-spin' : ''} /> Atualizar
        </button>
      </div>

      {notice && (
        <div className={`px-4 py-2.5 rounded-xl text-xs border ${notice.ok ? 'bg-[#00965E]/15 border-[#00965E]/40 text-emerald-300' : 'bg-red-500/10 border-red-500/30 text-red-300'}`}>
          {notice.text}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-gray-900 border border-gray-800 rounded-xl p-4">
          <p className="text-xs text-gray-500">Em Avaliação Ativa</p>
          <p className="text-2xl font-bold text-[#5DCAA5] mt-1 tabular-nums">{formatIntBR(activeCount)}</p>
        </div>
        <div className="bg-gray-900 border border-gray-800 rounded-xl p-4">
          <p className="text-xs text-gray-500">Trials Expirados (&gt; 14d)</p>
          <p className="text-2xl font-bold text-red-400 mt-1 tabular-nums">{formatIntBR(expiredCount)}</p>
        </div>
        <div className="bg-gray-900 border border-gray-800 rounded-xl p-4">
          <p className="text-xs text-gray-500">Total no Funil</p>
          <p className="text-2xl font-bold text-amber-400 mt-1 tabular-nums">{formatIntBR(trials.length)}</p>
        </div>
      </div>

      <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr className="border-b border-gray-800">
                {['Empresa / Lead', 'Plano', 'Cadastro', 'Tempo de Trial', 'Endpoints', 'Status', 'Ações'].map((h) => (
                  <th key={h} className="text-left text-xs text-gray-500 px-4 py-3 font-medium">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {trials.map((t: any) => {
                const pct = Math.min(100, Math.round((Number(t.days_elapsed ?? 0) / 14) * 100));
                return (
                  <tr key={t.id} className="border-b border-gray-800/50 hover:bg-gray-800/40">
                    <td className="px-4 py-3">
                      <p className="text-sm text-gray-200 font-medium">{t.name}</p>
                      <p className="text-xs text-gray-500">{t.contact_email}</p>
                    </td>
                    <td className="px-4 py-3"><Badge plan={t.plan} /></td>
                    <td className="px-4 py-3 text-xs text-gray-400">{fmtDate(t.created_at)}</td>
                    <td className="px-4 py-3 w-44">
                      <div className="flex items-center justify-between text-[11px] mb-1">
                        <span className="text-gray-400 flex items-center gap-1"><Clock size={10} /> {t.days_elapsed}d / 14d</span>
                        <span className={t.days_remaining <= 3 ? 'text-red-400 font-semibold' : 'text-emerald-400'}>
                          {t.days_remaining > 0 ? `${t.days_remaining}d rest.` : 'Expirado'}
                        </span>
                      </div>
                      <div className="h-1.5 w-full bg-gray-800 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full ${t.days_remaining === 0 ? 'bg-red-500' : t.days_remaining <= 3 ? 'bg-amber-500' : 'bg-[#1D9E75]'}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs text-gray-300">
                      <span className="inline-flex items-center gap-1">
                        <Monitor size={12} className="text-sky-400" />
                        <span className="text-emerald-400 font-semibold">{t.machines_online ?? 0}</span>
                        <span className="text-gray-500">/{t.machines_count ?? 0}</span>
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span className={`text-xs px-2 py-0.5 rounded-full ${
                        t.trial_status === 'active'
                          ? 'bg-[#1D9E75]/15 text-emerald-400'
                          : t.trial_status === 'expired'
                          ? 'bg-red-500/15 text-red-400'
                          : 'bg-gray-700 text-gray-400'
                      }`}>
                        {t.trial_status === 'active' ? 'Ativo' : t.trial_status === 'expired' ? 'Expirado' : 'Suspenso'}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => onSelectClient(t.id)}
                          className="text-xs px-2.5 py-1 rounded-lg bg-[#EF9F27] hover:bg-[#F9CA72] text-[#050810] font-bold flex items-center gap-1"
                        >
                          <Sparkles size={11} /> Converter
                        </button>
                        {t.is_active ? (
                          <button
                            onClick={() => suspendClient(t.id, t.name)}
                            disabled={busyId === t.id}
                            className="text-xs px-2 py-1 rounded-lg border border-red-500/30 text-red-400 hover:bg-red-500/10 disabled:opacity-50"
                          >
                            Suspender
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {!loading && trials.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-gray-500 text-sm">
                    Nenhuma empresa em piloto/trial no momento.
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
