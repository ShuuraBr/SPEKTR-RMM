'use client';
import { useEffect, useState, useMemo } from 'react';
import { Monitor, Cpu, HardDrive, Search, Layers, List } from 'lucide-react';
import Link from 'next/link';
import { useI18n } from '@/lib/i18n';

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';

import { authFetch } from '@/lib/auth';

interface Machine { id: string; hostname: string; status: string; os_name: string; cpu_model: string; ram_total_mb: number; }
interface Group   { id: string; name: string; }

function MachineCard({ m }: { m: Machine }) {
  const { t } = useI18n();
  return (
    <Link href={`/inventory/${m.id}`}
      className="bg-gray-900 border border-gray-800 hover:border-amber-500/50 rounded-xl p-4 transition-all group block">
      <div className="flex items-start justify-between mb-3">
        <div className="flex items-center gap-2">
          <Monitor size={15} className="text-amber-400 shrink-0"/>
          <span className="text-white font-medium text-sm truncate">{m.hostname}</span>
        </div>
        <span className={`text-xs px-2 py-0.5 rounded-full shrink-0 ${
          m.status === 'online' ? 'bg-emerald-500/20 text-emerald-400' : 'bg-gray-700/50 text-gray-500'
        }`}>
          {m.status === 'online' ? `● ${t('status.online', 'Online')}` : `○ ${t('status.offline', 'Offline')}`}
        </span>
      </div>
      <div className="space-y-1.5 text-xs">
        <div className="flex items-center gap-1.5 text-gray-400">
          <Cpu size={11} className="shrink-0"/>
          <span className="truncate">{m.cpu_model ?? '—'}</span>
        </div>
        <div className="flex items-center gap-1.5 text-gray-400">
          <HardDrive size={11} className="shrink-0"/>
          <span>{m.ram_total_mb ? `${(m.ram_total_mb/1024).toFixed(0)} GB RAM` : '—'}</span>
        </div>
        <div className="text-gray-600 text-xs">{m.os_name?.replace('Microsoft ','') ?? '—'}</div>
      </div>
      <div className="mt-3 text-xs text-amber-400/70 group-hover:text-amber-400 transition-colors">
        {t('inv.view_full', 'Ver inventário completo →')}
      </div>
    </Link>
  );
}

