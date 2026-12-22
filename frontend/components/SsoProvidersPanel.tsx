'use client';
import { useEffect, useState, useCallback } from 'react';
import {
  KeyRound, Plus, Trash2, Copy, Check, ExternalLink, ShieldCheck, Loader2,
} from 'lucide-react';
import { authFetch, getApiBase } from '@/lib/auth';

interface SsoProviderItem {
  id: string;
  client_id: string;
  provider_type: 'entra' | 'google' | 'oidc';
  display_name: string;
  issuer_url: string;
  oauth_client_id: string;
  allowed_domains: string[];
  auto_provision: number | boolean;
  default_role: 'admin' | 'technician' | 'viewer';
  enabled: number | boolean;
}

const PROVIDER_LABELS: Record<string, string> = {
  entra:  'Microsoft Entra ID (Azure AD)',
  google: 'Google Workspace',
  oidc:   'OIDC Genérico (Keycloak / Okta / Auth0)',
};

interface SsoProvidersPanelProps {
  clients?: Array<{ id: string; name: string }>;
}

export default function SsoProvidersPanel({ clients }: SsoProvidersPanelProps = {}) {
  const [providers, setProviders] = useState<SsoProviderItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const [selectedClientId, setSelectedClientId] = useState<string>('');
  const [providerType, setProviderType] = useState<'entra' | 'google' | 'oidc'>('entra');
  const [displayName, setDisplayName] = useState('Entrar com Microsoft');
  const [issuerUrl, setIssuerUrl] = useState('');
  const [oauthClientId, setOauthClientId] = useState('');
  const [oauthClientSecret, setOauthClientSecret] = useState('');
  const [domainsRaw, setDomainsRaw] = useState('');
  const [autoProvision, setAutoProvision] = useState(true);
  const [defaultRole, setDefaultRole] = useState<'admin' | 'technician' | 'viewer'>('technician');

  const apiBase = getApiBase();

  const loadProviders = useCallback(async () => {
    setLoading(true);
    try {
      const r = await authFetch('/api/sso/providers');
      if (r.ok) {
        const data = await r.json();
        setProviders(Array.isArray(data) ? data : []);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadProviders(); }, [loadProviders]);

  const onTypeChange = (next: 'entra' | 'google' | 'oidc') => {
    setProviderType(next);
    if (next === 'entra') {
      setDisplayName('Entrar com Microsoft');
      setIssuerUrl('');
    } else if (next === 'google') {
      setDisplayName('Entrar com Google Workspace');
      setIssuerUrl('https://accounts.google.com');
    } else {
      setDisplayName('SSO Corporativo (OIDC)');
      setIssuerUrl('');
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setNotice(null);
    const allowed_domains = domainsRaw
      .split(/[\n,;]+/)
      .map((d) => d.trim().toLowerCase().replace(/^@/, ''))
      .filter(Boolean);

    try {
      const r = await authFetch('/api/sso/providers', {
        method: 'POST',
        body: JSON.stringify({
          ...(selectedClientId ? { client_id: selectedClientId } : {}),
          provider_type: providerType,
          display_name: displayName.trim(),
          issuer_url: issuerUrl.trim() || (providerType === 'google' ? 'https://accounts.google.com' : ''),
          oauth_client_id: oauthClientId.trim(),
          oauth_client_secret: oauthClientSecret.trim(),
          allowed_domains,
          auto_provision: autoProvision,
          default_role: defaultRole,
          enabled: true,
        }),
      });
      const data = await r.json().catch(() => ({}));
      if (r.ok) {
        setOauthClientSecret('');
        setNotice({ ok: true, text: 'Provedor SSO OIDC salvo! Copie a Callback URL abaixo no painel do seu IdP.' });
        await loadProviders();
      } else {
        setNotice({ ok: false, text: data.error || 'Erro ao salvar provedor SSO.' });
      }
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!window.confirm('Remover este provedor SSO?')) return;
    const r = await authFetch(`/api/sso/providers/${id}`, { method: 'DELETE' });
    if (r.ok) {
      setProviders((prev) => prev.filter((p) => p.id !== id));
      setNotice({ ok: true, text: 'Provedor SSO removido.' });
    }
  };

  const copyCallback = (id: string) => {
    const url = `${apiBase}/api/auth/sso/${id}/callback`;
    navigator.clipboard?.writeText(url);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  return (
    <div className="space-y-6">
      {notice && (
        <div className={`px-4 py-3 rounded-xl border text-xs ${
          notice.ok
            ? 'bg-[#00965E]/15 border-[#00965E]/40 text-emerald-200'
            : 'bg-red-500/10 border-red-500/30 text-red-300'
        }`}>
          {notice.text}
        </div>
      )}

      <form onSubmit={handleSave} className="p-5 rounded-xl bg-[#000928]/70 border border-gray-800 space-y-4">
        <div>
          <h3 className="text-sm font-semibold text-white flex items-center gap-2">
            <KeyRound size={15} className="text-[#00965E]" />
            Configurar Provedor SSO (OAuth 2.0 + OIDC PKCE)
          </h3>
          <p className="text-xs text-gray-400 mt-0.5">
            Integre Microsoft Entra ID, Google Workspace ou qualquer IdP compatível com OpenID Connect.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {clients && clients.length > 0 && (
            <div className="sm:col-span-2">
              <label className="text-xs text-gray-400 block mb-1">Empresa / Organização</label>
              <select
                value={selectedClientId}
                onChange={(e) => setSelectedClientId(e.target.value)}
                required
                className="w-full bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white"
              >
                <option value="">Selecione a empresa...</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
          )}
          <div>
            <label className="text-xs text-gray-400 block mb-1">Provedor</label>
            <select
              value={providerType}
              onChange={(e) => onTypeChange(e.target.value as 'entra' | 'google' | 'oidc')}
              className="w-full bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white"
            >
              <option value="entra">{PROVIDER_LABELS.entra}</option>
              <option value="google">{PROVIDER_LABELS.google}</option>
              <option value="oidc">{PROVIDER_LABELS.oidc}</option>
            </select>
          </div>
          <div>
            <label className="text-xs text-gray-400 block mb-1">Nome no botão de Login</label>
            <input
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              required
              className="w-full bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="text-xs text-gray-400 block mb-1">
              {providerType === 'entra' ? 'Tenant ID (GUID) ou Issuer URL' : 'Issuer URL (OIDC Discovery)'}
            </label>
            <input
              value={issuerUrl}
              onChange={(e) => setIssuerUrl(e.target.value)}
              placeholder={
                providerType === 'entra'
                  ? 'xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx'
                  : providerType === 'google'
                    ? 'https://accounts.google.com'
                    : 'https://sso.suaempresa.com.br/realms/corporativo'
              }
              required
              className="w-full bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white"
            />
          </div>
          <div>
            <label className="text-xs text-gray-400 block mb-1">OAuth Client ID</label>
            <input
              value={oauthClientId}
              onChange={(e) => setOauthClientId(e.target.value)}
              required
              className="w-full bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white"
            />
          </div>
          <div>
            <label className="text-xs text-gray-400 block mb-1">OAuth Client Secret</label>
            <input
              type="password"
              value={oauthClientSecret}
              onChange={(e) => setOauthClientSecret(e.target.value)}
              placeholder="••••••••••••"
              required
              className="w-full bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white"
            />
          </div>
          <div>
            <label className="text-xs text-gray-400 block mb-1">Domínios autorizados (separados por vírgula)</label>
            <input
              value={domainsRaw}
              onChange={(e) => setDomainsRaw(e.target.value)}
              placeholder="objetivaatacadista.com.br"
              className="w-full bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white"
            />
          </div>
          <div>
            <label className="text-xs text-gray-400 block mb-1">Perfil padrão (JIT Provisioning)</label>
            <select
              value={defaultRole}
              onChange={(e) => setDefaultRole(e.target.value as 'admin' | 'technician' | 'viewer')}
              className="w-full bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white"
            >
              <option value="technician">Técnico</option>
              <option value="viewer">Visualizador (Somente leitura)</option>
              <option value="admin">Administrador</option>
            </select>
          </div>
        </div>

        <label className="flex items-center gap-2 text-xs text-gray-300 cursor-pointer">
          <input
            type="checkbox"
            checked={autoProvision}
            onChange={(e) => setAutoProvision(e.target.checked)}
            className="accent-[#00965E]"
          />
          Criar usuário automaticamente no primeiro login SSO (Just-In-Time Provisioning)
        </label>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0E2E9B] hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold"
          >
            {saving ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}
            Salvar Provedor SSO
          </button>
        </div>
      </form>

      {/* Provedores configurados */}
      <div className="space-y-3">
        <h3 className="text-sm font-semibold text-white flex items-center gap-2">
          <ShieldCheck size={15} className="text-blue-400" />
          Provedores Ativos ({providers.length})
        </h3>

        {loading ? (
          <div className="h-20 rounded-xl bg-gray-900/50 border border-gray-800 animate-pulse" />
        ) : providers.length === 0 ? (
          <div className="p-6 rounded-xl bg-gray-900/50 border border-gray-800 text-center text-xs text-gray-500">
            Nenhum provedor SSO configurado para esta organização.
          </div>
        ) : (
          providers.map((p) => {
            const cbUrl = `${apiBase}/api/auth/sso/${p.id}/callback`;
            return (
              <div key={p.id} className="p-4 rounded-xl bg-gray-900/60 border border-gray-800 space-y-2.5">
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-white">{p.display_name}</span>
                      <span className="px-2 py-0.5 rounded-full text-[11px] bg-[#00965E]/20 text-emerald-300 border border-[#00965E]/40 uppercase">
                        {p.provider_type}
                      </span>
                    </div>
                    <p className="text-xs text-gray-400 mt-0.5 break-all">{p.issuer_url}</p>
                    {p.allowed_domains?.length > 0 && (
                      <p className="text-[11px] text-gray-500 mt-1">
                        Domínios: {p.allowed_domains.join(', ')} · Perfil padrão: {p.default_role}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <a
                      href={`${apiBase}/api/auth/sso/${p.id}/start`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-gray-800 hover:bg-gray-700 text-xs text-gray-200"
                    >
                      <ExternalLink size={12} /> Testar
                    </a>
                    <button
                      type="button"
                      onClick={() => handleDelete(p.id)}
                      className="p-1.5 rounded-lg bg-red-500/10 hover:bg-red-500/20 text-red-400"
                      title="Remover provedor"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>

                <div className="flex items-center gap-2 bg-gray-950 border border-gray-800 rounded-lg px-3 py-2 text-[11px]">
                  <span className="text-gray-500 shrink-0">Redirect URI:</span>
                  <code className="text-blue-300 truncate flex-1">{cbUrl}</code>
                  <button
                    type="button"
                    onClick={() => copyCallback(p.id)}
                    className="inline-flex items-center gap-1 text-gray-300 hover:text-white shrink-0"
                  >
                    {copiedId === p.id ? <Check size={12} className="text-[#00965E]" /> : <Copy size={12} />}
                    {copiedId === p.id ? 'Copiado' : 'Copiar'}
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
