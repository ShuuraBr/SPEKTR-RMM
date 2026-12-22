'use client';
import { useState } from 'react';
import { Copy, Check } from 'lucide-react';

export const PLAN_LABEL: Record<string, string> = {
  basico: 'Básico', basic: 'Básico',
  intermediario: 'Intermediário', intermediate: 'Intermediário',
  premium: 'Premium',
  empresarial: 'Empresarial', enterprise: 'Empresarial',
};

const PLAN_ORDER: Record<string, number> = {
  basic: 1, basico: 1,
  intermediate: 2, intermediario: 2,
  premium: 3,
  enterprise: 4, empresarial: 4,
};

export function normalizePlanSlug(raw: string | null | undefined): string {
  const key = String(raw ?? '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  if (key === 'basic' || key === 'basico') return 'basic';
  if (key === 'intermediate' || key === 'intermediario' || key.startsWith('interm')) return 'intermediate';
  if (key === 'premium') return 'premium';
  if (key === 'enterprise' || key === 'empresarial') return 'enterprise';
  return 'basic';
}

export function sortPlans<T extends { slug?: string; price_monthly?: number }>(plans: T[]): T[] {
  return [...(plans ?? [])].sort((a, b) => {
    const oa = PLAN_ORDER[normalizePlanSlug(a.slug)] ?? 99;
    const ob = PLAN_ORDER[normalizePlanSlug(b.slug)] ?? 99;
    if (oa !== ob) return oa - ob;
    return Number(a.price_monthly ?? 0) - Number(b.price_monthly ?? 0);
  });
}

export function formatPlanOptionLabel(p: { name?: string; slug?: string; price_monthly?: number }): string {
  const price = Number(p.price_monthly ?? 0);
  const name = p.name || PLAN_LABEL[normalizePlanSlug(p.slug)] || p.slug || 'Plano';
  return price > 0 ? `${name} — R$ ${fmt(price)}/mês` : `${name} — Sob consulta`;
}

export const PLAN_COLOR: Record<string, string> = {
  basico: 'bg-sky-500/10 text-sky-400 border-sky-500/20',
  intermediario: 'bg-violet-500/10 text-violet-400 border-violet-500/20',
  premium: 'bg-amber-500/10 text-amber-400 border-amber-500/20',
  empresarial: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20',
  basic: 'bg-sky-500/10 text-sky-400 border-sky-500/20',
  intermediate: 'bg-violet-500/10 text-violet-400 border-violet-500/20',
  enterprise: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20',
};

export const PAY_LABEL: Record<string, string> = {
  pending: 'Pendente',
  paid: 'Pago',
  received: 'Recebido',
  confirmed: 'Confirmado',
  overdue: 'Vencido',
  refunded: 'Estornado',
  cancelled: 'Cancelado',
  canceled: 'Cancelado',
};

export const PAY_COLOR: Record<string, string> = {
  pending: 'bg-yellow-500/10 text-yellow-400',
  paid: 'bg-emerald-500/10 text-emerald-400',
  received: 'bg-emerald-500/10 text-emerald-400',
  confirmed: 'bg-emerald-500/10 text-emerald-400',
  overdue: 'bg-red-500/10 text-red-400',
  refunded: 'bg-violet-500/15 text-violet-300',
  cancelled: 'bg-gray-500/10 text-gray-400',
  canceled: 'bg-gray-500/10 text-gray-400',
};

export function fmt(v: number) {
  return Number(v ?? 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function fmtDate(d: any) {
  if (!d) return '—';
  const raw = String(d);
  const iso = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[3]}/${iso[2]}/${iso[1]}`;
  const dt = new Date(raw);
  return Number.isNaN(dt.getTime()) ? '—' : dt.toLocaleDateString('pt-BR');
}

export function toDateInput(d: any) {
  if (!d) return '';
  try {
    return new Date(d).toISOString().slice(0, 10);
  } catch {
    return '';
  }
}

export function Badge({ plan }: { plan: string }) {
  return (
    <span className={`text-xs px-2 py-0.5 rounded-full border ${PLAN_COLOR[plan] ?? 'bg-gray-700 text-gray-300'}`}>
      {PLAN_LABEL[plan] ?? plan}
    </span>
  );
}

export function KpiCard({ icon: Icon, label, value, sub, color = 'amber' }: any) {
  const cl = { amber: 'text-amber-400', emerald: 'text-emerald-400', sky: 'text-sky-400', red: 'text-red-400' } as any;
  return (
    <div className="bg-gray-900 border border-gray-800 rounded-xl p-5 flex gap-4 items-start">
      <div className="w-10 h-10 rounded-lg bg-gray-800 flex items-center justify-center flex-shrink-0">
        <Icon size={18} className={cl[color]} />
      </div>
      <div>
        <p className="text-xs text-gray-500 mb-0.5">{label}</p>
        <p className={`text-2xl font-bold tabular-nums ${cl[color]}`}>{value}</p>
        {sub && <p className="text-xs text-gray-500 mt-0.5">{sub}</p>}
      </div>
    </div>
  );
}

export function CopyBtn({ text }: { text: string }) {
  const [ok, setOk] = useState(false);
  return (
    <button
      onClick={() => {
        navigator.clipboard.writeText(text);
        setOk(true);
        setTimeout(() => setOk(false), 1500);
      }}
      className="p-1 text-gray-500 hover:text-amber-400 transition-colors"
    >
      {ok ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}
    </button>
  );
}
