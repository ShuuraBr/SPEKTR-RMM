'use client';
import { useState } from 'react';
import { Package, X } from 'lucide-react';
import { apiFetch } from '@/lib/auth';
import { formatBRLNumber, unmaskCurrencyToNumber } from '@/lib/utils';

export const PLAN_FEATURE_LABELS: Record<string, string> = {
  machines: 'Máquinas',
  inventory: 'Inventário',
  telemetry: 'Telemetria',
  map: 'Mapa',
  terminal: 'Terminal',
  deploy: 'Deploy',
  scripts: 'Scripts',
  patches: 'Patches',
  usb: 'Controle de USB',
  processes: 'Processos',
  rdp: 'Acesso Remoto (RDP)',
  ai: 'IA Preditiva',
  reports: 'Relatórios',
  audit: 'Auditoria',
  resilience: 'Resiliência',
};

interface PlanEditModalProps {
  plan: any | null;
  onClose: () => void;
  onSaved: () => void;
}

export function PlanEditModal({ plan, onClose, onSaved }: PlanEditModalProps) {
  const isNew = !plan?.id;
  const initialFeatures: string[] = (() => {
    if (!plan) return ['machines', 'inventory', 'telemetry', 'map'];
    const raw = typeof plan.features === 'string' ? JSON.parse(plan.features || '[]') : (plan.features ?? []);
    return Array.isArray(raw) ? raw : Object.keys(raw).filter((k) => raw[k]);
  })();

  const [name, setName] = useState(String(plan?.name ?? ''));
  const [slug, setSlug] = useState(String(plan?.slug ?? ''));
  const [priceMonthly, setPriceMonthly] = useState(Number(plan?.price_monthly ?? 0));
  const [maxMachines, setMaxMachines] = useState(Number(plan?.max_machines ?? 100));
  const [isActive, setIsActive] = useState(plan ? Number(plan.is_active ?? 1) === 1 : true);
  const [features, setFeatures] = useState<string[]>(initialFeatures);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  const toggleFeature = (key: string) => {
    setFeatures((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));
  };

  const save = async () => {
    if (!name.trim()) {
      setErr('Informe o nome do plano.');
      return;
    }
    setSaving(true);
    setErr('');
    try {
      if (isNew) {
        const cleanSlug = slug
          .trim()
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .replace(/[^a-z0-9_-]+/g, '_')
          .replace(/^_+|_+$/g, '');
        await apiFetch('/api/admin/plans', {
          method: 'POST',
          body: JSON.stringify({
            name: name.trim(),
            slug: cleanSlug || undefined,
            price_monthly: priceMonthly,
            max_machines: maxMachines,
            features,
            is_active: isActive,
          }),
        });
      } else {
        await apiFetch(`/api/admin/plans/${plan.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            name: name.trim(),
            price_monthly: priceMonthly,
            max_machines: maxMachines,
            features,
            is_active: isActive,
          }),
        });
      }
      onSaved();
      onClose();
    } catch (e: any) {
      setErr(e?.message || 'Erro ao salvar plano');
    } finally {
      setSaving(false);
    }
  };

  const inputCls = 'w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-gray-200 focus:outline-none focus:border-amber-500';

  return (
    <div className="fixed inset-0 bg-black/75 flex items-center justify-center z-50 p-4">
      <div className="bg-gray-950 border border-gray-800 rounded-2xl w-full max-w-lg max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-800">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#EF9F27]/15 border border-[#EF9F27]/40 flex items-center justify-center">
              <Package size={15} className="text-amber-400" />
            </div>
            <div>
              <h3 className="text-white font-semibold text-sm">
                {isNew ? 'Criar Novo Plano' : `Editar Plano — ${plan.name}`}
              </h3>
              <p className="text-[11px] text-gray-500 font-mono">
                {isNew ? 'Sincronizado automaticamente com /api/public/plans' : `slug: ${plan.slug}`}
              </p>
            </div>
          </div>
          <button onClick={onClose} className="text-gray-500 hover:text-white"><X size={16} /></button>
        </div>

        <div className="p-6 space-y-4 overflow-y-auto">
          {err && <p className="text-xs text-red-400 bg-red-500/10 border border-red-500/30 rounded-lg p-2.5">{err}</p>}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <p className="text-xs text-gray-500 mb-1">Nome Exibido *</p>
              <input className={inputCls} value={name} placeholder="Ex: Profissional" onChange={(e) => setName(e.target.value)} />
            </div>
            <div>
              <p className="text-xs text-gray-500 mb-1">Valor Mensal (R$)</p>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs text-gray-500 font-semibold">R$</span>
                <input
                  type="text"
                  inputMode="numeric"
                  className={`${inputCls} pl-9 font-mono tabular-nums`}
                  value={formatBRLNumber(priceMonthly)}
                  onChange={(e) => setPriceMonthly(unmaskCurrencyToNumber(e.target.value))}
                />
              </div>
            </div>
            <div>
              <p className="text-xs text-gray-500 mb-1">Limite de Máquinas</p>
              <input
                type="number"
                min={0}
                className={inputCls}
                value={maxMachines}
                onChange={(e) => setMaxMachines(Math.max(0, Number(e.target.value) || 0))}
              />
              <p className="text-[10px] text-gray-600 mt-0.5">0 = sob consulta / ilimitado</p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
            {isNew && (
              <div>
                <p className="text-xs text-gray-500 mb-1">Slug identificador (opcional)</p>
                <input
                  className={`${inputCls} font-mono text-xs`}
                  value={slug}
                  placeholder="gerado automaticamente pelo nome"
                  onChange={(e) => setSlug(e.target.value)}
                />
              </div>
            )}
            <label className="flex items-center gap-2 text-xs text-gray-300 cursor-pointer pt-2">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
                className="accent-[#00965E]"
              />
              <span>Plano ativo e visível no site institucional</span>
            </label>
          </div>

          <div>
            <p className="text-xs text-gray-400 font-medium mb-2">Módulos Habilitados ({features.length})</p>
            <div className="grid grid-cols-2 gap-2">
              {Object.entries(PLAN_FEATURE_LABELS).map(([k, label]) => {
                const active = features.includes(k);
                return (
                  <label
                    key={k}
                    className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-xs cursor-pointer transition-colors ${
                      active
                        ? 'bg-[#1D9E75]/15 border-[#1D9E75]/40 text-emerald-300'
                        : 'bg-gray-900 border-gray-800 text-gray-400 hover:border-gray-700'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={active}
                      onChange={() => toggleFeature(k)}
                      className="accent-[#1D9E75]"
                    />
                    <span>{label}</span>
                  </label>
                );
              })}
            </div>
          </div>
        </div>

        <div className="px-6 py-4 border-t border-gray-800 flex justify-end gap-2">
          <button onClick={onClose} className="px-4 py-2 text-xs text-gray-400 hover:text-white border border-gray-700 rounded-lg">
            Cancelar
          </button>
          <button
            onClick={save}
            disabled={saving}
            className="px-4 py-2 text-xs bg-[#EF9F27] hover:bg-[#F9CA72] text-[#050810] font-bold rounded-lg disabled:opacity-50"
          >
            {saving ? 'Salvando…' : isNew ? 'Criar Plano' : 'Salvar Plano'}
          </button>
        </div>
      </div>
    </div>
  );
}
