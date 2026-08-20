'use client';
import { useEffect, useState, useMemo, useCallback } from 'react';
import { Activity, Search, X, RefreshCw, ChevronUp, ChevronDown } from 'lucide-react';
import ConfirmDialog from '@/components/ConfirmDialog';

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://192.168.2.16:3001';
function authFetch(url: string, opts: RequestInit = {}) {
  const token = typeof window !== 'undefined' ? localStorage.getItem('spektr_token') : null;
  // Content-Type: application/json with no body (the kill DELETE below sends
  // none) makes Fastify reject with 400 before the route handler runs.
  return fetch(url, { ...opts, headers: { ...(opts.body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(opts.headers ?? {}) } });
}
interface Process { pid: number; name: string; path: string; mem_mb: number; threads: number; handles: number; }

export default function ProcessesPage() {
  const [machines, setMachines] = useState<any[]>([]);
  const [sel, setSel] = useState('');
  const [procs, setProcs] = useState<Process[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [sortKey, setSortKey] = useState<keyof Process>('mem_mb');
  const [sortDir, setSortDir] = useState<'asc'|'desc'>('desc');
  const [killing, setKilling] = useState<Set<number>>(new Set());
  const [ts, setTs] = useState<Date|null>(null);

  useEffect(() => {
    authFetch(`${API}/api/machines`).then(r=>r.json()).then(d=>setMachines(Array.isArray(d)?d.filter((m:any)=>m.status==='online'):[]))
  },[]);

  const refresh = useCallback(async()=>{
    if(!sel) return; setLoading(true);
    try { const r=await authFetch(`${API}/api/machines/${sel}/processes`); const d=await r.json();
      setProcs(Array.isArray(d.processes)?d.processes:[]); setTs(new Date()); }
    catch{setProcs([]); } finally{setLoading(false);}
  },[sel]);
  useEffect(()=>{refresh();},[refresh]);

  const [confirmKillPid, setConfirmKillPid] = useState<number | null>(null);
  const [killMsg, setKillMsg] = useState('');
  const REASON_LABEL: Record<string,string> = {
    protected: 'Processo protegido — encerrá-lo travaria a máquina inteira.',
    not_found: 'Processo não encontrado (já foi encerrado?).',
    failed: 'Falha ao encerrar o processo.',
  };
  const kill=async(pid:number)=>{
    setConfirmKillPid(null); setKillMsg('');
    setKilling(p=>new Set(p).add(pid));
    try{
      const r = await authFetch(`${API}/api/machines/${sel}/processes/${pid}`,{method:'DELETE'});
      const d = await r.json();
      if (!d.success && d.reason) setKillMsg(REASON_LABEL[d.reason] ?? 'Não foi possível encerrar o processo.');
      setTimeout(refresh,1200);
    } finally{setKilling(p=>{const s=new Set(p);s.delete(pid);return s;});}
  };

  const toggleSort=(k:keyof Process)=>{
    if(sortKey===k) setSortDir(d=>d==='asc'?'desc':'asc'); else{setSortKey(k);setSortDir('desc');}
  };

  const filtered=useMemo(()=>{
    const q=search.toLowerCase();
    return procs.filter(p=>!q||p.name.toLowerCase().includes(q)||p.path?.toLowerCase().includes(q))
      .sort((a,b)=>{const av=a[sortKey] as any,bv=b[sortKey] as any; return sortDir==='asc'?(av>bv?1:-1):(av<bv?1:-1);});
  },[procs,search,sortKey,sortDir]);

  const TH=({label,k}:{label:string;k:keyof Process})=>(
    <th onClick={()=>toggleSort(k)} className="text-left text-xs text-gray-500 px-3 py-2 cursor-pointer hover:text-gray-300 select-none whitespace-nowrap">
      <span className="flex items-center gap-1">{label}
        {sortKey===k?(sortDir==='asc'?<ChevronUp size={11}/>:<ChevronDown size={11}/>):null}
      </span>
    </th>
  );

  return(
    <div className="space-y-5">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-3">
          <Activity size={20} className="text-amber-400"/>
          <div><h1 className="text-xl font-bold text-white">Gerenciador de Processos</h1>
            {ts&&<p className="text-xs text-gray-500">Atualizado: {ts.toLocaleTimeString()}</p>}</div>
        </div>
        <div className="flex items-center gap-3 flex-wrap">
          <select value={sel} onChange={e=>setSel(e.target.value)}
            className="bg-gray-800 border border-gray-700 text-gray-200 text-sm rounded-lg px-3 py-2 focus:outline-none focus:border-amber-500">
            <option value="">Selecionar máquina...</option>
            {machines.map(m=><option key={m.id} value={m.id}>{m.hostname}</option>)}
          </select>
          <div className="relative"><Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500"/>
            <input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Filtrar..."
              className="pl-8 pr-4 py-2 bg-gray-800 border border-gray-700 rounded-lg text-sm text-gray-200 placeholder-gray-500 focus:outline-none focus:border-amber-500 w-48"/>
          </div>
          <button onClick={refresh} disabled={!sel||loading}
            className="flex items-center gap-2 px-3 py-2 bg-gray-800 border border-gray-700 rounded-lg text-sm text-gray-400 hover:text-gray-200 disabled:opacity-50">
            <RefreshCw size={13} className={loading?'animate-spin':''}/>Atualizar</button>
        </div>
      </div>
      {sel&&!loading&&<div className="text-sm text-gray-400">
        <span className="text-white font-medium">{filtered.length}</span> processos ·
        <span className="text-white font-medium ml-1">{(filtered.reduce((s,p)=>s+p.mem_mb,0)/1024).toFixed(1)}</span> GB RAM
      </div>}
      {killMsg && (
        <div className="bg-amber-500/10 border border-amber-500/30 rounded-lg px-4 py-2.5 text-sm text-amber-400 flex items-center justify-between">
          {killMsg}
          <button onClick={()=>setKillMsg('')} className="text-amber-400/60 hover:text-amber-400"><X size={14}/></button>
        </div>
      )}
      <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-auto">
        <table className="w-full text-sm min-w-[640px]">
          <thead className="border-b border-gray-800"><tr>
            <TH label="PID" k="pid"/><TH label="Processo" k="name"/>
            <TH label="Memória MB" k="mem_mb"/><TH label="Threads" k="threads"/>
            <TH label="Handles" k="handles"/>
            <th className="text-left text-xs text-gray-500 px-3 py-2">Ação</th>
          </tr></thead>
          <tbody>
            {!sel&&<tr><td colSpan={6} className="text-center py-12 text-gray-500">Selecione uma máquina online.</td></tr>}
            {loading&&<tr><td colSpan={6} className="text-center py-10 text-gray-500"><RefreshCw size={16} className="animate-spin mx-auto mb-2"/>Carregando...</td></tr>}
            {!loading&&filtered.map(p=>(
              <tr key={p.pid} className="border-t border-gray-800/40 hover:bg-gray-800/30 transition-colors">
                <td className="px-3 py-2 text-gray-500 font-mono text-xs">{p.pid}</td>
                <td className="px-3 py-2"><div className="text-gray-200 font-medium">{p.name}</div>
                  {p.path&&<div className="text-gray-600 text-[10px] truncate max-w-[280px]">{p.path}</div>}</td>
                <td className="px-3 py-2">
                  <span className={`font-medium ${p.mem_mb>500?'text-red-400':p.mem_mb>200?'text-amber-400':'text-gray-300'}`}>{p.mem_mb.toFixed(1)}</span>
                </td>
                <td className="px-3 py-2 text-gray-400">{p.threads}</td>
                <td className="px-3 py-2 text-gray-400">{p.handles}</td>
                <td className="px-3 py-2">
                  <button onClick={()=>setConfirmKillPid(p.pid)} disabled={killing.has(p.pid)}
                    className="flex items-center gap-1 px-2 py-1 bg-red-500/10 border border-red-500/20 text-red-400 hover:bg-red-500/20 rounded text-xs disabled:opacity-50">
                    {killing.has(p.pid)?<RefreshCw size={10} className="animate-spin"/>:<X size={10}/>}Encerrar
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ConfirmDialog
        open={confirmKillPid !== null}
        title="Encerrar processo"
        message={`Encerrar o processo PID ${confirmKillPid}?`}
        confirmLabel="Encerrar"
        onConfirm={() => confirmKillPid !== null && kill(confirmKillPid)}
        onCancel={() => setConfirmKillPid(null)}
      />
    </div>
  );
}
