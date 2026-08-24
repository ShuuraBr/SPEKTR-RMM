'use client';
import { useEffect, useState } from 'react';
import { Shield, Plus, Usb, Wifi, Lock, Monitor, RefreshCw, Play,
         Trash2, ToggleLeft, ToggleRight, ChevronDown, ChevronUp,
         Flame, HardDrive, ShieldCheck, Settings2, Key, Globe } from 'lucide-react';
import ConfirmDialog from '@/components/ConfirmDialog';

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';

function authFetch(url: string, opts: RequestInit = {}) {
  const token = typeof window !== 'undefined' ? localStorage.getItem('spektr_token') : null;
  // Content-Type: application/json with no body (the DELETE below sends
  // none) makes Fastify reject with 400 before the route handler runs.
  return fetch(url, {
    ...opts,
    headers: {
      ...(opts.body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(opts.headers ?? {}),
    },
  });
}

// ─── Policy type definitions ─────────────────────────────────────────────────
const POLICY_TYPES = [
  {
    id: 'usb',
    label: 'USB',
    icon: Usb,
    color: 'text-amber-400',
    bg: 'bg-amber-500/10',
    border: 'border-amber-500/20',
    description: 'Bloqueia ou libera dispositivos USB',
    actions: [
      { value: 'block',   label: 'Bloquear USB' },
      { value: 'unblock', label: 'Liberar USB' },
    ],
  },
  {
    id: 'firewall',
    label: 'Firewall',
    icon: Flame,
    color: 'text-red-400',
    bg: 'bg-red-500/10',
    border: 'border-red-500/20',
    description: 'Habilita ou desabilita o Windows Firewall',
    actions: [
      { value: 'enable',  label: 'Habilitar Firewall' },
      { value: 'disable', label: 'Desabilitar Firewall' },
    ],
  },
  {
    id: 'screen_lock',
    label: 'Bloqueio de Tela',
    icon: Lock,
    color: 'text-blue-400',
    bg: 'bg-blue-500/10',
    border: 'border-blue-500/20',
    description: 'Bloqueia a tela automaticamente a cada intervalo, mesmo com a máquina em uso',
    actions: [
      { value: '300',  label: 'Bloquear a cada 5 min' },
      { value: '600',  label: 'Bloquear a cada 10 min' },
      { value: '1800', label: 'Bloquear a cada 30 min' },
      { value: '0',    label: 'Desativar bloqueio' },
    ],
  },
  {
    id: 'windows_update',
    label: 'Windows Update',
    icon: RefreshCw,
    color: 'text-emerald-400',
    bg: 'bg-emerald-500/10',
    border: 'border-emerald-500/20',
    description: 'Gerencia atualizações automáticas',
    actions: [
      { value: 'enable_auto',  label: 'Ativar atualizações automáticas' },
      { value: 'disable_auto', label: 'Desativar atualizações automáticas' },
    ],
  },
  {
    id: 'defender',
    label: 'Windows Defender',
    icon: ShieldCheck,
    color: 'text-cyan-400',
    bg: 'bg-cyan-500/10',
    border: 'border-cyan-500/20',
    description: 'Controla proteção em tempo real',
    actions: [
      { value: 'enable',  label: 'Ativar proteção em tempo real' },
      { value: 'disable', label: 'Desativar proteção em tempo real' },
    ],
  },
  {
    id: 'rdp',
    label: 'RDP',
    icon: Monitor,
    color: 'text-purple-400',
    bg: 'bg-purple-500/10',
    border: 'border-purple-500/20',
    description: 'Habilita ou desabilita Área de Trabalho Remota nativa',
    actions: [
      { value: 'enable',  label: 'Habilitar RDP' },
      { value: 'disable', label: 'Desabilitar RDP' },
    ],
  },
];

const getType = (id: string) => POLICY_TYPES.find(t => t.id === id) ?? POLICY_TYPES[0];

interface Policy {
  id: string; name: string; description: string;
  policy_type: string; action: string;
  target_type: string; target_machine_id: string; target_group_id: string;
  machine_name: string; group_name: string;
  enabled: number; last_applied_at: string; created_at: string;
}

interface Machine { id: string; hostname: string; }
interface Group   { id: string; name: string; }

export default function PoliciesPage() {
  const [policies, setPolicies] = useState<Policy[]>([]);
  const [machines, setMachines] = useState<Machine[]>([]);
  const [groups,   setGroups]   = useState<Group[]>([]);
  const [loading,  setLoading]  = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [applying, setApplying] = useState<string|null>(null);
  const [activeType, setActiveType] = useState('all');
  const [usbTab, setUsbTab] = useState(false);

  const blank = { name: '', description: '', policy_type: 'firewall', action: 'enable', target_type: 'all', target_machine_id: '', target_group_id: '' };
  const [form, setForm] = useState({ ...blank });

  const load = async () => {
    setLoading(true);
    const [gRes, uRes, mRes, grRes] = await Promise.all([
      authFetch(`${API}/api/policies`).then(r => r.ok ? r.json() : []),
      authFetch(`${API}/api/usb/policies`).then(r => r.ok ? r.json() : []),
      authFetch(`${API}/api/machines`).then(r => r.ok ? r.json() : []),
      authFetch(`${API}/api/groups`).then(r => r.ok ? r.json() : []),
    ]);
    const usbNorm = (Array.isArray(uRes) ? uRes : []).map((p: any) => ({ ...p, policy_type: 'usb' }));
    setPolicies([...usbNorm, ...(Array.isArray(gRes) ? gRes : [])]);
    setMachines(Array.isArray(mRes) ? mRes : []);
    setGroups(Array.isArray(grRes) ? grRes : []);
    setLoading(false);
  };

  useEffect(() => { load(); }, []);

  const save = async () => {
    const isUsb = form.policy_type === 'usb';
    const url = isUsb ? `${API}/api/usb/policies` : `${API}/api/policies`;
    await authFetch(url, { method: 'POST', body: JSON.stringify(form) });
    setForm({ ...blank }); setShowForm(false); load();
  };

  const toggle = async (p: Policy) => {
    const url = p.policy_type === 'usb'
      ? `${API}/api/usb/policies/${p.id}/toggle`
      : `${API}/api/policies/${p.id}/toggle`;
    await authFetch(url, { method: 'PATCH', body: '{}' });
    load();
  };

  const [confirmRemove, setConfirmRemove] = useState<Policy | null>(null);
  const remove = async (p: Policy) => {
    setConfirmRemove(null);
    const url = p.policy_type === 'usb'
      ? `${API}/api/usb/policies/${p.id}`
      : `${API}/api/policies/${p.id}`;
    await authFetch(url, { method: 'DELETE' });
    load();
  };

  const apply = async (p: Policy) => {
    setApplying(p.id);
    const url = p.policy_type === 'usb'
      ? `${API}/api/usb/policies/${p.id}/apply`
      : `${API}/api/policies/${p.id}/apply`;
    try {
      const r = await authFetch(url, { method: 'POST', body: '{}' });
      const d = await r.json().catch(() => null);
      const results: any[] = d?.results ?? [];
      const failed = results.filter(res => !res.success);
      if (results.length === 0) {
        alert('Nenhuma máquina-alvo encontrada para esta política — confira o destino configurado.');
      } else if (failed.length > 0) {
        alert(`Falha ao aplicar em ${failed.length} de ${results.length} máquina(s) — agente offline. A política só é aplicada em máquinas conectadas no momento do "Aplicar".`);
      }
    } finally {
      setApplying(null); load();
    }
  };

  const typeActions = POLICY_TYPES.find(t => t.id === form.policy_type)?.actions ?? [];
  const filtered = activeType === 'all' ? policies : policies.filter(p => p.policy_type === activeType);

  const counts: Record<string, number> = {};
  policies.forEach(p => { counts[p.policy_type] = (counts[p.policy_type] ?? 0) + 1; });

  return (
    <div className="min-h-screen bg-gray-950 text-white p-6">
      <div className="max-w-6xl mx-auto space-y-6">

        {/* Header */}
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-xl font-bold text-white">Políticas</h1>
            <p className="text-sm text-gray-500 mt-0.5">{policies.length} política(s) configurada(s)</p>
          </div>
          <button onClick={() => setShowForm(!showForm)}
            className="flex items-center gap-2 px-4 py-2 bg-amber-500 hover:bg-amber-400 text-black rounded-xl text-sm font-bold transition-colors">
            <Plus size={15}/> Nova Política
          </button>
        </div>

        {/* New policy form */}
        {showForm && (
          <div className="bg-gray-900 border border-gray-800 rounded-2xl p-5 space-y-4">
            <h3 className="text-sm font-semibold text-white">Nova Política</h3>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs text-gray-400 mb-1 block">Nome</label>
                <input value={form.name} onChange={e => setForm(f => ({...f, name: e.target.value}))}
                  className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white" placeholder="Nome da política"/>
              </div>
              <div>
                <label className="text-xs text-gray-400 mb-1 block">Tipo</label>
                <select value={form.policy_type} onChange={e => { setForm(f => ({...f, policy_type: e.target.value, action: POLICY_TYPES.find(t=>t.id===e.target.value)?.actions[0].value ?? ''})); }}
                  className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white">
                  {POLICY_TYPES.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs text-gray-400 mb-1 block">Ação</label>
                <select value={form.action} onChange={e => setForm(f => ({...f, action: e.target.value}))}
                  className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white">
                  {typeActions.map(a => <option key={a.value} value={a.value}>{a.label}</option>)}
                </select>
              </div>
              <div>
                <label className="text-xs text-gray-400 mb-1 block">Alvo</label>
                <select value={form.target_type} onChange={e => setForm(f => ({...f, target_type: e.target.value}))}
                  className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white">
                  <option value="all">Todas as máquinas</option>
                  <option value="group">Grupo específico</option>
                  <option value="machine">Máquina específica</option>
                </select>
              </div>
            </div>

            {form.target_type === 'machine' && (
              <div>
                <label className="text-xs text-gray-400 mb-1 block">Máquina</label>
                <select value={form.target_machine_id} onChange={e => setForm(f => ({...f, target_machine_id: e.target.value}))}
                  className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white">
                  <option value="">Selecione...</option>
                  {machines.map(m => <option key={m.id} value={m.id}>{m.hostname}</option>)}
                </select>
              </div>
            )}
            {form.target_type === 'group' && (
              <div>
                <label className="text-xs text-gray-400 mb-1 block">Grupo</label>
                <select value={form.target_group_id} onChange={e => setForm(f => ({...f, target_group_id: e.target.value}))}
                  className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white">
                  <option value="">Selecione...</option>
                  {groups.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
                </select>
              </div>
            )}

            <textarea value={form.description} onChange={e => setForm(f => ({...f, description: e.target.value}))}
              className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white resize-none h-16" placeholder="Descrição (opcional)"/>

            <div className="flex gap-2 justify-end">
              <button onClick={() => setShowForm(false)} className="px-4 py-2 text-sm text-gray-400 hover:text-white">Cancelar</button>
              <button onClick={save} disabled={!form.name}
                className="px-5 py-2 bg-amber-500 hover:bg-amber-400 text-black rounded-xl text-sm font-bold disabled:opacity-50">
                Salvar
              </button>
            </div>
          </div>
        )}

        {/* Type filters */}
        <div className="flex flex-wrap gap-2">
          <button onClick={() => setActiveType('all')}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${activeType === 'all' ? 'bg-amber-500/20 text-amber-400 border border-amber-500/30' : 'bg-gray-800 text-gray-400 hover:text-white'}`}>
            Todas ({policies.length})
          </button>
          {POLICY_TYPES.map(t => {
            const Icon = t.icon;
            const c = counts[t.id] ?? 0;
            return (
              <button key={t.id} onClick={() => setActiveType(t.id)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${activeType === t.id ? `${t.bg} ${t.color} border ${t.border}` : 'bg-gray-800 text-gray-400 hover:text-white'}`}>
                <Icon size={12}/> {t.label} {c > 0 && `(${c})`}
              </button>
            );
          })}
        </div>

        {/* Policy list */}
        {loading ? (
          <div className="text-center py-12 text-gray-500 text-sm">Carregando...</div>
        ) : filtered.length === 0 ? (
          <div className="text-center py-12 text-gray-600 text-sm">Nenhuma política configurada nesta categoria.</div>
        ) : (
          <div className="space-y-3">
            {filtered.map(p => {
              const t = getType(p.policy_type);
              const Icon = t.icon;
              const actionLabel = t.actions.find(a => a.value === p.action)?.label ?? p.action;
              const targetLabel = p.target_type === 'all' ? 'Todas as máquinas'
                : p.target_type === 'group' ? (p.group_name ?? 'Grupo')
                : (p.machine_name ?? 'Máquina');
              return (
                <div key={p.id} className={`bg-gray-900 border rounded-xl px-5 py-4 flex items-center gap-4 transition-colors ${p.enabled ? `${t.border}` : 'border-gray-800 opacity-60'}`}>
                  <div className={`w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0 ${t.bg}`}>
                    <Icon size={16} className={t.color}/>
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium text-white">{p.name}</span>
                      <span className={`text-xs px-2 py-0.5 rounded-full ${t.bg} ${t.color}`}>{t.label}</span>
                    </div>
                    <div className="text-xs text-gray-500 mt-0.5">{actionLabel} · {targetLabel}</div>
                    {p.last_applied_at && (
                      <div className="text-xs text-gray-600 mt-0.5">Última aplicação: {new Date(p.last_applied_at).toLocaleString('pt-BR')}</div>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <button onClick={() => apply(p)} disabled={applying === p.id}
                      className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/20 text-emerald-400 rounded-lg text-xs transition-colors disabled:opacity-50">
                      {applying === p.id ? <RefreshCw size={11} className="animate-spin"/> : <Play size={11}/>} Aplicar
                    </button>
                    <button onClick={() => toggle(p)}
                      className="p-1.5 text-gray-500 hover:text-white transition-colors">
                      {p.enabled ? <ToggleRight size={18} className="text-emerald-400"/> : <ToggleLeft size={18}/>}
                    </button>
                    <button onClick={() => setConfirmRemove(p)}
                      className="p-1.5 text-gray-700 hover:text-red-400 transition-colors">
                      <Trash2 size={14}/>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
      <ConfirmDialog
        open={!!confirmRemove}
        title="Excluir política"
        message="Excluir esta política? Essa ação não pode ser desfeita."
        confirmLabel="Excluir"
        onConfirm={() => confirmRemove && remove(confirmRemove)}
        onCancel={() => setConfirmRemove(null)}
      />
    </div>
  );
}
