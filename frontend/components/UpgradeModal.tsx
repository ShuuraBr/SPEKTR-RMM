'use client';
import { X, Zap, Check } from 'lucide-react';

const PLANS = [
  {
    name: 'Básico',
    price: 'sob consulta',
    features: ['Máquinas', 'Inventário', 'Telemetria', 'Mapa'],
    color: 'border-gray-700',
    badge: '',
  },
  {
    name: 'Intermediário',
    price: 'sob consulta',
    features: ['Tudo do Básico', 'Terminal remoto', 'Deploy silencioso', 'Scripts', 'Patches', 'Políticas USB'],
    color: 'border-blue-500/50',
    badge: 'Popular',
  },
  {
    name: 'Premium',
    price: 'sob consulta',
    features: ['Tudo do Intermediário', 'Acesso Visual Remoto', 'IA Preditiva', 'Relatórios', 'Auditoria completa'],
    color: 'border-amber-500/50',
    badge: 'Completo',
  },
];

interface Props {
  currentPlan: string;
  requiredFeature: string;
  onClose: () => void;
}

export default function UpgradeModal({ currentPlan, requiredFeature, onClose }: Props) {
  return (
    <div className="fixed inset-0 bg-black/80 flex items-center justify-center z-50 p-4">
      <div className="bg-gray-950 border border-gray-800 rounded-2xl w-full max-w-2xl">
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-800">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 bg-amber-500/10 rounded-lg flex items-center justify-center">
              <Zap size={16} className="text-amber-400"/>
            </div>
            <div>
              <h2 className="text-white font-semibold text-sm">Fazer Upgrade</h2>
              <p className="text-xs text-gray-500">
                Seu plano <span className="text-amber-400">{currentPlan}</span> não inclui este módulo
              </p>
            </div>
          </div>
          <button onClick={onClose} className="text-gray-500 hover:text-white"><X size={16}/></button>
        </div>

        <div className="p-6">
          <p className="text-sm text-gray-400 mb-5">
            Para acessar <strong className="text-white">{requiredFeature}</strong>, faça upgrade para um plano superior:
          </p>
          <div className="grid grid-cols-3 gap-3">
            {PLANS.map(p => {
              const isCurrent = p.name === currentPlan;
              return (
                <div key={p.name} className={`rounded-xl border p-4 relative ${p.color} ${isCurrent ? 'opacity-50' : ''}`}>
                  {p.badge && (
                    <span className="absolute -top-2 left-3 text-xs bg-amber-500 text-black font-bold px-2 py-0.5 rounded-full">
                      {p.badge}
                    </span>
                  )}
                  <div className="font-semibold text-white text-sm mb-1">{p.name}</div>
                  <div className="text-xs text-gray-500 mb-3">{p.price}</div>
                  <ul className="space-y-1.5">
                    {p.features.map(f => (
                      <li key={f} className="flex items-start gap-1.5 text-xs text-gray-400">
                        <Check size={11} className="text-emerald-400 mt-0.5 flex-shrink-0"/>
                        {f}
                      </li>
                    ))}
                  </ul>
                  {!isCurrent && (
                    <button className="mt-4 w-full py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-black text-xs font-bold transition-colors"
                      onClick={() => { alert('Entre em contato para fazer upgrade: contato@spektr.io'); onClose(); }}>
                      Fazer Upgrade
                    </button>
                  )}
                  {isCurrent && <div className="mt-4 text-xs text-center text-gray-600">Plano atual</div>}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
