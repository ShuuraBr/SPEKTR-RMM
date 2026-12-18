'use client';
import { useEffect, useState, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import {
  LayoutDashboard, Users, Package, CreditCard,
  Plus, Search, RefreshCw, LogOut, ShieldCheck, Download,
  ChevronRight, X, Copy, Check, Eye, EyeOff,
  TrendingUp, Monitor, AlertTriangle, CheckCircle2,
  Building2, Key, UserPlus, DollarSign, Calendar,
  Wifi, WifiOff, Pencil, Trash2, ArrowLeft,
  Terminal, Zap, FileCode,
} from 'lucide-react';
import { maskField, formatBRLNumber, unmaskCurrencyToNumber } from '@/lib/utils';
import ConfirmDialog from '@/components/ConfirmDialog';
import { useI18n, Language } from '@/lib/i18n';

// ── Auth helpers ───────────────────────────────────────────
import { authFetch, apiFetch, getApiBase } from '@/lib/auth';
// ────────────────────────────────────────────────────────────

const API = getApiBase();

const PLAN_LABEL: Record<string, string> = {
  basico: 'Básico', basic: 'Básico',
  intermediario: 'Intermediário', intermediate: 'Intermediário',
  premium: 'Premium',
  empresarial: 'Empresarial', enterprise: 'Empresarial',
};
const PLAN_COLOR: Record<string, string> = {
  basico: 'bg-sky-500/10 text-sky-400 border-sky-500/20',
  intermediario: 'bg-violet-500/10 text-violet-400 border-violet-500/20',
  premium: 'bg-amber-500/10 text-amber-400 border-amber-500/20',
  empresarial: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20',
  basic: 'bg-sky-500/10 text-sky-400 border-sky-500/20',
  intermediate: 'bg-violet-500/10 text-violet-400 border-violet-500/20',
  enterprise: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20',
};
const PAY_LABEL: Record<string, string> = { pending:'Pendente', paid:'Pago', overdue:'Vencido', cancelled:'Cancelado' };
const PAY_COLOR: Record<string, string> = {
  pending: 'bg-yellow-500/10 text-yellow-400',
  paid:    'bg-emerald-500/10 text-emerald-400',
  overdue: 'bg-red-500/10 text-red-400',
  cancelled: 'bg-gray-500/10 text-gray-400',
};
function fmt(v: number) { return Number(v ?? 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 }); }
function fmtDate(d: any) { return d ? new Date(d).toLocaleDateString('pt-BR') : '—'; }
function toDateInput(d: any) { if (!d) return ''; try { return new Date(d).toISOString().slice(0,10); } catch { return ''; } }
function Badge({ plan }: { plan: string }) {
  return <span className={`text-xs px-2 py-0.5 rounded-full border ${PLAN_COLOR[plan] ?? 'bg-gray-700 text-gray-300'}`}>{PLAN_LABEL[plan] ?? plan}</span>;
}
function KpiCard({ icon: Icon, label, value, sub, color = 'amber' }: any) {
  const cl = { amber:'text-amber-400', emerald:'text-emerald-400', sky:'text-sky-400', red:'text-red-400' } as any;
  return (
    <div className="bg-gray-900 border border-gray-800 rounded-xl p-5 flex gap-4 items-start">
      <div className={`w-10 h-10 rounded-lg bg-gray-800 flex items-center justify-center flex-shrink-0`}>
        <Icon size={18} className={cl[color]}/>
      </div>
      <div>
        <p className="text-xs text-gray-500 mb-0.5">{label}</p>
        <p className={`text-2xl font-bold ${cl[color]}`}>{value}</p>
        {sub && <p className="text-xs text-gray-500 mt-0.5">{sub}</p>}
      </div>
    </div>
  );
}

// ── Copy button ───────────────────────────────────────────────────────
function CopyBtn({ text }: { text: string }) {
  const [ok, setOk] = useState(false);
  return (
    <button onClick={() => { navigator.clipboard.writeText(text); setOk(true); setTimeout(() => setOk(false), 1500); }}
      className="p-1 text-gray-500 hover:text-amber-400 transition-colors">
      {ok ? <Check size={14} className="text-emerald-400"/> : <Copy size={14}/>}
    </button>
  );
}

