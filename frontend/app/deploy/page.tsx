'use client';
import { useEffect, useMemo, useState } from 'react';
import {
  Package, Plus, X, Upload, Link, CheckCircle, XCircle, Clock, Loader,
  ChevronDown, ChevronUp, Monitor, Store, Search, Sparkles, WifiOff,
} from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { authFetch } from '@/lib/auth';

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';

interface Machine { id: string; hostname: string; os_name: string; status: string; }
interface CatalogApp {
  id: string;
  name: string;
  publisher: string;
  category: string;
  description: string;
  popular?: boolean;
}
interface Job {
  id: string; name: string; source_type: string; source_url: string; args: string;
  created_at: string; total: number; success: number; errors: number; pending: number;
}
interface Target {
  id: number | string; machine_id: string; hostname: string; status: string;
  exit_code: number; error_msg: string; started_at: string; finished_at: string;
}

export default function DeployPage() {
  const { t } = useI18n();
  const [machines, setMachines] = useState<Machine[]>([]);
  const [catalog, setCatalog] = useState<CatalogApp[]>([]);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [targets, setTargets] = useState<Target[]>([]);
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [catalogSearch, setCatalogSearch] = useState('');
  const [catalogCategory, setCatalogCategory] = useState('Todos');

  const [form, setForm] = useState({
    name: '',
    source_type: 'winget' as 'winget' | 'url' | 'upload',
    source_url: '',
    package_id: '',
    args: '',
    machine_ids: [] as string[],
  });

  useEffect(() => {
    fetchMachines();
    fetchJobs();
    fetchCatalog();
  }, []);

  const fetchMachines = () =>
    authFetch(`${API}/api/machines`).then(r => r.json()).then(d => setMachines(Array.isArray(d) ? d : []));

  const fetchJobs = () =>
    authFetch(`${API}/api/deploy`).then(r => r.json()).then(d => setJobs(Array.isArray(d) ? d : []));

  const fetchCatalog = () =>
    authFetch(`${API}/api/deploy/catalog`).then(r => r.json()).then(d => setCatalog(Array.isArray(d) ? d : [])).catch(() => {});

  const categories = useMemo(() => {
    const cats = Array.from(new Set(catalog.map(c => c.category)));
    return ['Todos', 'Populares', ...cats];
  }, [catalog]);

  const filteredCatalog = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase();
    return catalog.filter(app => {
      if (catalogCategory === 'Populares' && !app.popular) return false;
      if (catalogCategory !== 'Todos' && catalogCategory !== 'Populares' && app.category !== catalogCategory) return false;
      if (!q) return true;
      return (
        app.name.toLowerCase().includes(q) ||
        app.id.toLowerCase().includes(q) ||
        app.publisher.toLowerCase().includes(q) ||
        app.description.toLowerCase().includes(q)
      );
    });
  }, [catalog, catalogSearch, catalogCategory]);

  const selectCatalogApp = (app: CatalogApp) => {
    setForm(f => ({
      ...f,
      source_type: 'winget',
      name: app.name,
      package_id: app.id,
      source_url: `winget://${app.id}`,
    }));
  };

  const toggleMachine = (id: string) => {
    setForm(f => ({
      ...f,
      machine_ids: f.machine_ids.includes(id)
        ? f.machine_ids.filter(m => m !== id)
        : [...f.machine_ids, id],
    }));
  };

  const toggleAllOnline = () => {
    const online = machines.filter(m => m.status === 'online').map(m => m.id);
    setForm(f => ({ ...f, machine_ids: f.machine_ids.length === online.length ? [] : online }));
  };

  const toggleAllMachines = () => {
    const all = machines.map(m => m.id);
    setForm(f => ({ ...f, machine_ids: f.machine_ids.length === all.length ? [] : all }));
  };

  const canSubmit = form.source_type === 'winget'
    ? Boolean(form.name.trim() && form.package_id.trim() && form.machine_ids.length > 0)
    : Boolean(form.name.trim() && form.source_url.trim() && form.machine_ids.length > 0);

  const submit = async () => {
    if (!canSubmit) return;
    setLoading(true);
    setFeedback(null);
    try {
      const res = await authFetch(`${API}/api/deploy`, {
        method: 'POST',
        body: JSON.stringify({
          name: form.name.trim(),
          source_type: form.source_type,
          source_url: form.source_type === 'winget' ? `winget://${form.package_id.trim()}` : form.source_url.trim(),
          package_id: form.source_type === 'winget' ? form.package_id.trim() : undefined,
          args: form.args.trim() || undefined,
          machine_ids: form.machine_ids,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedback(`Erro ao iniciar deploy: ${data.error || 'verifique os dados'}`);
        return;
      }
      const deliv = Number(data.delivered_count ?? 0);
      const queued = Number(data.queued_count ?? 0);
      setFeedback(
        queued > 0
          ? `Deploy criado! ${deliv} online disparado(s) agora · ${queued} offline enfileirado(s) para instalação automática ao ligar.`
          : `Deploy disparado imediatamente em ${deliv} máquina(s) online.`
      );
      setForm({ name: '', source_type: 'winget', source_url: '', package_id: '', args: '', machine_ids: [] });
      setShowForm(false);
      await fetchJobs();
    } finally {
      setLoading(false);
    }
  };

  const expandJob = async (jobId: string) => {
    if (expanded === jobId) { setExpanded(null); return; }
    setExpanded(jobId);
    const res = await authFetch(`${API}/api/deploy/${jobId}`);
    const data = await res.json();
    setTargets(Array.isArray(data) ? data : []);
  };

  const statusIcon = (s: string) => {
    if (s === 'success')     return <CheckCircle size={14} className="text-emerald-400" />;
    if (s === 'error')       return <XCircle size={14} className="text-red-400" />;
    if (s === 'installing')  return <Loader size={14} className="text-amber-400 animate-spin" />;
    if (s === 'downloading') return <Loader size={14} className="text-blue-400 animate-spin" />;
    return <Clock size={14} className="text-gray-500" />;
  };

  const statusLabel = (s: string) => ({
    success: 'Instalado', error: 'Erro', installing: 'Instalando',
    downloading: 'Baixando', pending: 'Aguardando / Fila',
  }[s] ?? s);

  const statusColor = (s: string) => ({
    success: 'text-emerald-400', error: 'text-red-400',
    installing: 'text-amber-400', downloading: 'text-blue-400', pending: 'text-gray-400',
  }[s] ?? 'text-gray-400');

  const selectedOfflineCount = form.machine_ids.filter(
    id => machines.find(m => m.id === id)?.status !== 'online'
  ).length;

  return (
    <div className="w-full space-y-6">

      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white flex items-center gap-2">
            <Package size={20} className="text-amber-400" /> {t('deploy.title', 'Deploys & App Store')}
          </h1>
          <p className="text-gray-500 text-sm mt-0.5">
            {t('deploy.subtitle', 'Instalação 1-clique via Winget, pacotes (.msi/.exe) e fila automática para máquinas offline')}
          </p>
        </div>
        <button onClick={() => setShowForm(v => !v)}
          className="flex items-center gap-2 px-4 py-2 bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/30 text-amber-400 rounded-lg text-sm font-medium transition-colors">
          {showForm ? <X size={14} /> : <Plus size={14} />}
          {showForm ? t('ui.cancel', 'Cancelar') : t('deploy.new_job', 'Novo Deploy / App Store')}
        </button>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div className="flex items-center justify-between gap-3 bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 px-4 py-3 rounded-xl text-sm">
          <span>{feedback}</span>
          <button onClick={() => setFeedback(null)} className="text-emerald-400 hover:text-emerald-200"><X size={14} /></button>
        </div>
      )}

      {/* Formulário */}
      {showForm && (
        <div className="bg-gray-900 border border-gray-800 rounded-xl p-5 space-y-5">
          <div className="flex items-center justify-between flex-wrap gap-3">
            <h2 className="text-white font-semibold text-sm">Origem do pacote</h2>
            <div className="flex gap-2">
              {([
                ['winget', 'App Store 1-Clique (Winget)', Store],
                ['url', 'URL direta (.exe/.msi)', Link],
                ['upload', 'Upload', Upload],
              ] as const).map(([v, label, Icon]) => (
                <button key={v} onClick={() => setForm(f => ({ ...f, source_type: v }))}
                  className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors ${
                    form.source_type === v
                      ? 'bg-amber-500/20 text-amber-400 border border-amber-500/40'
                      : 'bg-gray-800 text-gray-400 border border-transparent hover:text-gray-200'
                  }`}>
                  <Icon size={12} />{label}
                </button>
              ))}
            </div>
          </div>

          {/* ── APP STORE 1-CLIQUE (WINGET) ── */}
          {form.source_type === 'winget' && (
            <div className="space-y-4">
              <div className="flex items-center gap-3 flex-wrap">
                <div className="relative flex-1 min-w-[220px]">
                  <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
                  <input
                    value={catalogSearch}
                    onChange={e => setCatalogSearch(e.target.value)}
                    placeholder="Buscar na App Store (Chrome, Adobe, 7-Zip, Teams, VS Code...)"
                    className="w-full bg-gray-800 border border-gray-700 rounded-lg pl-9 pr-3 py-2 text-sm text-gray-200 focus:outline-none focus:border-amber-500"
                  />
                </div>
                <div className="flex gap-1.5 flex-wrap">
                  {categories.map(cat => (
                    <button key={cat} onClick={() => setCatalogCategory(cat)}
                      className={`px-2.5 py-1.5 rounded-lg text-xs transition-colors ${
                        catalogCategory === cat
                          ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                          : 'bg-gray-800 text-gray-400 hover:text-gray-200'
                      }`}>
                      {cat}
                    </button>
                  ))}
                </div>
              </div>

              {/* Grid de Apps */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-64 overflow-y-auto pr-1">
                {filteredCatalog.map(app => {
                  const active = form.package_id === app.id;
                  return (
                    <button key={app.id} onClick={() => selectCatalogApp(app)}
                      className={`text-left p-3 rounded-xl border transition-all ${
                        active
                          ? 'bg-amber-500/15 border-amber-500/50 ring-1 ring-amber-500/30'
                          : 'bg-gray-800/70 border-gray-800 hover:border-gray-600'
                      }`}>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-white truncate">{app.name}</span>
                        {app.popular && <Sparkles size={12} className="text-amber-400 flex-shrink-0" />}
                      </div>
                      <div className="text-[11px] font-mono text-amber-400/80 truncate mt-0.5">{app.id}</div>
                      <p className="text-xs text-gray-400 mt-1 line-clamp-2">{app.description}</p>
                    </button>
                  );
                })}
              </div>

              {/* Campos editáveis (permite também digitar qualquer Winget ID customizado) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-gray-800">
                <div>
                  <label className="text-xs text-gray-500 mb-1.5 block">Nome do aplicativo</label>
                  <input value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
                    placeholder="Ex: Google Chrome"
                    className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-gray-200 focus:outline-none focus:border-amber-500" />
                </div>
                <div>
                  <label className="text-xs text-gray-500 mb-1.5 block">Winget Package ID (catálogo ou customizado)</label>
                  <input value={form.package_id} onChange={e => setForm(f => ({ ...f, package_id: e.target.value }))}
                    placeholder="Ex: Google.Chrome"
                    className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm font-mono text-gray-200 focus:outline-none focus:border-amber-500" />
                </div>
              </div>
            </div>
          )}

          {/* ── URL / UPLOAD TRADICIONAL ── */}
          {form.source_type !== 'winget' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="text-xs text-gray-500 mb-1.5 block">Nome do pacote</label>
                  <input value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
                    placeholder="Ex: ERP Interno v4, Agente Impressora..."
                    className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-gray-200 focus:outline-none focus:border-amber-500" />
                </div>
                <div>
                  <label className="text-xs text-gray-500 mb-1.5 block">Argumentos silenciosos (opcional)</label>
                  <input value={form.args} onChange={e => setForm(f => ({ ...f, args: e.target.value }))}
                    placeholder="/S /quiet /norestart"
                    className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-gray-200 focus:outline-none focus:border-amber-500" />
                </div>
              </div>
              <div>
                <label className="text-xs text-gray-500 mb-1.5 block">
                  {form.source_type === 'url' ? 'URL do instalador (.exe ou .msi)' : 'URL pública do arquivo'}
                </label>
                <input value={form.source_url} onChange={e => setForm(f => ({ ...f, source_url: e.target.value }))}
                  placeholder="https://exemplo.com/instalador.exe"
                  className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-gray-200 focus:outline-none focus:border-amber-500" />
              </div>
            </div>
          )}

          {/* Seleção de máquinas (ONLINE + OFFLINE COM FILA PERSISTENTE!) */}
          <div className="pt-2 border-t border-gray-800">
            <div className="flex items-center justify-between flex-wrap gap-2 mb-2">
              <label className="text-xs text-gray-400">
                Máquinas de destino (<strong className="text-white">{form.machine_ids.length}</strong> selecionadas
                {selectedOfflineCount > 0 && (
                  <span className="text-blue-400 ml-1">· {selectedOfflineCount} entrará(ão) na Fila Offline</span>
                )})
              </label>
              <div className="flex gap-3">
                <button onClick={toggleAllOnline} className="text-xs text-emerald-400 hover:text-emerald-300">
                  Selecionar online
                </button>
                <button onClick={toggleAllMachines} className="text-xs text-amber-400 hover:text-amber-300">
                  {form.machine_ids.length === machines.length ? 'Desmarcar todas' : 'Selecionar todas (online + offline)'}
                </button>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-52 overflow-y-auto">
              {machines.map(m => {
                const selected = form.machine_ids.includes(m.id);
                const online = m.status === 'online';
                return (
                  <button key={m.id} onClick={() => toggleMachine(m.id)}
                    className={`flex items-center gap-2 px-3 py-2.5 rounded-lg border text-left text-xs transition-colors ${
                      selected
                        ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                        : online
                          ? 'bg-gray-800 border-gray-700 text-gray-300 hover:border-gray-600'
                          : 'bg-gray-800/50 border-gray-800 text-gray-400 hover:border-blue-500/40'
                    }`}>
                    <Monitor size={12} className={selected ? 'text-amber-400' : online ? 'text-gray-500' : 'text-blue-400/70'} />
                    <div className="min-w-0 flex-1">
                      <div className="font-medium truncate">{m.hostname}</div>
                      <div className={`text-[11px] flex items-center gap-1 ${online ? 'text-emerald-500' : 'text-blue-400/80'}`}>
                        {online ? '● Online (agora)' : <><WifiOff size={10} /> Fila Offline (ao ligar)</>}
                      </div>
                    </div>
                    {selected && <CheckCircle size={12} className="text-amber-400 ml-auto flex-shrink-0" />}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex justify-end pt-2">
            <button onClick={submit} disabled={loading || !canSubmit}
              className="flex items-center gap-2 px-5 py-2 bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-gray-950 font-semibold rounded-lg text-sm transition-colors">
              {loading ? <Loader size={14} className="animate-spin" /> : <Package size={14} />}
              {loading ? 'Enviando...' : `Instalar em ${form.machine_ids.length} máquina${form.machine_ids.length !== 1 ? 's' : ''}`}
            </button>
          </div>
        </div>
      )}

      {/* Lista de jobs */}
      <div className="space-y-3">
        {jobs.length === 0 && (
          <div className="bg-gray-900 border border-gray-800 rounded-xl p-10 text-center text-gray-600">
            Nenhum deploy realizado ainda. Use a App Store 1-Clique acima para instalar softwares corporativos em massa.
          </div>
        )}
        {jobs.map(job => (
          <div key={job.id} className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
            <button onClick={() => expandJob(job.id)}
              className="w-full flex items-center gap-3 px-5 py-4 hover:bg-white/5 transition-colors text-left">
              <Package size={16} className="text-amber-400 flex-shrink-0" />
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-white font-medium text-sm">{job.name}</span>
                  {job.source_type === 'winget' && (
                    <span className="px-2 py-0.5 text-[10px] font-semibold uppercase rounded-full bg-blue-500/15 text-blue-300 border border-blue-500/30">
                      Winget
                    </span>
                  )}
                </div>
                <div className="text-gray-500 text-xs mt-0.5 truncate">{job.source_url}</div>
              </div>
              <div className="flex items-center gap-3 flex-shrink-0 text-xs">
                {Number(job.success) > 0 && <span className="text-emerald-400">✓ {job.success}</span>}
                {Number(job.errors) > 0  && <span className="text-red-400">✗ {job.errors}</span>}
                {Number(job.pending) > 0 && <span className="text-amber-400 flex items-center gap-1"><Loader size={10} className="animate-spin" />{job.pending}</span>}
                <span className="text-gray-600">{job.total} máq.</span>
                <span className="text-gray-600">{new Date(job.created_at).toLocaleString('pt-BR')}</span>
                {expanded === job.id ? <ChevronUp size={14} className="text-gray-500" /> : <ChevronDown size={14} className="text-gray-500" />}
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
                          <Monitor size={12} className="text-gray-600" />{t.hostname ?? t.machine_id}
                        </td>
                        <td className="px-4 py-3">
                          <span className={`flex items-center gap-1.5 ${statusColor(t.status)}`}>
                            {statusIcon(t.status)}{statusLabel(t.status)}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-gray-500">{t.exit_code ?? '—'}</td>
                        <td className="px-4 py-3 text-red-400 max-w-xs truncate" title={t.error_msg || ''}>{t.error_msg || '—'}</td>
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
