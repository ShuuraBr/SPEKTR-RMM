'use client';
import { useState } from 'react';
import { X, Check, Star, Zap, Crown, Building2, ShieldCheck, Sparkles } from 'lucide-react';
import { authFetch } from '@/lib/auth';

const WHATSAPP_NUMBER = '5500000000000'; // Atualizar com número real
const WHATSAPP_MSG = (plan: string, current: string) =>
  encodeURIComponent(`Olá! Gostaria de solicitar adesão/alteração para o plano ${plan} no Spektr RMM com isenção de setup.`);

const PLANS = [
  {
    id: 'Starter', label: 'Starter', icon: Sparkles, color: '#10b981',
    priceAnnual: 'R$ 710/mês',
    priceMonthly: 'R$ 790/mês',
    setupAnnual: '⚡ Setup ZERO (Isenção Total)',
    setupMonthly: '+ R$ 1.500 setup único',
    devices: 'Até 50 máquinas',
    features: [
      'Até 50 máquinas monitoradas',
      'Inventário completo de hardware e software',
      'Telemetria básica (CPU, RAM, disco)',
      'Dashboard web responsivo com 2FA',
      'Alertas de disco, CPU e offline',
      'Retenção de 30 dias de histórico',
      'Relatório mensal de saúde em PDF',
      'Suporte por e-mail em até 24h',
    ],
  },
  {
    id: 'Básico', label: 'Básico', icon: Star, color: '#6b7280',
    priceAnnual: 'R$ 1.080/mês',
    priceMonthly: 'R$ 1.200/mês',
    setupAnnual: '⚡ Setup ZERO (Isenção Total)',
    setupMonthly: '+ R$ 2.500 setup único',
    devices: 'Até 100 máquinas',
    features: [
      'Até 100 máquinas monitoradas',
      'Inventário completo de hardware e software',
      'Telemetria básica (CPU, RAM, disco)',
      'Dashboard web responsivo com 2FA',
      'Alertas de disco, CPU e offline',
      'Retenção de 30 dias de histórico',
      'Relatório mensal de saúde em PDF',
      'Suporte por e-mail em até 24h',
    ],
  },
  {
    id: 'Intermediário', label: 'Intermediário', icon: Zap, color: '#3b82f6',
    priceAnnual: 'R$ 2.160/mês',
    priceMonthly: 'R$ 2.400/mês',
    setupAnnual: '⚡ Setup ZERO (Isenção Total)',
    setupMonthly: '+ R$ 4.500 setup único',
    devices: 'Até 200 máquinas',
    features: [
      'Tudo do Básico',
      'Terminal remoto em background',
      'Acesso remoto ativo e passivo',
      'Mapa de ativos georreferenciado',
      'Deploy silencioso de software',
      'Scripts PowerShell',
      'Patches & Windows Update',
      'Bloqueio de portas USB',
      'Suporte por chat em até 8h',
    ],
  },
  {
    id: 'Premium', label: 'Premium', icon: Crown, color: '#f59e0b',
    priceAnnual: 'R$ 3.780/mês',
    priceMonthly: 'R$ 4.200/mês',
    setupAnnual: '⚡ Setup ZERO (Isenção Total)',
    setupMonthly: '+ R$ 7.000 setup único',
    devices: 'Até 300 máquinas',
    features: [
      'Tudo do Intermediário',
      'Acesso visual remoto (RDP)',
      'IA preditiva de falhas de hardware',
      'Relatórios avançados XLSX/PDF',
      'Auditoria imutável LGPD',
      'Mecanismo de resiliência e auto-recuperação',
      'SLA de suporte em até 4 horas',
    ],
  },
  {
    id: 'Empresarial', label: 'Empresarial', icon: Building2, color: '#a855f7',
    priceAnnual: 'Sob consulta',
    priceMonthly: 'Sob consulta',
    setupAnnual: 'Setup sob consulta',
    setupMonthly: 'Setup sob consulta',
    devices: 'Ilimitado (Multi-tenant)',
    features: [
      'Tudo do Premium',
      'Multi-tenancy com isolamento por filial/CNPJ',
      'Marca branca (White-label) completa',
      'Instalação em infraestrutura On-premise',
      'SSO Corporativo (Azure AD, Okta, SAML)',
      'Suporte dedicado 24/7 — SLA 1h',
    ],
  },
];

