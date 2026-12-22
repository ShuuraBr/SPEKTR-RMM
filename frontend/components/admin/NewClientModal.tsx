'use client';
import { useState } from 'react';
import { CheckCircle2, X } from 'lucide-react';
import { apiFetch } from '@/lib/auth';
import { maskField, formatBRLNumber, unmaskCurrencyToNumber } from '@/lib/utils';
import { CopyBtn, formatPlanOptionLabel, normalizePlanSlug, sortPlans } from './admin-shared';

export function NewClientModal({ plans, onClose, onCreated }: any) {
  const orderedPlans = sortPlans(plans);
  const [form, setForm] = useState<any>(() => {
    const basic = orderedPlans.find((p: any) => normalizePlanSlug(p.slug) === 'basic') ?? orderedPlans[0];
    return {
      plan: normalizePlanSlug(basic?.slug),
      payment_day: 10,
      payment_method: 'boleto',
      monthly_value: Number(basic?.price_monthly ?? 0),
    };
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
          <CheckCircle2 size={24} className="text-emerald-400" />
          <h3 className="text-white font-semibold">Cliente criado!</h3>
        </div>
        <div className="bg-gray-900 rounded-xl p-4 space-y-2">
          <p className="text-xs text-gray-500">Login do cliente</p>
          <div className="flex items-center gap-2 bg-gray-800 rounded px-2 py-1.5 font-mono text-xs text-amber-400">
            <span className="flex-1">{form.contact_email} / {result.initial_password}</span>
            <CopyBtn text={`${form.contact_email} / ${result.initial_password}`} />
          </div>
          <p className={`text-[11px] ${result.email_sent ? 'text-emerald-400' : 'text-red-400'}`}>
            {result.email_sent ? '✓ Credenciais enviadas por email' : '⚠ Falha ao enviar email — anote a senha acima, ela não aparece de novo'}
          </p>
          <p className="text-xs text-gray-500 mt-3">Agent Key</p>
          <div className="flex items-center gap-2 bg-gray-800 rounded px-2 py-1.5 font-mono text-xs text-amber-400">
            <span className="flex-1">{result.key_value}</span>
            <CopyBtn text={result.key_value} />
          </div>
          <p className="text-xs text-gray-500 mt-2">Comando de instalação (PowerShell Admin):</p>
          <div className="flex items-center gap-1 bg-gray-800 rounded px-2 py-1.5 font-mono text-xs text-gray-300">
            <span className="flex-1 truncate">spektr-agent.exe -service install -key &quot;{result.key_value}&quot;</span>
            <CopyBtn text={`spektr-agent.exe -service install -key "${result.key_value}"`} />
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
          <button onClick={onClose}><X size={16} className="text-gray-500" /></button>
        </div>
        {err && <p className="text-xs text-red-400 bg-red-500/10 rounded p-2">{err}</p>}
        <div className="grid grid-cols-2 gap-3">
          {[
            ['name', 'Razão Social / Nome', 'text'],
            ['contact_email', 'E-mail', 'email'],
            ['contact_phone', 'Telefone', 'tel'],
            ['cnpj', 'CPF / CNPJ', 'numeric'],
            ['responsible_name', 'Responsável', 'text'],
            ['responsible_phone', 'Tel. Responsável', 'tel'],
          ].map(([k, lbl, t]) => (
            <div key={k}>
              <p className={labelCls}>{lbl}</p>
              <input
                type={t === 'email' ? 'email' : 'text'}
                inputMode={t === 'numeric' ? 'numeric' : t === 'tel' ? 'tel' : undefined}
                maxLength={k === 'cnpj' ? 18 : k.includes('phone') ? 15 : undefined}
                placeholder={k === 'cnpj' ? '000.000.000-00 ou 00.000.000/0001-00' : k.includes('phone') ? '(62) 99999-9999' : undefined}
                className={`${inputCls} ${k === 'cnpj' || k.includes('phone') ? 'font-mono' : ''}`}
                value={form[k] ?? ''}
                onChange={e => setForm((f: any) => ({ ...f, [k]: maskField(k, e.target.value) }))}
              />
            </div>
          ))}
          <div>
            <p className={labelCls}>Plano</p>
            <select
              className={inputCls}
              value={normalizePlanSlug(form.plan)}
              onChange={e => {
                const slug = e.target.value;
                const selected = orderedPlans.find((p: any) => normalizePlanSlug(p.slug) === slug);
                setForm((f: any) => ({ ...f, plan: slug, monthly_value: slug === 'enterprise' ? f.monthly_value : Number(selected?.price_monthly ?? 0) }));
              }}
            >
              {orderedPlans.map((p: any) => (
                <option key={p.slug} value={normalizePlanSlug(p.slug)}>
                  {formatPlanOptionLabel(p)}
                </option>
              ))}
            </select>
          </div>
          <div>
            <p className={labelCls}>Valor Mensal (R$)</p>
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs text-gray-500 font-semibold">R$</span>
              <input
                type="text"
                inputMode="numeric"
                className={`${inputCls} pl-9 font-mono tabular-nums disabled:opacity-60`}
                disabled={form.plan !== 'enterprise'}
                value={formatBRLNumber(form.monthly_value)}
                onChange={e => setForm((f: any) => ({ ...f, monthly_value: unmaskCurrencyToNumber(e.target.value) }))}
              />
            </div>
            {form.plan !== 'enterprise' && <p className="text-[10px] text-gray-600 mt-1">Definido pelo plano — só editável no Empresarial</p>}
          </div>
          <div>
            <p className={labelCls}>Dia de Vencimento</p>
            <input type="number" min="1" max="28" className={inputCls} value={form.payment_day} onChange={e => setForm((f: any) => ({ ...f, payment_day: e.target.value }))} />
          </div>
          <div>
            <p className={labelCls}>Forma de Pagamento</p>
            <select className={inputCls} value={form.payment_method} onChange={e => setForm((f: any) => ({ ...f, payment_method: e.target.value }))}>
              <option value="boleto">Boleto</option>
              <option value="pix">PIX</option>
              <option value="cartao">Cartão</option>
              <option value="transferencia">Transferência</option>
            </select>
          </div>
          <div>
            <p className={labelCls}>Início do Contrato</p>
            <input type="date" className={inputCls} value={form.contract_start ?? ''} onChange={e => setForm((f: any) => ({ ...f, contract_start: e.target.value }))} />
          </div>
          <div>
            <p className={labelCls}>Fim do Contrato</p>
            <input type="date" className={inputCls} value={form.contract_end ?? ''} onChange={e => setForm((f: any) => ({ ...f, contract_end: e.target.value }))} />
          </div>
        </div>
        <button
          onClick={create}
          disabled={saving}
          className="w-full py-2.5 bg-amber-500 text-black rounded-xl font-semibold text-sm hover:bg-amber-400 disabled:opacity-50"
        >
          {saving ? 'Criando…' : 'Criar Cliente'}
        </button>
      </div>
    </div>
  );
}
