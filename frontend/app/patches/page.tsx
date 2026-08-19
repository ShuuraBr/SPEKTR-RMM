'use client';
import { useEffect, useState } from 'react';
import { Shield, Download, RefreshCw, AlertTriangle, CheckCircle, XCircle, Clock, Monitor, ChevronDown, ChevronUp, Play, Loader } from 'lucide-react';

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';

// ── Auth helper (injetado automaticamente) ──────────────────
function authFetch(url: string, opts: RequestInit = {}) {
  const token = typeof window !== 'undefined' ? localStorage.getItem('spektr_token') : null;
  return fetch(url, {
    ...opts,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(opts.headers ?? {}),
    },
  });
}
// ────────────────────────────────────────────────────────────

interface PatchSummary {
  id: string; hostname: string; status: string;
  total_patches: number; critical: number; important: number; moderate: number; low: number;
}
interface Patch {
  id: string; machine_id: string; hostname: string; kb_number: string;
  title: string; severity: string; size_mb: number; category: string; detected_at: string;
}
interface PatchJob {
  id: string; name: string; status: string; created_at: string;
  total: number; success: number; errors: number; pending: number; reboot_required: number;
}
interface PatchResult {
  id: string; machine_id: string; hostname: string; kb_number: string;
  status: string; output: string; exit_code: number; reboot_required: number; installed_at: string;
}

