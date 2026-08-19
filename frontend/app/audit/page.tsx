'use client';
import { useEffect, useState } from 'react';
import { Shield, CheckCircle, XCircle, RefreshCw, Filter } from 'lucide-react';

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://192.168.2.16:3001';
function authFetch(url: string, opts: RequestInit = {}) {
  const token = typeof window !== 'undefined' ? localStorage.getItem('spektr_token') : null;
  return fetch(url, { ...opts, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(opts.headers ?? {}) } });
}

const ACTION_LABELS: Record<string, string> = {
  login: 'Login', logout: 'Logout', view_processes: 'Ver Processos',
  kill_process: 'Encerrar Processo', add_resilience_rule: 'Regra de Resiliência',
  resilience_restart: 'Reinício Automático', rdp_start: 'Início RDP',
  rdp_stop: 'Fim RDP', view_inventory: 'Ver Inventário',
};

export default function AuditPage() {
  const [events, setEvents] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [chainValid, setChainValid] = useState<boolean|null>(null);
  const [brokenAt, setBrokenAt] = useState<number|null>(null);
  const limit = 50;

  const load = async (off=0) => {
    setLoading(true);
    try {
      const r = await authFetch(`${API}/api/audit?limit=${limit}&offset=${off}`);
      const d = await r.json();
      setEvents(d.events ?? []); setTotal(d.total ?? 0); setOffset(off);
    } finally { setLoading(false); }
  };

  const verify = async () => {
    const r = await authFetch(`${API}/api/audit/verify`);
    const d = await r.json();
    setChainValid(d.valid);
    setBrokenAt(d.brokenAt ?? null);
  };

  useEffect(()=>{ load(); verify(); },[]);

  return(
    <div className="space-y-5">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-3">
          <Shield size={20} className="text-amber-400"/>
          <div><h1 className="text-xl font-bold text-white">Auditoria Imutável</h1>
            <p className="text-xs text-gray-500">{total} eventos registrados · encadeamento SHA-256</p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          {chainValid !== null && (
            <div className={`flex items-center gap-2 px-3 py-2 rounded-lg text-sm border ${chainValid?'border-emerald-500/30 bg-emerald-500/10 text-emerald-400':'border-red-500/30 bg-red-500/10 text-red-400'}`}>
              {chainValid?<CheckCircle size={14}/>:<XCircle size={14}/>}
              {chainValid?'Cadeia íntegra':`Cadeia CORROMPIDA no ID ${brokenAt}`}
            </div>
          )}
          <button onClick={verify} className="flex items-center gap-2 px-3 py-2 bg-gray-800 border border-gray-700 rounded-lg text-sm text-gray-400 hover:text-gray-200">
            <Shield size={13}/>Verificar cadeia</button>
        </div>
      </div>
      <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-auto">
        <table className="w-full text-sm min-w-[600px]">
          <thead className="border-b border-gray-800"><tr>
            <th className="text-left text-xs text-gray-500 px-3 py-2">Data/Hora</th>
            <th className="text-left text-xs text-gray-500 px-3 py-2">Ação</th>
            <th className="text-left text-xs text-gray-500 px-3 py-2">Recurso</th>
            <th className="text-left text-xs text-gray-500 px-3 py-2">IP</th>
            <th className="text-left text-xs text-gray-500 px-3 py-2">Detalhes</th>
          </tr></thead>
          <tbody>
            {loading&&<tr><td colSpan={5} className="text-center py-10 text-gray-500"><RefreshCw size={16} className="animate-spin mx-auto mb-2"/>Carregando...</td></tr>}
            {!loading&&events.map(e=>(
              <tr key={e.id} className="border-t border-gray-800/40 hover:bg-gray-800/20">
                <td className="px-3 py-2 text-gray-500 text-xs font-mono whitespace-nowrap">
                  {new Date(e.created_at).toLocaleString()}</td>
                <td className="px-3 py-2">
                  <span className="bg-amber-500/10 text-amber-400 text-xs px-2 py-0.5 rounded-full">
                    {ACTION_LABELS[e.action] ?? e.action}</span></td>
                <td className="px-3 py-2 text-gray-300 text-xs font-mono">{e.resource}</td>
                <td className="px-3 py-2 text-gray-500 text-xs font-mono">{e.ip}</td>
                <td className="px-3 py-2 text-gray-500 text-xs truncate max-w-[200px]">
                  {e.details && typeof e.details === 'object' ? JSON.stringify(e.details).slice(0,80) : e.details}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {total > limit && (
        <div className="flex justify-center gap-3">
          <button onClick={()=>load(Math.max(0,offset-limit))} disabled={offset===0}
            className="px-4 py-2 bg-gray-800 border border-gray-700 text-sm text-gray-400 rounded-lg disabled:opacity-50 hover:text-gray-200">Anterior</button>
          <span className="self-center text-gray-500 text-sm">{Math.floor(offset/limit)+1} / {Math.ceil(total/limit)}</span>
          <button onClick={()=>load(offset+limit)} disabled={offset+limit>=total}
            className="px-4 py-2 bg-gray-800 border border-gray-700 text-sm text-gray-400 rounded-lg disabled:opacity-50 hover:text-gray-200">Próxima</button>
        </div>
      )}
    </div>
  );
}
