'use client';
import { useEffect, useState } from 'react';
import { Code, Plus, Play, Trash2, Edit, Clock, Monitor, CheckCircle, XCircle, Loader, ChevronDown, ChevronUp, Calendar, RefreshCw, X, Users } from 'lucide-react';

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

interface Script { id: string; name: string; description: string; shell: string; content: string; created_at: string; }
interface Machine { id: string; hostname: string; status: string; }
interface Group { id: string; name: string; member_count: number; }
interface Schedule { id: string; script_id: string; name: string; schedule_type: string; interval_minutes: number; fixed_cron: string; target_type: string; group_name: string; enabled: number; last_run_at: string; next_run_at: string; script_name: string; shell: string; }
interface Execution { id: string; machine_id: string; hostname: string; status: string; output: string; exit_code: number; started_at: string; finished_at: string; created_at: string; }

type Tab = 'scripts' | 'schedules' | 'groups';

export default function ScriptsPage() {
  const [tab, setTab]             = useState<Tab>('scripts');
  const [scripts, setScripts]     = useState<Script[]>([]);
  const [schedules, setSchedules] = useState<Schedule[]>([]);
  const [groups, setGroups]       = useState<Group[]>([]);
  const [machines, setMachines]   = useState<Machine[]>([]);
  const [loading, setLoading]     = useState(false);

  // Script form
  const [showScriptForm, setShowScriptForm] = useState(false);
  const [editingScript, setEditingScript]   = useState<Script|null>(null);
  const [scriptForm, setScriptForm] = useState({ name: '', description: '', shell: 'powershell', content: '' });

  // Run form
  const [runScript, setRunScript]       = useState<Script|null>(null);
  const [runTargetType, setRunTargetType] = useState<'manual'|'group'>('manual');
  const [runMachineIds, setRunMachineIds] = useState<string[]>([]);
  const [runGroupId, setRunGroupId]       = useState('');

  // Schedule form
  const [showScheduleForm, setShowScheduleForm] = useState(false);
  const [scheduleForm, setScheduleForm] = useState({ script_id: '', name: '', schedule_type: 'manual', interval_minutes: '', fixed_cron: '', target_type: 'manual', target_group_id: '', target_machine_ids: [] as string[] });

  // Group form
  const [showGroupForm, setShowGroupForm] = useState(false);
  const [groupForm, setGroupForm]         = useState({ name: '', description: '', machine_ids: [] as string[] });

  // Executions
  const [expandedScript, setExpandedScript]     = useState<string|null>(null);
  const [executions, setExecutions]             = useState<Execution[]>([]);

  useEffect(() => {
    fetchAll();
  }, []);

  const fetchAll = async () => {
    setLoading(true);
    const [s, sc, g, m] = await Promise.all([
      fetch(`${API}/api/scripts`).then(r => r.json()),
      fetch(`${API}/api/schedules`).then(r => r.json()),
      fetch(`${API}/api/groups`).then(r => r.json()),
      fetch(`${API}/api/machines`).then(r => r.json()),
    ]);
    setScripts(Array.isArray(s) ? s : []);
    setSchedules(Array.isArray(sc) ? sc : []);
    setGroups(Array.isArray(g) ? g : []);
    setMachines(Array.isArray(m) ? m : []);
    setLoading(false);
  };

  // ── Scripts ───────────────────────────────────────────────────
  const saveScript = async () => {
    if (!scriptForm.name || !scriptForm.content) return;
    if (editingScript) {
      await fetch(`${API}/api/scripts/${editingScript.id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(scriptForm) });
    } else {
      await fetch(`${API}/api/scripts`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(scriptForm) });
    }
    setShowScriptForm(false); setEditingScript(null); setScriptForm({ name: '', description: '', shell: 'powershell', content: '' });
    fetchAll();
  };

  const deleteScript = async (id: string) => {
    await fetch(`${API}/api/scripts/${id}`, { method: 'DELETE' });
    fetchAll();
  };

  const doRunScript = async () => {
    if (!runScript) return;
    const machine_ids = runTargetType === 'group'
      ? (await fetch(`${API}/api/groups/${runGroupId}/machines`).then(r => r.json())).map((m: any) => m.id)
      : runMachineIds;
    await fetch(`${API}/api/scripts/${runScript.id}/run`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ machine_ids }) });
    setRunScript(null); setRunMachineIds([]);
    if (expandedScript === runScript.id) loadExecutions(runScript.id);
  };

  const loadExecutions = async (id: string) => {
    if (expandedScript === id) { setExpandedScript(null); return; }
    setExpandedScript(id);
    const data = await fetch(`${API}/api/scripts/${id}/executions`).then(r => r.json());
    setExecutions(Array.isArray(data) ? data : []);
  };

  // ── Schedules ─────────────────────────────────────────────────
  const saveSchedule = async () => {
    if (!scheduleForm.script_id || !scheduleForm.name) return;
    await fetch(`${API}/api/schedules`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
      ...scheduleForm,
      interval_minutes: scheduleForm.interval_minutes ? Number(scheduleForm.interval_minutes) : null,
      target_machine_ids: scheduleForm.target_machine_ids.length ? scheduleForm.target_machine_ids : null,
    })});
    setShowScheduleForm(false);
    setScheduleForm({ script_id: '', name: '', schedule_type: 'manual', interval_minutes: '', fixed_cron: '', target_type: 'manual', target_group_id: '', target_machine_ids: [] });
    fetchAll();
  };

  const toggleSchedule = async (id: string) => {
    await fetch(`${API}/api/schedules/${id}/toggle`, { method: 'PATCH' });
    fetchAll();
  };

  const deleteSchedule = async (id: string) => {
    await fetch(`${API}/api/schedules/${id}`, { method: 'DELETE' });
    fetchAll();
  };

  // ── Groups ────────────────────────────────────────────────────
  const saveGroup = async () => {
    if (!groupForm.name) return;
    await fetch(`${API}/api/groups`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(groupForm) });
    setShowGroupForm(false); setGroupForm({ name: '', description: '', machine_ids: [] });
    fetchAll();
  };

  const deleteGroup = async (id: string) => {
    await fetch(`${API}/api/groups/${id}`, { method: 'DELETE' });
    fetchAll();
  };

  const statusIcon = (s: string) => {
    if (s === 'success') return <CheckCircle size={13} className="text-emerald-400"/>;
    if (s === 'error')   return <XCircle size={13} className="text-red-400"/>;
    if (s === 'running') return <Loader size={13} className="text-amber-400 animate-spin"/>;
    return <Clock size={13} className="text-gray-500"/>;
  };

  const inp = 'w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-gray-200 focus:outline-none focus:border-amber-500';

  return (
    <div className="w-full space-y-5">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white flex items-center gap-2">
            <Code size={20} className="text-amber-400"/> Scripts & Agendamentos
          </h1>
          <p className="text-gray-500 text-sm mt-0.5">Repositório de scripts PowerShell/CMD com execução remota em lote</p>
        </div>
        <button onClick={fetchAll} className="flex items-center gap-2 px-3 py-2 bg-gray-800 hover:bg-gray-700 border border-gray-700 rounded-lg text-sm text-gray-300 transition-colors">
          <RefreshCw size={13}/> Atualizar
        </button>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 border-b border-gray-800">
        {([['scripts',`Scripts (${scripts.length})`],['schedules',`Agendamentos (${schedules.length})`],['groups',`Grupos (${groups.length})`]] as [Tab,string][]).map(([k,l]) => (
          <button key={k} onClick={() => setTab(k)}
            className={`px-4 py-2 text-sm transition-colors border-b-2 -mb-px ${tab===k?'border-amber-400 text-amber-400 font-medium':'border-transparent text-gray-500 hover:text-gray-300'}`}>{l}</button>
        ))}
      </div>

      {/* ── TAB SCRIPTS ── */}
      {tab === 'scripts' && (
        <div className="space-y-3">
          <div className="flex justify-end">
            <button onClick={() => { setShowScriptForm(true); setEditingScript(null); setScriptForm({name:'',description:'',shell:'powershell',content:''}); }}
              className="flex items-center gap-2 px-4 py-2 bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/30 text-amber-400 rounded-lg text-sm font-medium transition-colors">
              <Plus size={13}/> Novo script
            </button>
          </div>

          {showScriptForm && (
            <div className="bg-gray-900 border border-gray-800 rounded-xl p-5 space-y-3">
              <h3 className="text-white font-semibold text-sm">{editingScript ? 'Editar script' : 'Novo script'}</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div><label className="text-xs text-gray-500 mb-1 block">Nome</label><input value={scriptForm.name} onChange={e=>setScriptForm(f=>({...f,name:e.target.value}))} className={inp} placeholder="Ex: Limpeza de temp"/></div>
                <div><label className="text-xs text-gray-500 mb-1 block">Shell</label>
                  <select value={scriptForm.shell} onChange={e=>setScriptForm(f=>({...f,shell:e.target.value}))} className={inp}>
                    <option value="powershell">⚡ PowerShell</option>
                    <option value="cmd">&gt; CMD</option>
                  </select>
                </div>
              </div>
              <div><label className="text-xs text-gray-500 mb-1 block">Descrição (opcional)</label><input value={scriptForm.description} onChange={e=>setScriptForm(f=>({...f,description:e.target.value}))} className={inp} placeholder="O que este script faz..."/></div>
              <div><label className="text-xs text-gray-500 mb-1 block">Conteúdo do script</label>
                <textarea value={scriptForm.content} onChange={e=>setScriptForm(f=>({...f,content:e.target.value}))} rows={8}
                  className={`${inp} font-mono resize-none`} placeholder={scriptForm.shell==='powershell' ? "# PowerShell\nGet-Process | Where-Object CPU -gt 10 | Select-Object Name, CPU" : "REM CMD\ndir C:\\Windows\\Temp"}/>
              </div>
              <div className="flex justify-end gap-2">
                <button onClick={() => setShowScriptForm(false)} className="px-4 py-2 text-sm text-gray-400 bg-gray-800 rounded-lg hover:text-gray-200">Cancelar</button>
                <button onClick={saveScript} className="px-4 py-2 text-sm font-medium bg-amber-500 hover:bg-amber-400 text-gray-950 rounded-lg">Salvar</button>
              </div>
            </div>
          )}

          {scripts.length === 0 && !showScriptForm && (
            <div className="bg-gray-900 border border-gray-800 rounded-xl p-10 text-center text-gray-600">Nenhum script criado ainda.</div>
          )}

          {scripts.map(s => (
            <div key={s.id} className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
              <div className="flex items-center gap-3 px-5 py-4">
                <Code size={15} className="text-amber-400 flex-shrink-0"/>
                <div className="flex-1 min-w-0">
                  <div className="text-white font-medium text-sm">{s.name}</div>
                  {s.description && <div className="text-gray-500 text-xs mt-0.5">{s.description}</div>}
                </div>
                <span className={`px-2 py-0.5 rounded text-xs ${s.shell==='powershell'?'bg-blue-500/20 text-blue-400':'bg-gray-700 text-gray-400'}`}>{s.shell}</span>
                <div className="flex items-center gap-1.5 flex-shrink-0">
                  <button onClick={() => setRunScript(s)} className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/30 text-emerald-400 rounded-lg text-xs transition-colors">
                    <Play size={11}/> Executar
                  </button>
                  <button onClick={() => { setEditingScript(s); setScriptForm({name:s.name,description:s.description,shell:s.shell,content:s.content}); setShowScriptForm(true); }}
                    className="p-1.5 text-gray-500 hover:text-amber-400 hover:bg-gray-800 rounded-lg transition-colors"><Edit size={13}/></button>
                  <button onClick={() => loadExecutions(s.id)}
                    className="p-1.5 text-gray-500 hover:text-gray-300 hover:bg-gray-800 rounded-lg transition-colors">
                    {expandedScript===s.id ? <ChevronUp size={13}/> : <ChevronDown size={13}/>}
                  </button>
                  <button onClick={() => deleteScript(s.id)} className="p-1.5 text-gray-500 hover:text-red-400 hover:bg-gray-800 rounded-lg transition-colors"><Trash2 size={13}/></button>
                </div>
              </div>

              {expandedScript === s.id && (
                <div className="border-t border-gray-800">
                  <div className="px-5 py-2 text-xs text-gray-600 font-medium uppercase tracking-wider">Últimas execuções</div>
                  {executions.length === 0 ? (
                    <div className="px-5 py-4 text-xs text-gray-600">Nenhuma execução registrada.</div>
                  ) : (
                    <table className="w-full text-xs">
                      <thead><tr className="border-b border-gray-800 text-gray-600 uppercase">
                        <th className="text-left px-5 py-2">Máquina</th>
                        <th className="text-left px-4 py-2">Status</th>
                        <th className="text-left px-4 py-2">Exit</th>
                        <th className="text-left px-4 py-2">Output</th>
                        <th className="text-left px-4 py-2">Início</th>
                      </tr></thead>
                      <tbody>
                        {executions.map(e => (
                          <tr key={e.id} className="border-b border-gray-800/50 hover:bg-white/5">
                            <td className="px-5 py-3 text-gray-200 flex items-center gap-2"><Monitor size={11} className="text-gray-600"/>{e.hostname??e.machine_id}</td>
                            <td className="px-4 py-3"><span className="flex items-center gap-1">{statusIcon(e.status)}{e.status}</span></td>
                            <td className="px-4 py-3 text-gray-500">{e.exit_code??'—'}</td>
                            <td className="px-4 py-3 text-gray-500 max-w-xs truncate font-mono text-xs">{e.output?.split('\n')[0]?.slice(0,60)??'—'}</td>
                            <td className="px-4 py-3 text-gray-500">{e.started_at?new Date(e.started_at).toLocaleString('pt-BR'):'—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* ── TAB AGENDAMENTOS ── */}
      {tab === 'schedules' && (
        <div className="space-y-3">
          <div className="flex justify-end">
            <button onClick={() => setShowScheduleForm(true)}
              className="flex items-center gap-2 px-4 py-2 bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/30 text-amber-400 rounded-lg text-sm font-medium transition-colors">
              <Plus size={13}/> Novo agendamento
            </button>
          </div>

          {showScheduleForm && (
            <div className="bg-gray-900 border border-gray-800 rounded-xl p-5 space-y-3">
              <h3 className="text-white font-semibold text-sm">Novo agendamento</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div><label className="text-xs text-gray-500 mb-1 block">Nome</label><input value={scheduleForm.name} onChange={e=>setScheduleForm(f=>({...f,name:e.target.value}))} className={inp} placeholder="Ex: Limpeza noturna"/></div>
                <div><label className="text-xs text-gray-500 mb-1 block">Script</label>
                  <select value={scheduleForm.script_id} onChange={e=>setScheduleForm(f=>({...f,script_id:e.target.value}))} className={inp}>
                    <option value="">Selecione um script...</option>
                    {scripts.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                </div>
              </div>
              <div><label className="text-xs text-gray-500 mb-1 block">Tipo de agendamento</label>
                <div className="flex gap-2">
                  {[['manual','Manual'],['interval','Intervalo'],['fixed','Horário fixo']].map(([v,l]) => (
                    <button key={v} onClick={() => setScheduleForm(f=>({...f,schedule_type:v}))}
                      className={`px-3 py-1.5 rounded-lg text-xs transition-colors ${scheduleForm.schedule_type===v?'bg-amber-500/20 text-amber-400 border border-amber-500/30':'bg-gray-800 text-gray-400 hover:text-gray-200'}`}>{l}</button>
                  ))}
                </div>
              </div>
              {scheduleForm.schedule_type === 'interval' && (
                <div><label className="text-xs text-gray-500 mb-1 block">Intervalo (minutos)</label>
                  <input value={scheduleForm.interval_minutes} onChange={e=>setScheduleForm(f=>({...f,interval_minutes:e.target.value}))} type="number" className={inp} placeholder="Ex: 60"/></div>
              )}
              {scheduleForm.schedule_type === 'fixed' && (
                <div><label className="text-xs text-gray-500 mb-1 block">Cron expression</label>
                  <input value={scheduleForm.fixed_cron} onChange={e=>setScheduleForm(f=>({...f,fixed_cron:e.target.value}))} className={`${inp} font-mono`} placeholder="0 22 * * * (todo dia às 22h)"/></div>
              )}
              <div><label className="text-xs text-gray-500 mb-1 block">Destino</label>
                <div className="flex gap-2 mb-2">
                  {[['manual','Seleção manual'],['group','Por grupo']].map(([v,l]) => (
                    <button key={v} onClick={() => setScheduleForm(f=>({...f,target_type:v}))}
                      className={`px-3 py-1.5 rounded-lg text-xs transition-colors ${scheduleForm.target_type===v?'bg-amber-500/20 text-amber-400 border border-amber-500/30':'bg-gray-800 text-gray-400 hover:text-gray-200'}`}>{l}</button>
                  ))}
                </div>
                {scheduleForm.target_type === 'group' ? (
                  <select value={scheduleForm.target_group_id} onChange={e=>setScheduleForm(f=>({...f,target_group_id:e.target.value}))} className={inp}>
                    <option value="">Selecione um grupo...</option>
                    {groups.map(g => <option key={g.id} value={g.id}>{g.name} ({g.member_count} máq.)</option>)}
                  </select>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-40 overflow-y-auto">
                    {machines.map(m => (
                      <button key={m.id} onClick={() => setScheduleForm(f => ({ ...f, target_machine_ids: f.target_machine_ids.includes(m.id) ? f.target_machine_ids.filter(x=>x!==m.id) : [...f.target_machine_ids,m.id] }))}
                        className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-xs transition-colors ${scheduleForm.target_machine_ids.includes(m.id)?'bg-amber-500/15 border-amber-500/40 text-amber-300':'bg-gray-800 border-gray-700 text-gray-300 hover:border-gray-600'}`}>
                        <Monitor size={11}/>{m.hostname}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <div className="flex justify-end gap-2">
                <button onClick={()=>setShowScheduleForm(false)} className="px-4 py-2 text-sm text-gray-400 bg-gray-800 rounded-lg hover:text-gray-200">Cancelar</button>
                <button onClick={saveSchedule} className="px-4 py-2 text-sm font-medium bg-amber-500 hover:bg-amber-400 text-gray-950 rounded-lg">Salvar</button>
              </div>
            </div>
          )}

          {schedules.length === 0 && !showScheduleForm && (
            <div className="bg-gray-900 border border-gray-800 rounded-xl p-10 text-center text-gray-600">Nenhum agendamento criado ainda.</div>
          )}

          {schedules.map(s => (
            <div key={s.id} className="bg-gray-900 border border-gray-800 rounded-xl px-5 py-4 flex items-center gap-3 flex-wrap">
              <Calendar size={15} className={s.enabled ? 'text-amber-400' : 'text-gray-600'} />
              <div className="flex-1 min-w-0">
                <div className={`font-medium text-sm ${s.enabled?'text-white':'text-gray-500'}`}>{s.name}</div>
                <div className="text-gray-500 text-xs mt-0.5">Script: {s.script_name} · {s.schedule_type === 'interval' ? `A cada ${s.interval_minutes}min` : s.schedule_type === 'fixed' ? s.fixed_cron : 'Manual'} · {s.group_name ?? 'Seleção manual'}</div>
              </div>
              {s.last_run_at && <span className="text-xs text-gray-600">Último: {new Date(s.last_run_at).toLocaleString('pt-BR')}</span>}
              <div className="flex items-center gap-2">
                <button onClick={() => toggleSchedule(s.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs transition-colors ${s.enabled?'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30':'bg-gray-700 text-gray-500 border border-gray-600'}`}>
                  {s.enabled ? '● Ativo' : '○ Inativo'}
                </button>
                <button onClick={() => deleteSchedule(s.id)} className="p-1.5 text-gray-500 hover:text-red-400 hover:bg-gray-800 rounded-lg transition-colors"><Trash2 size={13}/></button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* ── TAB GRUPOS ── */}
      {tab === 'groups' && (
        <div className="space-y-3">
          <div className="flex justify-end">
            <button onClick={() => setShowGroupForm(true)}
              className="flex items-center gap-2 px-4 py-2 bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/30 text-amber-400 rounded-lg text-sm font-medium transition-colors">
              <Plus size={13}/> Novo grupo
            </button>
          </div>

          {showGroupForm && (
            <div className="bg-gray-900 border border-gray-800 rounded-xl p-5 space-y-3">
              <h3 className="text-white font-semibold text-sm">Novo grupo</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div><label className="text-xs text-gray-500 mb-1 block">Nome do grupo</label><input value={groupForm.name} onChange={e=>setGroupForm(f=>({...f,name:e.target.value}))} className={inp} placeholder="Ex: TI, RH, Financeiro"/></div>
                <div><label className="text-xs text-gray-500 mb-1 block">Descrição</label><input value={groupForm.description} onChange={e=>setGroupForm(f=>({...f,description:e.target.value}))} className={inp} placeholder="Opcional"/></div>
              </div>
              <div><label className="text-xs text-gray-500 mb-1 block">Máquinas</label>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-40 overflow-y-auto">
                  {machines.map(m => (
                    <button key={m.id} onClick={() => setGroupForm(f => ({ ...f, machine_ids: f.machine_ids.includes(m.id) ? f.machine_ids.filter(x=>x!==m.id) : [...f.machine_ids,m.id] }))}
                      className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-xs transition-colors ${groupForm.machine_ids.includes(m.id)?'bg-amber-500/15 border-amber-500/40 text-amber-300':'bg-gray-800 border-gray-700 text-gray-300 hover:border-gray-600'}`}>
                      <Monitor size={11}/><span className="truncate">{m.hostname}</span>
                      <span className={`text-xs ml-auto ${m.status==='online'?'text-emerald-500':'text-gray-600'}`}>●</span>
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button onClick={()=>setShowGroupForm(false)} className="px-4 py-2 text-sm text-gray-400 bg-gray-800 rounded-lg hover:text-gray-200">Cancelar</button>
                <button onClick={saveGroup} className="px-4 py-2 text-sm font-medium bg-amber-500 hover:bg-amber-400 text-gray-950 rounded-lg">Salvar</button>
              </div>
            </div>
          )}

          {groups.length === 0 && !showGroupForm && (
            <div className="bg-gray-900 border border-gray-800 rounded-xl p-10 text-center text-gray-600">Nenhum grupo criado ainda.</div>
          )}

          {groups.map(g => (
            <div key={g.id} className="bg-gray-900 border border-gray-800 rounded-xl px-5 py-4 flex items-center gap-3">
              <Users size={15} className="text-amber-400 flex-shrink-0"/>
              <div className="flex-1">
                <div className="text-white font-medium text-sm">{g.name}</div>
                <div className="text-gray-500 text-xs mt-0.5">{g.member_count} máquinas</div>
              </div>
              <button onClick={() => deleteGroup(g.id)} className="p-1.5 text-gray-500 hover:text-red-400 hover:bg-gray-800 rounded-lg transition-colors"><Trash2 size={13}/></button>
            </div>
          ))}
        </div>
      )}

      {/* Modal execução */}
      {runScript && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm" onClick={() => setRunScript(null)}>
          <div className="bg-gray-900 border border-gray-700 rounded-2xl p-6 w-full max-w-md shadow-2xl" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-white font-semibold">Executar: {runScript.name}</h3>
              <button onClick={() => setRunScript(null)} className="text-gray-500 hover:text-gray-300"><X size={16}/></button>
            </div>
            <div className="mb-3">
              <div className="flex gap-2 mb-3">
                {[['manual','Seleção manual'],['group','Por grupo']].map(([v,l]) => (
                  <button key={v} onClick={() => setRunTargetType(v as any)}
                    className={`px-3 py-1.5 rounded-lg text-xs transition-colors ${runTargetType===v?'bg-amber-500/20 text-amber-400 border border-amber-500/30':'bg-gray-800 text-gray-400 hover:text-gray-200'}`}>{l}</button>
                ))}
              </div>
              {runTargetType === 'group' ? (
                <select value={runGroupId} onChange={e => setRunGroupId(e.target.value)} className={inp}>
                  <option value="">Selecione um grupo...</option>
                  {groups.map(g => <option key={g.id} value={g.id}>{g.name} ({g.member_count} máq.)</option>)}
                </select>
              ) : (
                <div className="grid grid-cols-2 gap-2 max-h-44 overflow-y-auto">
                  {machines.map(m => (
                    <button key={m.id} onClick={() => setRunMachineIds(ids => ids.includes(m.id) ? ids.filter(x=>x!==m.id) : [...ids,m.id])}
                      className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-xs transition-colors ${runMachineIds.includes(m.id)?'bg-amber-500/15 border-amber-500/40 text-amber-300':'bg-gray-800 border-gray-700 text-gray-300 hover:border-gray-600'}`}>
                      <Monitor size={11}/><span className="truncate">{m.hostname}</span>
                      <span className={`ml-auto text-xs ${m.status==='online'?'text-emerald-500':'text-gray-600'}`}>●</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="flex justify-end gap-2 mt-4">
              <button onClick={() => setRunScript(null)} className="px-4 py-2 text-sm text-gray-400 bg-gray-800 rounded-lg">Cancelar</button>
              <button onClick={doRunScript} disabled={runTargetType==='manual'?runMachineIds.length===0:!runGroupId}
                className="flex items-center gap-2 px-4 py-2 text-sm font-medium bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/30 text-emerald-400 rounded-lg disabled:opacity-40 transition-colors">
                <Play size={13}/> Executar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