// ── Client Detail Modal ───────────────────────────────────────────────
function ClientDetailModal({ clientId, plans, onClose, onUpdated }: any) {
  const [data, setData] = useState<any>(null);
  const [tab, setTab] = useState<'dados'|'contrato'|'financeiro'|'usuarios'|'chaves'|'maquinas'>('dados');
  const [editing, setEditing] = useState(false);
  const [showDownload, setShowDownload] = useState(false);
  const [form, setForm] = useState<any>({});
  const [saving, setSaving] = useState(false);
  const [newPayRef, setNewPayRef] = useState('');
  const [newPayAmt, setNewPayAmt] = useState('');
  const [newPayDate, setNewPayDate] = useState('');
  const [newPayMethod, setNewPayMethod] = useState('boleto');
  const [msg, setMsg] = useState('');

  const load = useCallback(async () => {
    try { const d = await apiFetch(`/api/admin/clients/${clientId}`); setData(d); setForm(d); }
    catch (e: any) { setMsg(e.message); }
  }, [clientId]);

  useEffect(() => { load(); }, [load]);

  const save = async () => {
    setSaving(true);
    try {
      await apiFetch(`/api/admin/clients/${clientId}`, { method: 'PATCH', body: JSON.stringify(form) });
      setEditing(false); onUpdated(); load();
    } catch (e: any) { setMsg(e.message); }
    setSaving(false);
  };

  const addPayment = async () => {
    if (!newPayRef || !newPayAmt || !newPayDate) return;
    try {
      await apiFetch(`/api/admin/clients/${clientId}/payments`, {
        method: 'POST',
        body: JSON.stringify({ reference: newPayRef, due_date: newPayDate, amount: newPayAmt, payment_method: newPayMethod }),
      });
      setNewPayRef(''); setNewPayAmt(''); setNewPayDate('');
      load();
    } catch (e: any) { setMsg(e.message); }
  };

  const markPaid = async (pid: string) => {
    try {
      await apiFetch(`/api/admin/clients/${clientId}/payments/${pid}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'paid', paid_date: new Date().toISOString().slice(0,10) }),
      });
      load();
    } catch (e: any) { setMsg(e.message); }
  };

  const genKey = async () => {
    try {
      await apiFetch(`/api/admin/clients/${clientId}/keys`, { method: 'POST', body: JSON.stringify({ name: 'Nova chave' }) });
      load();
    } catch (e: any) { setMsg(e.message); }
  };

  const [showAddUser, setShowAddUser] = useState(false);
  const [newUser, setNewUser] = useState({ email: '', name: '', password: '', role: 'owner' });
  const [addingUser, setAddingUser] = useState(false);
  const [createdCreds, setCreatedCreds] = useState<{email:string;password:string;emailSent:boolean}|null>(null);

  const addUser = async () => {
    if (!newUser.email || !newUser.name) return;
    setAddingUser(true);
    try {
      const d = await apiFetch<any>(`/api/admin/clients/${clientId}/users`, {
        method: 'POST',
        body: JSON.stringify(newUser),
      });
      setCreatedCreds({ email: newUser.email, password: d.initial_password, emailSent: !!d.email_sent });
      setNewUser({ email: '', name: '', password: '', role: 'owner' });
      setShowAddUser(false);
      load();
    } catch (e: any) { setMsg(e.message); }
    setAddingUser(false);
  };

  const [confirmToggle, setConfirmToggle] = useState(false);
  const toggleActive = async () => {
    setConfirmToggle(false);
    try {
      if (data?.is_active) {
        await apiFetch(`/api/admin/clients/${clientId}`, { method: 'DELETE' });
        onUpdated(); onClose();
      } else {
        await apiFetch(`/api/admin/clients/${clientId}`, { method: 'PATCH', body: JSON.stringify({ ...data, is_active: 1 }) });
        onUpdated(); load();
      }
    } catch (e: any) { setMsg(e.message); }
  };

  if (!data) return (
    <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50">
      <div className="bg-gray-900 rounded-xl p-8 text-center space-y-3">
        {msg
          ? <>
              <p className="text-red-400 font-medium text-sm">Erro ao carregar cliente</p>
              <p className="text-gray-500 text-xs font-mono">{msg}</p>
              <button onClick={load} className="px-3 py-1 text-xs bg-amber-500 text-black rounded">Tentar novamente</button>
            </>
          : <p className="text-gray-400">Carregando…</p>
        }
      </div>
    </div>
  );

  const tabs = [
    { id:'dados', label:'Dados' },
    { id:'contrato', label:'Contrato' },
    { id:'financeiro', label:'Financeiro' },
    { id:'usuarios', label:'Usuários' },
    { id:'chaves', label:'Chaves' },
    { id:'maquinas', label:'Máquinas' },
  ] as const;

  const inputCls = 'w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-gray-200 focus:outline-none focus:border-amber-500';
  const labelCls = 'text-xs text-gray-500 mb-1';

  return (
    <>
    <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-4">
      <div className="bg-gray-950 border border-gray-800 rounded-2xl w-full max-w-3xl max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-800 flex-shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 bg-amber-500/10 rounded-lg flex items-center justify-center">
              <Building2 size={16} className="text-amber-400"/>
            </div>
            <div>
              <h2 className="text-white font-semibold">{data.name}</h2>
              <p className="text-xs text-gray-500">{data.contact_email}</p>
            </div>
            <Badge plan={data.plan}/>
            <span className={`text-xs px-2 py-0.5 rounded-full ${data.is_active ? 'bg-emerald-500/10 text-emerald-400' : 'bg-red-500/10 text-red-400'}`}>
              {data.is_active ? 'Ativo' : 'Inativo'}
            </span>
          </div>
          <button onClick={onClose} className="text-gray-500 hover:text-white"><X size={18}/></button>
        </div>

        {/* Tabs */}
        <div className="flex border-b border-gray-800 px-6 gap-1 flex-shrink-0 overflow-x-auto">
          {tabs.map(t => (
            <button key={t.id} onClick={() => setTab(t.id)}
              className={`px-3 py-2.5 text-xs font-medium border-b-2 transition-colors whitespace-nowrap
                ${tab === t.id ? 'border-amber-400 text-amber-400' : 'border-transparent text-gray-500 hover:text-gray-300'}`}>
              {t.label}
            </button>
          ))}
        </div>

        {msg && <div className="mx-6 mt-3 text-xs text-red-400 bg-red-500/10 rounded p-2">{msg}</div>}

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6">

          {/* ── DADOS ── */}
          {tab === 'dados' && (
            <div className="space-y-4">
              <div className="flex justify-end">
                {editing
                  ? <div className="flex gap-2">
                      <button onClick={() => setEditing(false)} className="px-3 py-1.5 text-xs text-gray-400 hover:text-white border border-gray-700 rounded-lg">Cancelar</button>
                      <button onClick={save} disabled={saving} className="px-3 py-1.5 text-xs bg-amber-500 text-black rounded-lg font-medium hover:bg-amber-400 disabled:opacity-50">
                        {saving ? 'Salvando…' : 'Salvar'}
                      </button>
                    </div>
                  : <div className="flex gap-2">
                      {data.is_active
                        ? <button onClick={() => setConfirmToggle(true)} className="flex items-center gap-1.5 px-3 py-1.5 text-xs text-red-400 border border-red-500/30 rounded-lg hover:bg-red-500/10">
                            <Trash2 size={12}/> Remover
                          </button>
                        : <button onClick={() => setConfirmToggle(true)} className="flex items-center gap-1.5 px-3 py-1.5 text-xs text-emerald-400 border border-emerald-500/30 rounded-lg hover:bg-emerald-500/10">
                            <RefreshCw size={12}/> Reativar
                          </button>}
                      <button onClick={() => setEditing(true)} className="flex items-center gap-1.5 px-3 py-1.5 text-xs text-amber-400 border border-amber-500/30 rounded-lg hover:bg-amber-500/10">
                        <Pencil size={12}/> Editar
                      </button>
                    </div>
                }
              </div>
              <div className="grid grid-cols-2 gap-4">
                {[
                  ['name','Razão Social / Nome'],
                  ['contact_email','E-mail'],
                  ['contact_phone','Telefone'],
                  ['cnpj','CNPJ'],
                  ['responsible_name','Responsável'],
                  ['responsible_phone','Tel. Responsável'],
                ].map(([k, lbl]) => (
                  <div key={k}>
                    <p className={labelCls}>{lbl}</p>
                    {editing
                      ? <input className={inputCls} value={maskField(k, form[k] ?? '')} onChange={e => setForm((f: any) => ({...f, [k]: maskField(k, e.target.value)}))}/>
                      : <p className="text-sm text-gray-200">{data[k] || '—'}</p>}
                  </div>
                ))}
                <div>
                  <p className={labelCls}>Plano</p>
                  {editing
                    ? <select className={inputCls} value={form.plan ?? ''} onChange={e => setForm((f: any) => ({...f, plan: e.target.value}))}>
                        {plans.map((p: any) => <option key={p.slug} value={p.slug}>{p.name}</option>)}
                      </select>
                    : <Badge plan={data.plan}/>}
                </div>
                <div>
                  <p className={labelCls}>Status</p>
                  {editing
                    ? <select className={inputCls} value={form.is_active ? '1' : '0'} onChange={e => setForm((f: any) => ({...f, is_active: e.target.value === '1' ? 1 : 0}))}>
                        <option value="1">Ativo</option>
                        <option value="0">Inativo</option>
                      </select>
                    : <span className={`text-sm ${data.is_active ? 'text-emerald-400' : 'text-red-400'}`}>{data.is_active ? 'Ativo' : 'Inativo'}</span>}
                </div>
              </div>
              <div>
                <p className={labelCls}>Observações</p>
                {editing
                  ? <textarea className={`${inputCls} h-20 resize-none`} value={form.notes ?? ''} onChange={e => setForm((f: any) => ({...f, notes: e.target.value}))}/>
                  : <p className="text-sm text-gray-400">{data.notes || '—'}</p>}
              </div>
            </div>
          )}

          {/* ── CONTRATO ── */}
          {tab === 'contrato' && (
            <div className="space-y-4">
              <div className="flex justify-end">
                {editing
                  ? <div className="flex gap-2">
                      <button onClick={() => setEditing(false)} className="px-3 py-1.5 text-xs text-gray-400 hover:text-white border border-gray-700 rounded-lg">Cancelar</button>
                      <button onClick={save} disabled={saving} className="px-3 py-1.5 text-xs bg-amber-500 text-black rounded-lg font-medium hover:bg-amber-400 disabled:opacity-50">
                        {saving ? 'Salvando…' : 'Salvar'}
                      </button>
                    </div>
                  : <button onClick={() => setEditing(true)} className="flex items-center gap-1.5 px-3 py-1.5 text-xs text-amber-400 border border-amber-500/30 rounded-lg hover:bg-amber-500/10">
                      <Pencil size={12}/> Editar
                    </button>
                }
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <p className={labelCls}>Início do Contrato</p>
                  {editing
                    ? <input type="date" className={inputCls} value={toDateInput(form.contract_start) ?? ''} onChange={e => setForm((f: any) => ({...f, contract_start: e.target.value}))}/>
                    : <p className="text-sm text-gray-200">{fmtDate(data.contract_start)}</p>}
                </div>
                <div>
                  <p className={labelCls}>Vencimento do Contrato</p>
                  {editing
                    ? <input type="date" className={inputCls} value={toDateInput(form.contract_end) ?? ''} onChange={e => setForm((f: any) => ({...f, contract_end: e.target.value}))}/>
                    : <p className="text-sm text-gray-200">{fmtDate(data.contract_end)}</p>}
                </div>
                <div>
                  <p className={labelCls}>Valor Mensal (R$)</p>
                  {editing
                    ? <input type="text" inputMode="decimal" className={inputCls} value={formatBRLNumber(form.monthly_value)} onChange={e => setForm((f: any) => ({...f, monthly_value: unmaskCurrencyToNumber(e.target.value)}))}/>
                    : <p className="text-2xl font-bold text-amber-400">R$ {fmt(data.monthly_value)}</p>}
                </div>
                <div>
                  <p className={labelCls}>Dia de Vencimento</p>
                  {editing
                    ? <input type="number" min="1" max="28" className={inputCls} value={form.payment_day ?? ''} onChange={e => setForm((f: any) => ({...f, payment_day: e.target.value}))}/>
                    : <p className="text-sm text-gray-200">Dia {data.payment_day || '—'}</p>}
                </div>
                <div>
                  <p className={labelCls}>Forma de Pagamento</p>
                  {editing
                    ? <select className={inputCls} value={form.payment_method ?? 'boleto'} onChange={e => setForm((f: any) => ({...f, payment_method: e.target.value}))}>
                        <option value="boleto">Boleto</option>
                        <option value="pix">PIX</option>
                        <option value="cartao">Cartão</option>
                        <option value="transferencia">Transferência</option>
                      </select>
                    : <p className="text-sm text-gray-200 capitalize">{data.payment_method || '—'}</p>}
                </div>
              </div>
            </div>
          )}

          {/* ── FINANCEIRO ── */}
          {tab === 'financeiro' && (
            <div className="space-y-4">
              {/* Add payment */}
              <div className="bg-gray-900 border border-gray-800 rounded-xl p-4 space-y-3">
                <p className="text-xs font-medium text-gray-400">Registrar cobrança</p>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <p className={labelCls}>Referência (AAAA-MM)</p>
                    <input className={inputCls} placeholder="2026-06" value={newPayRef} onChange={e => setNewPayRef(e.target.value)}/>
                  </div>
                  <div>
                    <p className={labelCls}>Vencimento</p>
                    <input type="date" className={inputCls} value={newPayDate} onChange={e => setNewPayDate(e.target.value)}/>
                  </div>
                  <div>
                    <p className={labelCls}>Valor (R$)</p>
                    <input type="number" step="0.01" className={inputCls} value={newPayAmt} onChange={e => setNewPayAmt(e.target.value)}/>
                  </div>
                  <div>
                    <p className={labelCls}>Forma</p>
                    <select className={inputCls} value={newPayMethod} onChange={e => setNewPayMethod(e.target.value)}>
                      <option value="boleto">Boleto</option>
                      <option value="pix">PIX</option>
                      <option value="cartao">Cartão</option>
                      <option value="transferencia">Transferência</option>
                    </select>
                  </div>
                </div>
                <button onClick={addPayment} className="px-4 py-1.5 text-xs bg-amber-500 text-black rounded-lg font-medium hover:bg-amber-400">
                  + Registrar
                </button>
              </div>

              {/* Payment list */}
              <div className="space-y-2">
                {(data.payments ?? []).length === 0 && <p className="text-sm text-gray-600 text-center py-4">Nenhuma cobrança registrada.</p>}
                {(data.payments ?? []).map((p: any) => (
                  <div key={p.id} className="flex items-center justify-between bg-gray-900 border border-gray-800 rounded-lg px-4 py-3">
                    <div className="flex items-center gap-3">
                      <span className={`text-xs px-2 py-0.5 rounded-full ${PAY_COLOR[p.status]}`}>{PAY_LABEL[p.status]}</span>
                      <span className="text-sm text-gray-300 font-mono">{p.reference}</span>
                      <span className="text-xs text-gray-500">venc. {fmtDate(p.due_date)}</span>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-sm font-semibold text-amber-400">R$ {fmt(p.amount)}</span>
                      {p.status !== 'paid' && p.status !== 'cancelled' && (
                        <button onClick={() => markPaid(p.id)}
                          className="text-xs px-2 py-1 bg-emerald-500/10 text-emerald-400 rounded hover:bg-emerald-500/20">
                          Marcar pago
                        </button>
                      )}
                      {p.paid_date && <span className="text-xs text-gray-500">pago {fmtDate(p.paid_date)}</span>}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ── USUÁRIOS ── */}
          {tab === 'usuarios' && (
            <div className="space-y-3">
              <div className="flex justify-end">
                <button onClick={() => { setShowAddUser(v => !v); setCreatedCreds(null); }}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs text-amber-400 border border-amber-500/30 rounded-lg hover:bg-amber-500/10">
                  <UserPlus size={12}/> {showAddUser ? 'Cancelar' : 'Adicionar usuário'}
                </button>
              </div>

              {showAddUser && (
                <div className="bg-gray-900 border border-gray-800 rounded-lg p-4 space-y-3">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <p className={labelCls}>Nome</p>
                      <input className={inputCls} value={newUser.name} onChange={e => setNewUser(u => ({...u, name: e.target.value}))}/>
                    </div>
                    <div>
                      <p className={labelCls}>E-mail</p>
                      <input className={inputCls} value={newUser.email} onChange={e => setNewUser(u => ({...u, email: e.target.value}))}/>
                    </div>
                    <div>
                      <p className={labelCls}>Senha (opcional — gera uma se vazio)</p>
                      <input className={inputCls} value={newUser.password} onChange={e => setNewUser(u => ({...u, password: e.target.value}))}/>
                    </div>
                    <div>
                      <p className={labelCls}>Papel</p>
                      <select className={inputCls} value={newUser.role} onChange={e => setNewUser(u => ({...u, role: e.target.value}))}>
                        <option value="owner">Master da Empresa (Owner)</option>
                        <option value="admin">Admin de Apoio</option>
                        <option value="technician">Técnico / Controle</option>
                        <option value="viewer">Visualizador</option>
                      </select>
                    </div>
                  </div>
                  <button onClick={addUser} disabled={addingUser || !newUser.email || !newUser.name}
                    className="px-3 py-1.5 text-xs bg-amber-500 text-black rounded-lg font-medium hover:bg-amber-400 disabled:opacity-50">
                    {addingUser ? 'Criando…' : 'Criar usuário'}
                  </button>
                </div>
              )}

              {createdCreds && (
                <div className={`border rounded-lg px-4 py-3 text-xs space-y-1 ${createdCreds.emailSent ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400' : 'bg-amber-500/10 border-amber-500/30 text-amber-400'}`}>
                  <p className="font-medium">
                    {createdCreds.emailSent ? 'Usuário criado — credenciais enviadas por e-mail.' : 'Usuário criado, mas o e-mail não pôde ser enviado (SMTP indisponível). Envie manualmente:'}
                  </p>
                  <p>E-mail: <span className="font-mono">{createdCreds.email}</span></p>
                  <p>Senha temporária: <span className="font-mono">{createdCreds.password}</span> (troca obrigatória no 1º login)</p>
                </div>
              )}

              {(data.users ?? []).map((u: any) => (
                <div key={u.id} className="flex items-center justify-between bg-gray-900 border border-gray-800 rounded-lg px-4 py-3">
                  <div className="flex items-center gap-3">
                    <div className="w-7 h-7 bg-gray-800 rounded-full flex items-center justify-center text-xs text-gray-400 font-bold">{u?.name?.[0]?.toUpperCase()}</div>
                    <div>
                      <p className="text-sm text-gray-200">{u?.name ?? '—'}</p>
                      <p className="text-xs text-gray-500">{u?.email ?? ''}</p>
                    </div>
                  </div>
                  <span className={`text-xs px-2 py-0.5 rounded-full border ${u.role === 'owner' ? 'bg-amber-500/15 text-amber-300 border-amber-500/30 font-medium' : 'text-gray-400 border-gray-800'}`}>
                    {u.role === 'owner' ? 'Master da Empresa' : u.role === 'admin' ? 'Admin de Apoio' : u.role === 'technician' ? 'Técnico' : u.role === 'viewer' ? 'Visualizador' : u.role}
                  </span>
                </div>
              ))}
              {(data.users ?? []).length === 0 && <p className="text-sm text-gray-600 text-center py-4">Nenhum usuário vinculado.</p>}
            </div>
          )}

          {/* ── CHAVES ── */}
          {tab === 'chaves' && (
            <div className="space-y-3">
              <div className="flex justify-end">
                <div className="flex gap-2">
                  <button onClick={() => setShowDownload(true)}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs bg-amber-500 text-black rounded-lg font-medium hover:bg-amber-400">
                    <Download size={12}/> Instalador
                  </button>
                  <button onClick={genKey} className="flex items-center gap-1.5 px-3 py-1.5 text-xs text-amber-400 border border-amber-500/30 rounded-lg hover:bg-amber-500/10">
                    <Plus size={12}/> Nova chave
                  </button>
                </div>
              </div>
              {(data.keys ?? []).map((k: any) => (
                <div key={k.id} className="bg-gray-900 border border-gray-800 rounded-lg px-4 py-3">
                  <div className="flex items-center justify-between mb-1">
                    <p className="text-sm text-gray-300 font-medium">{k.name}</p>
                    <span className={`text-xs px-2 py-0.5 rounded-full ${k.is_active ? 'bg-emerald-500/10 text-emerald-400' : 'bg-gray-700 text-gray-500'}`}>
                      {k.is_active ? 'Ativa' : 'Inativa'}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 font-mono text-xs text-gray-500 bg-gray-800 rounded px-2 py-1">
                    <span className="flex-1 truncate">{k.key_value}</span>
                    <CopyBtn text={k.key_value}/>
                  </div>
                  <p className="text-xs text-gray-600 mt-1">
                    Comando: <span className="font-mono text-gray-500">spektr-agent.exe --install --key={k.key_value} --server=http://IP:3001</span>
                    <CopyBtn text={`spektr-agent.exe --install --key=${k.key_value} --server=http://SEU_IP:3001`}/>
                  </p>
                  <div className="text-[11px] text-gray-500 mt-1.5 flex items-center justify-between pt-1.5 border-t border-gray-800/80">
                    <span className="flex items-center gap-1 text-amber-400">
                      <Zap size={11}/> Spektr Switch (Migração de RMM):
                    </span>
                    <CopyBtn text={`powershell -ExecutionPolicy Bypass -Command "$t='${k.key_value}'; irm https://spektr.objetivaatacadista.com.br/download/spektr-switch.ps1 -OutFile $env:TEMP\\switch.ps1; & $env:TEMP\\switch.ps1 -TenantToken $t"`}/>
                  </div>
                </div>
              ))}
              {(data.keys ?? []).length === 0 && <p className="text-sm text-gray-600 text-center py-4">Nenhuma chave.</p>}
            </div>
          )}

          {/* ── MÁQUINAS ── */}
          {tab === 'maquinas' && (
            <div className="space-y-2">
              <div className="flex gap-4 text-xs text-gray-500 mb-3">
                <span className="flex items-center gap-1"><Wifi size={11} className="text-emerald-400"/> {(data.machines ?? []).filter((m: any) => m.status === 'online').length} online</span>
                <span className="flex items-center gap-1"><WifiOff size={11} className="text-gray-500"/> {(data.machines ?? []).filter((m: any) => m.status !== 'online').length} offline</span>
              </div>
              {(data.machines ?? []).map((m: any) => (
                <div key={m.id} className="flex items-center gap-3 bg-gray-900 border border-gray-800 rounded-lg px-4 py-2.5">
                  {m.status === 'online'
                    ? <Wifi size={13} className="text-emerald-400 flex-shrink-0"/>
                    : <WifiOff size={13} className="text-gray-600 flex-shrink-0"/>}
                  <div className="flex-1 min-w-0">
                    <p className="text-sm text-gray-200 truncate">{m.hostname}</p>
                    <p className="text-xs text-gray-500 truncate">{m.os_name}</p>
                  </div>
                  <p className="text-xs text-gray-600">{m.last_seen ? new Date(m.last_seen).toLocaleString('pt-BR') : ''}</p>
                </div>
              ))}
              {(data.machines ?? []).length === 0 && <p className="text-sm text-gray-600 text-center py-4">Nenhuma máquina.</p>}
            </div>
          )}
        </div>
      </div>
    </div>

    {showDownload && data && (
      <DownloadModal
        clientId={clientId}
        clientName={data?.name ?? ''}
        keys={data?.keys ?? []}
        onClose={() => setShowDownload(false)}
      />
    )}

    <ConfirmDialog
      open={confirmToggle}
      danger={!!data?.is_active}
      title={data?.is_active ? 'Remover cliente' : 'Reativar cliente'}
      message={data?.is_active
        ? `Remover o cliente "${data?.name}"? Ele será desativado — máquinas param de faturar e o acesso é bloqueado, mas o histórico é preservado.`
        : `Reativar o cliente "${data?.name}"? Máquinas voltam a conectar e o acesso é liberado normalmente.`}
      confirmLabel={data?.is_active ? 'Remover' : 'Reativar'}
      onConfirm={toggleActive}
      onCancel={() => setConfirmToggle(false)}
    />
    </>
  );
}

