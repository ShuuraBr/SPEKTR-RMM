'use client';
import { useState, useEffect } from 'react';
import Link from 'next/link';
import {
  Settings, Server, Bell, ShieldCheck, Database, Save, Eye, EyeOff,
  CheckCircle, Loader2, Download, FileLock2, Building2, MonitorPlay,
  Webhook, Sparkles, Lock, AlertTriangle, ExternalLink, Users, KeyRound, CreditCard
} from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import WebhooksPanel from '@/components/WebhooksPanel';
import CompanyUsersPanel from '@/components/CompanyUsersPanel';
import SsoProvidersPanel from '@/components/SsoProvidersPanel';
import AsaasBillingPanel from '@/components/AsaasBillingPanel';
import { authFetch } from '@/lib/auth';

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';

type ModuleId =
  | 'company'
  | 'team'
  | 'sso'
  | 'billing'
  | 'remote'
  | 'alerts'
  | 'webhooks'
  | 'security'
  | 'lgpd'
  | 'server'
  | 'ai'
  | 'database';

interface ModuleDef {
  id: ModuleId;
  label: string;
  description: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
  group: 'operation' | 'account' | 'infra';
  adminOnly?: boolean;
  managerOnly?: boolean;
}

const MODULES: ModuleDef[] = [
  {
    id: 'company',
    label: 'Empresa & Geral',
    description: 'Identificação da organização, contato principal, fuso horário e idioma padrão.',
    icon: Building2,
    group: 'operation',
  },
  {
    id: 'team',
    label: 'Equipe & Acessos',
    description: 'Crie o acesso Master da empresa (sem Super Admin) e usuários de controle para operar as máquinas.',
    icon: Users,
    group: 'operation',
    managerOnly: true,
  },
  {
    id: 'sso',
    label: 'SSO Corporativo',
    description: 'Single Sign-On via OIDC (Microsoft Entra ID, Google Workspace ou provedor corporativo).',
    icon: KeyRound,
    group: 'operation',
    managerOnly: true,
  },
  {
    id: 'billing',
    label: 'Faturamento Asaas',
    description: 'Assinatura recorrente via PIX, Boleto ou Cartão e histórico de faturas em tempo real.',
    icon: CreditCard,
    group: 'operation',
    managerOnly: true,
  },
  {
    id: 'remote',
    label: 'Acesso Remoto',
    description: 'Consentimento do usuário local, transparência de sessão e timeout de inatividade.',
    icon: MonitorPlay,
    group: 'operation',
  },
  {
    id: 'alerts',
    label: 'Alertas & Limites',
    description: 'Limites críticos de CPU, RAM e disco para incidentes e notificações imediatas.',
    icon: Bell,
    group: 'operation',
  },
  {
    id: 'webhooks',
    label: 'Webhooks & Canais',
    description: 'Integrações em tempo real com WhatsApp, Teams, Slack, GLPI, Jira e n8n.',
    icon: Webhook,
    group: 'operation',
  },
  {
    id: 'security',
    label: 'Segurança & 2FA',
    description: 'Alteração de senha e proteção da conta com autenticação em duas etapas.',
    icon: ShieldCheck,
    group: 'account',
  },
  {
    id: 'lgpd',
    label: 'Privacidade (LGPD)',
    description: 'Portabilidade de dados pessoais, documentos legais e canal do DPO.',
    icon: FileLock2,
    group: 'account',
  },
  {
    id: 'server',
    label: 'Servidor & Agentes',
    description: 'Endpoints REST/WebSocket, chave de autenticação dos agentes e intervalos de coleta.',
    icon: Server,
    group: 'infra',
    adminOnly: true,
  },
  {
    id: 'ai',
    label: 'IA Preditiva',
    description: 'Configuração do motor de análise preditiva, modelo e agenda de execução.',
    icon: Sparkles,
    group: 'infra',
    adminOnly: true,
  },
  {
    id: 'database',
    label: 'Banco de Dados',
    description: 'Status de conectividade e armazenamento gerenciado no ambiente do servidor.',
    icon: Database,
    group: 'infra',
    adminOnly: true,
  },
];

const MODULE_GROUPS: { id: 'operation' | 'account' | 'infra'; title: string; badge?: string }[] = [
  { id: 'operation', title: 'Operação & Empresa' },
  { id: 'account', title: 'Conta & Compliance' },
  { id: 'infra', title: 'Infraestrutura', badge: 'Admin' },
];

