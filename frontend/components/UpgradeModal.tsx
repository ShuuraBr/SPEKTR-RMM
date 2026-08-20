'use client';
import { useState } from 'react';
import { X, Zap, Check } from 'lucide-react';

const PLANS = [
  {
    name: 'Básico',
    price: 'R$ 1.200/mês',
    features: ['Máquinas', 'Inventário', 'Telemetria', 'Mapa'],
    color: 'border-gray-700',
    badge: '',
  },
  {
    name: 'Intermediário',
    price: 'R$ 2.400/mês',
    features: ['Tudo do Básico', 'Terminal remoto', 'Deploy silencioso', 'Scripts', 'Patches', 'Políticas USB'],
    color: 'border-blue-500/50',
    badge: 'Popular',
  },
  {
    name: 'Premium',
    price: 'R$ 4.200/mês',
    features: ['Tudo do Intermediário', 'Acesso Visual Remoto', 'IA Preditiva', 'Relatórios', 'Auditoria completa'],
    color: 'border-amber-500/50',
    badge: 'Completo',
  },
  {
    name: 'Enterprise',
    price: 'Sob consulta',
    features: ['Tudo do Premium', 'Multi-tenant', 'White-label', 'SSO corporativo', 'Suporte dedicado'],
    color: 'border-emerald-500/50',
    badge: '',
  },
];

interface Props {
  currentPlan: string;
  requiredFeature: string;
  onClose: () => void;
}

export default function UpgradeModal({ currentPlan, requiredFeature, onClose }: Props) {
  const [requested, setRequested] = useState('');

  return (
    <div className="fixed inset-0 bg-black/80 flex items-center justify-center z-50 p-4">
      <div className="bg-gray-950 border border-gray-800 rounded-2xl w-full max-w-3xl">
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-800">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 bg-amber-500/10 rounded-lg flex items-center justify-center">
              <Zap size={16} className="text-amber-400"/>
            </div>
            <div>
              <h2 className="text-white font-semibold text-sm">Desbloqueie mais controle sobre sua operação</h2>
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
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {PLANS.map(p => {
              const isCurrent = p.name === currentPlan;
              const wasRequested = requested === p.name;
              return (
                <div key={p.name} className={`rounded-xl border p-4 ${p.color} ${isCurrent ? 'opacity-50' : ''}`}>
                  <div className="h-5 mb-2">
                    {p.badge && (
                      <span className="text-xs bg-amber-500 text-black font-bold px-2 py-0.5 rounded-full">
                        {p.badge}
                      </span>
                    )}
                  </div>
                  <div className="font-semibold text-white text-sm mb-1">{p.name}</div>
                  <div className="text-xs text-amber-400 font-medium mb-3">{p.price}</div>
                  <ul className="space-y-1.5">
                    {p.features.map(f => (
                      <li key={f} className="flex items-start gap-1.5 text-xs text-gray-400">
                        <Check size={11} className="text-emerald-400 mt-0.5 flex-shrink-0"/>
                        {f}
                      </li>
                    ))}
                  </ul>
                  {!isCurrent && (
                    <button
                      disabled={wasRequested}
                      className="mt-4 w-full py-2 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:bg-emerald-500/20 disabled:text-emerald-400 text-black text-xs font-bold transition-colors"
                      onClick={() => setRequested(p.name)}>
                      {wasRequested ? 'Solicitado ✓' : 'Fazer Upgrade'}
                    </button>
                  )}
                  {isCurrent && <div className="mt-4 text-xs text-center text-gray-600">Plano atual</div>}
                </div>
              );
            })}
          </div>
          {requested && (
            <div className="mt-4 bg-emerald-500/10 border border-emerald-500/30 rounded-lg px-4 py-2.5 text-xs text-emerald-400">
              Solicitação registrada para o plano <strong>{requested}</strong>. Nossa equipe entra em contato em breve —
              ou fale direto pelo e-mail <a href="mailto:contato@TROCAR-DOMINIO.com.br" className="underline">contato@TROCAR-DOMINIO.com.br</a>.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