// ── New Client Modal ──────────────────────────────────────────────────
function NewClientModal({ plans, onClose, onCreated }: any) {
  const [form, setForm] = useState<any>(() => {
    const basic = plans.find((p: any) => p.slug === 'basic');
    return { plan: 'basic', payment_day: 10, payment_method: 'boleto', monthly_value: Number(basic?.price_monthly ?? 0) };
  });
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  const [result, setResult] = useState<any>(null);

  const create = async () => {
    if (!form.name || !form.contact_email) { setErr('Nome e e-mail são obrigatórios.'); return; }
    setSaving(true); setErr('');
    try {
      const r = await apiFetch('/api/admin/clients', { method: 'POST', body: JSON.stringify(form) });
      setResult(r);
    } catch (e: any) { setErr(e.message); }
    setSaving(false);
  };

  const inputCls = 'w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-gray-200 focus:outline-none focus:border-amber-500';
  const labelCls = 'text-xs text-gray-500 mb-1';

  if (result) return (
    <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-4">
      <div className="bg-gray-950 border border-gray-800 rounded-2xl w-full max-w-md p-6 space-y-4">
        <div className="flex items-center gap-3">
          <CheckCircle2 size={24} className="text-emerald-400"/>
          <h3 className="text-white font-semibold">Cliente criado!</h3>
        </div>
        <div className="bg-gray-900 rounded-xl p-4 space-y-2">
          <p className="text-xs text-gray-500">Login do cliente</p>
          <div className="flex items-center gap-2 bg-gray-800 rounded px-2 py-1.5 font-mono text-xs text-amber-400">
            <span className="flex-1">{form.contact_email} / {result.initial_password}</span>
            <CopyBtn text={`${form.contact_email} / ${result.initial_password}`}/>
          </div>
          <p className={`text-[11px] ${result.email_sent ? 'text-emerald-400' : 'text-red-400'}`}>
            {result.email_sent ? '✓ Credenciais enviadas por email' : '⚠ Falha ao enviar email — anote a senha acima, ela não aparece de novo'}
          </p>
          <p className="text-xs text-gray-500 mt-3">Agent Key</p>
          <div className="flex items-center gap-2 bg-gray-800 rounded px-2 py-1.5 font-mono text-xs text-amber-400">
            <span className="flex-1">{result.key_value}</span>
            <CopyBtn text={result.key_value}/>
          </div>
          <p className="text-xs text-gray-500 mt-2">Comando de instalação:</p>
          <div className="flex items-center gap-1 bg-gray-800 rounded px-2 py-1.5 font-mono text-xs text-gray-300">
            <span className="flex-1 truncate">spektr-agent.exe --install --key={result.key_value} --server=http://SEU_IP:3001</span>
            <CopyBtn text={`spektr-agent.exe --install --key=${result.key_value} --server=http://SEU_IP:3001`}/>
          </div>
        </div>
        <button onClick={() => { onCreated(); onClose(); }} className="w-full py-2 bg-amber-500 text-black rounded-lg font-medium text-sm hover:bg-amber-400">
          Fechar
        </button>
      </div>
    </div>
  );

  return (
    <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-4">
      <div className="bg-gray-950 border border-gray-800 rounded-2xl w-full max-w-lg p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-white font-semibold">Novo Cliente</h3>
          <button onClick={onClose}><X size={16} className="text-gray-500"/></button>
        </div>
        {err && <p className="text-xs text-red-400 bg-red-500/10 rounded p-2">{err}</p>}
        <div className="grid grid-cols-2 gap-3">
          {[
            ['name','Razão Social / Nome', 'text'],
            ['contact_email','E-mail', 'email'],
            ['contact_phone','Telefone', 'text'],
            ['cnpj','CNPJ', 'text'],
            ['responsible_name','Responsável', 'text'],
            ['responsible_phone','Tel. Responsável', 'text'],
          ].map(([k, lbl, t]) => (
            <div key={k}>
              <p className={labelCls}>{lbl}</p>
              <input type={t === 'email' ? 'email' : 'text'} className={inputCls} value={form[k] ?? ''} onChange={e => setForm((f: any) => ({...f, [k]: maskField(k, e.target.value)}))}/>
            </div>
          ))}
          <div>
            <p className={labelCls}>Plano</p>
            <select className={inputCls} value={form.plan} onChange={e => {
              const slug = e.target.value;
              // Value follows the plan for the three fixed-price tiers —
              // only Enterprise ("sob consulta") is freely editable.
              const selected = plans.find((p: any) => p.slug === slug);
              setForm((f: any) => ({...f, plan: slug, monthly_value: slug === 'enterprise' ? f.monthly_value : Number(selected?.price_monthly ?? 0)}));
            }}>
              {plans.map((p: any) => <option key={p.slug} value={p.slug}>{p.name}</option>)}
            </select>
          </div>
          <div>
            <p className={labelCls}>Valor Mensal (R$)</p>
            <input type="text" inputMode="decimal" className={inputCls} disabled={form.plan !== 'enterprise'}
              value={formatBRLNumber(form.monthly_value)} onChange={e => setForm((f: any) => ({...f, monthly_value: unmaskCurrencyToNumber(e.target.value)}))}/>
            {form.plan !== 'enterprise' && <p className="text-[10px] text-gray-600 mt-1">Definido pelo plano — só editável no Empresarial</p>}
          </div>
          <div>
            <p className={labelCls}>Dia de Vencimento</p>
            <input type="number" min="1" max="28" className={inputCls} value={form.payment_day} onChange={e => setForm((f: any) => ({...f, payment_day: e.target.value}))}/>
          </div>
          <div>
            <p className={labelCls}>Forma de Pagamento</p>
            <select className={inputCls} value={form.payment_method} onChange={e => setForm((f: any) => ({...f, payment_method: e.target.value}))}>
              <option value="boleto">Boleto</option>
              <option value="pix">PIX</option>
              <option value="cartao">Cartão</option>
              <option value="transferencia">Transferência</option>
            </select>
          </div>
          <div>
            <p className={labelCls}>Início do Contrato</p>
            <input type="date" className={inputCls} value={form.contract_start ?? ''} onChange={e => setForm((f: any) => ({...f, contract_start: e.target.value}))}/>
          </div>
          <div>
            <p className={labelCls}>Fim do Contrato</p>
            <input type="date" className={inputCls} value={form.contract_end ?? ''} onChange={e => setForm((f: any) => ({...f, contract_end: e.target.value}))}/>
          </div>
        </div>
        <button onClick={create} disabled={saving}
          className="w-full py-2.5 bg-amber-500 text-black rounded-xl font-semibold text-sm hover:bg-amber-400 disabled:opacity-50">
          {saving ? 'Criando…' : 'Criar Cliente'}
        </button>
      </div>
    </div>
  );
}