export default function SettingsPage() {
  const { t } = useI18n();
  const [activeModule, setActiveModule] = useState<ModuleId>('company');
  const [saved, setSaved] = useState<string>('');
  const [showKey, setShowKey] = useState(false);
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);
  const [userId, setUserId] = useState('');
  const [userRole, setUserRole] = useState('');

  // ── 2FA (real) ──────────────────────────────────────────────
  const [twofa, setTwofa] = useState<{ enabled: boolean; method: string | null; loading: boolean }>({
    enabled: false,
    method: null,
    loading: true,
  });
  const [enrolling, setEnrolling] = useState<{ secret: string; qr: string } | null>(null);
  const [enrollingEmail, setEnrollingEmail] = useState<{ confirm_token: string } | null>(null);
  const [twofaCode, setTwofaCode] = useState('');
  const [twofaErr, setTwofaErr] = useState('');
  const [disablePwd, setDisablePwd] = useState('');
  const [showDisable, setShowDisable] = useState(false);

  const loadTwofaStatus = () => {
    authFetch(`${API}/api/auth/2fa/status`)
      .then((r) => r.json())
      .then((d) => setTwofa({ enabled: !!d.enabled, method: d.method ?? null, loading: false }))
      .catch(() => setTwofa({ enabled: false, method: null, loading: false }));
  };

  const startEnroll = async () => {
    setTwofaErr('');
    const r = await authFetch(`${API}/api/auth/2fa/setup`, { method: 'POST', body: '{}' });
    const d = await r.json();
    if (!r.ok) { setTwofaErr(d.error ?? 'Erro ao iniciar 2FA'); return; }
    setEnrolling({ secret: d.secret, qr: d.qr_data_url });
  };

  const confirmEnroll = async () => {
    if (!enrolling) return;
    setTwofaErr('');
    const r = await authFetch(`${API}/api/auth/2fa/confirm`, {
      method: 'POST',
      body: JSON.stringify({ secret: enrolling.secret, code: twofaCode }),
    });
    const d = await r.json();
    if (!r.ok) { setTwofaErr(d.error ?? 'Código incorreto'); return; }
    setEnrolling(null);
    setTwofaCode('');
    loadTwofaStatus();
  };

  const startEnrollEmail = async () => {
    setTwofaErr('');
    const r = await authFetch(`${API}/api/auth/2fa/setup-email`, { method: 'POST', body: '{}' });
    const d = await r.json();
    if (!r.ok) { setTwofaErr(d.error ?? 'Erro ao enviar código'); return; }
    setEnrollingEmail({ confirm_token: d.confirm_token });
  };

  const confirmEnrollEmail = async () => {
    if (!enrollingEmail) return;
    setTwofaErr('');
    const r = await authFetch(`${API}/api/auth/2fa/confirm-email`, {
      method: 'POST',
      body: JSON.stringify({ confirm_token: enrollingEmail.confirm_token, code: twofaCode }),
    });
    const d = await r.json();
    if (!r.ok) { setTwofaErr(d.error ?? 'Código incorreto'); return; }
    setEnrollingEmail(null);
    setTwofaCode('');
    loadTwofaStatus();
  };

  const disable2fa = async () => {
    setTwofaErr('');
    const r = await authFetch(`${API}/api/auth/2fa/disable`, {
      method: 'POST',
      body: JSON.stringify({ password: disablePwd }),
    });
    const d = await r.json();
    if (!r.ok) { setTwofaErr(d.error ?? 'Erro ao desativar'); return; }
    setShowDisable(false);
    setDisablePwd('');
    setTwofa({ enabled: false, method: null, loading: false });
  };

  // ── Trocar senha (real) ──────────────────────────────────────
  const [pwdForm, setPwdForm] = useState({ current: '', next: '', confirm: '' });
  const [pwdErr, setPwdErr] = useState('');
  const [pwdOk, setPwdOk] = useState(false);
  const [pwdSaving, setPwdSaving] = useState(false);

  const changePassword = async () => {
    setPwdErr('');
    setPwdOk(false);
    if (!pwdForm.current || !pwdForm.next) { setPwdErr('Preencha a senha atual e a nova.'); return; }
    if (pwdForm.next !== pwdForm.confirm) { setPwdErr('A confirmação não bate com a nova senha.'); return; }
    if (pwdForm.next.length < 8) { setPwdErr('A nova senha precisa ter pelo menos 8 caracteres.'); return; }
    setPwdSaving(true);
    const r = await authFetch(`${API}/api/auth/change-password`, {
      method: 'POST',
      body: JSON.stringify({ current_password: pwdForm.current, new_password: pwdForm.next }),
    });
    const d = await r.json();
    setPwdSaving(false);
    if (!r.ok) { setPwdErr(d.error ?? 'Erro ao trocar senha'); return; }
    setPwdOk(true);
    setPwdForm({ current: '', next: '', confirm: '' });
    setTimeout(() => setPwdOk(false), 3000);
  };

  // ── LGPD: exportar meus dados ─────────────────────────────────
  const [exporting, setExporting] = useState(false);
  const exportMyData = async () => {
    setExporting(true);
    try {
      const r = await authFetch(`${API}/api/auth/me/export`);
      const d = await r.json();
      const blob = new Blob([JSON.stringify(d, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `spektr-meus-dados-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {}
    setExporting(false);
  };

  const [general, setGeneral] = useState({
    companyName: 'Spektr RMM',
    adminEmail: 'contato@objetivaatacadista.com.br',
    timezone: 'America/Sao_Paulo',
    language: 'pt-BR',
  });

  const [remotePolicy, setRemotePolicy] = useState({
    requireUserConsent: true,
    notifyOnConnect: true,
    recordAuditLog: true,
    autoDisconnectIdleMin: '30',
  });

  const [alerts, setAlerts] = useState({
    cpuThreshold: '90',
    ramThreshold: '90',
    diskThreshold: '10',
    emailAlerts: false,
    emailRecipient: '',
  });

  useEffect(() => {
    loadTwofaStatus();
    try {
      const u = JSON.parse(localStorage.getItem('spektr_user') ?? 'null');
      if (u?.id) setUserId(u.id);
      if (u?.role) setUserRole(u.role);
      if (u?.role === 'superadmin') setIsSuperAdmin(true);

      const stored = JSON.parse(localStorage.getItem('spektr_settings_prefs') ?? 'null');
      if (stored?.general) setGeneral((prev) => ({ ...prev, ...stored.general }));
      if (stored?.remotePolicy) setRemotePolicy((prev) => ({ ...prev, ...stored.remotePolicy }));
      if (stored?.alerts) setAlerts((prev) => ({ ...prev, ...stored.alerts }));
    } catch {}
  }, []);

  const [server, setServer] = useState({
    apiUrl: API,
    wsUrl: 'wss://api-spektr.objetivaatacadista.com.br/ws',
    agentApiKey: 'dev-key-123',
    telemetryEvery: '60',
    inventoryEvery: '360',
  });

  const [ai, setAi] = useState({
    provider: 'gemini',
    model: 'gemini-1.5-flash',
    cronSchedule: '0 */6 * * *',
    enabled: true,
  });

  const saveSection = (section: string) => {
    try {
      localStorage.setItem(
        'spektr_settings_prefs',
        JSON.stringify({ general, remotePolicy, alerts }),
      );
    } catch {}
    setSaved(section);
    setTimeout(() => setSaved(''), 2500);
  };

  const isCompanyManager = ['superadmin', 'owner', 'admin'].includes(userRole);
  const visibleModules = MODULES.filter(
    (m) => (!m.adminOnly || isSuperAdmin) && (!m.managerOnly || isCompanyManager),
  );
  const visibleGroups = MODULE_GROUPS.filter((g) =>
    visibleModules.some((m) => m.group === g.id),
  );
  const currentMod = visibleModules.find((m) => m.id === activeModule) ?? visibleModules[0];
  const CurrentIcon = currentMod.icon;

  return (
    <div className="max-w-6xl mx-auto space-y-6 pb-10">
      {/* Cabeçalho da página */}
      <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-gray-800/80 pb-5">
        <div>
          <h1 className="text-2xl font-bold text-white flex items-center gap-2.5 tracking-tight">
            <span className="p-2 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-400">
              <Settings size={20} />
            </span>
            {t('settings.title', 'Configurações')}
          </h1>
          <p className="text-gray-400 text-sm mt-1.5">
            {t('settings.subtitle', 'Gerencie módulos de operação, segurança da conta, privacidade e infraestrutura.')}
          </p>
        </div>

        {/* Status rápidos */}
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium border ${
              twofa.enabled
                ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                : 'bg-amber-500/10 text-amber-400 border-amber-500/30'
            }`}
          >
            <ShieldCheck size={13} />
            {twofa.loading ? 'Verificando 2FA...' : twofa.enabled ? '2FA Ativo' : '2FA Desativado'}
          </span>
          {isSuperAdmin && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium bg-blue-500/10 text-blue-400 border border-blue-500/30">
              <Lock size={12} /> Super Admin
            </span>
          )}
        </div>
      </header>

      {/* Layout Modular: Menu Lateral de Módulos + Painel de Conteúdo */}
      <div className="grid grid-cols-1 lg:grid-cols-[260px_1fr] gap-6 items-start">
        {/* Navegação de Módulos */}
        <aside className="bg-[#0A0F1E] border border-gray-800/90 rounded-2xl p-3 lg:sticky lg:top-6 space-y-4">
          {visibleGroups.map((group) => (
            <div key={group.id} className="space-y-1">
              <div className="px-2.5 py-1 flex items-center justify-between">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-gray-500">
                  {group.title}
                </span>
                {group.badge && (
                  <span className="text-[9px] font-semibold uppercase px-1.5 py-0.5 rounded bg-blue-500/15 text-blue-400 border border-blue-500/25">
                    {group.badge}
                  </span>
                )}
              </div>
              <div className="space-y-0.5">
                {visibleModules
                  .filter((m) => m.group === group.id)
                  .map((mod) => {
                    const Icon = mod.icon;
                    const active = currentMod.id === mod.id;
                    const isInfra = mod.group === 'infra';
                    return (
                      <button
                        key={mod.id}
                        type="button"
                        onClick={() => setActiveModule(mod.id)}
                        className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-left text-sm transition-all ${
                          active
                            ? isInfra
                              ? 'bg-blue-500/15 text-blue-300 border border-blue-500/30 font-medium shadow-sm'
                              : 'bg-amber-500/15 text-amber-300 border border-amber-500/30 font-medium shadow-sm'
                            : 'text-gray-400 hover:bg-gray-800/60 hover:text-gray-100 border border-transparent'
                        }`}
                      >
                        <Icon
                          size={16}
                          className={`flex-shrink-0 ${
                            active ? (isInfra ? 'text-blue-400' : 'text-amber-400') : 'text-gray-500'
                          }`}
                        />
                        <span className="flex-1 truncate">{mod.label}</span>
                        {mod.id === 'security' && !twofa.loading && (
                          <span
                            className={`w-2 h-2 rounded-full flex-shrink-0 ${
                              twofa.enabled ? 'bg-emerald-400' : 'bg-amber-400'
                            }`}
                            title={twofa.enabled ? '2FA Ativo' : '2FA Desativado'}
                          />
                        )}
                      </button>
                    );
                  })}
              </div>
            </div>
          ))}
        </aside>

        {/* Painel do Módulo Selecionado */}
        <section className="min-w-0">
          {currentMod.id === 'webhooks' ? (
            <div className="space-y-4">
              <ModuleHeader
                icon={<CurrentIcon size={18} />}
                title={currentMod.label}
                description={currentMod.description}
              />
              <WebhooksPanel />
            </div>
          ) : (
            <div className="bg-[#0A0F1E] border border-gray-800/90 rounded-2xl overflow-hidden shadow-xl">
              {/* Cabeçalho do Módulo */}
              <div className="px-6 py-5 border-b border-gray-800/80 flex flex-wrap items-start justify-between gap-3 bg-gray-900/30">
                <div className="flex items-start gap-3">
                  <span
                    className={`p-2.5 rounded-xl border ${
                      currentMod.group === 'infra'
                        ? 'bg-blue-500/10 border-blue-500/25 text-blue-400'
                        : 'bg-amber-500/10 border-amber-500/25 text-amber-400'
                    }`}
                  >
                    <CurrentIcon size={18} />
                  </span>
                  <div>
                    <h2 className="text-base font-semibold text-white">{currentMod.label}</h2>
                    <p className="text-xs text-gray-400 mt-0.5">{currentMod.description}</p>
                  </div>
                </div>
                {saved === currentMod.id && (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                    <CheckCircle size={12} /> Alterações salvas
                  </span>
                )}
              </div>

              {/* Corpo do Módulo */}
              <div className="p-6">
                {currentMod.id === 'team' && (
                  <CompanyUsersPanel currentUserId={userId} currentUserRole={userRole} />
                )}

                {currentMod.id === 'company' && (
                  <div className="space-y-6">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <Field label="Nome da empresa / Unidade" hint="Exibido em relatórios executivos e alertas.">
                        <input
                          value={general.companyName}
                          onChange={(e) => setGeneral((g) => ({ ...g, companyName: e.target.value }))}
                          className={inputCls}
                        />
                      </Field>
                      <Field label="E-mail principal para notificações" hint="Destino padrão de avisos administrativos.">
                        <input
                          value={general.adminEmail}
                          type="email"
                          onChange={(e) => setGeneral((g) => ({ ...g, adminEmail: e.target.value }))}
                          className={inputCls}
                        />
                      </Field>
                      <Field label="Fuso horário operacional" hint="Aplicado em janelas de manutenção e relatórios.">
                        <select
                          value={general.timezone}
                          onChange={(e) => setGeneral((g) => ({ ...g, timezone: e.target.value }))}
                          className={inputCls}
                        >
                          <option value="America/Sao_Paulo">America/Sao_Paulo (BRT - Brasília)</option>
                          <option value="America/Cuiaba">America/Cuiaba (AMT - Mato Grosso)</option>
                          <option value="America/Manaus">America/Manaus (ACT - Amazonas)</option>
                          <option value="Europe/Madrid">Europe/Madrid (CET - Espanha)</option>
                          <option value="Europe/Lisbon">Europe/Lisbon (WET - Portugal)</option>
                          <option value="America/New_York">America/New_York (EST)</option>
                          <option value="UTC">UTC (Universal)</option>
                        </select>
                      </Field>
                      <Field label="Idioma padrão" hint="Idioma de referência para templates e comunicações.">
                        <select
                          value={general.language}
                          onChange={(e) => setGeneral((g) => ({ ...g, language: e.target.value }))}
                          className={inputCls}
                        >
                          <option value="pt-BR">Português (Brasil)</option>
                          <option value="en-US">English (US)</option>
                          <option value="es-ES">Español</option>
                        </select>
                      </Field>
                    </div>
                    <ModuleFooter
                      saved={saved === 'company'}
                      onSave={() => saveSection('company')}
                    />
                  </div>
                )}

                {currentMod.id === 'remote' && (
                  <div className="space-y-6">
                    <div className="space-y-3">
                      <ToggleRow
                        title="Exigir consentimento prévio do usuário local"
                        description="Exibe caixa de diálogo na tela do usuário (Sim/Não) antes de iniciar o espelhamento."
                        value={remotePolicy.requireUserConsent}
                        onChange={(v) => setRemotePolicy((p) => ({ ...p, requireUserConsent: v }))}
                      />
                      <ToggleRow
                        title="Notificação de sessão ativa no desktop"
                        description="Mantém banner visual na área de trabalho remota enquanto o operador estiver conectado."
                        value={remotePolicy.notifyOnConnect}
                        onChange={(v) => setRemotePolicy((p) => ({ ...p, notifyOnConnect: v }))}
                      />
                      <ToggleRow
                        title="Auditoria detalhada de sessões remotas"
                        description="Registra início, término, duração, IP do operador e máquina acessada na trilha LGPD."
                        value={remotePolicy.recordAuditLog}
                        onChange={(v) => setRemotePolicy((p) => ({ ...p, recordAuditLog: v }))}
                      />
                    </div>

                    <div className="pt-2 max-w-xs">
                      <Field
                        label="Desconexão automática por inatividade (minutos)"
                        hint="Encerra sessões ociosas entre 5 e 180 minutos."
                      >
                        <input
                          value={remotePolicy.autoDisconnectIdleMin}
                          type="number"
                          min="5"
                          max="180"
                          onChange={(e) =>
                            setRemotePolicy((p) => ({ ...p, autoDisconnectIdleMin: e.target.value }))
                          }
                          className={inputCls}
                        />
                      </Field>
                    </div>

                    <ModuleFooter
                      saved={saved === 'remote'}
                      onSave={() => saveSection('remote')}
                    />
                  </div>
                )}

                {currentMod.id === 'alerts' && (
                  <div className="space-y-6">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                      <Field label="CPU crítica (%)" hint="Dispara incidente acima deste uso.">
                        <input
                          value={alerts.cpuThreshold}
                          type="number"
                          min="1"
                          max="100"
                          onChange={(e) => setAlerts((a) => ({ ...a, cpuThreshold: e.target.value }))}
                          className={inputCls}
                        />
                      </Field>
                      <Field label="RAM crítica (%)" hint="Dispara incidente acima deste uso.">
                        <input
                          value={alerts.ramThreshold}
                          type="number"
                          min="1"
                          max="100"
                          onChange={(e) => setAlerts((a) => ({ ...a, ramThreshold: e.target.value }))}
                          className={inputCls}
                        />
                      </Field>
                      <Field label="Disco livre mínimo (%)" hint="Alerta quando espaço ficar abaixo.">
                        <input
                          value={alerts.diskThreshold}
                          type="number"
                          min="1"
                          max="100"
                          onChange={(e) => setAlerts((a) => ({ ...a, diskThreshold: e.target.value }))}
                          className={inputCls}
                        />
                      </Field>
                    </div>

                    <div className="p-4 rounded-xl bg-gray-900/50 border border-gray-800 space-y-3">
                      <div className="flex items-center justify-between gap-4">
                        <div>
                          <p className="text-sm font-medium text-white">Alertas imediatos por e-mail</p>
                          <p className="text-xs text-gray-400">
                            Envia notificação instantânea quando uma máquina ultrapassar os limites acima.
                          </p>
                        </div>
                        <Toggle
                          value={alerts.emailAlerts}
                          onChange={(v) => setAlerts((a) => ({ ...a, emailAlerts: v }))}
                        />
                      </div>
                      {alerts.emailAlerts && (
                        <div className="pt-2 border-t border-gray-800/80 max-w-md">
                          <Field label="Destinatário dos alertas">
                            <input
                              value={alerts.emailRecipient}
                              type="email"
                              placeholder="ti@empresa.com.br"
                              onChange={(e) => setAlerts((a) => ({ ...a, emailRecipient: e.target.value }))}
                              className={inputCls}
                            />
                          </Field>
                        </div>
                      )}
                    </div>

                    <ModuleFooter
                      saved={saved === 'alerts'}
                      onSave={() => saveSection('alerts')}
                    />
                  </div>
                )}

                {currentMod.id === 'sso' && <SsoProvidersPanel />}

                {currentMod.id === 'billing' && (
                  isSuperAdmin ? (
                    <div className="bg-[#0B1224] border border-gray-800 rounded-xl p-6 space-y-3">
                      <h3 className="text-sm font-semibold text-white">Conta Proprietária da Plataforma (Superadmin)</h3>
                      <p className="text-xs text-gray-400 leading-relaxed">
                        Você é o dono da aplicação Spektr RMM — sua conta não possui plano comercial nem assinatura vinculada.
                        Para emitir cobranças PIX/Boleto, Links de Pagamento, NFS-e e acompanhar faturas dos clientes, acesse o Painel Gerencial.
                      </p>
                      <a
                        href="/admin"
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0E2E9B] hover:bg-blue-700 text-white text-xs font-semibold"
                      >
                        Abrir Painel Gerencial (/admin)
                      </a>
                    </div>
                  ) : (
                    <AsaasBillingPanel />
                  )
                )}

                {currentMod.id === 'security' && (
                  <div className="space-y-6">
                    {/* Bloco 1: Trocar senha */}
                    <div className="p-5 rounded-xl bg-gray-900/50 border border-gray-800 space-y-4">
                      <div>
                        <h3 className="text-sm font-semibold text-white">Senha de acesso</h3>
                        <p className="text-xs text-gray-400 mt-0.5">
                          Use no mínimo 8 caracteres combinando letras, números e símbolos.
                        </p>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <Field label="Senha atual">
                          <input
                            type="password"
                            placeholder="••••••••"
                            value={pwdForm.current}
                            onChange={(e) => setPwdForm((f) => ({ ...f, current: e.target.value }))}
                            className={inputCls}
                          />
                        </Field>
                        <Field label="Nova senha">
                          <input
                            type="password"
                            placeholder="Mín. 8 caracteres"
                            value={pwdForm.next}
                            onChange={(e) => setPwdForm((f) => ({ ...f, next: e.target.value }))}
                            className={inputCls}
                          />
                        </Field>
                        <Field label="Confirmar nova senha">
                          <input
                            type="password"
                            placeholder="Repita a senha"
                            value={pwdForm.confirm}
                            onChange={(e) => setPwdForm((f) => ({ ...f, confirm: e.target.value }))}
                            className={inputCls}
                          />
                        </Field>
                      </div>
                      {pwdErr && (
                        <p className="text-xs text-red-400 flex items-center gap-1.5">
                          <AlertTriangle size={13} /> {pwdErr}
                        </p>
                      )}
                      {pwdOk && (
                        <p className="text-xs text-emerald-400 flex items-center gap-1.5">
                          <CheckCircle size={13} /> Senha alterada com sucesso.
                        </p>
                      )}
                      <div>
                        <button
                          onClick={changePassword}
                          disabled={pwdSaving}
                          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-amber-500/20 text-amber-300 border border-amber-500/30 rounded-lg hover:bg-amber-500/30 disabled:opacity-50 transition-colors"
                        >
                          <Lock size={13} /> {pwdSaving ? 'Salvando...' : 'Atualizar senha'}
                        </button>
                      </div>
                    </div>

                    {/* Bloco 2: 2FA */}
                    <div className="p-5 rounded-xl bg-gray-900/50 border border-gray-800 space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h3 className="text-sm font-semibold text-white">Autenticação em Duas Etapas (2FA)</h3>
                          <p className="text-xs text-gray-400 mt-0.5">
                            Camada adicional obrigatória para operadores privilegiados via TOTP ou e-mail.
                          </p>
                        </div>
                        {!twofa.loading && (
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${
                              twofa.enabled
                                ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                                : 'bg-gray-800 text-gray-400 border-gray-700'
                            }`}
                          >
                            {twofa.enabled ? 'Ativado' : 'Desativado'}
                          </span>
                        )}
                      </div>

                      {twofa.loading ? (
                        <div className="flex items-center gap-2 text-sm text-gray-400">
                          <Loader2 size={14} className="animate-spin" /> Carregando status 2FA...
                        </div>
                      ) : twofa.enabled ? (
                        <div className="space-y-3">
                          <div className="flex items-center gap-2 text-sm text-emerald-400">
                            <CheckCircle size={15} />
                            Proteção ativa via {twofa.method === 'email' ? 'código por e-mail' : 'app autenticador (TOTP)'}.
                          </div>
                          {!showDisable ? (
                            <button
                              onClick={() => setShowDisable(true)}
                              className="px-3.5 py-1.5 text-xs font-medium text-red-400 border border-red-500/30 rounded-lg hover:bg-red-500/10 transition-colors"
                            >
                              Desativar 2FA
                            </button>
                          ) : (
                            <div className="flex flex-wrap items-center gap-2 max-w-md">
                              <input
                                type="password"
                                placeholder="Confirme sua senha atual"
                                value={disablePwd}
                                onChange={(e) => setDisablePwd(e.target.value)}
                                className={inputCls + ' flex-1'}
                              />
                              <button
                                onClick={disable2fa}
                                className="px-3.5 py-2 text-xs font-medium bg-red-500/20 text-red-400 border border-red-500/30 rounded-lg hover:bg-red-500/30 whitespace-nowrap"
                              >
                                Confirmar
                              </button>
                              <button
                                onClick={() => { setShowDisable(false); setDisablePwd(''); setTwofaErr(''); }}
                                className="px-3 py-2 text-xs text-gray-400 hover:text-white"
                              >
                                Cancelar
                              </button>
                            </div>
                          )}
                          {twofaErr && <p className="text-xs text-red-400">{twofaErr}</p>}
                        </div>
                      ) : enrolling ? (
                        <div className="space-y-3 max-w-sm">
                          <p className="text-xs text-gray-300">
                            Escaneie o QR code no app autenticador (Google Authenticator, Authy, Microsoft Authenticator) e informe o código de 6 dígitos:
                          </p>
                          <img src={enrolling.qr} alt="QR code 2FA" className="rounded-xl border border-gray-700 w-40 h-40 bg-white p-1" />
                          <p className="text-[11px] text-gray-400">
                            Chave manual: <span className="font-mono text-amber-300 select-all">{enrolling.secret}</span>
                          </p>
                          <input
                            type="text"
                            inputMode="numeric"
                            maxLength={6}
                            placeholder="000000"
                            value={twofaCode}
                            onChange={(e) => setTwofaCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                            className={inputCls + ' font-mono tracking-widest'}
                          />
                          {twofaErr && <p className="text-xs text-red-400">{twofaErr}</p>}
                          <div className="flex gap-2">
                            <button
                              onClick={confirmEnroll}
                              disabled={twofaCode.length !== 6}
                              className="px-3.5 py-2 text-xs font-semibold bg-amber-500/20 text-amber-300 border border-amber-500/30 rounded-lg hover:bg-amber-500/30 disabled:opacity-40"
                            >
                              Confirmar e ativar
                            </button>
                            <button
                              onClick={() => { setEnrolling(null); setTwofaCode(''); setTwofaErr(''); }}
                              className="px-3.5 py-2 text-xs text-gray-400 border border-gray-700 rounded-lg hover:bg-gray-800"
                            >
                              Cancelar
                            </button>
                          </div>
                        </div>
                      ) : enrollingEmail ? (
                        <div className="space-y-3 max-w-sm">
                          <p className="text-xs text-gray-300">
                            Enviamos um código de 6 dígitos para o seu e-mail cadastrado. Digite abaixo para confirmar:
                          </p>
                          <input
                            type="text"
                            inputMode="numeric"
                            maxLength={6}
                            placeholder="000000"
                            value={twofaCode}
                            onChange={(e) => setTwofaCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                            className={inputCls + ' font-mono tracking-widest'}
                          />
                          {twofaErr && <p className="text-xs text-red-400">{twofaErr}</p>}
                          <div className="flex gap-2">
                            <button
                              onClick={confirmEnrollEmail}
                              disabled={twofaCode.length !== 6}
                              className="px-3.5 py-2 text-xs font-semibold bg-amber-500/20 text-amber-300 border border-amber-500/30 rounded-lg hover:bg-amber-500/30 disabled:opacity-40"
                            >
                              Confirmar e ativar
                            </button>
                            <button
                              onClick={() => { setEnrollingEmail(null); setTwofaCode(''); setTwofaErr(''); }}
                              className="px-3.5 py-2 text-xs text-gray-400 border border-gray-700 rounded-lg hover:bg-gray-800"
                            >
                              Cancelar
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-3">
                          <p className="text-xs text-gray-400">
                            Recomendamos ativar o 2FA imediatamente para proteger o acesso remoto e os endpoints da organização.
                          </p>
                          <div className="flex flex-wrap gap-2">
                            <button
                              onClick={startEnroll}
                              className="px-4 py-2 text-xs font-semibold bg-amber-500/20 text-amber-300 border border-amber-500/30 rounded-lg hover:bg-amber-500/30 transition-colors"
                            >
                              Ativar via App Autenticador
                            </button>
                            <button
                              onClick={startEnrollEmail}
                              className="px-4 py-2 text-xs font-medium bg-gray-800 text-gray-200 border border-gray-700 rounded-lg hover:bg-gray-700 transition-colors"
                            >
                              Ativar via E-mail
                            </button>
                          </div>
                          {twofaErr && <p className="text-xs text-red-400">{twofaErr}</p>}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {currentMod.id === 'lgpd' && (
                  <div className="space-y-5">
                    <div className="p-5 rounded-xl bg-gray-900/50 border border-gray-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div className="space-y-1">
                        <h3 className="text-sm font-semibold text-white">Portabilidade e Exportação de Dados (Art. 18 LGPD)</h3>
                        <p className="text-xs text-gray-400 max-w-xl">
                          Baixe uma cópia estruturada em JSON contendo seus dados cadastrais e histórico de auditoria vinculado à sua conta.
                        </p>
                      </div>
                      <button
                        onClick={exportMyData}
                        disabled={exporting}
                        className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold bg-amber-500/20 text-amber-300 border border-amber-500/30 rounded-lg hover:bg-amber-500/30 disabled:opacity-50 whitespace-nowrap transition-colors"
                      >
                        <Download size={14} /> {exporting ? 'Gerando...' : 'Exportar dados (.json)'}
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="p-4 rounded-xl bg-gray-900/40 border border-gray-800/80 space-y-2">
                        <h3 className="text-xs font-semibold uppercase tracking-wider text-gray-400">
                          Encarregado de Dados (DPO)
                        </h3>
                        <p className="text-xs text-gray-400 leading-relaxed">
                          Para solicitar retificação, exclusão definitiva ou esclarecimentos sob a Lei nº 13.709/2018:
                        </p>
                        <a
                          href="mailto:privacidade@spektr.com.br"
                          className="inline-block text-xs font-medium text-amber-400 hover:text-amber-300 underline"
                        >
                          privacidade@spektr.com.br
                        </a>
                      </div>

                      <div className="p-4 rounded-xl bg-gray-900/40 border border-gray-800/80 space-y-2">
                        <h3 className="text-xs font-semibold uppercase tracking-wider text-gray-400">
                          Documentos Oficiais
                        </h3>
                        <div className="flex flex-col gap-1.5 text-xs">
                          <Link href="/privacidade" className="inline-flex items-center gap-1 text-gray-300 hover:text-amber-400">
                            Política de Privacidade &amp; LGPD <ExternalLink size={11} />
                          </Link>
                          <Link href="/termos" className="inline-flex items-center gap-1 text-gray-300 hover:text-amber-400">
                            Termos de Serviço &amp; SLA <ExternalLink size={11} />
                          </Link>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {currentMod.id === 'server' && (
                  <div className="space-y-6">
                    <div className="p-3.5 bg-blue-950/30 border border-blue-500/30 rounded-xl text-xs text-blue-300 flex items-center gap-2.5">
                      <ShieldCheck size={16} className="text-blue-400 flex-shrink-0" />
                      <span>Parâmetros sensíveis de conectividade do gateway RMM. Visível apenas para Super Administradores.</span>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <Field label="URL da API (REST)">
                        <input
                          value={server.apiUrl}
                          onChange={(e) => setServer((s) => ({ ...s, apiUrl: e.target.value }))}
                          className={inputCls}
                        />
                      </Field>
                      <Field label="URL WebSocket (Gateway RMM)">
                        <input
                          value={server.wsUrl}
                          onChange={(e) => setServer((s) => ({ ...s, wsUrl: e.target.value }))}
                          className={inputCls}
                        />
                      </Field>
                      <Field label="API Key dos agentes">
                        <div className="relative">
                          <input
                            value={server.agentApiKey}
                            type={showKey ? 'text' : 'password'}
                            onChange={(e) => setServer((s) => ({ ...s, agentApiKey: e.target.value }))}
                            className={inputCls + ' pr-10 font-mono'}
                          />
                          <button
                            type="button"
                            onClick={() => setShowKey((v) => !v)}
                            className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 hover:text-gray-300"
                            aria-label={showKey ? 'Ocultar chave' : 'Mostrar chave'}
                          >
                            {showKey ? <EyeOff size={14} /> : <Eye size={14} />}
                          </button>
                        </div>
                      </Field>
                      <div className="grid grid-cols-2 gap-3">
                        <Field label="Telemetria (seg)">
                          <input
                            value={server.telemetryEvery}
                            type="number"
                            onChange={(e) => setServer((s) => ({ ...s, telemetryEvery: e.target.value }))}
                            className={inputCls}
                          />
                        </Field>
                        <Field label="Inventário (min)">
                          <input
                            value={server.inventoryEvery}
                            type="number"
                            onChange={(e) => setServer((s) => ({ ...s, inventoryEvery: e.target.value }))}
                            className={inputCls}
                          />
                        </Field>
                      </div>
                    </div>

                    <ModuleFooter
                      saved={saved === 'server'}
                      onSave={() => saveSection('server')}
                    />
                  </div>
                )}

                {currentMod.id === 'ai' && (
                  <div className="space-y-6">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <Field label="Provedor Ativo">
                        <select
                          value={ai.provider}
                          onChange={(e) => setAi((a) => ({ ...a, provider: e.target.value }))}
                          className={inputCls}
                        >
                          <option value="gemini">Spektr Antigravity Autonomous Engine (Padrão Autônomo)</option>
                          <option value="anthropic">Google Gemini Flash (API Externa Opcional)</option>
                        </select>
                      </Field>
                      <Field label="Modelo">
                        <select
                          value={ai.model}
                          onChange={(e) => setAi((a) => ({ ...a, model: e.target.value }))}
                          className={inputCls}
                        >
                          <option value="gemini-1.5-flash">Spektr Heuristic Predictor (Zero-Cost)</option>
                          <option value="gemini-2.0-flash">gemini-1.5-flash-latest</option>
                          <option value="gemini-1.5-pro">gemini-2.0-flash</option>
                        </select>
                      </Field>
                      <Field label="Frequência de varredura (cron)" hint="Ex.: 0 */6 * * * (a cada 6 horas).">
                        <input
                          value={ai.cronSchedule}
                          onChange={(e) => setAi((a) => ({ ...a, cronSchedule: e.target.value }))}
                          className={inputCls + ' font-mono'}
                          placeholder="0 */6 * * *"
                        />
                      </Field>
                      <Field label="Status do Worker">
                        <div className="flex items-center justify-between h-10 px-3 rounded-lg bg-gray-900/60 border border-gray-800">
                          <span className={`text-xs font-medium ${ai.enabled ? 'text-emerald-400' : 'text-gray-400'}`}>
                            {ai.enabled ? '● Worker Ativo' : '○ Worker Inativo'}
                          </span>
                          <Toggle value={ai.enabled} onChange={(v) => setAi((a) => ({ ...a, enabled: v }))} />
                        </div>
                      </Field>
                    </div>

                    <ModuleFooter
                      saved={saved === 'ai'}
                      onSave={() => saveSection('ai')}
                    />
                  </div>
                )}

                {currentMod.id === 'database' && (
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                      <div className="p-4 rounded-xl bg-gray-900/50 border border-gray-800 space-y-1">
                        <span className="text-[11px] uppercase tracking-wider text-gray-500">Status</span>
                        <p className="text-sm font-semibold text-emerald-400 flex items-center gap-1.5">
                          <CheckCircle size={14} /> Conectado
                        </p>
                      </div>
                      <div className="p-4 rounded-xl bg-gray-900/50 border border-gray-800 space-y-1">
                        <span className="text-[11px] uppercase tracking-wider text-gray-500">Motor</span>
                        <p className="text-sm font-medium text-gray-200">Hostinger MySQL Enterprise</p>
                      </div>
                      <div className="p-4 rounded-xl bg-gray-900/50 border border-gray-800 space-y-1">
                        <span className="text-[11px] uppercase tracking-wider text-gray-500">Credenciais</span>
                        <p className="text-sm font-medium text-gray-200">Variáveis de ambiente (12-Factor)</p>
                      </div>
                    </div>
                    <p className="text-xs text-gray-500">
                      Por segurança, credenciais e conexões do banco de dados são injetadas diretamente no ambiente do servidor e não são expostas na interface web.
                    </p>
                  </div>
                )}
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

// ── Componentes auxiliares ─────────────────────────────────────

const inputCls =
  'w-full bg-gray-900/80 border border-gray-700/90 rounded-lg px-3 py-2 text-sm text-gray-100 placeholder-gray-500 focus:outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500/30 transition-colors';

function ModuleHeader({ icon, title, description }: {
  icon: React.ReactNode;
  title: string;
  description: string;
}) {
  return (
    <div className="bg-[#0A0F1E] border border-gray-800/90 rounded-2xl px-6 py-4 flex items-start gap-3">
      <span className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-amber-400">
        {icon}
      </span>
      <div>
        <h2 className="text-base font-semibold text-white">{title}</h2>
        <p className="text-xs text-gray-400 mt-0.5">{description}</p>
      </div>
    </div>
  );
}

function ModuleFooter({ saved, onSave }: { saved: boolean; onSave: () => void }) {
  return (
    <div className="pt-4 border-t border-gray-800/80 flex items-center justify-between gap-3">
      <span className="text-xs text-gray-500">
        {saved ? (
          <span className="text-emerald-400 flex items-center gap-1.5 font-medium">
            <CheckCircle size={13} /> Preferências salvas com sucesso.
          </span>
        ) : (
          'Alterações aplicadas imediatamente neste módulo.'
        )}
      </span>
      <button
        type="button"
        onClick={onSave}
        className="inline-flex items-center gap-2 px-4 py-2 bg-amber-500 hover:bg-amber-400 text-gray-950 font-semibold rounded-lg text-xs transition-colors shadow-sm"
      >
        <Save size={13} /> Salvar alterações
      </button>
    </div>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <label className="text-xs font-medium text-gray-300 block">{label}</label>
      {children}
      {hint && <p className="text-[11px] text-gray-500">{hint}</p>}
    </div>
  );
}

function ToggleRow({
  title,
  description,
  value,
  onChange,
}: {
  title: string;
  description: string;
  value: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-4 p-4 bg-gray-900/50 hover:bg-gray-900/80 rounded-xl border border-gray-800/90 transition-colors">
      <div className="space-y-0.5">
        <span className="text-sm font-medium text-white block">{title}</span>
        <span className="text-xs text-gray-400 block">{description}</span>
      </div>
      <Toggle value={value} onChange={onChange} />
    </div>
  );
}

function Toggle({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={value}
      onClick={() => onChange(!value)}
      className={`relative w-10 h-5 rounded-full flex-shrink-0 transition-colors ${
        value ? 'bg-amber-500' : 'bg-gray-700'
      }`}
    >
      <span
        className={`absolute top-0.5 left-0 w-4 h-4 bg-white rounded-full shadow transition-transform ${
          value ? 'translate-x-5' : 'translate-x-0.5'
        }`}
      />
    </button>
  );
}
