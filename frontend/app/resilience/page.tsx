'use client';
import { useEffect, useState } from 'react';
import { Shield, Plus, Trash2, RefreshCw, Activity } from 'lucide-react';
import ConfirmDialog from '@/components/ConfirmDialog';

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://192.168.2.16:3001';
function authFetch(url: string, opts: RequestInit = {}) {
  const token = typeof window !== 'undefined' ? localStorage.getItem('spektr_token') : null;
  // Content-Type: application/json with no body (the DELETE below sends
  // none) makes Fastify reject with 400 before the route handler runs.
  return fetch(url, { ...opts, headers: { ...(opts.body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(opts.headers ?? {}) } });
}

export default function ResiliencePage() {
  const [machines, setMachines] = useState<any[]>([]);
  const [sel, setSel] = useState('');
  const [rules, setRules] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [form, setForm] = useState({ name: '', service_name: '', auto_restart: true });
  const [adding, setAdding] = useState(false);

  useEffect(()=>{authFetch(`${API}/api/machines`).then(r=>r.json()).then(d=>setMachines(Array.isArray(d)?d:[]));}, []);

  useEffect(()=>{
    if(!sel){setRules([]); return;}
    setLoading(true);
    authFetch(`${API}/api/machines/${sel}/resilience`).then(r=>r.json())
      .then(d=>{setRules(Array.isArray(d)?d:[]);}).finally(()=>setLoading(false));
  },[sel]);

  const addRule = async()=>{
    if(!form.name||!form.service_name||!sel)return;
    setAdding(true);
    try{
      await authFetch(`${API}/api/machines/${sel}/resilience`,{method:'POST',body:JSON.stringify(form)});
      const r=await authFetch(`${API}/api/machines/${sel}/resilience`);
      setRules(await r.json());
      setForm({name:'',service_name:'',auto_restart:true});
    }finally{setAdding(false);}
  };

  const [confirmDelRule, setConfirmDelRule] = useState<string | null>(null);
  const delRule=async(ruleId:string)=>{
    setConfirmDelRule(null);
    await authFetch(`${API}/api/machines/${sel}/resilience/${ruleId}`,{method:'DELETE'});
    setRules(r=>r.filter(x=>x.id!==ruleId));
  };

  return(
    <div className="space-y-5">
      <div className="flex items-center gap-3">
        <Activity size={20} className="text-amber-400"/>
        <div><h1 className="text-xl font-bold text-white">Mecanismo de Resiliência</h1>
          <p className="text-xs text-gray-500">Monitoramento e reinício automático de serviços críticos</p></div>
      </div>
      <select value={sel} onChange={e=>setSel(e.target.value)}
        className="bg-gray-800 border border-gray-700 text-gray-200 text-sm rounded-lg px-3 py-2 focus:outline-none focus:border-amber-500 w-64">
        <option value="">Selecionar máquina...</option>
        {machines.map(m=><option key={m.id} value={m.id}>{m.hostname}</option>)}
      </select>
      {sel&&<>
        <div className="bg-gray-900 border border-gray-800 rounded-xl p-4">
          <h2 className="text-sm font-semibold text-gray-300 mb-3">Adicionar regra de monitoramento</h2>
          <div className="flex items-end gap-3 flex-wrap">
            <div><label className="text-xs text-gray-500 block mb-1">Nome da regra</label>
              <input value={form.name} onChange={e=>setForm(f=>({...f,name:e.target.value}))} placeholder="Ex: SQL Server"
                className="bg-gray-800 border border-gray-700 text-gray-200 text-sm rounded-lg px-3 py-2 focus:outline-none focus:border-amber-500 w-48"/></div>
            <div><label className="text-xs text-gray-500 block mb-1">Nome do serviço Windows</label>
              <input value={form.service_name} onChange={e=>setForm(f=>({...f,service_name:e.target.value}))} placeholder="Ex: MSSQLSERVER"
                className="bg-gray-800 border border-gray-700 text-gray-200 text-sm rounded-lg px-3 py-2 focus:outline-none focus:border-amber-500 w-48"/></div>
            <div className="flex items-center gap-2 pb-2">
              <input type="checkbox" checked={form.auto_restart} onChange={e=>setForm(f=>({...f,auto_restart:e.target.checked}))}
                className="accent-amber-500" id="ar"/>
              <label htmlFor="ar" className="text-sm text-gray-400 cursor-pointer">Reiniciar automaticamente</label></div>
            <button onClick={addRule} disabled={adding||!form.name||!form.service_name}
              className="flex items-center gap-2 px-4 py-2 bg-amber-500 text-black font-semibold text-sm rounded-lg disabled:opacity-50 hover:bg-amber-400">
              {adding?<RefreshCw size={13} className="animate-spin"/>:<Plus size={13}/>}Adicionar</button>
          </div>
        </div>
        <div className="space-y-2">
          {loading&&<div className="text-center py-8 text-gray-500"><RefreshCw size={16} className="animate-spin mx-auto"/></div>}
          {!loading&&rules.length===0&&<div className="text-center py-8 text-gray-500">Nenhuma regra configurada.</div>}
          {!loading&&rules.map(r=>(
            <div key={r.id} className="bg-gray-900 border border-gray-800 rounded-xl p-4 flex items-center justify-between">
              <div><div className="text-white font-medium">{r.name}</div>
                <div className="text-gray-500 text-sm font-mono">{r.service_name}</div>
                {r.auto_restart&&<span className="text-xs text-emerald-400 bg-emerald-400/10 px-2 py-0.5 rounded-full mt-1 inline-block">Auto-reinício</span>}</div>
              <button onClick={()=>setConfirmDelRule(r.id)} className="p-2 text-red-400 hover:bg-red-500/10 rounded-lg transition-colors">
                <Trash2 size={15}/></button>
            </div>
          ))}
        </div>
      </>}
      <ConfirmDialog
        open={confirmDelRule !== null}
        title="Remover regra"
        message="Remover esta regra de resiliência?"
        confirmLabel="Remover"
        onConfirm={() => confirmDelRule && delRule(confirmDelRule)}
        onCancel={() => setConfirmDelRule(null)}
      />
    </div>
  );
}
