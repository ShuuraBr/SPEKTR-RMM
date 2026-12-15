'use client';
import { useEffect, useState } from 'react';
import { Monitor, Cpu, HardDrive, RefreshCw, MoreVertical, Power, PowerOff, Trash2, RotateCcw, AlertTriangle, Plus, Users, X, CheckCircle, Settings } from 'lucide-react';
import Link from 'next/link';
import DownloadModal from '@/components/DownloadModal';
import { useI18n } from '@/lib/i18n';

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';

// -- Auth helper ------------------------------------------------
import { authFetch } from '@/lib/auth';

interface Machine {
  id: string; hostname: string; os_name: string; os_version: string;
  cpu_model: string; ram_total_mb: number; status: string; last_seen: string;
  deleted_at?: string; agent_version?: string;
}
interface Group { id: string; name: string; description: string; member_count: number; address?: string; latitude?: number | null; longitude?: number | null; }

type Tab = 'active' | 'inactive' | 'groups';

export default function MachinesPage() {
  const { t } = useI18n();
  const [machines, setMachines]     = useState<Machine[]>([]);
  const [inactive, setInactive]     = useState<Machine[]>([]);
  const [groups, setGroups]         = useState<Group[]>([]);
  const [groupMembers, setGroupMembers] = useState<Record<string, string[]>>({});
  const [loading, setLoading]       = useState(true);
  const [tab, setTab]               = useState<Tab>('active');
  const [filterGroup, setFilterGroup] = useState('');
  const [menuOpen, setMenuOpen]     = useState<string|null>(null);
  const [menuPos, setMenuPos]       = useState<{top:number,right:number}>({top:0,right:0});
  const [confirming, setConfirming] = useState<{id:string,action:string}|null>(null);

  const [showGroupForm, setShowGroupForm] = useState(false);
  const [editingGroup, setEditingGroup]   = useState<Group|null>(null);
  const [showInstall, setShowInstall]     = useState(false);
  const [serverAgentVer, setServerAgentVer] = useState('');
  const [myKeys, setMyKeys]               = useState<any[]>([]);
  const [clientInfo, setClientInfo]       = useState<{ id: string; name: string }>({ id: '', name: '' });
  const [groupForm, setGroupForm]         = useState({ name: '', description: '', machine_ids: [] as string[] });
  const [expandedGroup, setExpandedGroup] = useState<string|null>(null);
  const [expandedMembers, setExpandedMembers] = useState<Machine[]>([]);
  const [pruning, setPruning]             = useState(false);
  const [wakingId, setWakingId]           = useState<string | null>(null);
  const [wolNotice, setWolNotice]         = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    try {
      const u = JSON.parse(localStorage.getItem('spektr_user') ?? '{}');
      if (u.client_name || u.client_id) {
        setClientInfo({ id: u.client_id || '', name: u.client_name || '' });
      }
    } catch {}

    // Fetch server agent version for update notifications
    authFetch(`${API}/api/agent/version`)
      .then(r => r.ok ? r.json() : null)
      .then(d => { if (d?.version) setServerAgentVer(d.version); })
      .catch(() => {});

    authFetch(`${API}/api/auth/me`)
      .then(r => r.ok ? r.json() : null)
      .then(u => {
        if (u?.client_name || u?.client_id) {
          setClientInfo({ id: u.client_id || '', name: u.client_name || '' });
        }
      })
      .catch(() => {});

    fetchAll();

    // Auto-polling silencioso em background a cada 15 segundos
    const pollInterval = setInterval(() => {
      fetchSilent();
    }, 15000);

    const close = () => setMenuOpen(null);
    window.addEventListener('click', close);
    return () => {
      clearInterval(pollInterval);
      window.removeEventListener('click', close);
    };
  }, []);

  const fetchSilent = async () => {
    try {
      const [activeRes, inactiveRes, groupsRes] = await Promise.all([
        authFetch(`${API}/api/machines`).then(r => r.json()),
        authFetch(`${API}/api/machines/inactive`).then(r => r.json()),
        authFetch(`${API}/api/groups`).then(r => r.json()),
      ]);
      const activeData = Array.isArray(activeRes) ? activeRes.filter((m: Machine) => m.status !== 'inactive' && !m.deleted_at) : [];
      setMachines(activeData);
      setInactive(Array.isArray(inactiveRes) ? inactiveRes : []);
      const grps = Array.isArray(groupsRes) ? groupsRes : [];
      setGroups(grps);
      const members: Record<string, string[]> = {};
      await Promise.all(grps.map(async (g: Group) => {
        const res = await authFetch(`${API}/api/groups/${g.id}/machines`).then(r => r.json());
        members[g.id] = Array.isArray(res) ? res.map((m: any) => m.id) : [];
      }));
      setGroupMembers(members);
    } catch (e) {
      console.warn('[POLLING] Sincronização em background falhou:', e);
    }
  };

  const fetchAll = async () => {
    setLoading(true);
    await fetchSilent();
    setLoading(false);
  };

  const doAction = async (id: string, action: 'deactivate'|'restore'|'delete') => {
    setConfirming(null); setMenuOpen(null);
    if (action === 'delete') await authFetch(`${API}/api/machines/${id}`, { method: 'DELETE' });
    else await authFetch(`${API}/api/machines/${id}/${action}`, { method: 'PATCH' });
    await fetchAll();
  };

  const pruneOrphans = async () => {
    if (!confirm('Deseja arquivar automaticamente todos os endpoints inativos há mais de 30 dias? Isso remove máquinas fantasmas e cessa o faturamento imediatamente.')) return;
    setPruning(true);
    try {
      const res = await authFetch(`${API}/api/machines/prune-orphans`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ days: 30 }),
      }).then(r => r.json());
      alert(res.message || `${res.archived_count ?? 0} máquinas arquivadas com sucesso.`);
      await fetchAll();
    } catch (err: any) {
      alert(`Erro ao arquivar órfãos: ${err.message || err}`);
    }
    setPruning(false);
  };

  const wakeMachineWoL = async (m: Machine) => {
    setWakingId(m.id);
    setWolNotice(null);
    try {
      const r = await authFetch(`${API}/api/machines/${m.id}/wol`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const d = await r.json().catch(() => ({}));
      if (r.ok && d.ok) {
        setWolNotice({ ok: true, text: `⚡ Magic Packet WoL enviado para ${m.hostname} (${d.mac}) via agente vizinho.` });
      } else {
        setWolNotice({ ok: false, text: d.error || `Falha ao enviar Wake-on-LAN para ${m.hostname}.` });
      }
    } catch (e: any) {
      setWolNotice({ ok: false, text: `Erro WoL: ${e?.message || e}` });
    }
    setWakingId(null);
  };

  const saveGroup = async () => {
    if (!groupForm.name) return;
    try {
      if (editingGroup) {
        // Update group details (name, description, address, lat, lng)
        await authFetch(`${API}/api/groups/${editingGroup.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: (groupForm as any).name,
            description: (groupForm as any).description || null,
            address: (groupForm as any).address || null,
            latitude: (groupForm as any).latitude ? parseFloat((groupForm as any).latitude) : null,
            longitude: (groupForm as any).longitude ? parseFloat((groupForm as any).longitude) : null,
          }),
        });
        // Replace machines (delete all + re-insert)
        await authFetch(`${API}/api/groups/${editingGroup.id}/machines`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ machine_ids: groupForm.machine_ids }),
        });
      } else {
        // Create group with all fields + machines
        await authFetch(`${API}/api/groups`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...groupForm,
            latitude: (groupForm as any).latitude ? parseFloat((groupForm as any).latitude) : null,
            longitude: (groupForm as any).longitude ? parseFloat((groupForm as any).longitude) : null,
          }),
        });
      }
    } catch (e) {
      console.error(e);
    }
    setShowGroupForm(false);
    setEditingGroup(null);
    setGroupForm({ name: '', description: '', machine_ids: [] });
    fetchAll();
  };

  const deleteGroup = async (id: string, name?: string) => {
    if (!confirm(`Deseja realmente excluir o grupo "${name ?? 'selecionado'}"?`)) return;
    try {
      const res = await authFetch(`${API}/api/groups/${id}`, { method: 'DELETE' });
      if (res.ok) {
        fetchAll();
      } else {
        alert('Não foi possível excluir o grupo.');
      }
    } catch (e) {
      console.error(e);
    }
  };

  const loadGroupMembers = async (g: Group) => {
    if (expandedGroup === g.id) { setExpandedGroup(null); return; }
    setExpandedGroup(g.id);
    const res = await authFetch(`${API}/api/groups/${g.id}/machines`).then(r => r.json());
    setExpandedMembers(Array.isArray(res) ? res : []);
  };

  const removeMemberFromGroup = async (groupId: string, machineId: string) => {
    await authFetch(`${API}/api/groups/${groupId}/machines/${machineId}`, { method: 'DELETE' });
    fetchAll();
    const res = await authFetch(`${API}/api/groups/${groupId}/machines`).then(r => r.json());
    setExpandedMembers(Array.isArray(res) ? res : []);
  };

  const getMachineGroups = (machineId: string) =>
    groups.filter(g => groupMembers[g.id]?.includes(machineId));

  const filteredMachines = filterGroup
    ? machines.filter(m => groupMembers[filterGroup]?.includes(m.id))
    : machines;

  const online  = machines.filter(m => m.status === 'online').length;
  const offline = machines.filter(m => m.status !== 'online').length;
  const gb = (mb: number) => mb ? `${(mb/1024).toFixed(0)} GB` : '—';
  const fmt = (d: string) => d ? new Date(d).toLocaleString('pt-BR') : '—';

  const statusBadge = (status: string, deleted: boolean) => {
    if (deleted)             return <span className="text-red-400 text-xs">● Removida</span>;
    if (status==='inactive') return <span className="text-gray-500 text-xs">● Inativa</span>;
    if (status==='online')   return <span className="text-emerald-400 text-xs">● Online</span>;
    return <span className="text-gray-500 text-xs">● Offline</span>;
  };

  const inp = 'w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-gray-200 focus:outline-none focus:border-amber-500';

  return (
    <div className="w-full space-y-5">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white">{t('nav.dashboard', 'Máquinas')}</h1>
            {serverAgentVer && machines.filter(m => m.agent_version && m.agent_version !== serverAgentVer).length > 0 && (
              <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium"
                style={{background:'#f59e0b22',border:'1px solid #f59e0b44',color:'#f59e0b'}}>
                ⚠️ {t('dash.outdated_agents_warning', '{count} máquina(s) com agente desatualizado').replace('{count}', String(machines.filter(m => m.agent_version && m.agent_version !== serverAgentVer).length))}
                <button
                  onClick={async () => {
                    const res = await authFetch(`${API}/api/admin/agents/force-update`, { method: 'POST', body: '{}' }).catch(() => null);
                    if (res?.ok) { const d = await res.json(); alert(`Sinal de atualização enviado a ${d.notified} agente(s) conectado(s).`); }
                    else alert('Não foi possível forçar a atualização (só superadmin pode).');
                  }}
                  className="ml-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500 text-gray-900 hover:bg-amber-400 transition-colors">
                  {t('dash.force_update_btn', 'Forçar agora')}
                </button>
              </div>
            )}
          <p className="text-gray-500 text-sm mt-0.5">{t('dash.subtitle', 'Parque gerenciado')} — {machines.length + inactive.length} {t('dash.col_hostname', 'dispositivos')}</p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={async () => {
              const data = await authFetch(`${API}/api/my/keys`).then(r => r.json()).catch(() => []);
              const keys = Array.isArray(data) ? data : [];
              setMyKeys(keys);
              if (keys[0]?.client_name) {
                setClientInfo((prev: any) => ({ ...prev, name: keys[0].client_name, id: keys[0].client_id || prev.id }));
              }
              setShowInstall(true);
            }}
            className="flex items-center gap-1.5 px-3 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-lg text-sm font-medium transition-colors">
            {t('dash.download_agent', '⬇ Baixar Agente')}
          </button>
          <button onClick={fetchAll} className="flex items-center gap-2 px-3 py-2 bg-gray-800 hover:bg-gray-700 border border-gray-700 rounded-lg text-sm text-gray-300 transition-colors">
            <RefreshCw size={14}/> {t('ui.refresh', 'Atualizar')}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
        {[{label: t('dash.total', 'TOTAL'), value:machines.length,color:'text-white'},{label: t('dash.online', 'ONLINE'), value:online,color:'text-emerald-400'},{label: t('dash.offline', 'OFFLINE'), value:offline,color:'text-gray-500'}].map(s => (
          <div key={s.label} className="bg-gray-900 border border-gray-800 rounded-xl p-4">
            <p className="text-xs text-gray-500 font-medium tracking-wider">{s.label}</p>
            <p className={`text-3xl font-bold mt-1 ${s.color}`}>{s.value}</p>
          </div>
        ))}
      </div>

      <div className="flex gap-1 border-b border-gray-800 overflow-x-auto">
        {([['active',`${t('dash.tab_active', 'Ativas')} (${machines.length})`],['inactive',`${t('dash.tab_inactive', 'Inativas / Removidas')} (${inactive.length})`],['groups',`${t('dash.tab_groups', 'Grupos')} (${groups.length})`]] as [Tab,string][]).map(([k,l]) => (
          <button key={k} onClick={() => setTab(k)}
            className={`px-4 py-2 text-sm transition-colors border-b-2 -mb-px whitespace-nowrap ${tab===k?'border-amber-400 text-amber-400 font-medium':'border-transparent text-gray-500 hover:text-gray-300'}`}>{l}</button>
        ))}
      </div>

      {tab === 'active' && (
        <>
          {wolNotice && (
            <div className={`flex items-center justify-between gap-3 px-4 py-2.5 rounded-xl border text-xs ${wolNotice.ok ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300' : 'bg-red-500/10 border-red-500/30 text-red-300'}`}>
              <span>{wolNotice.text}</span>
              <button onClick={() => setWolNotice(null)} className="text-current opacity-70 hover:opacity-100"><X size={14} /></button>
            </div>
          )}
          {groups.length > 0 && (
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs text-gray-500">{t('dash.filter_by_group', 'Filtrar por grupo:')}</span>
              <button onClick={() => setFilterGroup('')}
                className={`px-3 py-1 rounded-full text-xs transition-colors ${!filterGroup?'bg-amber-500/20 text-amber-400 border border-amber-500/30':'bg-gray-800 text-gray-400 hover:text-gray-200'}`}>
                {t('dash.all', 'Todos')}
              </button>
              {groups.map(g => (
                <button key={g.id} onClick={() => setFilterGroup(g.id === filterGroup ? '' : g.id)}
                  className={`px-3 py-1 rounded-full text-xs transition-colors ${filterGroup===g.id?'bg-amber-500/20 text-amber-400 border border-amber-500/30':'bg-gray-800 text-gray-400 hover:text-gray-200'}`}>
                  {g.name} ({groupMembers[g.id]?.length ?? 0})
                </button>
              ))}
            </div>
          )}
          <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-x-auto w-full">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-gray-800 text-gray-500 text-xs uppercase">
                  <th className="text-left px-4 py-3">{t('dash.col_status', 'Status')}</th>
                  <th className="text-left px-4 py-3">{t('dash.col_hostname', 'Hostname')}</th>
                  <th className="text-left px-4 py-3">{t('dash.col_groups', 'Grupos')}</th>
                  <th className="text-left px-4 py-3">{t('dash.col_system', 'Sistema')}</th>
                  <th className="text-left px-4 py-3">{t('dash.col_cpu', 'CPU')}</th>
                  <th className="text-left px-4 py-3">{t('dash.col_ram', 'RAM')}</th>
                  <th className="text-left px-4 py-3">{t('dash.col_last_seen', 'Último acesso')}</th>
                  <th className="text-right px-4 py-3">{t('dash.col_actions', 'Ações')}</th>
                </tr>
              </thead>
              <tbody>
                {loading && <tr><td colSpan={8} className="px-4 py-8 text-center text-gray-600">{t('ui.loading', 'Carregando...')}</td></tr>}
                {!loading && filteredMachines.map(m => (
                  <tr key={m.id} className="border-b border-gray-800/50 hover:bg-white/5 transition-colors">
                    <td className="px-4 py-3">{statusBadge(m.status, false)}</td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2 text-gray-200 font-medium">
                        <Monitor size={14} className="text-gray-500"/>{m.hostname}
                        {serverAgentVer && m.agent_version && m.agent_version !== serverAgentVer && (
                          <span title={`Agente ${m.agent_version} → atualizar para ${serverAgentVer}`}
                            className="ml-1.5 text-[9px] px-1.5 py-0.5 rounded-full font-bold animate-pulse"
                            style={{background:'#f59e0b',color:'#0a0f1e'}}>ATUALIZAR</span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1">
                        {getMachineGroups(m.id).map(g => (
                          <span key={g.id} className="px-2 py-0.5 bg-amber-500/10 border border-amber-500/20 text-amber-400 rounded-full text-xs">{g.name}</span>
                        ))}
                        {getMachineGroups(m.id).length === 0 && <span className="text-gray-700 text-xs">—</span>}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-gray-400">{m.os_name}</td>
                    <td className="px-4 py-3 text-gray-400">
                      <div className="flex items-center gap-1.5"><Cpu size={12} className="text-gray-600"/>
                        <span className="truncate max-w-[140px]">{m.cpu_model}</span>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-gray-400">
                      <div className="flex items-center gap-1.5"><HardDrive size={12} className="text-gray-600"/>{gb(m.ram_total_mb)}</div>
                    </td>
                    <td className="px-4 py-3 text-gray-500 text-xs">{fmt(m.last_seen)}</td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-2">
                        {m.status !== 'online' && (
                          <button
                            onClick={() => wakeMachineWoL(m)}
                            disabled={wakingId === m.id}
                            title="Ligar máquina remotamente via Wake-on-LAN (Magic Packet)"
                            className="flex items-center gap-1 px-2.5 py-1.5 bg-[#00965E]/20 hover:bg-[#00965E]/30 border border-[#00965E]/40 text-emerald-300 rounded-lg text-xs font-medium transition-colors disabled:opacity-50"
                          >
                            <Power size={12}/> {wakingId === m.id ? 'Ligando...' : 'WoL'}
                          </button>
                        )}
                        <Link href={`/inventory/${m.id}`} className="px-3 py-1.5 bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/30 text-amber-400 rounded-lg text-xs transition-colors">
                          {t('dash.btn_details', 'Ver detalhes')}
                        </Link>
                        <div onClick={e => e.stopPropagation()}>
                          <button onClick={(e) => {
                            const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
                            setMenuPos({ top: rect.bottom + window.scrollY + 4, right: window.innerWidth - rect.right });
                            setMenuOpen(menuOpen === m.id ? null : m.id);
                          }} className="p-1.5 text-gray-500 hover:text-gray-300 hover:bg-gray-800 rounded-lg transition-colors">
                            <MoreVertical size={14}/>
                          </button>
                        </div>
                      </div>
                    </td>
                  </tr>
                ))}
                {!loading && filteredMachines.length === 0 && (
                  <tr><td colSpan={8} className="px-4 py-8 text-center text-gray-600">
                    {filterGroup ? t('dash.empty_group', 'Nenhuma máquina neste grupo.') : t('dash.empty_search', 'Nenhuma máquina encontrada.')}
                  </td></tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}

      {tab === 'inactive' && (
        <div className="space-y-3">
          <div className="p-4 bg-gray-900 border border-gray-800 rounded-xl flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2.5 text-gray-400">
              <span className="p-1.5 bg-amber-500/10 border border-amber-500/20 text-amber-400 rounded-lg font-mono">{t('dash.ghost_guard_title', '🛡️ GHOST-GUARD')}</span>
              <span>
                {t('dash.ghost_guard_text', 'Endpoints inativos e arquivados não são cobrados na sua mensalidade. O Spektr RMM protege sua empresa contra máquinas fantasmas.')}
              </span>
            </div>
            <button
              onClick={pruneOrphans}
              disabled={pruning}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-300 font-semibold rounded-lg transition-colors text-xs disabled:opacity-50"
            >
              <Trash2 size={12}/> {pruning ? t('dash.pruning', 'Arquivando...') : t('dash.prune_btn', 'Expurgar Órfãos (>30d sem heartbeat)')}
            </button>
          </div>

          <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-x-auto w-full">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-800 text-gray-500 text-xs uppercase">
                <th className="text-left px-4 py-3">{t('dash.col_status', 'Status')}</th>
                <th className="text-left px-4 py-3">{t('dash.col_hostname', 'Hostname')}</th>
                <th className="text-left px-4 py-3">{t('dash.col_system', 'Sistema')}</th>
                <th className="text-left px-4 py-3">{t('dash.col_cpu', 'CPU')}</th>
                <th className="text-left px-4 py-3">{t('dash.col_ram', 'RAM')}</th>
                <th className="text-left px-4 py-3">{t('dash.col_last_seen', 'Último acesso')}</th>
                <th className="text-right px-4 py-3">{t('dash.col_actions', 'Ações')}</th>
              </tr>
            </thead>
            <tbody>
              {inactive.map(m => (
                <tr key={m.id} className="border-b border-gray-800/50 hover:bg-white/5 transition-colors">
                  <td className="px-4 py-3">{statusBadge(m.status, !!m.deleted_at)}</td>
                  <td className="px-4 py-3"><div className="flex items-center gap-2 text-gray-500 font-medium"><Monitor size={14} className="text-gray-700"/>{m.hostname}</div></td>
                  <td className="px-4 py-3 text-gray-600">{m.os_name}</td>
                  <td className="px-4 py-3 text-gray-600 truncate max-w-[140px]">{m.cpu_model}</td>
                  <td className="px-4 py-3 text-gray-600">{gb(m.ram_total_mb)}</td>
                  <td className="px-4 py-3 text-gray-600 text-xs">{fmt(m.last_seen)}</td>
                  <td className="px-4 py-3">
                    <div className="flex items-center justify-end gap-2">
                      <button onClick={() => setConfirming({id:m.id,action:'restore'})} className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/30 text-emerald-400 rounded-lg text-xs transition-colors">
                        <RotateCcw size={11}/> {t('dash.btn_restore', 'Restaurar')}
                      </button>
                      {!m.deleted_at && (
                        <button onClick={() => setConfirming({id:m.id,action:'delete'})} className="flex items-center gap-1.5 px-3 py-1.5 bg-red-500/20 hover:bg-red-500/30 border border-red-500/30 text-red-400 rounded-lg text-xs transition-colors">
                          <Trash2 size={11}/> {t('dash.btn_delete_perm', 'Remover')}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {inactive.length === 0 && <tr><td colSpan={7} className="px-4 py-8 text-center text-gray-600">{t('dash.empty_inactive', 'Nenhuma máquina inativa.')}</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
      )}

      {tab === 'groups' && (
        <div className="space-y-3">
          <div className="flex justify-end">
            <button onClick={() => { setShowGroupForm(true); setEditingGroup(null); setGroupForm({name:'',description:'',machine_ids:[]}); }}
              className="flex items-center gap-2 px-4 py-2 bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/30 text-amber-400 rounded-lg text-sm font-medium transition-colors">
              <Plus size={13}/> Novo grupo
            </button>
          </div>

  {showGroupForm && (
            <div className="bg-gray-900 border border-gray-800 rounded-xl p-5 space-y-3">
              <h3 className="text-white font-semibold text-sm">{editingGroup ? 'Editar grupo' : 'Novo grupo'}</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div><label className="text-xs text-gray-500 mb-1 block">Nome</label>
                  <input value={groupForm.name} onChange={e=>setGroupForm(f=>({...f,name:e.target.value}))} className={inp} placeholder="Ex: TI, RH, Financeiro"/>
                </div>
                <div><label className="text-xs text-gray-500 mb-1 block">Descrição</label>
                  <input value={groupForm.description} onChange={e=>setGroupForm(f=>({...f,description:e.target.value}))} className={inp} placeholder="Opcional"/>
                </div>
                <div className="sm:col-span-2"><label className="text-xs text-gray-500 mb-1 block">Endereço (opcional)</label>
                  <input value={(groupForm as any).address ?? ''} onChange={e=>setGroupForm(f=>({...f,address:e.target.value} as any))} className={inp} placeholder="Ex: Av. W3 Norte, 517 — Brasília, DF"/>
                </div>
                <div><label className="text-xs text-gray-500 mb-1 block">Latitude</label>
                  <input value={(groupForm as any).latitude ?? ''} onChange={e=>setGroupForm(f=>({...f,latitude:e.target.value} as any))} className={inp} placeholder="-15.7801"/>
                </div>
                <div><label className="text-xs text-gray-500 mb-1 block">Longitude</label>
                  <input value={(groupForm as any).longitude ?? ''} onChange={e=>setGroupForm(f=>({...f,longitude:e.target.value} as any))} className={inp} placeholder="-47.9292"/>
                </div>
              </div>
              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="text-xs text-gray-500">Máquinas ({groupForm.machine_ids.length} selecionadas)</label>
                  <button onClick={() => setGroupForm(f => ({ ...f, machine_ids: f.machine_ids.length === machines.length ? [] : machines.map(m=>m.id) }))}
                    className="text-xs text-amber-400 hover:text-amber-300">
                    {groupForm.machine_ids.length === machines.length ? 'Desmarcar todas' : 'Selecionar todas'}
                  </button>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-48 overflow-y-auto">
                  {machines.map(m => (
                    <button key={m.id} onClick={() => setGroupForm(f => ({ ...f, machine_ids: f.machine_ids.includes(m.id) ? f.machine_ids.filter(x=>x!==m.id) : [...f.machine_ids,m.id] }))}
                      className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-xs transition-colors ${groupForm.machine_ids.includes(m.id)?'bg-amber-500/15 border-amber-500/40 text-amber-300':'bg-gray-800 border-gray-700 text-gray-300 hover:border-gray-600'}`}>
                      <Monitor size={11}/>
                      <span className="truncate flex-1">{m.hostname}</span>
                      <span className={`text-xs ${m.status==='online'?'text-emerald-500':'text-gray-600'}`}>●</span>
                      {groupForm.machine_ids.includes(m.id) && <CheckCircle size={11} className="text-amber-400 flex-shrink-0"/>}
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
            <div key={g.id} className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
              <div className="w-full flex items-center justify-between gap-3 px-5 py-4 hover:bg-white/5 transition-colors">
                <div onClick={() => loadGroupMembers(g)} className="flex items-center gap-3 flex-1 cursor-pointer select-none">
                  <Users size={16} className="text-amber-400 flex-shrink-0"/>
                  <div className="flex-1">
                    <div className="text-white font-medium text-sm flex items-center gap-2 flex-wrap">
                      {g.name}
                      {((g as any).latitude != null && (g as any).longitude != null) && (
                        <span className="text-[10px] bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 px-1.5 py-0.5 rounded font-mono">
                          GPS: {Number((g as any).latitude).toFixed(3)}, {Number((g as any).longitude).toFixed(3)}
                        </span>
                      )}
                    </div>
                    {g.description && <div className="text-gray-500 text-xs mt-0.5">{g.description}</div>}
                    {(g as any).address && <div className="text-gray-500 text-[11px] mt-0.5">📍 {(g as any).address}</div>}
                  </div>
                  <span className="text-xs text-gray-500 mr-2">{g.member_count} máquinas</span>
                </div>
                <div className="flex items-center gap-2 flex-shrink-0">
                  <button
                    title="Editar grupo e coordenadas"
                    onClick={() => {
                      setEditingGroup(g);
                      setGroupForm({
                        name: g.name,
                        description: g.description ?? '',
                        machine_ids: groupMembers[g.id] ?? [],
                        ...((g as any).address ? { address: (g as any).address } : {}),
                        ...((g as any).latitude != null ? { latitude: String((g as any).latitude) } : {}),
                        ...((g as any).longitude != null ? { longitude: String((g as any).longitude) } : {}),
                      } as any);
                      setShowGroupForm(true);
                    }}
                    className="p-1.5 text-gray-400 hover:text-amber-400 hover:bg-gray-800 rounded-lg transition-colors border border-transparent hover:border-gray-700"
                  >
                    <Settings size={14}/>
                  </button>
                  <button
                    title="Excluir grupo"
                    onClick={() => deleteGroup(g.id, g.name)}
                    className="p-1.5 text-gray-400 hover:text-red-400 hover:bg-gray-800 rounded-lg transition-colors border border-transparent hover:border-gray-700"
                  >
                    <Trash2 size={14}/>
                  </button>
                </div>
              </div>
              {expandedGroup === g.id && expandedMembers.length > 0 && (
                <div className="border-t border-gray-800 px-5 py-3">
                  <div className="flex flex-wrap gap-2">
                    {expandedMembers.map(m => (
                      <div key={m.id} className="flex items-center gap-2 px-3 py-1.5 bg-gray-800 rounded-lg text-xs">
                        <span className={`text-xs ${(m as any).status==='online'?'text-emerald-500':'text-gray-600'}`}>●</span>
                        <span className="text-gray-300">{(m as any).hostname}</span>
                        <button onClick={() => removeMemberFromGroup(g.id, m.id)} className="text-gray-600 hover:text-red-400 transition-colors ml-1">
                          <X size={11}/>
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {menuOpen && (
        <div className="fixed z-50 bg-gray-900 border border-gray-700 rounded-xl shadow-xl w-48 overflow-hidden"
          style={{ top: menuPos.top, right: menuPos.right }} onClick={e => e.stopPropagation()}>
          <button onClick={() => { setConfirming({id:menuOpen,action:'deactivate'}); setMenuOpen(null); }}
            className="w-full flex items-center gap-2 px-4 py-2.5 text-xs text-yellow-400 hover:bg-gray-800 transition-colors">
            <PowerOff size={12}/> Inativar máquina
          </button>
          <button onClick={() => { setConfirming({id:menuOpen,action:'delete'}); setMenuOpen(null); }}
            className="w-full flex items-center gap-2 px-4 py-2.5 text-xs text-red-400 hover:bg-gray-800 transition-colors">
            <Trash2 size={12}/> Remover máquina
          </button>
        </div>
      )}

      {confirming && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm" onClick={() => setConfirming(null)}>
          <div className="bg-gray-900 border border-gray-700 rounded-2xl p-6 w-full max-w-sm shadow-2xl" onClick={e => e.stopPropagation()}>
            <div className="flex items-center gap-3 mb-4">
              <div className="w-10 h-10 rounded-full bg-red-500/20 flex items-center justify-center flex-shrink-0">
                <AlertTriangle size={18} className="text-red-400"/>
              </div>
              <div>
                <h3 className="text-white font-semibold">
                  {confirming.action==='deactivate'?'Inativar máquina':confirming.action==='delete'?'Remover máquina':'Restaurar máquina'}
                </h3>
                <p className="text-gray-500 text-xs mt-0.5">Esta ação pode ser revertida</p>
              </div>
            </div>
            <p className="text-gray-400 text-sm mb-6">
              {confirming.action==='deactivate'?'A máquina será marcada como inativa.':
               confirming.action==='delete'?'A máquina será removida do painel.':
               'A máquina voltará ao status offline.'}
            </p>
            <div className="flex gap-2 justify-end">
              <button onClick={() => setConfirming(null)} className="px-4 py-2 text-sm text-gray-400 hover:text-gray-200 bg-gray-800 rounded-lg transition-colors">Cancelar</button>
              <button onClick={() => doAction(confirming.id, confirming.action as any)}
                className={`px-4 py-2 text-sm font-medium rounded-lg transition-colors ${confirming.action==='restore'?'bg-emerald-500/20 text-emerald-400 hover:bg-emerald-500/30 border border-emerald-500/30':'bg-red-500/20 text-red-400 hover:bg-red-500/30 border border-red-500/30'}`}>
                {confirming.action==='deactivate'?'Inativar':confirming.action==='delete'?'Remover':'Restaurar'}
              </button>
            </div>
          </div>
        </div>
      )}
      {showInstall && (
        <DownloadModal
          clientId={clientInfo.id}
          clientName={clientInfo.name || myKeys[0]?.client_name || 'Minha Empresa'}
          keys={myKeys}
          onClose={() => setShowInstall(false)}
        />
      )}
    </div>
  );
}