export default function InventoryListPage() {
  const { t } = useI18n();
  const [machines, setMachines]     = useState<Machine[]>([]);
  const [groups, setGroups]         = useState<Group[]>([]);
  const [groupMachines, setGroupMachines] = useState<Record<string, string[]>>({});
  const [search, setSearch]         = useState('');
  const [loading, setLoading]       = useState(true);
  const [groupBy, setGroupBy]       = useState(false);
  const [loadingGroups, setLoadingGroups] = useState(false);

  // Fetch machines
  useEffect(() => {
    authFetch(`${API}/api/machines`)
      .then(r => r.json())
      .then(d => { setMachines(Array.isArray(d) ? d : []); setLoading(false); })
      .catch(() => setLoading(false));
  }, []);

  // Fetch groups + membership when groupBy is toggled on
  useEffect(() => {
    if (!groupBy) return;
    setLoadingGroups(true);
    authFetch(`${API}/api/groups`)
      .then(r => r.json())
      .then(async (gs: Group[]) => {
        setGroups(Array.isArray(gs) ? gs : []);
        // Fetch membership for each group in parallel
        const entries = await Promise.all(
          (Array.isArray(gs) ? gs : []).map(async g => {
            try {
              const r = await authFetch(`${API}/api/groups/${g.id}/machines`);
              const mbs = await r.json();
              const ids: string[] = (Array.isArray(mbs) ? mbs : []).map((m: any) => m.id ?? m.machine_id);
              return [g.id, ids] as [string, string[]];
            } catch { return [g.id, []] as [string, string[]]; }
          })
        );
        setGroupMachines(Object.fromEntries(entries));
        setLoadingGroups(false);
      })
      .catch(() => setLoadingGroups(false));
  }, [groupBy]);

  const filtered = useMemo(() =>
    machines.filter(m =>
      m.hostname?.toLowerCase().includes(search.toLowerCase()) ||
      m.cpu_model?.toLowerCase().includes(search.toLowerCase()) ||
      m.os_name?.toLowerCase().includes(search.toLowerCase())
    ), [machines, search]);

  // Build grouped structure
  const grouped = useMemo(() => {
    if (!groupBy || groups.length === 0) return null;
    const machineById = Object.fromEntries(machines.map(m => [m.id, m]));
    const assignedIds = new Set<string>();

    const sections: { name: string; machines: Machine[] }[] = groups.map(g => {
      const ids = groupMachines[g.id] ?? [];
      const ms = ids.map(id => machineById[id]).filter(Boolean);
      ms.forEach(m => assignedIds.add(m.id));
      return { name: g.name, machines: ms };
    }).filter(s => s.machines.length > 0);

    // Machines not in any group
    const ungrouped = machines.filter(m => !assignedIds.has(m.id));
    if (ungrouped.length > 0) sections.push({ name: 'Sem grupo', machines: ungrouped });

    return sections;
  }, [groupBy, groups, groupMachines, machines]);

  const onlineCount = machines.filter(m => m.status === 'online').length;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white">{t('inv.list_title', 'Inventário')}</h1>
          <p className="text-gray-400 text-sm mt-1">
            {machines.length} {t('dash.col_hostname', 'máquinas')} · <span className="text-emerald-400">{onlineCount} {t('status.online', 'online')}</span>
          </p>
        </div>
        <div className="flex items-center gap-3">
          {/* Group toggle */}
          <button onClick={() => setGroupBy(v => !v)}
            className={`flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium border transition-colors ${
              groupBy
                ? 'bg-amber-500/20 border-amber-500/30 text-amber-400'
                : 'bg-gray-800 border-gray-700 text-gray-400 hover:text-gray-200'
            }`}>
            {groupBy ? <Layers size={14}/> : <List size={14}/>}
            {groupBy ? t('inv.view_by_group', 'Por grupo') : t('inv.view_flat', 'Lista plana')}
          </button>
          {/* Search */}
          <div className="relative">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500"/>
            <input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder={t('inv.search_ph', 'Buscar hostname, CPU, SO...')}
              className="pl-8 pr-4 py-2 bg-gray-800 border border-gray-700 rounded-lg text-sm text-gray-200 placeholder-gray-500 focus:outline-none focus:border-amber-500 w-72"
            />
          </div>
        </div>
      </div>

      {/* Flat list */}
      {!groupBy && (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
          {loading && [...Array(6)].map((_, i) => (
            <div key={i} className="bg-gray-900 border border-gray-800 rounded-xl p-4 animate-pulse h-36"/>
          ))}
          {!loading && filtered.map(m => <MachineCard key={m.id} m={m}/>)}
          {!loading && filtered.length === 0 && (
            <div className="col-span-3 text-center py-12 text-gray-500">{t('inv.empty', 'Nenhuma máquina encontrada.')}</div>
          )}
        </div>
      )}

      {/* Grouped view */}
      {groupBy && (
        <div className="space-y-8">
          {(loadingGroups || loading) && [...Array(2)].map((_, i) => (
            <div key={i} className="space-y-3">
              <div className="h-5 w-40 bg-gray-800 rounded animate-pulse"/>
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
                {[...Array(3)].map((_, j) => (
                  <div key={j} className="bg-gray-900 border border-gray-800 rounded-xl p-4 animate-pulse h-36"/>
                ))}
              </div>
            </div>
          ))}
          {!loadingGroups && !loading && grouped?.map(section => {
            const sectionFiltered = section.machines.filter(m =>
              m.hostname?.toLowerCase().includes(search.toLowerCase()) ||
              m.cpu_model?.toLowerCase().includes(search.toLowerCase()) ||
              m.os_name?.toLowerCase().includes(search.toLowerCase())
            );
            if (sectionFiltered.length === 0) return null;
            return (
              <div key={section.name}>
                <div className="flex items-center gap-3 mb-4">
                  <div className="flex items-center gap-2">
                    <Layers size={15} className="text-amber-400"/>
                    <h2 className="text-white font-semibold">{section.name}</h2>
                  </div>
                  <span className="text-xs text-gray-500 bg-gray-800 px-2 py-0.5 rounded-full">
                    {sectionFiltered.length} máquina{sectionFiltered.length !== 1 ? 's' : ''}
                  </span>
                  <div className="flex-1 h-px bg-gray-800"/>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
                  {sectionFiltered.map(m => <MachineCard key={m.id} m={m}/>)}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