export default function PatchesPage() {
  const [summary, setSummary]       = useState<PatchSummary[]>([]);
  const [patches, setPatches]       = useState<Patch[]>([]);
  const [jobs, setJobs]             = useState<PatchJob[]>([]);
  const [loading, setLoading]       = useState(false);
  const [selectedMachine, setSelectedMachine] = useState('');
  const [selectedKBs, setSelectedKBs]         = useState<string[]>([]);
  const [expandedJob, setExpandedJob]         = useState<string|null>(null);
  const [jobResults, setJobResults]           = useState<PatchResult[]>([]);
  const [installing, setInstalling]           = useState(false);
  const [tab, setTab]               = useState<'summary'|'patches'|'jobs'>('summary');

  useEffect(() => { fetchAll(); }, []);
  useEffect(() => {
    if (selectedMachine) fetchPatches(selectedMachine);
    else setPatches([]);
  }, [selectedMachine]);

  const fetchAll = async () => {
    setLoading(true);
    const [s, j] = await Promise.all([
      fetch(`${API}/api/patches/summary`).then(r => r.json()),
      fetch(`${API}/api/patches/jobs`).then(r => r.json()),
    ]);
    setSummary(Array.isArray(s) ? s : []);
    setJobs(Array.isArray(j) ? j : []);
    setLoading(false);
  };

  const fetchPatches = async (machineId: string) => {
    const data = await fetch(`${API}/api/patches?machine_id=${machineId}`).then(r => r.json());
    setPatches(Array.isArray(data) ? data : []);
  };

  const installPatches = async () => {
    if (!selectedMachine || !selectedKBs.length) return;
    setInstalling(true);
    const machine = summary.find(m => m.id === selectedMachine);
    await fetch(`${API}/api/patches/jobs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: `Patches ${machine?.hostname} — ${new Date().toLocaleString('pt-BR')}`,
        machine_ids: [selectedMachine],
        kb_numbers: selectedKBs,
      }),
    });
    setSelectedKBs([]);
    setInstalling(false);
    fetchAll();
  };

  const expandJob = async (jobId: string) => {
    if (expandedJob === jobId) { setExpandedJob(null); return; }
    setExpandedJob(jobId);
    const data = await fetch(`${API}/api/patches/jobs/${jobId}`).then(r => r.json());
    setJobResults(Array.isArray(data) ? data : []);
  };

  const severityColor = (s: string) => ({
    Critical:    'text-red-400 bg-red-500/10 border-red-500/30',
    Important:   'text-orange-400 bg-orange-500/10 border-orange-500/30',
    Moderate:    'text-yellow-400 bg-yellow-500/10 border-yellow-500/30',
    Low:         'text-blue-400 bg-blue-500/10 border-blue-500/30',
    Unspecified: 'text-gray-400 bg-gray-700/50 border-gray-600',
  }[s] ?? 'text-gray-400 bg-gray-700/50 border-gray-600');

  const severityIcon = (s: string) => {
    if (s === 'Critical' || s === 'Important') return <AlertTriangle size={11}/>;
    return <Shield size={11}/>;
  };

  const totalCritical = summary.reduce((a, m) => a + Number(m.critical ?? 0), 0);
  const totalImportant = summary.reduce((a, m) => a + Number(m.important ?? 0), 0);
  const totalPatches = summary.reduce((a, m) => a + Number(m.total_patches ?? 0), 0);
  const fmt = (d: string) => d ? new Date(d).toLocaleString('pt-BR') : '—';

  return (
    <div className="w-full space-y-5">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white flex items-center gap-2">
            <Shield size={20} className="text-amber-400"/> Patch Management
          </h1>
          <p className="text-gray-500 text-sm mt-0.5">Gestão de atualizações Windows em todo o parque</p>
        </div>
        <button onClick={fetchAll} className="flex items-center gap-2 px-3 py-2 bg-gray-800 hover:bg-gray-700 border border-gray-700 rounded-lg text-sm text-gray-300 transition-colors">
          <RefreshCw size={13} className={loading ? 'animate-spin' : ''}/> Atualizar
        </button>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-3 gap-4">
        {[
          { label: 'Total de Patches', value: totalPatches, color: 'text-white' },
          { label: 'Críticos', value: totalCritical, color: totalCritical > 0 ? 'text-red-400' : 'text-emerald-400' },
          { label: 'Importantes', value: totalImportant, color: totalImportant > 0 ? 'text-orange-400' : 'text-emerald-400' },
        ].map((k, i) => (
          <div key={i} className="bg-gray-900 border border-gray-800 rounded-xl p-4">
            <p className="text-xs text-gray-500 font-medium tracking-wider">{k.label}</p>
            <p className={`text-3xl font-bold mt-1 ${k.color}`}>{k.value}</p>
          </div>
        ))}
      </div>

      {/* Tabs */}
      <div className="flex gap-1 border-b border-gray-800">
        {([['summary', 'Resumo por Máquina'], ['patches', 'Instalar Patches'], ['jobs', `Histórico (${jobs.length})`]] as const).map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)}
            className={`px-4 py-2 text-sm transition-colors border-b-2 -mb-px ${tab === k ? 'border-amber-400 text-amber-400 font-medium' : 'border-transparent text-gray-500 hover:text-gray-300'}`}>{l}</button>
        ))}
      </div>

      {/* ── TAB SUMMARY ── */}
      {tab === 'summary' && (
        <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-800 text-gray-500 text-xs uppercase">
                <th className="text-left px-4 py-3">Máquina</th>
                <th className="text-left px-4 py-3">Status</th>
                <th className="text-center px-4 py-3">Total</th>
                <th className="text-center px-4 py-3">Críticos</th>
                <th className="text-center px-4 py-3">Importantes</th>
                <th className="text-center px-4 py-3">Moderados</th>
                <th className="text-center px-4 py-3">Baixos</th>
                <th className="text-right px-4 py-3">Ação</th>
              </tr>
            </thead>
            <tbody>
              {summary.map(m => (
                <tr key={m.id} className="border-b border-gray-800/50 hover:bg-white/5 transition-colors">
                  <td className="px-4 py-3 text-white font-medium flex items-center gap-2">
                    <Monitor size={13} className="text-gray-600"/>{m.hostname}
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
                    {Number(m.moderate) > 0 ? <span className="text-yellow-400">{m.moderate}</span> : <span className="text-gray-600">—</span>}
                  </td>
                  <td className="px-4 py-3 text-center">
                    {Number(m.low) > 0 ? <span className="text-blue-400">{m.low}</span> : <span className="text-gray-600">—</span>}
                  </td>
                  <td className="px-4 py-3 text-right">
                    {Number(m.total_patches) > 0 && (
                      <button onClick={() => { setSelectedMachine(m.id); setTab('patches'); }}
                        className="px-3 py-1.5 bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/30 text-amber-400 rounded-lg text-xs transition-colors">
                        Ver patches
                      </button>
                    )}
                    {Number(m.total_patches) === 0 && <span className="text-xs text-emerald-400">✓ Atualizado</span>}
                  </td>
                </tr>
              ))}
              {summary.length === 0 && (
                <tr><td colSpan={8} className="px-4 py-8 text-center text-gray-600">
                  Nenhum dado disponível. Aguarde o agente escanear as atualizações.
                </td></tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* ── TAB PATCHES ── */}
      {tab === 'patches' && (
        <div className="space-y-4">
          {/* Machine selector */}
          <div className="flex items-center gap-3 flex-wrap">
            <select value={selectedMachine} onChange={e => setSelectedMachine(e.target.value)}
              className="bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-gray-200 focus:outline-none focus:border-amber-500">
              <option value="">Selecione uma máquina...</option>
              {summary.filter(m => Number(m.total_patches) > 0).map(m => (
                <option key={m.id} value={m.id}>{m.hostname} ({m.total_patches} patches)</option>
              ))}
            </select>
            {selectedKBs.length > 0 && (
              <button onClick={installPatches} disabled={installing}
                className="flex items-center gap-2 px-4 py-2 bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/30 text-amber-400 rounded-lg text-sm font-medium transition-colors disabled:opacity-50">
                {installing ? <Loader size={13} className="animate-spin"/> : <Play size={13}/>}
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
              ✓ Nenhuma atualização pendente para esta máquina.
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
                          {selectedKBs.includes(p.kb_number) && <CheckCircle size={12} className="text-gray-950"/>}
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
                <Shield size={15} className="text-amber-400 flex-shrink-0"/>
                <div className="flex-1 min-w-0">
                  <div className="text-white font-medium text-sm">{job.name}</div>
                  <div className="text-gray-500 text-xs mt-0.5">{fmt(job.created_at)}</div>
                </div>
                <div className="flex items-center gap-3 text-xs flex-shrink-0">
                  {Number(job.success) > 0 && <span className="text-emerald-400">✓ {job.success}</span>}
                  {Number(job.errors) > 0 && <span className="text-red-400">✗ {job.errors}</span>}
                  {Number(job.pending) > 0 && <span className="text-amber-400 flex items-center gap-1"><Loader size={10} className="animate-spin"/>{job.pending}</span>}
                  {Number(job.reboot_required) > 0 && <span className="text-yellow-400">⚠ reboot</span>}
                  <span className="text-gray-600">{job.total} patches</span>
                  {expandedJob === job.id ? <ChevronUp size={13} className="text-gray-500"/> : <ChevronDown size={13} className="text-gray-500"/>}
                </div>
              </button>

              {expandedJob === job.id && (
                <div className="border-t border-gray-800">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-gray-800 text-gray-500 uppercase">
                        <th className="text-left px-5 py-2">Máquina</th>
                        <th className="text-left px-4 py-2">KB</th>
                        <th className="text-left px-4 py-2">Status</th>
                        <th className="text-left px-4 py-2">Exit</th>
                        <th className="text-left px-4 py-2">Reboot</th>
                        <th className="text-left px-4 py-2">Instalado em</th>
                      </tr>
                    </thead>
                    <tbody>
                      {jobResults.map((r, i) => (
                        <tr key={i} className="border-b border-gray-800/50 hover:bg-white/5">
                          <td className="px-5 py-3 text-gray-200 flex items-center gap-2"><Monitor size={11} className="text-gray-600"/>{r.hostname ?? r.machine_id}</td>
                          <td className="px-4 py-3 font-mono text-gray-400">KB{r.kb_number}</td>
                          <td className="px-4 py-3">
                            {r.status === 'success' ? <span className="flex items-center gap-1 text-emerald-400"><CheckCircle size={11}/>Instalado</span>
                              : r.status === 'error' ? <span className="flex items-center gap-1 text-red-400"><XCircle size={11}/>Erro</span>
                              : <span className="flex items-center gap-1 text-amber-400"><Clock size={11}/>Pendente</span>}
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

