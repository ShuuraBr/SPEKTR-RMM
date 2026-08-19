'use client';
import { useEffect, useState } from 'react';
import { Package, Plus, X, Upload, Link, CheckCircle, XCircle, Clock, Loader, ChevronDown, ChevronUp, Monitor } from 'lucide-react';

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

interface Machine { id: string; hostname: string; os_name: string; status: string; }
interface Job {
  id: string; name: string; source_type: string; source_url: string; args: string;
  created_at: string; total: number; success: number; errors: number; pending: number;
}
interface Target { id: number; machine_id: string; hostname: string; status: string; exit_code: number; error_msg: string; started_at: string; finished_at: string; }

export default function DeployPage() {
  const [machines, setMachines]   = useState<Machine[]>([]);
  const [jobs, setJobs]           = useState<Job[]>([]);
  const [showForm, setShowForm]   = useState(false);
  const [expanded, setExpanded]   = useState<string|null>(null);
  const [targets, setTargets]     = useState<Target[]>([]);
  const [loading, setLoading]     = useState(false);

  const [form, setForm] = useState({
    name: '', source_type: 'url', source_url: '', args: '',
    machine_ids: [] as string[],
  });

  useEffect(() => {
    fetchMachines();
    fetchJobs();
  }, []);

  const fetchMachines = () =>
    fetch(`${API}/api/machines`).then(r => r.json()).then(d => setMachines(Array.isArray(d) ? d : []));

  const fetchJobs = () =>
    fetch(`${API}/api/deploy`).then(r => r.json()).then(d => setJobs(Array.isArray(d) ? d : []));

  const toggleMachine = (id: string) => {
    setForm(f => ({
      ...f,
      machine_ids: f.machine_ids.includes(id)
        ? f.machine_ids.filter(m => m !== id)
        : [...f.machine_ids, id],
    }));
  };

  const toggleAll = () => {
    const online = machines.filter(m => m.status === 'online').map(m => m.id);
    setForm(f => ({ ...f, machine_ids: f.machine_ids.length === online.length ? [] : online }));
  };

  const submit = async () => {
    if (!form.name || !form.source_url || form.machine_ids.length === 0) return;
    setLoading(true);
    try {
      await fetch(`${API}/api/deploy`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      setForm({ name: '', source_type: 'url', source_url: '', args: '', machine_ids: [] });
      setShowForm(false);
      await fetchJobs();
    } finally { setLoading(false); }
  };

  const expandJob = async (jobId: string) => {
    if (expanded === jobId) { setExpanded(null); return; }
    setExpanded(jobId);
    const res = await fetch(`${API}/api/deploy/${jobId}`);
    const data = await res.json();
    setTargets(Array.isArray(data) ? data : []);
  };

  const statusIcon = (s: string) => {
    if (s === 'success')     return <CheckCircle size={14} className="text-emerald-400"/>;
    if (s === 'error')       return <XCircle size={14} className="text-red-400"/>;
    if (s === 'installing')  return <Loader size={14} className="text-amber-400 animate-spin"/>;
    if (s === 'downloading') return <Loader size={14} className="text-blue-400 animate-spin"/>;
    return <Clock size={14} className="text-gray-500"/>;
  };

  const statusLabel = (s: string) => ({
    success: 'Instalado', error: 'Erro', installing: 'Instalando',
    downloading: 'Baixando', pending: 'Aguardando',
  }[s] ?? s);

  const statusColor = (s: string) => ({
    success: 'text-emerald-400', error: 'text-red-400',
    installing: 'text-amber-400', downloading: 'text-blue-400', pending: 'text-gray-500',
  }[s] ?? 'text-gray-400');

  const onlineMachines = machines.filter(m => m.status === 'online');

  return (
    <div className="w-full space-y-6">

      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white flex items-center gap-2">
            <Package size={20} className="text-amber-400"/> Deploy de Software
          </h1>
          <p className="text-gray-500 text-sm mt-0.5">Instale softwares remotamente em múltiplas máquinas</p>
        </div>
        <button onClick={() => setShowForm(v => !v)}
          className="flex items-center gap-2 px-4 py-2 bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/30 text-amber-400 rounded-lg text-sm font-medium transition-colors">
          {showForm ? <X size={14}/> : <Plus size={14}/>}
          {showForm ? 'Cancelar' : 'Novo deploy'}
        </button>
      </div>

      {/* Formulário */}
      {showForm && (
        <div className="bg-gray-900 border border-gray-800 rounded-xl p-5 space-y-4">
          <h2 className="text-white font-semibold text-sm">Configurar deploy</h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="text-xs text-gray-500 mb-1.5 block">Nome do pacote</label>
              <input value={form.name} onChange={e => setForm(f => ({...f, name: e.target.value}))}
                placeholder="Ex: Chrome 120, 7-Zip 23..."
                className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-gray-200 focus:outline-none focus:border-amber-500"/>
            </div>
            <div>
              <label className="text-xs text-gray-500 mb-1.5 block">Origem</label>
              <div className="flex gap-2">
                {[['url','URL direta'],['upload','Upload']].map(([v,l]) => (
                  <button key={v} onClick={() => setForm(f => ({...f, source_type: v}))}
                    className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs transition-colors ${
                      form.source_type === v
                        ? 'bg-amber-500/20 text-amber-400 border border-amber-500/30'
                        : 'bg-gray-800 text-gray-400 border border-transparent hover:text-gray-200'
                    }`}>
                    {v === 'url' ? <Link size={11}/> : <Upload size={11}/>}{l}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div>
            <label className="text-xs text-gray-500 mb-1.5 block">
              {form.source_type === 'url' ? 'URL do instalador (.exe ou .msi)' : 'URL pública do arquivo'}
            </label>
            <input value={form.source_url} onChange={e => setForm(f => ({...f, source_url: e.target.value}))}
              placeholder="https://exemplo.com/instalador.exe"
              className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-gray-200 focus:outline-none focus:border-amber-500"/>
            <p className="text-xs text-gray-600 mt-1">O agente fará o download diretamente nesta URL</p>
          </div>

          <div>
            <label className="text-xs text-gray-500 mb-1.5 block">Argumentos silenciosos (opcional)</label>
            <input value={form.args} onChange={e => setForm(f => ({...f, args: e.target.value}))}
              placeholder="/S /quiet /norestart"
              className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-gray-200 focus:outline-none focus:border-amber-500"/>
            <p className="text-xs text-gray-600 mt-1">
              .exe: padrão <code className="text-gray-500">/S</code> · .msi: padrão <code className="text-gray-500">/quiet /norestart</code>
            </p>
          </div>

          {/* Seleção de máquinas */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-xs text-gray-500">Máquinas de destino ({form.machine_ids.length} selecionadas)</label>
              <button onClick={toggleAll} className="text-xs text-amber-400 hover:text-amber-300">
                {form.machine_ids.length === onlineMachines.length ? 'Desmarcar todas' : 'Selecionar todas online'}
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-52 overflow-y-auto">
              {machines.map(m => {
                const selected = form.machine_ids.includes(m.id);
                const online = m.status === 'online';
                return (
                  <button key={m.id} onClick={() => online && toggleMachine(m.id)} disabled={!online}
                    className={`flex items-center gap-2 px-3 py-2.5 rounded-lg border text-left text-xs transition-colors ${
                      selected ? 'bg-amber-500/15 border-amber-500/40 text-amber-300' :
                      online   ? 'bg-gray-800 border-gray-700 text-gray-300 hover:border-gray-600' :
                                 'bg-gray-800/50 border-gray-800 text-gray-600 cursor-not-allowed'
                    }`}>
                    <Monitor size={12} className={selected ? 'text-amber-400' : online ? 'text-gray-500' : 'text-gray-700'}/>
                    <div className="min-w-0">
                      <div className="font-medium truncate">{m.hostname}</div>
                      <div className={`text-xs ${online ? 'text-emerald-500' : 'text-gray-600'}`}>
                        {online ? '● Online' : '○ Offline'}
                      </div>
                    </div>
                    {selected && <CheckCircle size={12} className="text-amber-400 ml-auto flex-shrink-0"/>}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex justify-end pt-2">
            <button onClick={submit} disabled={loading || !form.name || !form.source_url || form.machine_ids.length === 0}
              className="flex items-center gap-2 px-5 py-2 bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-gray-950 font-semibold rounded-lg text-sm transition-colors">
              {loading ? <Loader size={14} className="animate-spin"/> : <Package size={14}/>}
              {loading ? 'Enviando...' : `Iniciar deploy em ${form.machine_ids.length} máquina${form.machine_ids.length !== 1 ? 's' : ''}`}
            </button>
          </div>
        </div>
      )}

      {/* Lista de jobs */}
      <div className="space-y-3">
        {jobs.length === 0 && (
          <div className="bg-gray-900 border border-gray-800 rounded-xl p-10 text-center text-gray-600">
            Nenhum deploy realizado ainda.
          </div>
        )}
        {jobs.map(job => (
          <div key={job.id} className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
            <button onClick={() => expandJob(job.id)}
              className="w-full flex items-center gap-3 px-5 py-4 hover:bg-white/5 transition-colors text-left">
              <Package size={16} className="text-amber-400 flex-shrink-0"/>
              <div className="flex-1 min-w-0">
                <div className="text-white font-medium text-sm">{job.name}</div>
                <div className="text-gray-500 text-xs mt-0.5 truncate">{job.source_url}</div>
              </div>
              <div className="flex items-center gap-3 flex-shrink-0 text-xs">
                {Number(job.success) > 0 && <span className="text-emerald-400">✓ {job.success}</span>}
                {Number(job.errors) > 0  && <span className="text-red-400">✗ {job.errors}</span>}
                {Number(job.pending) > 0 && <span className="text-amber-400 flex items-center gap-1"><Loader size={10} className="animate-spin"/>{job.pending}</span>}
                <span className="text-gray-600">{job.total} máq.</span>
                <span className="text-gray-600">{new Date(job.created_at).toLocaleString('pt-BR')}</span>
                {expanded === job.id ? <ChevronUp size={14} className="text-gray-500"/> : <ChevronDown size={14} className="text-gray-500"/>}
              </div>
            </button>

            {expanded === job.id && (
              <div className="border-t border-gray-800">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-gray-800 text-gray-600 uppercase">
                      <th className="text-left px-5 py-2">Máquina</th>
                      <th className="text-left px-4 py-2">Status</th>
                      <th className="text-left px-4 py-2">Exit code</th>
                      <th className="text-left px-4 py-2">Erro</th>
                      <th className="text-left px-4 py-2">Início</th>
                      <th className="text-left px-4 py-2">Fim</th>
                    </tr>
                  </thead>
                  <tbody>
                    {targets.map(t => (
                      <tr key={t.id} className="border-b border-gray-800/50 hover:bg-white/5">
                        <td className="px-5 py-3 text-gray-200 flex items-center gap-2">
                          <Monitor size={12} className="text-gray-600"/>{t.hostname ?? t.machine_id}
                        </td>
                        <td className="px-4 py-3">
                          <span className={`flex items-center gap-1.5 ${statusColor(t.status)}`}>
                            {statusIcon(t.status)}{statusLabel(t.status)}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-gray-500">{t.exit_code ?? '—'}</td>
                        <td className="px-4 py-3 text-red-400">{t.error_msg || '—'}</td>
                        <td className="px-4 py-3 text-gray-500">{t.started_at ? new Date(t.started_at).toLocaleTimeString('pt-BR') : '—'}</td>
                        <td className="px-4 py-3 text-gray-500">{t.finished_at ? new Date(t.finished_at).toLocaleTimeString('pt-BR') : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

