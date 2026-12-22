'use client';
import { useEffect, useMemo, useState } from 'react';
import {
  Shield, RefreshCw, AlertTriangle, CheckCircle, XCircle, Clock, Monitor,
  ChevronDown, ChevronUp, Play, Loader, Package, Sparkles, Search, X, ArrowRight,
  CalendarClock, Trash2, Power,
} from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import MachineSelect from '@/components/MachineSelect';
import PatchRingsPanel from '@/components/PatchRingsPanel';
import { authFetch } from '@/lib/auth';

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';

interface PatchSummary {
  id: string; hostname: string; status: string;
  total_patches: number; critical: number; important: number; moderate: number; low: number;
  third_party_count?: number;
}
interface Patch {
  id: string; machine_id: string; hostname: string; kb_number: string;
  title: string; severity: string; size_mb: number; category: string; detected_at: string;
}
interface ThirdPartyPatch {
  id: string;
  machine_id: string;
  hostname: string;
  machine_status: string;
  package_id: string;
  name: string;
  installed_version: string | null;
  available_version: string | null;
  source: string;
  detected_at: string;
}
interface PatchJob {
  id: string; name: string; status: string; created_at: string;
  total: number; success: number; errors: number; pending: number; reboot_required: number;
}
interface PatchResult {
  id: string; machine_id: string; hostname: string; kb_number: string;
  status: string; output: string; exit_code: number; reboot_required: number; installed_at: string;
}
interface MaintenanceWindow {
  id: string; name: string; target_type: 'all' | 'group' | 'machine'; target_value: string | null;
  days_of_week: string; start_hour: number; start_minute: number; duration_minutes: number;
  action_type: 'winget_upgrade_all' | 'windows_update' | 'clean_temp' | 'reboot';
  allow_reboot: number; is_active: number; last_run_at: string | null;
}

const WEEKDAYS = [
  { id: 0, label: 'Dom' }, { id: 1, label: 'Seg' }, { id: 2, label: 'Ter' },
  { id: 3, label: 'Qua' }, { id: 4, label: 'Qui' }, { id: 5, label: 'Sex' }, { id: 6, label: 'Sáb' },
];

const MW_ACTION_LABELS: Record<string, string> = {
  winget_upgrade_all: 'Atualizar Apps 3rd-Party (Winget)',
  windows_update: 'Instalar Patches Windows (KBs)',
  clean_temp: 'Limpeza de Temporários & Cache',
  reboot: 'Reinicialização Programada',
};