export default function PlanModal({ currentPlan, onClose, onPlanChanged }: {
  currentPlan: string;
  onClose: () => void;
  onPlanChanged?: (plan: string, features: string[]) => void;
}) {
  const [billingCycle, setBillingCycle] = useState<'annual' | 'monthly'>('annual');

  const openWhatsApp = (plan: string) => {
    const isAnnual = billingCycle === 'annual';
    const msg = `Olá! Gostaria de solicitar adesão/alteração para o plano ${plan} no Spektr RMM (${isAnnual ? 'Faturamento Anual com Isenção de Setup e 10% OFF' : 'Faturamento Mensal'}).`;
    const url = `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(msg)}`;
    window.open(url, '_blank');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 overflow-y-auto" style={{background:'rgba(0,0,0,0.85)'}}>
      <div className="w-full max-w-6xl rounded-2xl border border-gray-800 shadow-2xl overflow-hidden my-6" style={{background:'#0a0f1e'}}>

        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-800">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-white font-semibold text-lg">Planos Spektr RMM</h2>
              <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-amber-500/10 text-amber-400 border border-amber-500/30">
                ⚡ Setup Zero no Anual
              </span>
            </div>
            <p className="text-gray-400 text-xs mt-0.5">
              Plano atual: <span className="font-semibold text-white">{currentPlan}</span> • Faturamento 100% em Reais com emissão de NF-e • Sem risco cambial
            </p>
          </div>
          <button onClick={onClose} className="text-gray-500 hover:text-white transition-colors p-1">
            <X size={20}/>
          </button>
        </div>

        {/* Seletor Interativo de Faturamento Anual vs Mensal */}
        <div className="px-6 py-2.5 bg-black/50 border-b border-gray-800 flex items-center justify-between flex-wrap gap-3">
          <div className="flex items-center gap-1.5 p-1 rounded-full bg-slate-900/90 border border-amber-500/30">
            <button
              type="button"
              onClick={() => setBillingCycle('annual')}
              className={`px-3 py-1 rounded-full text-xs font-bold transition-all flex items-center gap-1.5 ${
                billingCycle === 'annual'
                  ? 'bg-gradient-to-r from-amber-400 to-amber-500 text-slate-950 shadow-md shadow-amber-500/20'
                  : 'text-gray-400 hover:text-white'
              }`}
            >
              <span>⚡ Faturamento Anual</span>
              <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-slate-950/80 text-amber-300 font-extrabold">
                10% OFF + Setup Grátis
              </span>
            </button>
            <button
              type="button"
              onClick={() => setBillingCycle('monthly')}
              className={`px-3 py-1 rounded-full text-xs font-bold transition-all ${
                billingCycle === 'monthly'
                  ? 'bg-gradient-to-r from-amber-400 to-amber-500 text-slate-950 shadow-md shadow-amber-500/20'
                  : 'text-gray-400 hover:text-white'
              }`}
            >
              <span>📅 Faturamento Mensal</span>
            </button>
          </div>
          <p className="text-xs text-amber-300/90">
            {billingCycle === 'annual'
              ? '⚡ Economize 10% nas mensalidades e tenha Isenção Total da taxa de setup.'
              : '📅 No mensal tradicional, a taxa de setup único de implantação é aplicada.'}
          </p>
        </div>

        {/* Banner Promocional MSP Velocity & Garantia */}
        <div className="px-6 py-2.5 bg-gradient-to-r from-blue-950/30 via-amber-950/20 to-emerald-950/30 border-b border-gray-800/80 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 text-amber-300">
            <Sparkles size={14} className="text-amber-400 flex-shrink-0" />
            <span><strong>Oferta Especial:</strong> Isenção total da taxa de setup de até R$ 7.000 na contratação anual.</span>
          </div>
          <div className="flex items-center gap-4 text-gray-300">
            <span className="flex items-center gap-1.5 text-emerald-400">
              <ShieldCheck size={14} /> <strong>Garantia 30 Dias:</strong> Deslocamento Zero ou 100% reembolso
            </span>
            <span className="text-gray-500 hidden md:inline">|</span>
            <span className="text-gray-400 hidden md:inline">
              🛡️ Expurgo automático de endpoints inativos &gt; 30d (sem máquinas fantasmas)
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 p-5">
          {PLANS.map((plan) => {
            const Icon = plan.icon;
            const isCurrent = plan.id === currentPlan;
            const isEnterprise = plan.id === 'Empresarial';
            const price = billingCycle === 'annual' ? plan.priceAnnual : plan.priceMonthly;
            const setup = billingCycle === 'annual' ? plan.setupAnnual : plan.setupMonthly;

            return (
              <div key={plan.id}
                className="rounded-xl border flex flex-col overflow-hidden transition-all"
                style={{
                  borderColor: isCurrent ? plan.color : '#1e293b',
                  background: isCurrent ? `${plan.color}14` : '#0f172a',
                  boxShadow: isCurrent ? `0 0 24px ${plan.color}25` : undefined,
                }}>

                <div className="p-4 border-b border-gray-800/60">
                  <div className="flex items-center gap-2 mb-2">
                    <Icon size={15} style={{color: plan.color}}/>
                    <span className="font-bold text-sm" style={{color: plan.color}}>{plan.label}</span>
                    {isCurrent && (
                      <span className="ml-auto text-[10px] px-2 py-0.5 rounded-full font-bold"
                        style={{background: plan.color, color:'#0a0f1e'}}>ATUAL</span>
                    )}
                  </div>
                  <div className="text-lg font-bold text-white">{price}</div>
                  <div className={`text-[11px] font-semibold mt-0.5 ${billingCycle === 'annual' ? 'text-emerald-400' : 'text-amber-400'}`}>
                    {setup}
                  </div>
                  <div className="text-[11px] text-gray-400 mt-1 font-medium">{plan.devices}</div>
                </div>

                <div className="p-4 flex-1 space-y-1.5">
                  {plan.features.map((feat, i) => (
                    <div key={i} className="flex items-start gap-1.5 text-xs">
                      <Check size={11} className="mt-0.5 flex-shrink-0" style={{color: plan.color}}/>
                      <span className={i === 0 && plan.id !== 'Starter' && plan.id !== 'Básico' ? 'text-gray-400 font-medium' : 'text-gray-300'}>{feat}</span>
                    </div>
                  ))}
                </div>

                <div className="p-4 pt-0">
                  {isCurrent ? (
                    <div className="w-full py-2 rounded-lg text-center text-xs font-medium border"
                      style={{borderColor: plan.color, color: plan.color}}>
                      Plano ativo
                    </div>
                  ) : (
                    <button
                      onClick={() => openWhatsApp(plan.label)}
                      className="w-full py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all hover:opacity-80"
                      style={{
                        background: isEnterprise ? '#a855f720' : '#25D36620',
                        border: `1px solid ${isEnterprise ? '#a855f760' : '#25D36660'}`,
                        color: isEnterprise ? '#a855f7' : '#25D366',
                      }}>
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor">
                        <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z"/>
                      </svg>
                      {isEnterprise ? 'Fale conosco' : 'Solicitar via WhatsApp'}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        <p className="text-center text-gray-600 text-xs pb-4 px-6">
          Alterações de plano entram em vigor após assinatura do contrato de upgrade/downgrade.
        </p>
      </div>
    </div>
  );
}