// ── Download Modal ───────────────────────────────────────────────────────
interface AgentKey { id: string; name: string; key_value: string; is_active: number; }
interface DownloadModalProps {
  clientId: string;
  clientName: string;
  keys: AgentKey[];
  onClose: () => void;
}
function DownloadModal({ clientId, clientName, keys, onClose }: DownloadModalProps) {
  const activeKeys = keys.filter(k => k.is_active);
  const [selectedKey, setSelectedKey] = useState<AgentKey | null>(activeKeys[0] ?? null);
  const [downloading, setDownloading] = useState(false);
  const [agentMeta, setAgentMeta] = useState<{ version: string; size_bytes?: number | null } | null>(null);

  useEffect(() => {
    fetch(`${API}/api/agent/version`)
      .then(r => r.json())
      .then(d => { if (d?.version) setAgentMeta({ version: d.version, size_bytes: d.size_bytes ?? null }); })
      .catch(() => {});
  }, []);

  const downloadURL = selectedKey
    ? `${API}/api/agent/download/${selectedKey.id}`
    : '';

  const handleDownload = () => {
    if (!selectedKey) return;
    setDownloading(true);
    const a = document.createElement('a');
    a.href = downloadURL;
    const verSuffix = agentMeta?.version ? `-v${agentMeta.version}` : '';
    a.download = `Spektr-Agent${verSuffix}-${(clientName || 'Cliente').replace(/[^a-zA-Z0-9_-]/g, '_')}.exe`;
    a.click();
    setTimeout(() => setDownloading(false), 2000);
  };

  return (
    <div className="fixed inset-0 bg-black/80 flex items-center justify-center z-50 p-4">
      <div className="bg-gray-950 border border-gray-800 rounded-2xl w-full max-w-md">

        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-800">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 bg-amber-500/10 rounded-lg flex items-center justify-center">
              <Download size={16} className="text-amber-400" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-white font-semibold text-sm">Instalador do Agente</h2>
                {agentMeta?.version && (
                  <span className="px-2 py-0.5 text-[11px] font-mono font-semibold rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                    v{agentMeta.version}
                  </span>
                )}
              </div>
              <p className="text-xs text-gray-500">
                {clientName}
                {agentMeta?.size_bytes ? ` · ${(agentMeta.size_bytes / 1024 / 1024).toFixed(1)} MB` : ''}
              </p>
            </div>
          </div>
          <button onClick={onClose} className="text-gray-500 hover:text-white"><X size={16} /></button>
        </div>

        <div className="p-6 space-y-5">

          {/* Seleção de chave */}
          {activeKeys.length === 0 ? (
            <div className="text-center py-4">
              <p className="text-sm text-red-400">Nenhuma chave ativa.</p>
              <p className="text-xs text-gray-500 mt-1">Crie uma chave na aba Chaves primeiro.</p>
            </div>
          ) : (
            <>
              <div>
                <p className="text-xs font-medium text-gray-400 mb-2 flex items-center gap-1.5">
                  <Key size={12} className="text-amber-400" /> Selecione a chave
                </p>
                <div className="space-y-2">
                  {activeKeys.map(k => (
                    <label key={k.id}
                      className={`flex items-center gap-3 p-3 rounded-xl border cursor-pointer transition-colors
                        ${selectedKey?.id === k.id
                          ? 'border-amber-500/50 bg-amber-500/5'
                          : 'border-gray-800 hover:border-gray-700'}`}>
                      <input type="radio" name="key" className="accent-amber-400"
                        checked={selectedKey?.id === k.id}
                        onChange={() => setSelectedKey(k)} />
                      <div className="flex-1 min-w-0">
                        <p className="text-sm text-gray-200">{k.name}</p>
                        <p className="text-xs text-gray-600 font-mono truncate">{k.key_value}</p>
                      </div>
                    </label>
                  ))}
                </div>
              </div>

              {/* Botão principal de download */}
              <button onClick={handleDownload} disabled={!selectedKey || downloading}
                className="w-full flex items-center justify-center gap-2 py-3.5 bg-amber-500 text-black
                  rounded-xl font-bold text-sm hover:bg-amber-400 disabled:opacity-50 disabled:cursor-not-allowed
                  transition-colors">
                {downloading
                  ? <><div className="w-4 h-4 border-2 border-black border-t-transparent rounded-full animate-spin" /> Preparando…</>
                  : <><Download size={16} /> {agentMeta?.version ? `Baixar Spektr-Agent v${agentMeta.version}.exe` : 'Baixar Spektr-Agent.exe'}</>}
              </button>

              {/* Link direto */}
              {selectedKey && (
                <div>
                  <p className="text-xs text-gray-500 mb-1.5 flex items-center gap-1">
                    <Monitor size={11} /> Link direto (compartilhar com o cliente)
                  </p>
                  <div className="flex items-center gap-1 bg-gray-900 border border-gray-800 rounded-lg px-3 py-2">
                    <span className="flex-1 text-xs font-mono text-gray-400 truncate">{downloadURL}</span>
                    <CopyBtn text={downloadURL} />
                  </div>
                </div>
              )}

              {/* Instruções */}
              <div className="bg-gray-900 border border-gray-800 rounded-xl p-4 space-y-2">
                <p className="text-xs font-medium text-gray-300">Como instalar:</p>
                <div className="space-y-1.5 text-xs text-gray-500">
                  <p className="flex items-start gap-2">
                    <span className="w-4 h-4 rounded-full bg-amber-500/20 text-amber-400 flex items-center justify-center text-xs flex-shrink-0 font-bold">1</span>
                    Envie o <span className="text-gray-300 font-medium mx-1">.exe</span> para a máquina do cliente
                  </p>
                  <p className="flex items-start gap-2">
                    <span className="w-4 h-4 rounded-full bg-amber-500/20 text-amber-400 flex items-center justify-center text-xs flex-shrink-0 font-bold">2</span>
                    <span>Clique com botão direito → <span className="text-amber-400 font-medium">Executar como Administrador</span></span>
                  </p>
                  <p className="flex items-start gap-2">
                    <span className="w-4 h-4 rounded-full bg-emerald-500/20 text-emerald-400 flex items-center justify-center text-xs flex-shrink-0 font-bold">✓</span>
                    A máquina aparece online no painel automaticamente
                  </p>
                </div>
              </div>

              {/* Spektr Switch: Migração Automática de Outros RMMs */}
              {selectedKey && (
                <div className="bg-gradient-to-br from-amber-500/10 via-gray-900 to-gray-900 border border-amber-500/30 rounded-xl p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-bold text-amber-400 flex items-center gap-1.5">
                      <Zap size={14} className="text-amber-400" />
                      Spektr Switch — Migração Zero-Reboot (1 Clique)
                    </p>
                    <span className="text-[10px] bg-amber-500/20 text-amber-300 px-2 py-0.5 rounded-full font-medium">
                      Multi-RMM
                    </span>
                  </div>
                  <p className="text-[11px] text-gray-400 leading-relaxed">
                    Desinstala silenciosamente <strong>NinjaOne, Datto RMM, Atera, AnyDesk e TeamViewer</strong> e instala o Spektr nesta organização sem reiniciar o Windows.
                  </p>
                  <div>
                    <p className="text-[11px] text-gray-500 mb-1 flex items-center gap-1">
                      <Terminal size={11} /> Comando PowerShell (Copiar & Colar):
                    </p>
                    <div className="flex items-center gap-2 bg-black/60 border border-gray-800 rounded-lg px-2.5 py-1.5">
                      <span className="flex-1 text-[11px] font-mono text-emerald-400 truncate">
                        {`powershell -ExecutionPolicy Bypass -Command "$t='${selectedKey.key_value}'; irm https://spektr.objetivaatacadista.com.br/download/spektr-switch.ps1 -OutFile $env:TEMP\\switch.ps1; & $env:TEMP\\switch.ps1 -TenantToken $t"`}
                      </span>
                      <CopyBtn text={`powershell -ExecutionPolicy Bypass -Command "$t='${selectedKey.key_value}'; irm https://spektr.objetivaatacadista.com.br/download/spektr-switch.ps1 -OutFile $env:TEMP\\switch.ps1; & $env:TEMP\\switch.ps1 -TenantToken $t"`} />
                    </div>
                  </div>
                  <div className="flex items-center justify-between pt-1 text-[11px] text-gray-500">
                    <span>✓ Compatível com GPO e AD</span>
                    <a
                      href="/download/spektr-switch.ps1"
                      download="spektr-switch.ps1"
                      className="text-amber-400 hover:underline flex items-center gap-1"
                    >
                      <Download size={11} /> Baixar script (.ps1)
                    </a>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}


// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
// MAIN PAGE
// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
export default function AdminPage() {
  const router = useRouter();
  const { t, locale, setLocale } = useI18n();
  const [tab, setTab] = useState<'dashboard'|'clients'|'plans'|'financial'>('dashboard');
  const [dash, setDash] = useState<any>(null);
  const [clients, setClients] = useState<any[]>([]);
  const [plans, setPlans] = useState<any[]>([]);
  const [payments, setPayments] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [filterPlan, setFilterPlan] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [showNew, setShowNew] = useState(false);
  const [selectedClient, setSelectedClient] = useState<string | null>(null);
  const [user, setUser] = useState<any>(null);

  useEffect(() => {
    const token = localStorage.getItem('spektr_token');
    const u = localStorage.getItem('spektr_user');
    if (!token) { router.push('/login'); return; }
    if (u) { const parsed = JSON.parse(u); if (parsed.role !== 'superadmin') { router.push('/'); return; } setUser(parsed); }
  }, [router]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [dashRes, clientsRes, plansRes] = await Promise.allSettled([
        apiFetch<any>('/api/admin/dashboard'),
        apiFetch<any[]>('/api/admin/clients'),
        apiFetch<any[]>('/api/admin/plans'),
      ]);

      if (dashRes.status === 'fulfilled' && dashRes.value) {
        setDash(dashRes.value);
      } else {
        console.error('Falha ao carregar dashboard admin:', dashRes.status === 'rejected' ? dashRes.reason : 'Vazio');
      }

      if (clientsRes.status === 'fulfilled') {
        setClients(clientsRes.value || []);
      } else {
        console.error('Falha ao carregar clientes:', clientsRes.status === 'rejected' ? clientsRes.reason : 'Vazio');
      }

      if (plansRes.status === 'fulfilled') {
        setPlans(plansRes.value || []);
      } else {
        console.error('Falha ao carregar planos:', plansRes.status === 'rejected' ? plansRes.reason : 'Vazio');
      }

      if (dashRes.status === 'rejected' && clientsRes.status === 'rejected') {
        const errMsg = (dashRes as PromiseRejectedResult).reason?.message || 'Falha de comunicação com a API / Banco de dados.';
        setLoadError(errMsg);
        if (errMsg.includes('401') || errMsg.includes('403')) router.push('/login');
      }
    } catch (e: any) {
      console.error('Erro ao carregar dados admin:', e);
      setLoadError(e?.message || 'Erro de conexão com a API.');
      if (e.message?.includes('401') || e.message?.includes('403')) router.push('/login');
    }
    setLoading(false);
  }, [router]);

  const loadPayments = useCallback(async () => {
    try {
      // Aggregate all overdue/pending from dashboard
    } catch {}
  }, []);

  useEffect(() => { if (user) loadAll(); }, [user, loadAll]);

  const logout = () => {
    localStorage.clear();
    document.cookie = 'spektr_token=; path=/; max-age=0';
    router.push('/login');
  };

  // Guard: garante que plans é sempre array de objetos válidos
const safePlans = (plans ?? []).filter((p: any) => p && p.slug && p.name);

const filtered = clients.filter((c: any) => {
    const q = search.toLowerCase();
    const matchQ = !q || c.name?.toLowerCase().includes(q) || c.contact_email?.toLowerCase().includes(q) || c.cnpj?.includes(q);
    const matchP = !filterPlan || c.plan === filterPlan || c.plan?.startsWith(filterPlan.slice(0,4));
    const matchS = !filterStatus || (filterStatus === 'active' ? c.is_active : !c.is_active);
    return matchQ && matchP && matchS;
  });

  const tabs = [
    { id: 'dashboard', label: t('admin.dashboard', 'Dashboard'),  icon: LayoutDashboard },
    { id: 'clients',   label: t('admin.clients', 'Clientes'),   icon: Building2 },
    { id: 'plans',     label: t('admin.plans', 'Planos'),     icon: Package },
    { id: 'financial', label: t('admin.financial', 'Financeiro'), icon: CreditCard },
  ] as const;

  // Matches the feature keys actually stored in plans.features (a JSON
  // array of enabled keys, e.g. ["machines","inventory",...] — see
  // db/spektr_schema_railway.sql) and gated on in Sidebar.tsx. Order here
  // is display order in the plan card.
  const FEAT_LABEL: Record<string, string> = {
    machines: 'Máquinas', inventory: 'Inventário', telemetry: 'Telemetria',
    map: 'Mapa', terminal: 'Terminal', deploy: 'Deploy', scripts: 'Scripts',
    patches: 'Patches', usb: 'Controle de USB', processes: 'Processos',
    rdp: 'Acesso Remoto (RDP)', ai: 'IA Preditiva', reports: 'Relatórios',
    audit: 'Auditoria', resilience: 'Resiliência',
  };

  return (
    <div className="min-h-screen bg-gray-950 text-white flex flex-col">
      {/* Top bar */}
      <header className="h-14 border-b border-gray-800 flex items-center justify-between px-6 flex-shrink-0">
        <div className="flex items-center gap-4">
          <span className="text-lg font-bold tracking-widest text-amber-400">SPEKTR</span>
          <span className="text-xs text-gray-600">|</span>
          <div className="flex items-center gap-1.5 text-xs text-amber-500/80">
            <ShieldCheck size={13}/>
            <span>{t('admin.title', 'Painel Superadmin')}</span>
          </div>
        </div>
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-0.5 bg-gray-900 border border-gray-800 p-0.5 rounded-lg">
            {(['pt', 'en', 'es'] as Language[]).map(l => (
              <button
                key={l}
                onClick={() => setLocale(l)}
                className={`px-1.5 py-0.5 text-[10px] rounded font-medium transition-colors ${
                  locale === l ? 'bg-amber-500 text-black font-bold' : 'text-gray-400 hover:text-white'
                }`}
              >
                {l === 'pt' ? '🇧🇷 PT' : l === 'en' ? '🇺🇸 EN' : '🇪🇸 ES'}
              </button>
            ))}
          </div>
          <button onClick={() => router.push('/')}
            className="flex items-center gap-1.5 text-xs text-gray-500 hover:text-gray-300">
            <ArrowLeft size={13}/> {t('admin.back_to_rmm', 'Painel RMM')}
          </button>
          <button onClick={() => loadAll()} className="text-gray-600 hover:text-amber-400">
            <RefreshCw size={14}/>
          </button>
          <div className="flex items-center gap-2 text-xs text-gray-400">
            <span>{user?.name}</span>
            <button onClick={logout} className="text-gray-600 hover:text-red-400"><LogOut size={13}/></button>
          </div>
        </div>
      </header>

      <div className="flex flex-col md:flex-row flex-1 overflow-hidden">
        {/* Sidebar */}
        <aside className="w-full md:w-48 border-b md:border-b-0 md:border-r border-gray-800 flex md:flex-col py-2 md:py-4 flex-shrink-0 overflow-x-auto md:overflow-y-auto">
          {tabs.map(t => (
            <button key={t.id} onClick={() => setTab(t.id)}
              className={`flex items-center gap-2.5 md:gap-3 px-3.5 md:px-4 py-2 md:py-2.5 text-xs sm:text-sm transition-colors text-left whitespace-nowrap
                ${tab === t.id ? 'bg-amber-500/10 text-amber-400 border-b-2 md:border-b-0 md:border-r-2 border-amber-400 font-semibold' : 'text-gray-500 hover:text-gray-300 hover:bg-gray-900'}`}>
              <t.icon size={15}/>
              {t.label}
            </button>
          ))}
        </aside>

        {/* Content */}
        <main className="flex-1 overflow-y-auto">
          {loading && (
            <div className="flex flex-col items-center justify-center h-64 text-gray-500 gap-3">
              <RefreshCw size={24} className="animate-spin text-amber-400" />
              <span className="text-sm">Carregando métricas e dados do sistema…</span>
            </div>
          )}

          {!loading && loadError && (
            <div className="p-6 m-6 bg-red-500/10 border border-red-500/30 rounded-2xl flex items-start gap-4">
              <AlertTriangle size={24} className="text-red-400 flex-shrink-0 mt-0.5" />
              <div className="space-y-1 flex-1">
                <p className="text-sm font-bold text-white">Falha na sincronização com o banco de dados / API</p>
                <p className="text-xs text-gray-400 leading-relaxed">
                  Não foi possível obter resposta completa do backend ({API}). Verifique se a aplicação Node.js do backend está em execução no painel da Hostinger e se as credenciais do MySQL estão corretas.
                </p>
                <p className="text-[11px] font-mono text-red-400 pt-1">Detalhe técnico: {loadError}</p>
                <div className="pt-2">
                  <button
                    onClick={() => loadAll()}
                    className="px-3 py-1.5 bg-amber-500 hover:bg-amber-400 text-black text-xs font-semibold rounded-lg flex items-center gap-1.5 transition-colors"
                  >
                    <RefreshCw size={13} /> Tentar Reconectar
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* ── DASHBOARD ── */}
          {!loading && tab === 'dashboard' && (
            <div className="p-6 space-y-6">
              <div className="flex items-center justify-between">
                <h1 className="text-xl font-bold text-white">Dashboard SuperAdmin</h1>
                <button
                  onClick={() => loadAll()}
                  className="px-3 py-1 bg-gray-900 border border-gray-800 hover:border-gray-700 text-xs text-gray-400 hover:text-white rounded-lg flex items-center gap-1.5 transition-colors"
                >
                  <RefreshCw size={12} /> Atualizar Dados
                </button>
              </div>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <KpiCard icon={Building2}   label="Total Clientes"   value={dash?.clients?.total ?? clients?.length ?? 0} sub={`${dash?.clients?.active ?? clients?.filter((c: any) => c.is_active)?.length ?? 0} ativos`} color="amber"/>
                <KpiCard icon={Monitor}     label="Máquinas"         value={dash?.machines?.total ?? 0}        sub={`${dash?.machines?.online ?? 0} online`} color="sky"/>
                <KpiCard icon={TrendingUp}  label="MRR"              value={`R$ ${fmt(dash?.revenue?.mrr ?? 0)}`} color="emerald"/>
                <KpiCard icon={AlertTriangle} label="Inadimplentes"  value={dash?.overdue?.count ?? 0}         color="red"/>
              </div>
              <div>
                <h2 className="text-sm font-semibold text-gray-400 mb-3">Clientes recentes</h2>
                <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
                  <table className="w-full">
                    <thead><tr className="border-b border-gray-800">
                      {['Nome','E-mail','Plano','Valor/mês','Status'].map(h => (
                        <th key={h} className="text-left text-xs text-gray-500 px-4 py-3 font-medium">{h}</th>
                      ))}
                    </tr></thead>
                    <tbody>
                      {(dash?.recent_clients ?? clients?.slice(0, 6) ?? []).map((c: any) => (
                        <tr key={c.id} onClick={() => setSelectedClient(c.id)}
                          className="border-b border-gray-800/50 hover:bg-gray-800/50 cursor-pointer transition-colors">
                          <td className="px-4 py-3 text-sm text-gray-200">{c?.name ?? '—'}</td>
                          <td className="px-4 py-3 text-sm text-gray-400">{c.contact_email || c.email || '—'}</td>
                          <td className="px-4 py-3"><Badge plan={c.plan}/></td>
                          <td className="px-4 py-3 text-sm text-amber-400">R$ {fmt(c.monthly_value)}</td>
                          <td className="px-4 py-3">
                            <span className={`text-xs px-2 py-0.5 rounded-full ${c.is_active ? 'bg-emerald-500/10 text-emerald-400' : 'bg-red-500/10 text-red-400'}`}>
                              {c.is_active ? 'Ativo' : 'Inativo'}
                            </span>
                          </td>
                        </tr>
                      ))}
                      {(dash?.recent_clients ?? clients ?? []).length === 0 && (
                        <tr>
                          <td colSpan={5} className="px-4 py-6 text-center text-xs text-gray-500">
                            Nenhum cliente cadastrado no momento.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* ── CLIENTS ── */}
          {!loading && tab === 'clients' && (
            <div className="p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h1 className="text-xl font-bold text-white">Clientes <span className="text-gray-600 font-normal text-base">({filtered.length})</span></h1>
                <button onClick={() => setShowNew(true)}
                  className="flex items-center gap-1.5 px-4 py-2 bg-amber-500 text-black rounded-lg font-medium text-sm hover:bg-amber-400">
                  <Plus size={14}/> Novo Cliente
                </button>
              </div>
              <div className="flex gap-3">
                <div className="relative flex-1">
                  <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500"/>
                  <input className="w-full bg-gray-900 border border-gray-800 rounded-lg pl-9 pr-4 py-2 text-sm text-gray-300 focus:outline-none focus:border-amber-500"
                    placeholder="Buscar por nome, e-mail ou CNPJ…" value={search} onChange={e => setSearch(e.target.value)}/>
                </div>
                <select className="bg-gray-900 border border-gray-800 rounded-lg px-3 py-2 text-sm text-gray-400"
                  value={filterPlan} onChange={e => setFilterPlan(e.target.value)}>
                  <option value="">Todos os planos</option>
                  <option value="basico">Básico</option>
                  <option value="inter">Intermediário</option>
                  <option value="premium">Premium</option>
                  <option value="empresa">Empresarial</option>
                </select>
                <select className="bg-gray-900 border border-gray-800 rounded-lg px-3 py-2 text-sm text-gray-400"
                  value={filterStatus} onChange={e => setFilterStatus(e.target.value)}>
                  <option value="">Todos</option>
                  <option value="active">Ativos</option>
                  <option value="inactive">Inativos</option>
                </select>
              </div>
              <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
                <table className="w-full">
                  <thead><tr className="border-b border-gray-800">
                    {['Cliente','Plano','Máquinas','Valor/mês','Vencimento','Status',''].map(h => (
                      <th key={h} className="text-left text-xs text-gray-500 px-4 py-3 font-medium">{h}</th>
                    ))}
                  </tr></thead>
                  <tbody>
                    {filtered.map((c: any) => (
                      <tr key={c.id} onClick={() => setSelectedClient(c.id)}
                        className="border-b border-gray-800/50 hover:bg-gray-800/50 cursor-pointer transition-colors">
                        <td className="px-4 py-3">
                          <p className="text-sm text-gray-200">{c?.name ?? '—'}</p>
                          <p className="text-xs text-gray-500">{c.contact_email}</p>
                        </td>
                        <td className="px-4 py-3"><Badge plan={c.plan}/></td>
                        <td className="px-4 py-3 text-sm text-gray-400">
                          <span className="text-emerald-400">{c.machines_online}</span>
                          <span className="text-gray-600">/{c.machines_count}</span>
                        </td>
                        <td className="px-4 py-3 text-sm text-amber-400">R$ {fmt(c.monthly_value)}</td>
                        <td className="px-4 py-3 text-xs text-gray-500">Dia {c.payment_day || '—'}</td>
                        <td className="px-4 py-3">
                          <div className="flex flex-col gap-1">
                            <span className={`text-xs px-2 py-0.5 rounded-full w-fit ${c.is_active ? 'bg-emerald-500/10 text-emerald-400' : 'bg-red-500/10 text-red-400'}`}>
                              {c.is_active ? 'Ativo' : 'Inativo'}
                            </span>
                            {c.payments_overdue > 0 && (
                              <span className="text-xs text-red-400 flex items-center gap-1">
                                <AlertTriangle size={10}/> {c.payments_overdue} vencida{c.payments_overdue > 1 ? 's' : ''}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-gray-600"><ChevronRight size={14}/></td>
                      </tr>
                    ))}
                    {filtered.length === 0 && (
                      <tr><td colSpan={7} className="px-4 py-10 text-center text-gray-600 text-sm">Nenhum cliente encontrado.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ── PLANS ── */}
          {!loading && tab === 'plans' && (
            <div className="p-6 space-y-4">
              <h1 className="text-xl font-bold text-white">Planos</h1>
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
                {safePlans.map((p: any) => {
                  // plans.features is a JSON *array* of enabled feature
                  // keys (e.g. ["machines","inventory",...]), not a
                  // {key: boolean} flags object — Object.entries() on an
                  // array yields numeric-index keys ("0","1",...), which
                  // is why this used to render as bare numbers with every
                  // row checked (any non-empty string is truthy).
                  const raw = typeof p.features === 'string' ? JSON.parse(p.features || '[]') : (p.features ?? []);
                  const enabled: string[] = Array.isArray(raw) ? raw : Object.keys(raw).filter(k => raw[k]);
                  return (
                    <div key={p.id} className="bg-gray-900 border border-gray-800 rounded-xl p-5 space-y-4">
                      <div className="flex items-center justify-between">
                        <h3 className="text-white font-semibold">{p.name}</h3>
                        <Badge plan={p.slug}/>
                      </div>
                      <p className="text-2xl font-bold text-amber-400">
                        {p.price_monthly > 0 ? `R$ ${fmt(p.price_monthly)}` : 'Sob consulta'}
                        {p.price_monthly > 0 && <span className="text-xs text-gray-500 font-normal">/mês</span>}
                      </p>
                      <div className="space-y-1 text-xs text-gray-400">
                        <p>Até {p.max_machines >= 9999 ? 'ilimitadas' : p.max_machines} máquinas</p>
                      </div>
                      <div className="space-y-1">
                        {Object.entries(FEAT_LABEL).map(([k, label]) => {
                          const v = enabled.includes(k);
                          return (
                            <div key={k} className="flex items-center gap-2 text-xs">
                              {v
                                ? <Check size={11} className="text-emerald-400 flex-shrink-0"/>
                                : <X size={11} className="text-gray-600 flex-shrink-0"/>}
                              <span className={v ? 'text-gray-300' : 'text-gray-600'}>{label}</span>
                            </div>
                          );
                        })}
                      </div>
                      <div className="pt-2 border-t border-gray-800 flex justify-between text-xs text-gray-500">
                        <span><span className="text-emerald-400 font-semibold">{p.active_clients}</span> ativos</span>
                        <span><span className="text-gray-400">{p.total_clients}</span> total</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* ── FINANCIAL ── */}
          {!loading && tab === 'financial' && (
            <div className="p-6 space-y-6">
              <h1 className="text-xl font-bold text-white">Financeiro</h1>
              <div className="grid grid-cols-3 gap-4">
                <KpiCard icon={DollarSign}    label="MRR Total"        value={`R$ ${fmt(dash?.revenue?.mrr ?? 0)}`} color="emerald"/>
                <KpiCard icon={AlertTriangle} label="Clientes vencidos" value={dash?.overdue?.count ?? 0} color="red"/>
                <KpiCard icon={Building2}     label="Clientes ativos"  value={dash?.clients?.active ?? 0} color="amber"/>
              </div>
              <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
                <div className="px-4 py-3 border-b border-gray-800">
                  <h2 className="text-sm font-semibold text-gray-300">Receita por cliente</h2>
                </div>
                <table className="w-full">
                  <thead><tr className="border-b border-gray-800">
                    {['Cliente','Plano','Valor/mês','Vencimento','Contrato até'].map(h => (
                      <th key={h} className="text-left text-xs text-gray-500 px-4 py-3 font-medium">{h}</th>
                    ))}
                  </tr></thead>
                  <tbody>
                    {clients.filter(c => c.is_active).sort((a, b) => b.monthly_value - a.monthly_value).map((c: any) => (
                      <tr key={c.id} onClick={() => { setSelectedClient(c.id); setTab('clients'); }}
                        className="border-b border-gray-800/50 hover:bg-gray-800/50 cursor-pointer transition-colors">
                        <td className="px-4 py-3">
                          <p className="text-sm text-gray-200">{c?.name ?? '—'}</p>
                          <p className="text-xs text-gray-500">{c.contact_email}</p>
                        </td>
                        <td className="px-4 py-3"><Badge plan={c.plan}/></td>
                        <td className="px-4 py-3 text-sm font-semibold text-amber-400">R$ {fmt(c.monthly_value)}</td>
                        <td className="px-4 py-3 text-xs text-gray-400">Dia {c.payment_day || '—'} — {c.payment_method || '—'}</td>
                        <td className="px-4 py-3 text-xs text-gray-500">{fmtDate(c.contract_end)}</td>
                      </tr>
                    ))}
                    {clients.filter(c => c.is_active).length === 0 && (
                      <tr><td colSpan={5} className="px-4 py-8 text-center text-gray-600 text-sm">Nenhum cliente ativo.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </main>
      </div>

      {showNew && <NewClientModal plans={safePlans} onClose={() => setShowNew(false)} onCreated={loadAll}/>}
      {selectedClient && (
        <ClientDetailModal
          clientId={selectedClient}
          plans={safePlans}
          onClose={() => setSelectedClient(null)}
          onUpdated={loadAll}
        />
      )}
    </div>
  );
}

