'use client';
import { Fragment, useEffect, useState, useMemo, useCallback } from 'react';
import { Activity, Search, X, RefreshCw, ChevronUp, ChevronDown, ChevronRight } from 'lucide-react';
import ConfirmDialog from '@/components/ConfirmDialog';
import { useI18n } from '@/lib/i18n';
import MachineSelect from '@/components/MachineSelect';

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';
import { authFetch } from '@/lib/auth';

interface Process {
  pid: number;
  name: string;
  path: string;
  mem_mb: number;
  threads: number;
  handles: number;
}

interface ProcessGroup {
  key: string;
  name: string;
  path: string;
  pid: number; // PID principal (menor ou único)
  mem_mb: number;
  threads: number;
  handles: number;
  items: Process[];
}

type ConfirmKillTarget =
  | { kind: 'single'; pid: number; name: string }
  | { kind: 'group'; key: string; name: string; pids: number[] };

function SortableTH({
  label,
  k,
  sortKey,
  sortDir,
  onToggle,
}: {
  label: string;
  k: keyof Process;
  sortKey: keyof Process;
  sortDir: 'asc' | 'desc';
  onToggle: (k: keyof Process) => void;
}) {
  return (
    <th onClick={() => onToggle(k)} className="text-left text-xs text-gray-500 px-3 py-2 cursor-pointer hover:text-gray-300 select-none whitespace-nowrap">
      <span className="flex items-center gap-1">
        {label}
        {sortKey === k ? (sortDir === 'asc' ? <ChevronUp size={11} /> : <ChevronDown size={11} />) : null}
      </span>
    </th>
  );
}

