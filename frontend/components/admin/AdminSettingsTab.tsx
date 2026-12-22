'use client';
import { useEffect, useState } from 'react';
import {
  Settings, KeyRound, Server, Copy, Check, ExternalLink, Activity, CreditCard, RefreshCw,
} from 'lucide-react';
import SsoProvidersPanel from '@/components/SsoProvidersPanel';
import { authFetch, getApiBase } from '@/lib/auth';

export function AdminSettingsTab({ clients }: { clients: any[] }) {
  const [section, setSection] = useState<'sso' | 'infra'>('sso');
  const [health, setHealth] = useState<any>(null);
  const [billingStatus, setBillingStatus] = useState<{ gateway_configured: boolean; env: string; webhook_configured: boolean } | null>(null);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const apiBase = getApiBase();
  const asaasWebhookUrl = `${apiBase}/api/billing/asaas/webhook`;

  const loadInfra = async () => {
    setLoading(true);
    try {
      const [h, b] = await Promise.all([
        fetch(`${apiBase}/health/ready`).then((r) => r.json()).catch(() => null),
        authFetch('/api/admin/billing/overview').then((r) => r.json()).catch(() => null),
      ]);
      setHealth(h);
      if (b) {
        setBillingStatus({
          gateway_configured: Boolean(b.gateway_configured),
          env: b.env || 'sandbox',
          webhook_configured: Boolean(b.webhook_configured),
        });
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (section === 'infra') loadInfra();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [section]);

  const copyWebhook = () => {
    navigator.clipboard?.writeText(asaasWebhookUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-white flex items-center gap-2">
            <Settings size={20} className="text-amber-400" />
            Configurações Gerenciais da Plataforma
          </h1>
          <p className="text-xs text-gray-500 mt-0.5">
            SSO Corporativo por organização, integrações globais (Asaas, OpenAPI, Prometheus) e saúde da API.
          </p>
        </div>
        <div className="flex items-center gap-1.5 bg-gray-900 border border-gray-800 p-1 rounded-xl">
          <button
            onClick={() => setSection('sso')}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 ${
              section === 'sso' ? 'bg-[#0E2E9B] text-white' : 'text-gray-400 hover:text-white'
            }`}
          >
            <KeyRound size={13} /> SSO Corporativo (OIDC)
          </button>
          <button
            onClick={() => setSection('infra')}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 ${
              section === 'infra' ? 'bg-[#0E2E9B] text-white' : 'text-gray-400 hover:text-white'
            }`}
          >
            <Server size={13} /> API, Asaas &amp; Observabilidade
          </button>
        </div>
      </div>

      {section === 'sso' && (
        <SsoProvidersPanel clients={clients.map((c) => ({ id: c.id, name: c.name }))} />
      )}

      {section === 'infra' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button
              onClick={loadInfra}
              className="px-3 py-1.5 rounded-lg bg-gray-900 border border-gray-800 text-xs text-gray-300 flex items-center gap-1.5"
            >
              <RefreshCw size={12} className={loading ? 'animate-spin' : ''} /> Verificar Agora
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Status API / Readiness */}
            <div className="bg-gray-900 border border-gray-800 rounded-xl p-5 space-y-3">
              <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                <Activity size={15} className="text-[#00965E]" />
                Saúde da API (`/health/ready`)
              </h3>
              {health ? (
                <div className="space-y-2 text-xs">
                  <div className="flex justify-between">
                    <span className="text-gray-400">Status</span>
                    <span className={health.status === 'ready' ? 'text-[#5DCAA5] font-semibold' : 'text-red-400 font-semibold'}>
                      {health.status} (v{health.version})
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-gray-400">MySQL</span>
                    <span className="text-gray-200">{health.checks?.mysql?.ok ? `OK (${health.checks.mysql.latency_ms}ms)` : 'Erro'}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-gray-400">Cluster WS</span>
                    <span className="text-gray-200 font-mono">{health.runtime?.ws_cluster_mode ?? 'single-node'} ({health.runtime?.instance_id ?? '—'})</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-gray-400">Agentes WS / Sessões RDP</span>
                    <span className="text-gray-200 font-mono">{health.runtime?.ws_agents ?? 0} / {health.runtime?.rdp_sessions ?? 0}</span>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-gray-500">Carregando diagnóstico da API...</p>
              )}
              <div className="pt-2 border-t border-gray-800 flex flex-wrap gap-2">
                <a
                  href={`${apiBase}/docs`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs px-3 py-1.5 rounded-lg bg-[#0E2E9B]/30 border border-blue-500/40 text-blue-200 inline-flex items-center gap-1"
                >
                  OpenAPI Docs <ExternalLink size={11} />
                </a>
                <a
                  href={`${apiBase}/health/ready`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs px-3 py-1.5 rounded-lg bg-gray-800 text-gray-200 inline-flex items-center gap-1"
                >
                  JSON Readiness <ExternalLink size={11} />
                </a>
              </div>
            </div>

            {/* Status Gateway Asaas */}
            <div className="bg-gray-900 border border-gray-800 rounded-xl p-5 space-y-3">
              <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                <CreditCard size={15} className="text-amber-400" />
                Gateway Asaas (PIX · Boleto · NFS-e)
              </h3>
              <div className="space-y-2 text-xs">
                <div className="flex justify-between">
                  <span className="text-gray-400">API Key (`ASAAS_API_KEY`)</span>
                  <span className={billingStatus?.gateway_configured ? 'text-[#5DCAA5] font-semibold' : 'text-amber-400 font-semibold'}>
                    {billingStatus?.gateway_configured ? 'Configurada' : 'Pendente na Hostinger'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-400">Ambiente (`ASAAS_ENV`)</span>
                  <span className="text-gray-200 uppercase font-mono">{billingStatus?.env ?? 'sandbox'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-400">Webhook Token</span>
                  <span className={billingStatus?.webhook_configured ? 'text-[#5DCAA5] font-semibold' : 'text-amber-400 font-semibold'}>
                    {billingStatus?.webhook_configured ? 'Protegido' : 'Pendente'}
                  </span>
                </div>
              </div>
              <div className="pt-2 border-t border-gray-800 space-y-1.5">
                <p className="text-[11px] text-gray-500">URL do Webhook no painel Asaas:</p>
                <div className="flex items-center gap-2 bg-gray-950 border border-gray-800 rounded-lg px-2.5 py-2 text-[11px]">
                  <code className="text-blue-300 truncate flex-1">{asaasWebhookUrl}</code>
                  <button onClick={copyWebhook} className="text-gray-300 hover:text-white inline-flex items-center gap-1 shrink-0">
                    {copied ? <Check size={12} className="text-[#00965E]" /> : <Copy size={12} />}
                    {copied ? 'Copiado' : 'Copiar'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
