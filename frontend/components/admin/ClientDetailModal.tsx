'use client';
import { useCallback, useEffect, useState } from 'react';
import {
  Building2, Download, Pencil, Plus, RefreshCw, Trash2, UserPlus, Wifi, WifiOff, X, Zap,
} from 'lucide-react';
import { apiFetch } from '@/lib/auth';
import {
  maskField, maskCurrencyBRL, maskYearMonth, formatBRLNumber, unmaskCurrencyToNumber,
} from '@/lib/utils';
import ConfirmDialog from '@/components/ConfirmDialog';
import {
  Badge, CopyBtn, fmt, fmtDate, formatPlanOptionLabel, normalizePlanSlug,
  PAY_COLOR, PAY_LABEL, sortPlans, toDateInput,
} from './admin-shared';
import { DownloadModal } from './DownloadModal';

export function ClientDetailModal({ clientId, plans, onClose, onUpdated }: any) {
  const [data, setData] = useState<any>(null);
  const [tab, setTab] = useState<'dados'|'contrato'|'financeiro'|'usuarios'|'chaves'|'maquinas'>('dados');
  const [editing, setEditing] = useState(false);
  const [showDownload, setShowDownload] = useState(false);
  const [form, setForm] = useState<any>({});
  const [saving, setSaving] = useState(false);
  const [newPayRef, setNewPayRef] = useState(() => new Date().toISOString().slice(0, 7));
  const [newPayAmt, setNewPayAmt] = useState('');
  const [newPayDate, setNewPayDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [newPayMethod, setNewPayMethod] = useState('boleto');
  const [addingPay, setAddingPay] = useState(false);
  const [msg, setMsg] = useState('');
  const [okMsg, setOkMsg] = useState('');

  const orderedPlans = sortPlans(plans);

  const load = useCallback(async () => {
    try {
      const d = await apiFetch<any>(`/api/admin/clients/${clientId}`);
      const normalizedPlan = normalizePlanSlug(d.plan);
      const matchedPlan = plans.find((p: any) => normalizePlanSlug(p.slug) === normalizedPlan);
      const syncedMonthly =
        normalizedPlan !== 'enterprise' && (!d.monthly_value || Number(d.monthly_value) === 0) && matchedPlan
          ? Number(matchedPlan.price_monthly ?? 0)
          : Number(d.monthly_value ?? 0);
      setData(d);
      setForm({ ...d, plan: normalizedPlan, monthly_value: syncedMonthly });
      if (syncedMonthly > 0) {
        setNewPayAmt((cur) => cur || formatBRLNumber(syncedMonthly));
      }
      if (d.payment_method) {
        setNewPayMethod(d.payment_method);
      }
      if (d.payment_day) {
        const now = new Date();
        const day = String(Math.min(28, Math.max(1, Number(d.payment_day) || 10))).padStart(2, '0');
        const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
        setNewPayRef((cur) => cur || ym);
        setNewPayDate((cur) => cur || `${ym}-${day}`);
      }
    } catch (e: any) {
      setMsg(e.message);
    }
  }, [clientId, plans]);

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
    setMsg('');
    setOkMsg('');
    const cleanRef = newPayRef.trim() || (newPayDate ? newPayDate.slice(0, 7) : '');
    const numericAmt = unmaskCurrencyToNumber(newPayAmt);
    if (!/^\d{4}-\d{2}$/.test(cleanRef)) {
      setMsg('Informe a referência no formato AAAA-MM (ex.: 2026-12).');
      return;
    }
    if (!newPayDate) {
      setMsg('Informe a data de vencimento da cobrança.');
      return;
    }
    if (numericAmt <= 0) {
      setMsg('Informe um valor maior que R$ 0,00.');
      return;
    }
    setAddingPay(true);
    try {
      await apiFetch(`/api/admin/clients/${clientId}/payments`, {
        method: 'POST',
        body: JSON.stringify({
          reference: cleanRef,
          due_date: newPayDate,
          amount: numericAmt,
          payment_method: newPayMethod,
        }),
      });
      setOkMsg(`Cobrança ${cleanRef} (R$ ${formatBRLNumber(numericAmt)}) registrada com sucesso.`);
      onUpdated();
      await load();
    } catch (e: any) {
      setMsg(e?.message || 'Erro ao registrar cobrança.');
    } finally {
      setAddingPay(false);
    }
  };

  const markPaid = async (pid: string) => {
    setMsg(''); setOkMsg('');
    try {
      await apiFetch(`/api/admin/clients/${clientId}/payments/${pid}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'paid', paid_date: new Date().toISOString().slice(0, 10) }),
      });
      setOkMsg('Cobrança marcada como paga.');
      onUpdated();
      await load();
    } catch (e: any) { setMsg(e?.message || 'Erro ao marcar como pago.'); }
  };

  const deletePayment = async (pid: string) => {
    if (!window.confirm('Remover/cancelar esta cobrança?')) return;
    setMsg(''); setOkMsg('');
    try {
      await apiFetch(`/api/admin/clients/${clientId}/payments/${pid}`, { method: 'DELETE' });
      setOkMsg('Cobrança removida.');
      onUpdated();
      await load();
    } catch (e: any) { setMsg(e?.message || 'Erro ao remover cobrança.'); }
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
    setMsg(''); setOkMsg('');
    if (!newUser.name.trim() || !newUser.email.trim()) {
      setMsg('Informe nome e e-mail do usuário.');
      return;
    }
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
    { id: 'dados', label: 'Dados' },
    { id: 'contrato', label: 'Contrato' },
    { id: 'financeiro', label: 'Financeiro' },
    { id: 'usuarios', label: 'Usuários' },
    { id: 'chaves', label: 'Chaves' },
    { id: 'maquinas', label: 'Máquinas' },
  ] as const;

  const inputCls = 'w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-gray-200 focus:outline-none focus:border-amber-500';
  const labelCls = 'text-xs text-gray-500 mb-1';

  return (
    <>
      <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-4">
        <div className="bg-gray-950 border border-gray-800 rounded-2xl w-full max-w-3xl max-h-[90vh] flex flex-col">
          <div className="flex items-center justify-between px-6 py-4 border-b border-gray-800 flex-shrink-0">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 bg-amber-500/10 rounded-lg flex items-center justify-center">
                <Building2 size={16} className="text-amber-400" />
              </div>
              <div>
                <h2 className="text-white font-semibold">{data.name}</h2>
                <p className="text-xs text-gray-500">{data.contact_email}</p>
              </div>
              <Badge plan={data.plan} />
              <span className={`text-xs px-2 py-0.5 rounded-full ${data.is_active ? 'bg-emerald-500/10 text-emerald-400' : 'bg-red-500/10 text-red-400'}`}>
                {data.is_active ? 'Ativo' : 'Inativo'}
              </span>
            </div>
            <button onClick={onClose} className="text-gray-500 hover:text-white"><X size={18} /></button>
          </div>

          <div className="flex border-b border-gray-800 px-6 gap-1 flex-shrink-0 overflow-x-auto">
            {tabs.map(t => (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={`px-3 py-2.5 text-xs font-medium border-b-2 transition-colors whitespace-nowrap
                  ${tab === t.id ? 'border-amber-400 text-amber-400' : 'border-transparent text-gray-500 hover:text-gray-300'}`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {msg && <div className="mx-6 mt-3 text-xs text-red-400 bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2">{msg}</div>}
          {okMsg && <div className="mx-6 mt-3 text-xs text-emerald-300 bg-[#00965E]/15 border border-[#00965E]/40 rounded-lg px-3 py-2">{okMsg}</div>}

          <div className="flex-1 overflow-y-auto p-6">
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
                              <Trash2 size={12} /> Remover
                            </button>
                          : <button onClick={() => setConfirmToggle(true)} className="flex items-center gap-1.5 px-3 py-1.5 text-xs text-emerald-400 border border-emerald-500/30 rounded-lg hover:bg-emerald-500/10">
                              <RefreshCw size={12} /> Reativar
                            </button>}
                        <button onClick={() => setEditing(true)} className="flex items-center gap-1.5 px-3 py-1.5 text-xs text-amber-400 border border-amber-500/30 rounded-lg hover:bg-amber-500/10">
                          <Pencil size={12} /> Editar
                        </button>
                      </div>
                  }
                </div>
                <div className="grid grid-cols-2 gap-4">
                  {[
                    ['name', 'Razão Social / Nome'],
                    ['contact_email', 'E-mail'],
                    ['contact_phone', 'Telefone'],
                    ['cnpj', 'CPF / CNPJ'],
                    ['responsible_name', 'Responsável'],
                    ['responsible_phone', 'Tel. Responsável'],
                  ].map(([k, lbl]) => (
                    <div key={k}>
                      <p className={labelCls}>{lbl}</p>
                      {editing
                        ? <input
                            className={`${inputCls} ${k === 'cnpj' || k.includes('phone') ? 'font-mono' : ''}`}
                            inputMode={k === 'cnpj' ? 'numeric' : k.includes('phone') ? 'tel' : undefined}
                            maxLength={k === 'cnpj' ? 18 : k.includes('phone') ? 15 : undefined}
                            value={maskField(k, form[k] ?? '')}
                            onChange={e => setForm((f: any) => ({ ...f, [k]: maskField(k, e.target.value) }))}
                          />
                        : <p className={`text-sm text-gray-200 ${k === 'cnpj' || k.includes('phone') ? 'font-mono' : ''}`}>
                            {data[k] ? maskField(k, String(data[k])) : '—'}
                          </p>}
                    </div>
                  ))}
                  <div>
                    <p className={labelCls}>Plano</p>
                    {editing
                      ? <select
                          className={inputCls}
                          value={normalizePlanSlug(form.plan)}
                          onChange={e => {
                            const slug = e.target.value;
                            const selected = orderedPlans.find((p: any) => normalizePlanSlug(p.slug) === slug);
                            setForm((f: any) => ({
                              ...f,
                              plan: slug,
                              monthly_value: slug === 'enterprise' ? f.monthly_value : Number(selected?.price_monthly ?? f.monthly_value ?? 0),
                            }));
                          }}
                        >
                          {orderedPlans.map((p: any) => (
                            <option key={p.slug} value={normalizePlanSlug(p.slug)}>
                              {formatPlanOptionLabel(p)}
                            </option>
                          ))}
                        </select>
                      : <Badge plan={data.plan} />}
                  </div>
                  <div>
                    <p className={labelCls}>Status</p>
                    {editing
                      ? <select className={inputCls} value={form.is_active ? '1' : '0'} onChange={e => setForm((f: any) => ({ ...f, is_active: e.target.value === '1' ? 1 : 0 }))}>
                          <option value="1">Ativo</option>
                          <option value="0">Inativo</option>
                        </select>
                      : <span className={`text-sm ${data.is_active ? 'text-emerald-400' : 'text-red-400'}`}>{data.is_active ? 'Ativo' : 'Inativo'}</span>}
                  </div>
                </div>
                <div>
                  <p className={labelCls}>Observações</p>
                  {editing
                    ? <textarea className={`${inputCls} h-20 resize-none`} value={form.notes ?? ''} onChange={e => setForm((f: any) => ({ ...f, notes: e.target.value }))} />
                    : <p className="text-sm text-gray-400">{data.notes || '—'}</p>}
                </div>
              </div>
            )}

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
                        <Pencil size={12} /> Editar
                      </button>
                  }
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <p className={labelCls}>Início do Contrato</p>
                    {editing
                      ? <input type="date" className={inputCls} value={toDateInput(form.contract_start) ?? ''} onChange={e => setForm((f: any) => ({ ...f, contract_start: e.target.value }))} />
                      : <p className="text-sm text-gray-200">{fmtDate(data.contract_start)}</p>}
                  </div>
                  <div>
                    <p className={labelCls}>Vencimento do Contrato</p>
                    {editing
                      ? <input type="date" className={inputCls} value={toDateInput(form.contract_end) ?? ''} onChange={e => setForm((f: any) => ({ ...f, contract_end: e.target.value }))} />
                      : <p className="text-sm text-gray-200">{fmtDate(data.contract_end)}</p>}
                  </div>
                  <div>
                    <p className={labelCls}>Valor Mensal (R$)</p>
                    {editing
                      ? <>
                          <div className="relative">
                            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs text-gray-500 font-semibold">R$</span>
                            <input
                              type="text"
                              inputMode="numeric"
                              className={`${inputCls} pl-9 font-mono tabular-nums disabled:opacity-60`}
                              disabled={normalizePlanSlug(form.plan) !== 'enterprise'}
                              value={formatBRLNumber(form.monthly_value)}
                              onChange={e => setForm((f: any) => ({ ...f, monthly_value: unmaskCurrencyToNumber(e.target.value) }))}
                            />
                          </div>
                          {normalizePlanSlug(form.plan) !== 'enterprise' && (
                            <p className="text-[10px] text-gray-500 mt-1">Valor definido pelo plano — editável apenas no Empresarial</p>
                          )}
                        </>
                      : <p className="text-2xl font-bold text-amber-400 tabular-nums">R$ {fmt(data.monthly_value)}</p>}
                  </div>
                  <div>
                    <p className={labelCls}>Dia de Vencimento</p>
                    {editing
                      ? <input type="number" min="1" max="28" className={inputCls} value={form.payment_day ?? ''} onChange={e => setForm((f: any) => ({ ...f, payment_day: e.target.value }))} />
                      : <p className="text-sm text-gray-200">Dia {data.payment_day || '—'}</p>}
                  </div>
                  <div>
                    <p className={labelCls}>Forma de Pagamento</p>
                    {editing
                      ? <select className={inputCls} value={form.payment_method ?? 'boleto'} onChange={e => setForm((f: any) => ({ ...f, payment_method: e.target.value }))}>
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

            {tab === 'financeiro' && (
              <div className="space-y-4">
                <div className="bg-gray-900 border border-gray-800 rounded-xl p-4 space-y-3">
                  <p className="text-xs font-medium text-gray-400">Registrar cobrança</p>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <p className={labelCls}>Referência (AAAA-MM)</p>
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={7}
                        className={`${inputCls} font-mono`}
                        placeholder="2026-12"
                        value={newPayRef}
                        onChange={e => setNewPayRef(maskYearMonth(e.target.value))}
                      />
                    </div>
                    <div>
                      <p className={labelCls}>Vencimento</p>
                      <input
                        type="date"
                        className={inputCls}
                        value={newPayDate}
                        onChange={e => {
                          const nextDate = e.target.value;
                          setNewPayDate(nextDate);
                          if (nextDate.length >= 7) setNewPayRef(nextDate.slice(0, 7));
                        }}
                      />
                    </div>
                    <div>
                      <p className={labelCls}>Valor (R$)</p>
                      <div className="relative">
                        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs text-gray-500 font-semibold">R$</span>
                        <input
                          type="text"
                          inputMode="numeric"
                          placeholder="0,00"
                          className={`${inputCls} pl-9 font-mono tabular-nums`}
                          value={newPayAmt}
                          onChange={e => setNewPayAmt(maskCurrencyBRL(e.target.value))}
                        />
                      </div>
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
                  <button
                    type="button"
                    disabled={addingPay}
                    onClick={addPayment}
                    className="px-4 py-1.5 text-xs bg-amber-500 text-black rounded-lg font-semibold hover:bg-amber-400 disabled:opacity-50"
                  >
                    {addingPay ? 'Registrando…' : '+ Registrar'}
                  </button>
                </div>

                <div className="space-y-2">
                  <p className="text-xs font-medium text-gray-400">Competências Internas ({(data.payments ?? []).length})</p>
                  {(data.payments ?? []).length === 0 && <p className="text-sm text-gray-600 text-center py-3">Nenhuma cobrança interna registrada.</p>}
                  {(data.payments ?? []).map((p: any) => (
                    <div key={p.id} className="flex items-center justify-between bg-gray-900 border border-gray-800 rounded-lg px-4 py-3 flex-wrap gap-2">
                      <div className="flex items-center gap-3">
                        <span className={`text-xs px-2 py-0.5 rounded-full ${PAY_COLOR[p.status] ?? 'bg-gray-800 text-gray-300'}`}>{PAY_LABEL[p.status] ?? p.status}</span>
                        <span className="text-sm text-gray-300 font-mono">{p.reference}</span>
                        <span className="text-xs text-gray-500">venc. {fmtDate(p.due_date)}</span>
                      </div>
                      <div className="flex items-center gap-2.5">
                        <span className="text-sm font-semibold text-amber-400 tabular-nums">R$ {fmt(p.amount)}</span>
                        {p.status !== 'paid' && p.status !== 'cancelled' && (
                          <>
                            <button
                              type="button"
                              onClick={() => markPaid(p.id)}
                              className="text-xs px-2 py-1 bg-[#00965E]/20 text-emerald-300 rounded hover:bg-[#00965E]/35"
                            >
                              Marcar pago
                            </button>
                            <button
                              type="button"
                              onClick={() => deletePayment(p.id)}
                              className="text-xs px-2 py-1 bg-red-500/15 text-red-300 rounded hover:bg-red-500/30"
                            >
                              Cancelar
                            </button>
                          </>
                        )}
                        {p.paid_date && <span className="text-xs text-gray-500">pago {fmtDate(p.paid_date)}</span>}
                      </div>
                    </div>
                  ))}
                </div>

                {(data.asaas_invoices ?? []).length > 0 && (
                  <div className="space-y-2 pt-2 border-t border-gray-800">
                    <p className="text-xs font-medium text-blue-300">Histórico Asaas — PIX / Boleto / Cartão ({data.asaas_invoices.length})</p>
                    {data.asaas_invoices.map((inv: any) => (
                      <div key={inv.id} className="flex items-center justify-between bg-gray-900 border border-gray-800 rounded-lg px-4 py-2.5 flex-wrap gap-2 text-xs">
                        <div className="flex items-center gap-2.5">
                          <span className={`px-2 py-0.5 rounded-full ${PAY_COLOR[inv.status] ?? 'bg-gray-800 text-gray-300'}`}>
                            {PAY_LABEL[inv.status] ?? inv.status}
                          </span>
                          <span className="font-mono text-gray-300">{inv.asaas_payment_id}</span>
                          <span className="text-gray-500">{inv.billing_type} · venc. {fmtDate(inv.due_date)}</span>
                        </div>
                        <div className="flex items-center gap-3">
                          <span className="font-semibold text-amber-400 tabular-nums">R$ {fmt(inv.value_brl)}</span>
                          {inv.invoice_url && (
                            <a href={inv.invoice_url} target="_blank" rel="noopener noreferrer" className="text-blue-400 hover:underline">
                              Fatura
                            </a>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {(data.asaas_nfse ?? []).length > 0 && (
                  <div className="space-y-2 pt-2 border-t border-gray-800">
                    <p className="text-xs font-medium text-emerald-300">Notas Fiscais NFS-e ({data.asaas_nfse.length})</p>
                    {data.asaas_nfse.map((n: any) => (
                      <div key={n.id} className="flex items-center justify-between bg-gray-900 border border-gray-800 rounded-lg px-4 py-2.5 flex-wrap gap-2 text-xs">
                        <div className="flex items-center gap-2.5">
                          <span className="px-2 py-0.5 rounded-full bg-[#00965E]/15 text-emerald-300 font-mono">{n.status}</span>
                          <span className="font-mono text-gray-300">{n.nfse_number ? `NFS-e Nº ${n.nfse_number}` : n.asaas_invoice_id}</span>
                          <span className="text-gray-500">{fmtDate(n.effective_date)}</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-amber-400 tabular-nums">R$ {fmt(n.value_brl)}</span>
                          {n.pdf_url && <a href={n.pdf_url} target="_blank" rel="noopener noreferrer" className="text-blue-400 hover:underline">PDF</a>}
                          {n.xml_url && <a href={n.xml_url} target="_blank" rel="noopener noreferrer" className="text-gray-300 hover:underline">XML</a>}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {tab === 'usuarios' && (
              <div className="space-y-3">
                <div className="flex justify-end">
                  <button
                    onClick={() => { setShowAddUser(v => !v); setCreatedCreds(null); }}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs text-amber-400 border border-amber-500/30 rounded-lg hover:bg-amber-500/10"
                  >
                    <UserPlus size={12} /> {showAddUser ? 'Cancelar' : 'Adicionar usuário'}
                  </button>
                </div>

                {showAddUser && (
                  <div className="bg-gray-900 border border-gray-800 rounded-lg p-4 space-y-3">
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <p className={labelCls}>Nome</p>
                        <input className={inputCls} value={newUser.name} onChange={e => setNewUser(u => ({ ...u, name: e.target.value }))} />
                      </div>
                      <div>
                        <p className={labelCls}>E-mail</p>
                        <input className={inputCls} value={newUser.email} onChange={e => setNewUser(u => ({ ...u, email: e.target.value }))} />
                      </div>
                      <div>
                        <p className={labelCls}>Senha (opcional — gera uma se vazio)</p>
                        <input className={inputCls} value={newUser.password} onChange={e => setNewUser(u => ({ ...u, password: e.target.value }))} />
                      </div>
                      <div>
                        <p className={labelCls}>Papel</p>
                        <select className={inputCls} value={newUser.role} onChange={e => setNewUser(u => ({ ...u, role: e.target.value }))}>
                          <option value="owner">Master da Empresa (Owner)</option>
                          <option value="admin">Admin de Apoio</option>
                          <option value="technician">Técnico / Controle</option>
                          <option value="viewer">Visualizador</option>
                        </select>
                      </div>
                    </div>
                    <button
                      onClick={addUser}
                      disabled={addingUser || !newUser.email || !newUser.name}
                      className="px-3 py-1.5 text-xs bg-amber-500 text-black rounded-lg font-medium hover:bg-amber-400 disabled:opacity-50"
                    >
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

            {tab === 'chaves' && (
              <div className="space-y-3">
                <div className="flex justify-end">
                  <div className="flex gap-2">
                    <button
                      onClick={() => setShowDownload(true)}
                      className="flex items-center gap-1.5 px-3 py-1.5 text-xs bg-amber-500 text-black rounded-lg font-medium hover:bg-amber-400"
                    >
                      <Download size={12} /> Instalador
                    </button>
                    <button onClick={genKey} className="flex items-center gap-1.5 px-3 py-1.5 text-xs text-amber-400 border border-amber-500/30 rounded-lg hover:bg-amber-500/10">
                      <Plus size={12} /> Nova chave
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
                      <CopyBtn text={k.key_value} />
                    </div>
                    <p className="text-xs text-gray-600 mt-1 flex items-center gap-2">
                      <span className="truncate">Comando: <span className="font-mono text-gray-400">spektr-agent.exe -service install -key &quot;{k.key_value}&quot;</span></span>
                      <CopyBtn text={`spektr-agent.exe -service install -key "${k.key_value}"`} />
                    </p>
                    <div className="text-[11px] text-gray-500 mt-1.5 flex items-center justify-between pt-1.5 border-t border-gray-800/80">
                      <span className="flex items-center gap-1 text-amber-400">
                        <Zap size={11} /> Spektr Switch (Migração de RMM):
                      </span>
                      <CopyBtn text={`powershell -ExecutionPolicy Bypass -Command "$t='${k.key_value}'; irm https://spektr.objetivaatacadista.com.br/download/spektr-switch.ps1 -OutFile $env:TEMP\\switch.ps1; & $env:TEMP\\switch.ps1 -TenantToken $t"`} />
                    </div>
                  </div>
                ))}
                {(data.keys ?? []).length === 0 && <p className="text-sm text-gray-600 text-center py-4">Nenhuma chave.</p>}
              </div>
            )}

            {tab === 'maquinas' && (
              <div className="space-y-2">
                <div className="flex gap-4 text-xs text-gray-500 mb-3">
                  <span className="flex items-center gap-1"><Wifi size={11} className="text-emerald-400" /> {(data.machines ?? []).filter((m: any) => m.status === 'online').length} online</span>
                  <span className="flex items-center gap-1"><WifiOff size={11} className="text-gray-500" /> {(data.machines ?? []).filter((m: any) => m.status !== 'online').length} offline</span>
                </div>
                {(data.machines ?? []).map((m: any) => (
                  <div key={m.id} className="flex items-center gap-3 bg-gray-900 border border-gray-800 rounded-lg px-4 py-2.5">
                    {m.status === 'online'
                      ? <Wifi size={13} className="text-emerald-400 flex-shrink-0" />
                      : <WifiOff size={13} className="text-gray-600 flex-shrink-0" />}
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