export default function ProcessesPage() {
  const { t } = useI18n();
  const [machines, setMachines] = useState<any[]>([]);
  const [sel, setSel] = useState('');
  const [procs, setProcs] = useState<Process[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [sortKey, setSortKey] = useState<keyof Process>('mem_mb');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [killingPids, setKillingPids] = useState<Set<number>>(new Set());
  const [killingGroups, setKillingGroups] = useState<Set<string>>(new Set());
  const [ts, setTs] = useState<Date | null>(null);

  useEffect(() => {
    authFetch(`${API}/api/machines`)
      .then(r => r.json())
      .then(d => setMachines(Array.isArray(d) ? d.filter((m: any) => m.status === 'online') : []));
  }, []);

  const refresh = useCallback(async () => {
    if (!sel) return;
    setLoading(true);
    try {
      const r = await authFetch(`${API}/api/machines/${sel}/processes`);
      const d = await r.json();
      setProcs(Array.isArray(d.processes) ? d.processes : []);
      setTs(new Date());
    } catch {
      setProcs([]);
    } finally {
      setLoading(false);
    }
  }, [sel]);
  useEffect(() => { refresh(); }, [refresh]);

  const [confirmKill, setConfirmKill] = useState<ConfirmKillTarget | null>(null);
  const [killMsg, setKillMsg] = useState('');
  const REASON_LABEL: Record<string, string> = {
    protected: 'Processo protegido — encerrá-lo travaria a máquina inteira.',
    not_found: 'Processo não encontrado (já foi encerrado?).',
    failed: 'Falha ao encerrar o processo.',
  };

  const executeKill = async (target: ConfirmKillTarget) => {
    setConfirmKill(null);
    setKillMsg('');
    if (target.kind === 'single') {
      setKillingPids(p => new Set(p).add(target.pid));
      try {
        const r = await authFetch(`${API}/api/machines/${sel}/processes/${target.pid}`, { method: 'DELETE' });
        const d = await r.json();
        if (!d.success && d.reason) setKillMsg(REASON_LABEL[d.reason] ?? 'Não foi possível encerrar o processo.');
        setTimeout(refresh, 1200);
      } finally {
        setKillingPids(p => { const s = new Set(p); s.delete(target.pid); return s; });
      }
      return;
    }

    // Encerra todos os processos do grupo de uma vez (estilo Gerenciador de Tarefas)
    setKillingGroups(g => new Set(g).add(target.key));
    try {
      const r = await authFetch(`${API}/api/machines/${sel}/processes/kill-batch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pids: target.pids, name: target.name }),
      });
      const d = await r.json().catch(() => ({}));
      if (d.protected_count > 0) {
        setKillMsg(REASON_LABEL.protected);
      } else if (!r.ok || (!d.success && d.reason)) {
        setKillMsg(REASON_LABEL[d.reason] ?? d.error ?? 'Não foi possível encerrar o grupo de processos.');
      }
      setTimeout(refresh, 1200);
    } finally {
      setKillingGroups(g => { const s = new Set(g); s.delete(target.key); return s; });
    }
  };

  const toggleExpand = (key: string) => {
    setExpanded(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const toggleSort = (k: keyof Process) => {
    if (sortKey === k) setSortDir(d => d === 'asc' ? 'desc' : 'asc');
    else { setSortKey(k); setSortDir('desc'); }
  };

  // Agrupa processos por nome (igual ao Gerenciador de Tarefas do Windows) e soma RAM/Threads/Handles
  const groups = useMemo<ProcessGroup[]>(() => {
    const q = search.trim().toLowerCase();
    const matched = procs.filter(p => !q || p.name.toLowerCase().includes(q) || p.path?.toLowerCase().includes(q) || String(p.pid).includes(q));
    const map = new Map<string, ProcessGroup>();
    for (const p of matched) {
      const key = p.name.toLowerCase();
      const existing = map.get(key);
      if (!existing) {
        map.set(key, {
          key,
          name: p.name,
          path: p.path || '',
          pid: p.pid,
          mem_mb: p.mem_mb,
          threads: p.threads,
          handles: p.handles,
          items: [p],
        });
      } else {
        existing.mem_mb += p.mem_mb;
        existing.threads += p.threads;
        existing.handles += p.handles;
        if (!existing.path && p.path) existing.path = p.path;
        if (p.pid < existing.pid) existing.pid = p.pid;
        existing.items.push(p);
      }
    }
    const list = Array.from(map.values());
    for (const g of list) {
      g.items.sort((a, b) => b.mem_mb - a.mem_mb);
    }
    list.sort((a, b) => {
      const av = a[sortKey] as any;
      const bv = b[sortKey] as any;
      if (typeof av === 'string' && typeof bv === 'string') {
        return sortDir === 'asc' ? av.localeCompare(bv) : bv.localeCompare(av);
      }
      return sortDir === 'asc' ? (av > bv ? 1 : -1) : (av < bv ? 1 : -1);
    });
    return list;
  }, [procs, search, sortKey, sortDir]);

  const totalProcesses = useMemo(() => groups.reduce((s, g) => s + g.items.length, 0), [groups]);
  const totalRamGB = useMemo(() => (groups.reduce((s, g) => s + g.mem_mb, 0) / 1024).toFixed(1), [groups]);

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-3">
          <Activity size={20} className="text-amber-400" />
          <div>
            <h1 className="text-xl font-bold text-white">{t('proc.title', 'Processos & Tarefas')}</h1>
            {ts && <p className="text-xs text-gray-500">{t('dash.col_last_seen', 'Atualizado')}: {ts.toLocaleTimeString()}</p>}
          </div>
        </div>
        <div className="flex items-center gap-3 flex-wrap">
          <MachineSelect
            machines={machines}
            value={sel}
            onChange={val => { setSel(val === 'all' ? '' : val); setExpanded(new Set()); }}
            placeholder={t('tel.select_ph', 'Selecionar máquina...')}
            showAllOption={false}
          />
          <div className="relative">
            <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
            <input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder={t('proc.search_ph', 'Filtrar...')}
              className="pl-8 pr-4 py-2 bg-gray-800 border border-gray-700 rounded-lg text-sm text-gray-200 placeholder-gray-500 focus:outline-none focus:border-amber-500 w-48"
            />
          </div>
          <button
            onClick={refresh}
            disabled={!sel || loading}
            className="flex items-center gap-2 px-3 py-2 bg-gray-800 border border-gray-700 rounded-lg text-sm text-gray-400 hover:text-gray-200 disabled:opacity-50"
          >
            <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
            {t('ui.refresh', 'Atualizar')}
          </button>
        </div>
      </div>

      {sel && !loading && (
        <div className="text-sm text-gray-400">
          <span className="text-white font-medium">{groups.length}</span> apps/grupos
          <span className="text-gray-600 mx-1.5">·</span>
          <span className="text-white font-medium">{totalProcesses}</span> {t('proc.title', 'processos')}
          <span className="text-gray-600 mx-1.5">·</span>
          <span className="text-white font-medium">{totalRamGB}</span> GB RAM
        </div>
      )}

      {killMsg && (
        <div className="bg-amber-500/10 border border-amber-500/30 rounded-lg px-4 py-2.5 text-sm text-amber-400 flex items-center justify-between">
          {killMsg}
          <button onClick={() => setKillMsg('')} className="text-amber-400/60 hover:text-amber-400"><X size={14} /></button>
        </div>
      )}

      <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-auto">
        <table className="w-full text-sm min-w-[660px]">
          <thead className="border-b border-gray-800">
            <tr>
              <SortableTH label={t('proc.pid', 'PID')} k="pid" sortKey={sortKey} sortDir={sortDir} onToggle={toggleSort} />
              <SortableTH label={t('proc.name', 'Processo')} k="name" sortKey={sortKey} sortDir={sortDir} onToggle={toggleSort} />
              <SortableTH label={t('proc.memory', 'Memória MB')} k="mem_mb" sortKey={sortKey} sortDir={sortDir} onToggle={toggleSort} />
              <SortableTH label={t('proc.threads', 'Threads')} k="threads" sortKey={sortKey} sortDir={sortDir} onToggle={toggleSort} />
              <SortableTH label={t('proc.handles', 'Handles')} k="handles" sortKey={sortKey} sortDir={sortDir} onToggle={toggleSort} />
              <th className="text-left text-xs text-gray-500 px-3 py-2">{t('dash.col_actions', 'Ação')}</th>
            </tr>
          </thead>
          <tbody>
            {!sel && <tr><td colSpan={6} className="text-center py-12 text-gray-500">{t('tel.select_ph', 'Selecione uma máquina online.')}</td></tr>}
            {loading && <tr><td colSpan={6} className="text-center py-10 text-gray-500"><RefreshCw size={16} className="animate-spin mx-auto mb-2" />{t('ui.loading', 'Carregando...')}</td></tr>}
            {!loading && groups.map(g => {
              const isMulti = g.items.length > 1;
              const isOpen = isMulti && expanded.has(g.key);
              const isBusy = isMulti ? killingGroups.has(g.key) : killingPids.has(g.items[0].pid);
              return (
                <Fragment key={g.key}>
                  <tr className="border-t border-gray-800/50 hover:bg-gray-800/35 transition-colors">
                    <td className="px-3 py-2 text-gray-500 font-mono text-xs whitespace-nowrap">
                      {isMulti ? (
                        <button
                          onClick={() => toggleExpand(g.key)}
                          className="inline-flex items-center gap-1 text-gray-400 hover:text-white"
                          title={isOpen ? 'Recolher subprocessos' : 'Expandir subprocessos'}
                        >
                          {isOpen ? <ChevronDown size={13} className="text-amber-400" /> : <ChevronRight size={13} />}
                          <span className="text-[11px]">{g.items.length}×</span>
                        </button>
                      ) : (
                        <span className="pl-4">{g.items[0].pid}</span>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      <div
                        className={`flex items-center gap-2 ${isMulti ? 'cursor-pointer select-none' : ''}`}
                        onClick={() => isMulti && toggleExpand(g.key)}
                      >
                        <span className="text-gray-100 font-medium">{g.name}</span>
                        {isMulti && (
                          <span className="px-1.5 py-0.2 rounded-full text-[10px] font-semibold bg-blue-500/20 text-blue-300 border border-blue-500/30">
                            {g.items.length}
                          </span>
                        )}
                      </div>
                      {g.path && <div className="text-gray-600 text-[10px] truncate max-w-[300px]">{g.path}</div>}
                    </td>
                    <td className="px-3 py-2">
                      <span className={`font-medium ${g.mem_mb > 500 ? 'text-red-400' : g.mem_mb > 200 ? 'text-amber-400' : 'text-gray-300'}`}>
                        {g.mem_mb.toFixed(1)}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-gray-400">{g.threads}</td>
                    <td className="px-3 py-2 text-gray-400">{g.handles}</td>
                    <td className="px-3 py-2">
                      <button
                        onClick={() =>
                          isMulti
                            ? setConfirmKill({ kind: 'group', key: g.key, name: g.name, pids: g.items.map(x => x.pid) })
                            : setConfirmKill({ kind: 'single', pid: g.items[0].pid, name: g.name })
                        }
                        disabled={isBusy}
                        title={isMulti ? `Encerrar todos os ${g.items.length} processos de ${g.name}` : `Encerrar PID ${g.items[0].pid}`}
                        className="flex items-center gap-1 px-2 py-1 bg-red-500/10 border border-red-500/25 text-red-400 hover:bg-red-500/20 rounded text-xs disabled:opacity-50 whitespace-nowrap"
                      >
                        {isBusy ? <RefreshCw size={10} className="animate-spin" /> : <X size={10} />}
                        {isMulti ? `Encerrar (${g.items.length})` : t('proc.kill', 'Encerrar')}
                      </button>
                    </td>
                  </tr>
                  {isOpen && g.items.map(child => (
                    <tr key={`${g.key}-${child.pid}`} className="border-t border-gray-800/30 bg-gray-950/60 hover:bg-gray-900/70 transition-colors">
                      <td className="px-3 py-1.5 pl-8 text-gray-500 font-mono text-[11px]">{child.pid}</td>
                      <td className="px-3 py-1.5 pl-6">
                        <div className="text-gray-300 text-xs flex items-center gap-1.5">
                          <span className="text-gray-600">└</span>
                          <span>{child.name}</span>
                        </div>
                        {child.path && <div className="text-gray-600 text-[10px] pl-4 truncate max-w-[280px]">{child.path}</div>}
                      </td>
                      <td className="px-3 py-1.5 text-xs">
                        <span className={child.mem_mb > 500 ? 'text-red-400' : child.mem_mb > 200 ? 'text-amber-400' : 'text-gray-400'}>
                          {child.mem_mb.toFixed(1)}
                        </span>
                      </td>
                      <td className="px-3 py-1.5 text-gray-500 text-xs">{child.threads}</td>
                      <td className="px-3 py-1.5 text-gray-500 text-xs">{child.handles}</td>
                      <td className="px-3 py-1.5">
                        <button
                          onClick={() => setConfirmKill({ kind: 'single', pid: child.pid, name: child.name })}
                          disabled={killingPids.has(child.pid) || isBusy}
                          className="flex items-center gap-1 px-2 py-0.5 bg-red-500/10 border border-red-500/20 text-red-400/90 hover:bg-red-500/20 rounded text-[11px] disabled:opacity-50"
                        >
                          {killingPids.has(child.pid) ? <RefreshCw size={9} className="animate-spin" /> : <X size={9} />}
                          {t('proc.kill', 'Encerrar')}
                        </button>
                      </td>
                    </tr>
                  ))}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>

      <ConfirmDialog
        open={confirmKill !== null}
        title={confirmKill?.kind === 'group' ? 'Encerrar grupo de processos' : 'Encerrar processo'}
        message={
          confirmKill?.kind === 'group'
            ? `Encerrar todos os ${confirmKill.pids.length} processos de "${confirmKill.name}" de uma vez?`
            : confirmKill
              ? `Encerrar o processo "${confirmKill.name}" (PID ${confirmKill.pid})?`
              : ''
        }
        confirmLabel={confirmKill?.kind === 'group' ? `Encerrar todos (${confirmKill.pids.length})` : 'Encerrar'}
        onConfirm={() => confirmKill && executeKill(confirmKill)}
        onCancel={() => setConfirmKill(null)}
      />
    </div>
  );
}