export default function PatchesPage() {
  const { t } = useI18n();
  const [summary, setSummary] = useState<PatchSummary[]>([]);
  const [patches, setPatches] = useState<Patch[]>([]);
  const [thirdParty, setThirdParty] = useState<ThirdPartyPatch[]>([]);
  const [jobs, setJobs] = useState<PatchJob[]>([]);
  const [loading, setLoading] = useState(false);
  const [scanning3p, setScanning3p] = useState(false);
  const [selectedMachine, setSelectedMachine] = useState('');
  const [selectedKBs, setSelectedKBs] = useState<string[]>([]);
  const [selected3pKeys, setSelected3pKeys] = useState<string[]>([]); // `${machine_id}::${package_id}`
  const [tpSearch, setTpSearch] = useState('');
  const [expandedJob, setExpandedJob] = useState<string | null>(null);
  const [jobResults, setJobResults] = useState<PatchResult[]>([]);
  const [installing, setInstalling] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [tab, setTab] = useState<'summary' | 'patches' | 'thirdparty' | 'rings' | 'jobs' | 'maintenance'>('summary');
  const [windows, setWindows] = useState<MaintenanceWindow[]>([]);
  const [mwName, setMwName] = useState('');
  const [mwAction, setMwAction] = useState<'winget_upgrade_all' | 'windows_update' | 'clean_temp' | 'reboot'>('winget_upgrade_all');
  const [mwDays, setMwDays] = useState<number[]>([0]);
  const [mwHour, setMwHour] = useState(2);
  const [mwMinute, setMwMinute] = useState(0);
  const [mwAllowReboot, setMwAllowReboot] = useState(false);
  const [mwSaving, setMwSaving] = useState(false);
  const [mwRunningId, setMwRunningId] = useState<string | null>(null);

  const fetchAll = async () => {
    setLoading(true);
    try {
      const [s, j, tp, mw] = await Promise.all([
        authFetch(`${API}/api/patches/summary`).then(r => r.json()).catch(() => []),
        authFetch(`${API}/api/patches/jobs`).then(r => r.json()).catch(() => []),
        authFetch(`${API}/api/patches/third-party`).then(r => r.json()).catch(() => []),
        authFetch(`${API}/api/maintenance-windows`).then(r => r.json()).catch(() => []),
      ]);
      setSummary(Array.isArray(s) ? s : []);
      setJobs(Array.isArray(j) ? j : []);
      setThirdParty(Array.isArray(tp) ? tp : []);
      setWindows(Array.isArray(mw) ? mw : []);
    } finally {
      setLoading(false);
    }
  };

  const fetchPatches = async (machineId: string) => {
    const data = await authFetch(`${API}/api/patches?machine_id=${machineId}`).then(r => r.json()).catch(() => []);
    setPatches(Array.isArray(data) ? data : []);
  };

  useEffect(() => { fetchAll(); }, []);
  useEffect(() => {
    if (selectedMachine) fetchPatches(selectedMachine);
    else setPatches([]);
  }, [selectedMachine]);

  const installPatches = async () => {
    if (!selectedMachine || !selectedKBs.length) return;
    setInstalling(true);
    setFeedback(null);
    try {
      const machine = summary.find(m => m.id === selectedMachine);
      const res = await authFetch(`${API}/api/patches/jobs`, {
        method: 'POST',
        body: JSON.stringify({
          name: `Patches ${machine?.hostname} — ${new Date().toLocaleString('pt-BR')}`,
          machine_ids: [selectedMachine],
          kb_numbers: selectedKBs,
        }),
      });
      const data = await res.json().catch(() => ({}));
      const queued = Number(data.queued_count ?? 0);
      setFeedback(
        queued > 0
          ? `Patch enfileirado na Fila Offline para ${machine?.hostname} — será aplicado automaticamente ao ligar.`
          : `Instalação de ${selectedKBs.length} patch(es) iniciada em ${machine?.hostname}.`
      );
      setSelectedKBs([]);
      await fetchAll();
    } finally {
      setInstalling(false);
    }
  };

  const scanThirdPartyNow = async () => {
    const targetIds = selectedMachine ? [selectedMachine] : summary.map(m => m.id);
    if (!targetIds.length) return;
    setScanning3p(true);
    setFeedback(null);
    try {
      const res = await authFetch(`${API}/api/patches/third-party/scan`, {
        method: 'POST',
        body: JSON.stringify({ machine_ids: targetIds }),
      });
      const data = await res.json().catch(() => ({}));
      setFeedback(
        `Varredura Winget disparada: ${data.delivered_count ?? 0} online agora · ${data.queued_count ?? 0} offline na fila. Aguarde ~15s e clique em Atualizar.`
      );
    } finally {
      setScanning3p(false);
    }
  };

  const upgradeSelectedThirdParty = async () => {
    if (!selected3pKeys.length) return;
    setInstalling(true);
    setFeedback(null);
    try {
      // Agrupa pacotes selecionados por máquina
      const byMachine = new Map<string, string[]>();
      for (const k of selected3pKeys) {
        const [mid, pkg] = k.split('::');
        if (!mid || !pkg) continue;
        byMachine.set(mid, [...(byMachine.get(mid) ?? []), pkg]);
      }
      let totalDelivered = 0;
      let totalQueued = 0;
      for (const [mid, pkgs] of byMachine.entries()) {
        const m = summary.find(x => x.id === mid);
        const res = await authFetch(`${API}/api/patches/third-party/upgrade`, {
          method: 'POST',
          body: JSON.stringify({
            name: `3rd-Party ${m?.hostname ?? mid} (${pkgs.length} apps)`,
            machine_ids: [mid],
            package_ids: pkgs,
          }),
        });
        const data = await res.json().catch(() => ({}));
        totalDelivered += Number(data.delivered_count ?? 0);
        totalQueued += Number(data.queued_count ?? 0);
      }
      setFeedback(
        totalQueued > 0
          ? `Atualização Winget enviada: ${totalDelivered} online agora · ${totalQueued} offline enfileirada(s) para execução ao ligar.`
          : `Atualização silenciosa iniciada em ${totalDelivered} máquina(s) online!`
      );
      setSelected3pKeys([]);
      await fetchAll();
    } finally {
      setInstalling(false);
    }
  };

  const upgradeAllOnMachine = async (machineId: string) => {
    setInstalling(true);
    setFeedback(null);
    try {
      const m = summary.find(x => x.id === machineId);
      const res = await authFetch(`${API}/api/patches/third-party/upgrade`, {
        method: 'POST',
        body: JSON.stringify({
          name: `Atualizar Todos os Apps (Winget --all) — ${m?.hostname ?? machineId}`,
          machine_ids: [machineId],
          package_ids: ['*'],
        }),
      });
      const data = await res.json().catch(() => ({}));
      const queued = Number(data.queued_count ?? 0);
      setFeedback(
        queued > 0
          ? `Upgrade geral (--all) enfileirado na Fila Offline para ${m?.hostname}.`
          : `Upgrade geral silencioso (--all) iniciado em ${m?.hostname}!`
      );
      await fetchAll();
    } finally {
      setInstalling(false);
    }
  };

  const expandJob = async (jobId: string) => {
    if (expandedJob === jobId) { setExpandedJob(null); return; }
    setExpandedJob(jobId);
    const data = await authFetch(`${API}/api/patches/jobs/${jobId}`).then(r => r.json()).catch(() => []);
    setJobResults(Array.isArray(data) ? data : []);
  };

  const filteredThirdParty = useMemo(() => {
    const q = tpSearch.trim().toLowerCase();
    return thirdParty.filter(item => {
      if (selectedMachine && item.machine_id !== selectedMachine) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.package_id.toLowerCase().includes(q) ||
        item.hostname.toLowerCase().includes(q)
      );
    });
  }, [thirdParty, selectedMachine, tpSearch]);

  const severityColor = (s: string) => ({
    Critical:    'text-red-400 bg-red-500/10 border-red-500/30',
    Important:   'text-orange-400 bg-orange-500/10 border-orange-500/30',
    Moderate:    'text-yellow-400 bg-yellow-500/10 border-yellow-500/30',
    Low:         'text-blue-400 bg-blue-500/10 border-blue-500/30',
    Unspecified: 'text-gray-400 bg-gray-700/50 border-gray-600',
  }[s] ?? 'text-gray-400 bg-gray-700/50 border-gray-600');

  const severityIcon = (s: string) => {
    if (s === 'Critical' || s === 'Important') return <AlertTriangle size={11} />;
    return <Shield size={11} />;
  };

  const createMaintenanceWindow = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mwName.trim() || mwDays.length === 0) return;
    setMwSaving(true);
    try {
      const r = await authFetch(`${API}/api/maintenance-windows`, {
        method: 'POST',
        body: JSON.stringify({
          name: mwName.trim(),
          target_type: selectedMachine ? 'machine' : 'all',
          target_value: selectedMachine || undefined,
          days_of_week: mwDays,
          start_hour: mwHour,
          start_minute: mwMinute,
          duration_minutes: 120,
          action_type: mwAction,
          allow_reboot: mwAllowReboot,
        }),
      });
      const d = await r.json().catch(() => ({}));
      if (r.ok && d.ok) {
        setMwName('');
        setFeedback('Janela de manutenção criada e agendada (horário de Brasília).');
        fetchAll();
      } else {
        setFeedback(`Erro: ${d.error || 'falha ao criar janela'}`);
      }
    } finally {
      setMwSaving(false);
    }
  };

  const toggleMaintenanceWindow = async (w: MaintenanceWindow) => {
    const next = !w.is_active;
    const r = await authFetch(`${API}/api/maintenance-windows/${w.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ is_active: next }),
    });
    if (r.ok) {
      setWindows(prev => prev.map(item => (item.id === w.id ? { ...item, is_active: next ? 1 : 0 } : item)));
    }
  };

  const deleteMaintenanceWindow = async (w: MaintenanceWindow) => {
    if (!window.confirm(`Excluir janela de manutenção "${w.name}"?`)) return;
    const r = await authFetch(`${API}/api/maintenance-windows/${w.id}`, { method: 'DELETE' });
    if (r.ok) setWindows(prev => prev.filter(item => item.id !== w.id));
  };

  const runMaintenanceNow = async (w: MaintenanceWindow) => {
    setMwRunningId(w.id);
    try {
      const r = await authFetch(`${API}/api/maintenance-windows/${w.id}/run-now`, { method: 'POST', body: '{}' });
      const d = await r.json().catch(() => ({}));
      if (r.ok && d.ok) {
        setFeedback(`Janela "${w.name}" disparada: ${d.machines} alvos (${d.delivered} online, ${d.queued} na fila offline).`);
        fetchAll();
      } else {
        setFeedback(`Erro ao executar janela: ${d.error || 'falha'}`);
      }
    } finally {
      setMwRunningId(null);
    }
  };

  const totalCritical = summary.reduce((a, m) => a + Number(m.critical ?? 0), 0);
  const totalImportant = summary.reduce((a, m) => a + Number(m.important ?? 0), 0);
  const totalPatches = summary.reduce((a, m) => a + Number(m.total_patches ?? 0), 0);
  const totalThirdParty = thirdParty.length;
  const fmt = (d: string) => d ? new Date(d).toLocaleString('pt-BR') : '—';

  return (
    <div className="w-full space-y-5">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white flex items-center gap-2">
            <Shield size={20} className="text-amber-400" /> {t('patches.title', 'Gerenciamento de Patches')}
          </h1>
          <p className="text-gray-500 text-sm mt-0.5">
            {t('patches.subtitle', 'Windows Update + Apps de Terceiros (Winget) com fila automática offline')}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={scanThirdPartyNow} disabled={scanning3p}
            className="flex items-center gap-2 px-3 py-2 bg-blue-500/15 hover:bg-blue-500/25 border border-blue-500/30 rounded-lg text-sm text-blue-300 transition-colors disabled:opacity-50">
            {scanning3p ? <Loader size={13} className="animate-spin" /> : <Sparkles size={13} />}
            Escanear Apps (Winget)
          </button>
          <button onClick={fetchAll} className="flex items-center gap-2 px-3 py-2 bg-gray-800 hover:bg-gray-700 border border-gray-700 rounded-lg text-sm text-gray-300 transition-colors">
            <RefreshCw size={13} className={loading ? 'animate-spin' : ''} /> {t('ui.refresh', 'Atualizar')}
          </button>
        </div>
      </div>

      {/* Feedback */}
      {feedback && (
        <div className="flex items-center justify-between gap-3 bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 px-4 py-3 rounded-xl text-sm">
          <span>{feedback}</span>
          <button onClick={() => setFeedback(null)} className="text-emerald-400 hover:text-emerald-200"><X size={14} /></button>
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'Patches Windows', value: totalPatches, color: 'text-white' },
          { label: 'Críticos (OS)', value: totalCritical, color: totalCritical > 0 ? 'text-red-400' : 'text-emerald-400' },
          { label: 'Importantes (OS)', value: totalImportant, color: totalImportant > 0 ? 'text-orange-400' : 'text-emerald-400' },
          { label: 'Apps 3rd-Party Desatualizados', value: totalThirdParty, color: totalThirdParty > 0 ? 'text-blue-400' : 'text-emerald-400' },
        ].map((k, i) => (
          <div key={i} className="bg-gray-900 border border-gray-800 rounded-xl p-4">
            <p className="text-xs text-gray-500 font-medium tracking-wider">{k.label}</p>
            <p className={`text-3xl font-bold mt-1 ${k.color}`}>{k.value}</p>
          </div>
        ))}
      </div>

      {/* Tabs */}
      <div className="flex gap-1 border-b border-gray-800 overflow-x-auto">
        {([
          ['summary', 'Resumo por Máquina'],
          ['thirdparty', `Apps de Terceiros (${totalThirdParty})`],
          ['patches', 'Windows Update (KBs)'],
          ['rings', 'Anéis & Rollouts'],
          ['maintenance', `Janelas de Manutenção (${windows.length})`],
          ['jobs', `Histórico (${jobs.length})`],
        ] as const).map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)}
            className={`px-4 py-2 text-sm whitespace-nowrap transition-colors border-b-2 -mb-px ${tab === k ? 'border-amber-400 text-amber-400 font-medium' : 'border-transparent text-gray-500 hover:text-gray-300'}`}>{l}</button>
        ))}
      </div>

      {/* ── TAB RINGS (Canary -> Pilot -> Production) ── */}
      {tab === 'rings' && <PatchRingsPanel />}

      {/* ── TAB SUMMARY ── */}
      {tab === 'summary' && (
        <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-800 text-gray-500 text-xs uppercase">
                <th className="text-left px-4 py-3">Máquina</th>
                <th className="text-left px-4 py-3">Status</th>
                <th className="text-center px-4 py-3">Windows KBs</th>
                <th className="text-center px-4 py-3">Críticos</th>
                <th className="text-center px-4 py-3">Importantes</th>
                <th className="text-center px-4 py-3">Apps 3rd-Party</th>
                <th className="text-right px-4 py-3">Ações</th>
              </tr>
            </thead>
            <tbody>
              {summary.map(m => {
                const tpCount = Number(m.third_party_count ?? 0);
                return (
                  <tr key={m.id} className="border-b border-gray-800/50 hover:bg-white/5 transition-colors">
                    <td className="px-4 py-3 text-white font-medium flex items-center gap-2">
                      <Monitor size={13} className="text-gray-600" />{m.hostname}
                    </td>
                    <td className="px-4 py-3">
                      <span className={`text-xs ${m.status === 'online' ? 'text-emerald-400' : 'text-gray-500'}`}>● {m.status}</span>
                    </td>
                    <td className="px-4 py-3 text-center">
                      <span className={`text-sm font-bold ${Number(m.total_patches) > 0 ? 'text-amber-400' : 'text-emerald-400'}`}>{m.total_patches ?? 0}</span>
                    </td>
                    <td className="px-4 py-3 text-center">
                      {Number(m.critical) > 0 ? <span className="text-red-400 font-bold">{m.critical}</span> : <span className="text-gray-600">—</span>}
                    </td>
                    <td className="px-4 py-3 text-center">
                      {Number(m.important) > 0 ? <span className="text-orange-400 font-bold">{m.important}</span> : <span className="text-gray-600">—</span>}
                    </td>
                    <td className="px-4 py-3 text-center">
                      <span className={`text-sm font-bold ${tpCount > 0 ? 'text-blue-400' : 'text-emerald-400'}`}>{tpCount}</span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex items-center justify-end gap-2">
                        {tpCount > 0 && (
                          <button onClick={() => { setSelectedMachine(m.id); setTab('thirdparty'); }}
                            className="px-2.5 py-1.5 bg-blue-500/15 hover:bg-blue-500/25 border border-blue-500/30 text-blue-300 rounded-lg text-xs transition-colors">
                            Apps ({tpCount})
                          </button>
                        )}
                        {Number(m.total_patches) > 0 && (
                          <button onClick={() => { setSelectedMachine(m.id); setTab('patches'); }}
                            className="px-2.5 py-1.5 bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/30 text-amber-400 rounded-lg text-xs transition-colors">
                            KBs ({m.total_patches})
                          </button>
                        )}
                        {Number(m.total_patches) === 0 && tpCount === 0 && (
                          <span className="text-xs text-emerald-400">✓ Atualizado</span>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {summary.length === 0 && (
                <tr><td colSpan={7} className="px-4 py-8 text-center text-gray-600">
                  Nenhum dado disponível. Aguarde o agente escanear as atualizações.
                </td></tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* ── TAB APPS DE TERCEIROS (WINGET) ── */}
      {tab === 'thirdparty' && (
        <div className="space-y-4">
          <div className="flex items-center gap-3 flex-wrap">
            <MachineSelect
              machines={summary.map(m => ({ id: m.id, hostname: `${m.hostname} (${m.third_party_count ?? 0} apps)`, status: m.status }))}
              value={selectedMachine || 'all'}
              onChange={val => setSelectedMachine(val === 'all' ? '' : val)}
              placeholder="Todas as máquinas"
              showAllOption={true}
            />
            <div className="relative flex-1 min-w-[200px]">
              <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
              <input
                value={tpSearch}
                onChange={e => setTpSearch(e.target.value)}
                placeholder="Filtrar por app, ID ou máquina (Chrome, Adobe, 7-Zip...)"
                className="w-full bg-gray-900 border border-gray-800 rounded-lg pl-8 pr-3 py-2 text-sm text-gray-200 focus:outline-none focus:border-amber-500"
              />
            </div>
            {selected3pKeys.length > 0 && (
              <button onClick={upgradeSelectedThirdParty} disabled={installing}
                className="flex items-center gap-2 px-4 py-2 bg-amber-500 hover:bg-amber-400 text-gray-950 rounded-lg text-sm font-semibold transition-colors disabled:opacity-50">
                {installing ? <Loader size={13} className="animate-spin" /> : <Play size={13} />}
                Atualizar {selected3pKeys.length} app{selected3pKeys.length !== 1 ? 's' : ''}
              </button>
            )}
            {selectedMachine && (
              <button onClick={() => upgradeAllOnMachine(selectedMachine)} disabled={installing}
                className="flex items-center gap-2 px-3 py-2 bg-blue-500/20 hover:bg-blue-500/30 border border-blue-500/30 text-blue-300 rounded-lg text-xs font-medium transition-colors disabled:opacity-50">
                <Package size={13} /> Atualizar Tudo (--all)
              </button>
            )}
          </div>

          {filteredThirdParty.length === 0 ? (
            <div className="bg-gray-900 border border-gray-800 rounded-xl p-10 text-center space-y-2">
              <p className="text-emerald-400 text-sm">✓ Nenhum aplicativo de terceiros desatualizado detectado no filtro atual.</p>
              <p className="text-gray-500 text-xs">Clique em &quot;Escanear Apps (Winget)&quot; no topo para varrer o parque agora.</p>
            </div>
          ) : (
            <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
              <div className="flex items-center justify-between px-4 py-2.5 border-b border-gray-800 bg-gray-950/40 text-xs text-gray-400">
                <span>{filteredThirdParty.length} atualização(ões) de softwares de terceiros detectada(s)</span>
                <button
                  onClick={() => {
                    const allKeys = filteredThirdParty.map(x => `${x.machine_id}::${x.package_id}`);
                    setSelected3pKeys(selected3pKeys.length === allKeys.length ? [] : allKeys);
                  }}
                  className="text-amber-400 hover:text-amber-300">
                  {selected3pKeys.length === filteredThirdParty.length ? 'Desmarcar todos' : 'Selecionar todos'}
                </button>
              </div>
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-gray-800 text-gray-500 text-xs uppercase">
                    <th className="text-left px-4 py-3 w-8"></th>
                    <th className="text-left px-4 py-3">Máquina</th>
                    <th className="text-left px-4 py-3">Aplicativo</th>
                    <th className="text-left px-4 py-3">Package ID</th>
                    <th className="text-left px-4 py-3">Versão</th>
                    <th className="text-left px-4 py-3">Detectado</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredThirdParty.map(item => {
                    const key = `${item.machine_id}::${item.package_id}`;
                    const checked = selected3pKeys.includes(key);
                    return (
                      <tr key={item.id}
                        onClick={() => setSelected3pKeys(prev => prev.includes(key) ? prev.filter(x => x !== key) : [...prev, key])}
                        className="border-b border-gray-800/50 hover:bg-white/5 transition-colors cursor-pointer">
                        <td className="px-4 py-3">
                          <div className={`w-4 h-4 rounded border flex items-center justify-center transition-colors ${checked ? 'bg-amber-500 border-amber-500' : 'border-gray-600'}`}>
                            {checked && <CheckCircle size={12} className="text-gray-950" />}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-gray-200">
                          <div className="flex items-center gap-1.5">
                            <span className={`w-1.5 h-1.5 rounded-full ${item.machine_status === 'online' ? 'bg-emerald-400' : 'bg-blue-400'}`} />
                            <span className="font-medium">{item.hostname}</span>
                          </div>
                        </td>
                        <td className="px-4 py-3 text-white font-medium">{item.name}</td>
                        <td className="px-4 py-3 font-mono text-xs text-amber-300/90">{item.package_id}</td>
                        <td className="px-4 py-3 text-xs">
                          <span className="text-gray-400 font-mono">{item.installed_version || '?'}</span>
                          <ArrowRight size={11} className="inline mx-1.5 text-gray-600" />
                          <span className="text-emerald-400 font-mono font-semibold">{item.available_version}</span>
                        </td>
                        <td className="px-4 py-3 text-gray-500 text-xs">{fmt(item.detected_at)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ── TAB PATCHES WINDOWS ── */}
      {tab === 'patches' && (
        <div className="space-y-4">
          <div className="flex items-center gap-3 flex-wrap">
            <MachineSelect
              machines={summary.map(m => ({ id: m.id, hostname: `${m.hostname} (${m.total_patches} patches)`, status: m.status }))}
              value={selectedMachine}
              onChange={val => setSelectedMachine(val === 'all' ? '' : val)}
              placeholder={t('patches.select_machine_ph', 'Selecione uma máquina...')}
              showAllOption={false}
            />
            {selectedKBs.length > 0 && (
              <button onClick={installPatches} disabled={installing}
                className="flex items-center gap-2 px-4 py-2 bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/30 text-amber-400 rounded-lg text-sm font-medium transition-colors disabled:opacity-50">
                {installing ? <Loader size={13} className="animate-spin" /> : <Play size={13} />}
                Instalar {selectedKBs.length} patch{selectedKBs.length !== 1 ? 'es' : ''}
              </button>
            )}
            {patches.length > 0 && (
              <button onClick={() => setSelectedKBs(selectedKBs.length === patches.length ? [] : patches.map(p => p.kb_number))}
                className="text-xs text-amber-400 hover:text-amber-300 ml-auto">
                {selectedKBs.length === patches.length ? 'Desmarcar todos' : 'Selecionar todos'}
              </button>
            )}
          </div>

          {selectedMachine && patches.length === 0 && (
            <div className="bg-gray-900 border border-gray-800 rounded-xl p-10 text-center text-emerald-400">
              ✓ Nenhuma atualização do Windows pendente para esta máquina.
            </div>
          )}

          {patches.length > 0 && (
            <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-gray-800 text-gray-500 text-xs uppercase">
                    <th className="text-left px-4 py-3 w-8"></th>
                    <th className="text-left px-4 py-3">KB</th>
                    <th className="text-left px-4 py-3">Título</th>
                    <th className="text-left px-4 py-3">Severidade</th>
                    <th className="text-left px-4 py-3">Categoria</th>
                    <th className="text-left px-4 py-3">Tamanho</th>
                    <th className="text-left px-4 py-3">Detectado</th>
                  </tr>
                </thead>
                <tbody>
                  {patches.map(p => (
                    <tr key={p.id} className="border-b border-gray-800/50 hover:bg-white/5 transition-colors cursor-pointer"
                      onClick={() => setSelectedKBs(ids => ids.includes(p.kb_number) ? ids.filter(x => x !== p.kb_number) : [...ids, p.kb_number])}>
                      <td className="px-4 py-3">
                        <div className={`w-4 h-4 rounded border flex items-center justify-center transition-colors ${selectedKBs.includes(p.kb_number) ? 'bg-amber-500 border-amber-500' : 'border-gray-600'}`}>
                          {selectedKBs.includes(p.kb_number) && <CheckCircle size={12} className="text-gray-950" />}
                        </div>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-gray-300">KB{p.kb_number}</td>
                      <td className="px-4 py-3 text-gray-200 max-w-xs truncate">{p.title}</td>
                      <td className="px-4 py-3">
                        <span className={`flex items-center gap-1 px-2 py-0.5 rounded-full text-xs border w-fit ${severityColor(p.severity)}`}>
                          {severityIcon(p.severity)}{p.severity ?? 'Unspecified'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-gray-500 text-xs">{p.category ?? '—'}</td>
                      <td className="px-4 py-3 text-gray-500 text-xs">{p.size_mb ? `${p.size_mb} MB` : '—'}</td>
                      <td className="px-4 py-3 text-gray-500 text-xs">{fmt(p.detected_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {!selectedMachine && (
            <div className="bg-gray-900 border border-gray-800 rounded-xl p-10 text-center text-gray-600">
              Selecione uma máquina para ver os patches disponíveis.
            </div>
          )}
        </div>
      )}

      {/* ── TAB MAINTENANCE WINDOWS ── */}
      {tab === 'maintenance' && (
        <div className="space-y-4">
          <form onSubmit={createMaintenanceWindow} className="bg-gray-900 border border-gray-800 rounded-xl p-4 space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <CalendarClock size={16} className="text-[#00965E]" />
              <span>Nova Janela de Manutenção Agendada (Horário de Brasília)</span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <input
                value={mwName}
                onChange={e => setMwName(e.target.value)}
                placeholder="Ex: Patches Domingo Madrugada"
                required
                className="bg-gray-950 border border-gray-700 rounded-lg px-3 py-2 text-xs text-white"
              />
              <select
                value={mwAction}
                onChange={e => setMwAction(e.target.value as any)}
                className="bg-gray-950 border border-gray-700 rounded-lg px-3 py-2 text-xs text-white"
              >
                <option value="winget_upgrade_all">Atualizar Apps 3rd-Party (Winget)</option>
                <option value="windows_update">Instalar Patches Windows (KBs)</option>
                <option value="clean_temp">Limpeza de Temporários & Cache</option>
                <option value="reboot">Reinicialização Programada</option>
              </select>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={0}
                  max={23}
                  value={mwHour}
                  onChange={e => setMwHour(Number(e.target.value))}
                  className="w-20 bg-gray-950 border border-gray-700 rounded-lg px-2.5 py-2 text-xs text-white text-center font-mono"
                />
                <span className="text-gray-400 font-bold">:</span>
                <input
                  type="number"
                  min={0}
                  max={59}
                  value={mwMinute}
                  onChange={e => setMwMinute(Number(e.target.value))}
                  className="w-20 bg-gray-950 border border-gray-700 rounded-lg px-2.5 py-2 text-xs text-white text-center font-mono"
                />
              </div>
              <label className="flex items-center gap-2 text-xs text-gray-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={mwAllowReboot}
                  onChange={e => setMwAllowReboot(e.target.checked)}
                  className="rounded border-gray-600"
                />
                Permitir reinicialização automática
              </label>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap gap-1.5">
                {WEEKDAYS.map(d => {
                  const active = mwDays.includes(d.id);
                  return (
                    <button
                      type="button"
                      key={d.id}
                      onClick={() => setMwDays(prev => active ? prev.filter(x => x !== d.id) : [...prev, d.id].sort())}
                      className={`px-2.5 py-1 rounded-lg text-xs border transition-colors ${
                        active
                          ? 'bg-[#0E2E9B] border-blue-500 text-white font-semibold'
                          : 'bg-gray-950 border-gray-700 text-gray-400 hover:text-white'
                      }`}
                    >
                      {d.label}
                    </button>
                  );
                })}
              </div>
              <button
                type="submit"
                disabled={mwSaving || !mwName.trim() || mwDays.length === 0}
                className="px-4 py-2 rounded-lg bg-[#00965E] hover:bg-emerald-600 text-xs font-semibold text-white disabled:opacity-40"
              >
                {mwSaving ? 'Salvando...' : 'Agendar Janela'}
              </button>
            </div>
          </form>

          <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-gray-800 text-gray-500 uppercase">
                  <th className="text-left px-4 py-3">Janela</th>
                  <th className="text-left px-4 py-3">Ação</th>
                  <th className="text-left px-4 py-3">Agendamento</th>
                  <th className="text-left px-4 py-3">Última Execução</th>
                  <th className="text-right px-4 py-3">Controles</th>
                </tr>
              </thead>
              <tbody>
                {windows.length === 0 ? (
                  <tr><td colSpan={5} className="px-4 py-8 text-center text-gray-500">Nenhuma janela de manutenção agendada ainda.</td></tr>
                ) : (
                  windows.map(w => (
                    <tr key={w.id} className="border-b border-gray-800/50 hover:bg-white/5">
                      <td className="px-4 py-3 text-white font-medium">
                        <div className="flex items-center gap-2">
                          <span className={`w-2 h-2 rounded-full ${w.is_active ? 'bg-[#00965E]' : 'bg-gray-600'}`} />
                          <span>{w.name}</span>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-gray-300">
                        {MW_ACTION_LABELS[w.action_type] || w.action_type}
                        {w.allow_reboot ? <span className="ml-1.5 text-[10px] text-amber-400">(Reboot ON)</span> : null}
                      </td>
                      <td className="px-4 py-3 font-mono text-blue-300">
                        {String(w.days_of_week).split(',').map(d => WEEKDAYS[Number(d)]?.label || d).join(', ')} ·{' '}
                        {String(w.start_hour).padStart(2, '0')}:{String(w.start_minute).padStart(2, '0')}
                      </td>
                      <td className="px-4 py-3 text-gray-400">{w.last_run_at ? fmt(w.last_run_at) : 'Aguardando'}</td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            onClick={() => runMaintenanceNow(w)}
                            disabled={mwRunningId === w.id}
                            className="px-2.5 py-1 rounded bg-[#0E2E9B] hover:bg-blue-800 text-white flex items-center gap-1 disabled:opacity-40"
                          >
                            <Play size={10} /> {mwRunningId === w.id ? 'Executando...' : 'Rodar agora'}
                          </button>
                          <button
                            onClick={() => toggleMaintenanceWindow(w)}
                            className={`p-1.5 rounded border ${w.is_active ? 'bg-[#00965E]/20 border-[#00965E]/40 text-emerald-300' : 'bg-gray-800 border-gray-700 text-gray-400'}`}
                            title={w.is_active ? 'Pausar janela' : 'Ativar janela'}
                          >
                            <Power size={11} />
                          </button>
                          <button
                            onClick={() => deleteMaintenanceWindow(w)}
                            className="p-1.5 rounded bg-gray-800 hover:bg-red-600 border border-gray-700 text-gray-400 hover:text-white"
                            title="Excluir janela"
                          >
                            <Trash2 size={11} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ── TAB JOBS ── */}
      {tab === 'jobs' && (
        <div className="space-y-3">
          {jobs.length === 0 && (
            <div className="bg-gray-900 border border-gray-800 rounded-xl p-10 text-center text-gray-600">
              Nenhuma instalação realizada ainda.
            </div>
          )}
          {jobs.map(job => (
            <div key={job.id} className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
              <button onClick={() => expandJob(job.id)} className="w-full flex items-center gap-3 px-5 py-4 hover:bg-white/5 transition-colors text-left">
                <Shield size={15} className="text-amber-400 flex-shrink-0" />
                <div className="flex-1 min-w-0">
                  <div className="text-white font-medium text-sm">{job.name}</div>
                  <div className="text-gray-500 text-xs mt-0.5">{fmt(job.created_at)}</div>
                </div>
                <div className="flex items-center gap-3 text-xs flex-shrink-0">
                  {Number(job.success) > 0 && <span className="text-emerald-400">✓ {job.success}</span>}
                  {Number(job.errors) > 0 && <span className="text-red-400">✗ {job.errors}</span>}
                  {Number(job.pending) > 0 && <span className="text-amber-400 flex items-center gap-1"><Loader size={10} className="animate-spin" />{job.pending}</span>}
                  {Number(job.reboot_required) > 0 && <span className="text-yellow-400">⚠ reboot</span>}
                  <span className="text-gray-600">{job.total} itens</span>
                  {expandedJob === job.id ? <ChevronUp size={13} className="text-gray-500" /> : <ChevronDown size={13} className="text-gray-500" />}
                </div>
              </button>

              {expandedJob === job.id && (
                <div className="border-t border-gray-800">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-gray-800 text-gray-500 uppercase">
                        <th className="text-left px-5 py-2">Máquina</th>
                        <th className="text-left px-4 py-2">KB / Pacote</th>
                        <th className="text-left px-4 py-2">Status</th>
                        <th className="text-left px-4 py-2">Exit</th>
                        <th className="text-left px-4 py-2">Reboot</th>
                        <th className="text-left px-4 py-2">Instalado em</th>
                      </tr>
                    </thead>
                    <tbody>
                      {jobResults.map((r, i) => (
                        <tr key={i} className="border-b border-gray-800/50 hover:bg-white/5">
                          <td className="px-5 py-3 text-gray-200 flex items-center gap-2"><Monitor size={11} className="text-gray-600" />{r.hostname ?? r.machine_id}</td>
                          <td className="px-4 py-3 font-mono text-gray-400">
                            {/^\d+$/.test(String(r.kb_number)) ? `KB${r.kb_number}` : r.kb_number}
                          </td>
                          <td className="px-4 py-3">
                            {r.status === 'success' ? <span className="flex items-center gap-1 text-emerald-400"><CheckCircle size={11} />Instalado</span>
                              : r.status === 'error' ? <span className="flex items-center gap-1 text-red-400"><XCircle size={11} />Erro</span>
                              : <span className="flex items-center gap-1 text-amber-400"><Clock size={11} />Pendente</span>}
                          </td>
                          <td className="px-4 py-3 text-gray-500">{r.exit_code ?? '—'}</td>
                          <td className="px-4 py-3">{r.reboot_required ? <span className="text-yellow-400">⚠ Sim</span> : <span className="text-gray-600">Não</span>}</td>
                          <td className="px-4 py-3 text-gray-500">{fmt(r.installed_at)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
