'use client';
import { useState, useEffect } from 'react';
import { Settings, Server, Key, Bell, Shield, ShieldCheck, Database, Save, Eye, EyeOff, CheckCircle, Loader2, Download, FileLock2 } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import WebhooksPanel from '@/components/WebhooksPanel';

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';
import { authFetch } from '@/lib/auth';

export default function SettingsPage() {
  const { t } = useI18n();
  const [saved, setSaved]       = useState<string>('');
  const [showKey, setShowKey]   = useState(false);

  // ── 2FA (real, ao contrário das seções abaixo que ainda são maquete) ──
  const [twofa, setTwofa]         = useState<{enabled: boolean; method: string|null; loading: boolean}>({ enabled: false, method: null, loading: true });
  const [enrolling, setEnrolling] = useState<{secret: string; qr: string} | null>(null);
  const [enrollingEmail, setEnrollingEmail] = useState<{confirm_token: string} | null>(null);
  const [twofaCode, setTwofaCode] = useState('');
  const [twofaErr, setTwofaErr]   = useState('');
  const [disablePwd, setDisablePwd] = useState('');
  const [showDisable, setShowDisable] = useState(false);

  const loadTwofaStatus = () => {
    authFetch(`${API}/api/auth/2fa/status`).then(r => r.json())
      .then(d => setTwofa({ enabled: !!d.enabled, method: d.method ?? null, loading: false }))
      .catch(() => setTwofa({ enabled: false, method: null, loading: false }));
  };
  useEffect(loadTwofaStatus, []);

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
      method: 'POST', body: JSON.stringify({ secret: enrolling.secret, code: twofaCode }),
    });
    const d = await r.json();
    if (!r.ok) { setTwofaErr(d.error ?? 'Código incorreto'); return; }
    setEnrolling(null); setTwofaCode('');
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
      method: 'POST', body: JSON.stringify({ confirm_token: enrollingEmail.confirm_token, code: twofaCode }),
    });
    const d = await r.json();
    if (!r.ok) { setTwofaErr(d.error ?? 'Código incorreto'); return; }
    setEnrollingEmail(null); setTwofaCode('');
    loadTwofaStatus();
  };

  const disable2fa = async () => {
    setTwofaErr('');
    const r = await authFetch(`${API}/api/auth/2fa/disable`, { method: 'POST', body: JSON.stringify({ password: disablePwd }) });
    const d = await r.json();
    if (!r.ok) { setTwofaErr(d.error ?? 'Erro ao desativar'); return; }
    setShowDisable(false); setDisablePwd('');
    setTwofa({ enabled: false, method: null, loading: false });
  };

  // ── Trocar senha (real) ──────────────────────────────────────
  const [pwdForm, setPwdForm] = useState({ current: '', next: '', confirm: '' });
  const [pwdErr, setPwdErr]   = useState('');
  const [pwdOk, setPwdOk]     = useState(false);
  const [pwdSaving, setPwdSaving] = useState(false);

  const changePassword = async () => {
    setPwdErr(''); setPwdOk(false);
    if (!pwdForm.current || !pwdForm.next) { setPwdErr('Preencha a senha atual e a nova.'); return; }
    if (pwdForm.next !== pwdForm.confirm) { setPwdErr('A confirmação não bate com a nova senha.'); return; }
    if (pwdForm.next.length < 8) { setPwdErr('A nova senha precisa ter pelo menos 8 caracteres.'); return; }
    setPwdSaving(true);
    const r = await authFetch(`${API}/api/auth/change-password`, {
      method: 'POST', body: JSON.stringify({ current_password: pwdForm.current, new_password: pwdForm.next }),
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
      a.href = url; a.download = `spektr-meus-dados-${new Date().toISOString().slice(0,10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {}
    setExporting(false);
  };

  const [general, setGeneral] = useState({
    companyName:    'Spektr RMM',
    adminEmail:     'admin@spektr.io',
    timezone:       'America/Sao_Paulo',
    language:       'pt-BR',
  });

  const [server, setServer] = useState({
    apiUrl:         API,
    wsUrl:          'ws://localhost:3001/ws',
    agentApiKey:    'dev-key-123',
    telemetryEvery: '60',
    inventoryEvery: '360',
  });

  const [alerts, setAlerts] = useState({
    cpuThreshold:   '90',
    ramThreshold:   '90',
    diskThreshold:  '10',
    emailAlerts:    false,
    emailRecipient: '',
  });

  const [ai, setAi] = useState({
    provider:    'gemini',
    model:       'gemini-1.5-flash',
    cronSchedule:'0 */6 * * *',
    enabled:     true,
  });

  const [settingsTab, setSettingsTab] = useState<'client' | 'admin'>('client');
  const [remotePolicy, setRemotePolicy] = useState({
    requireUserConsent: true,
    notifyOnConnect: true,
    recordAuditLog: true,
    autoDisconnectIdleMin: '30',
  });

  const saveSection = (section: string) => {
    setSaved(section);
    setTimeout(() => setSaved(''), 2500);
  };

  return (
    <div className="w-full space-y-5">

      <div className="flex items-center justify-between flex-wrap gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white flex items-center gap-2">
            <Settings size={22} className="text-amber-400"/> {t('settings.title', 'Configurações')}
          </h1>
          <p className="text-gray-400 text-sm mt-1">{t('settings.subtitle', 'Gerenciamento de preferências, políticas de acesso e infraestrutura')}</p>
        </div>

        {/* Abas de Navegação: Cliente vs Super Admin */}
        <div className="flex items-center bg-gray-900 border border-gray-800 rounded-xl p-1 gap-1">
          <button
            onClick={() => setSettingsTab('client')}
            className={`px-4 py-2 rounded-lg text-sm font-semibold transition-all flex items-center gap-2 ${
              settingsTab === 'client'
                ? 'bg-amber-500/20 text-amber-400 border border-amber-500/30 shadow-sm'
                : 'text-gray-400 hover:text-white'
            }`}
          >
            🏢 {t('nav.client_settings', 'Preferências da Empresa')}
          </button>
          <button
            onClick={() => setSettingsTab('admin')}
            className={`px-4 py-2 rounded-lg text-sm font-semibold transition-all flex items-center gap-2 ${
              settingsTab === 'admin'
                ? 'bg-blue-500/20 text-blue-400 border border-blue-500/30 shadow-sm'
                : 'text-gray-400 hover:text-white'
            }`}
          >
            🔒 {t('nav.admin_settings', 'Infraestrutura (Super Admin)')}
          </button>
        </div>
      </div>

      {/* ═══════════════════════════════════════════════════════════════════ */}
      {/* ABA 1: PREFERÊNCIAS DO CLIENTE / MSP                              */}
      {/* ═══════════════════════════════════════════════════════════════════ */}
      {settingsTab === 'client' && (
        <div className="space-y-5">
          {/* Geral */}
          <Section title="Dados da Empresa & Operação" icon={<Settings size={14}/>} saved={saved === 'geral'}>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="Nome da empresa / Unidade">
                <input value={general.companyName}
                  onChange={e => setGeneral(g => ({...g, companyName: e.target.value}))}
                  className={inputCls}/>
              </Field>
              <Field label="E-mail principal para notificações">
                <input value={general.adminEmail} type="email"
                  onChange={e => setGeneral(g => ({...g, adminEmail: e.target.value}))}
                  className={inputCls}/>
              </Field>
              <Field label="Fuso horário">
                <select value={general.timezone}
                  onChange={e => setGeneral(g => ({...g, timezone: e.target.value}))}
                  className={inputCls}>
                  <option value="America/Sao_Paulo">America/Sao_Paulo (BRT - Brasília)</option>
                  <option value="America/Cuiaba">America/Cuiaba (AMT - Mato Grosso)</option>
                  <option value="America/Manaus">America/Manaus (ACT - Amazonas)</option>
                  <option value="Europe/Madrid">Europe/Madrid (CET - Espanha)</option>
                  <option value="Europe/Lisbon">Europe/Lisbon (WET - Portugal)</option>
                  <option value="America/New_York">America/New_York (EST)</option>
                  <option value="UTC">UTC (Universal)</option>
                </select>
              </Field>
              <Field label="Idioma">
                <select value={general.language}
                  onChange={e => setGeneral(g => ({...g, language: e.target.value}))}
                  className={inputCls}>
                  <option value="pt-BR">Português (Brasil)</option>
                  <option value="en-US">English (US)</option>
                  <option value="es-ES">Español</option>
                </select>
              </Field>
            </div>
            <SaveBtn onClick={() => saveSection('geral')}/>
          </Section>

          {/* Políticas de Acesso Remoto & Privacidade */}
          <Section title="Políticas de Acesso Remoto & Privacidade" icon={<ShieldCheck size={14}/>} saved={saved === 'remote'}>
            <div className="space-y-3">
              <div className="flex items-center justify-between p-3 bg-gray-900/60 rounded-lg border border-gray-800">
                <div>
                  <span className="text-sm font-medium text-white block">Exigir consentimento prévio do usuário local</span>
                  <span className="text-xs text-gray-400">Exibe caixa de diálogo na tela do operador com botão Sim/Não antes de iniciar o espelhamento</span>
                </div>
                <Toggle value={remotePolicy.requireUserConsent} onChange={v => setRemotePolicy(p => ({...p, requireUserConsent: v}))}/>
              </div>

              <div className="flex items-center justify-between p-3 bg-gray-900/60 rounded-lg border border-gray-800">
                <div>
                  <span className="text-sm font-medium text-white block">Notificação de sessão ativa no desktop</span>
                  <span className="text-xs text-gray-400">Exibe banner visual na área de trabalho remota enquanto o operador estiver conectado</span>
                </div>
                <Toggle value={remotePolicy.notifyOnConnect} onChange={v => setRemotePolicy(p => ({...p, notifyOnConnect: v}))}/>
              </div>

              <div className="flex items-center justify-between p-3 bg-gray-900/60 rounded-lg border border-gray-800">
                <div>
                  <span className="text-sm font-medium text-white block">Auditoria detalhada de sessões remotas</span>
                  <span className="text-xs text-gray-400">Registra início, término, duração, IP do operador e máquina acessada na trilha de auditoria</span>
                </div>
                <Toggle value={remotePolicy.recordAuditLog} onChange={v => setRemotePolicy(p => ({...p, recordAuditLog: v}))}/>
              </div>

              <Field label="Desconexão automática por inatividade (minutos)">
                <input value={remotePolicy.autoDisconnectIdleMin} type="number" min="5" max="180"
                  onChange={e => setRemotePolicy(p => ({...p, autoDisconnectIdleMin: e.target.value}))}
                  className={inputCls + ' max-w-xs'}/>
              </Field>
            </div>
            <SaveBtn onClick={() => saveSection('remote')}/>
          </Section>

          {/* Alertas */}
          <Section title="Limites de Alerta & Incidentes de Hardware" icon={<Bell size={14}/>} saved={saved === 'alerts'}>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Field label="CPU crítica (%)">
                <input value={alerts.cpuThreshold} type="number" min="1" max="100"
                  onChange={e => setAlerts(a => ({...a, cpuThreshold: e.target.value}))}
                  className={inputCls}/>
              </Field>
              <Field label="RAM crítica (%)">
                <input value={alerts.ramThreshold} type="number" min="1" max="100"
                  onChange={e => setAlerts(a => ({...a, ramThreshold: e.target.value}))}
                  className={inputCls}/>
              </Field>
              <Field label="Disco livre mín. (%)">
                <input value={alerts.diskThreshold} type="number" min="1" max="100"
                  onChange={e => setAlerts(a => ({...a, diskThreshold: e.target.value}))}
                  className={inputCls}/>
              </Field>
            </div>
            <div className="mt-3 flex items-center gap-3">
              <Toggle value={alerts.emailAlerts} onChange={v => setAlerts(a => ({...a, emailAlerts: v}))}/>
              <span className="text-sm text-gray-300">Receber alertas imediatos por e-mail</span>
              {alerts.emailAlerts && (
                <input value={alerts.emailRecipient} type="email" placeholder="destinatario@empresa.com"
                  onChange={e => setAlerts(a => ({...a, emailRecipient: e.target.value}))}
                  className={inputCls + ' flex-1 ml-2'}/>
              )}
            </div>
            <SaveBtn onClick={() => saveSection('alerts')}/>
          </Section>

          {/* Webhooks & Alertas em Tempo Real (WhatsApp / Teams / Slack / Genérico) */}
          <WebhooksPanel />

          {/* Segurança */}
          <Section title="Segurança da Conta & 2FA" icon={<ShieldCheck size={14}/>} saved={false}>
            <div className="mb-5 pb-5 border-b border-gray-800">
              <p className="text-xs font-medium text-gray-300 mb-3">Trocar senha de acesso</p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 max-w-2xl">
                <input type="password" placeholder="Senha atual" value={pwdForm.current}
                  onChange={e => setPwdForm(f => ({...f, current: e.target.value}))} className={inputCls}/>
                <input type="password" placeholder="Nova senha" value={pwdForm.next}
                  onChange={e => setPwdForm(f => ({...f, next: e.target.value}))} className={inputCls}/>
                <input type="password" placeholder="Confirmar nova senha" value={pwdForm.confirm}
                  onChange={e => setPwdForm(f => ({...f, confirm: e.target.value}))} className={inputCls}/>
              </div>
              {pwdErr && <p className="text-xs text-red-400 mt-2">{pwdErr}</p>}
              {pwdOk && <p className="text-xs text-emerald-400 mt-2 flex items-center gap-1"><CheckCircle size={12}/> Senha alterada com sucesso.</p>}
              <button onClick={changePassword} disabled={pwdSaving}
                className="mt-3 px-3 py-1.5 text-xs bg-amber-500/20 text-amber-400 border border-amber-500/30 rounded-lg hover:bg-amber-500/30 disabled:opacity-50">
                {pwdSaving ? 'Salvando...' : 'Trocar senha'}
              </button>
            </div>
            {twofa.loading ? (
              <div className="flex items-center gap-2 text-sm text-gray-500"><Loader2 size={14} className="animate-spin"/> Carregando...</div>
            ) : twofa.enabled ? (
              <div className="space-y-3">
                <div className="flex items-center gap-2 text-sm text-emerald-400">
                  <CheckCircle size={14}/> Autenticação em duas etapas ativa — via {twofa.method === 'email' ? 'código por email' : 'app autenticador'}
                </div>
                {!showDisable ? (
                  <button onClick={() => setShowDisable(true)}
                    className="px-3 py-1.5 text-xs text-red-400 border border-red-500/30 rounded-lg hover:bg-red-500/10">
                    Desativar 2FA
                  </button>
                ) : (
                  <div className="flex items-center gap-2 max-w-sm">
                    <input type="password" placeholder="Confirme sua senha" value={disablePwd}
                      onChange={e => setDisablePwd(e.target.value)} className={inputCls}/>
                    <button onClick={disable2fa} className="px-3 py-2 text-xs bg-red-500/20 text-red-400 border border-red-500/30 rounded-lg hover:bg-red-500/30 whitespace-nowrap">Confirmar</button>
                  </div>
                )}
                {twofaErr && <p className="text-xs text-red-400">{twofaErr}</p>}
              </div>
            ) : enrolling ? (
              <div className="space-y-3 max-w-sm">
                <p className="text-xs text-gray-400">Escaneie o QR code com seu app autenticador (Google Authenticator, Authy, etc.) e digite o código gerado.</p>
                <img src={enrolling.qr} alt="QR code 2FA" className="rounded-lg border border-gray-800 w-40 h-40"/>
                <p className="text-[11px] text-gray-600">Ou digite manualmente: <span className="font-mono text-gray-400">{enrolling.secret}</span></p>
                <input type="text" inputMode="numeric" maxLength={6} placeholder="Código de 6 dígitos" value={twofaCode}
                  onChange={e => setTwofaCode(e.target.value.replace(/\D/g, '').slice(0, 6))} className={inputCls}/>
                {twofaErr && <p className="text-xs text-red-400">{twofaErr}</p>}
                <div className="flex gap-2">
                  <button onClick={confirmEnroll} disabled={twofaCode.length !== 6}
                    className="px-3 py-1.5 text-xs bg-amber-500/20 text-amber-400 border border-amber-500/30 rounded-lg hover:bg-amber-500/30 disabled:opacity-40">
                    Confirmar e ativar
                  </button>
                  <button onClick={() => { setEnrolling(null); setTwofaCode(''); setTwofaErr(''); }}
                    className="px-3 py-1.5 text-xs text-gray-400 border border-gray-700 rounded-lg hover:bg-gray-800">
                    Cancelar
                  </button>
                </div>
              </div>
            ) : enrollingEmail ? (
              <div className="space-y-3 max-w-sm">
                <p className="text-xs text-gray-400">Mandamos um código de 6 dígitos pro seu email. Digite abaixo pra confirmar.</p>
                <input type="text" inputMode="numeric" maxLength={6} placeholder="Código de 6 dígitos" value={twofaCode}
                  onChange={e => setTwofaCode(e.target.value.replace(/\D/g, '').slice(0, 6))} className={inputCls}/>
                {twofaErr && <p className="text-xs text-red-400">{twofaErr}</p>}
                <div className="flex gap-2">
                  <button onClick={confirmEnrollEmail} disabled={twofaCode.length !== 6}
                    className="px-3 py-1.5 text-xs bg-amber-500/20 text-amber-400 border border-amber-500/30 rounded-lg hover:bg-amber-500/30 disabled:opacity-40">
                    Confirmar e ativar
                  </button>
                  <button onClick={() => { setEnrollingEmail(null); setTwofaCode(''); setTwofaErr(''); }}
                    className="px-3 py-1.5 text-xs text-gray-400 border border-gray-700 rounded-lg hover:bg-gray-800">
                    Cancelar
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <p className="text-xs text-gray-500">Autenticação em duas etapas desativada.</p>
                <div className="flex gap-2">
                  <button onClick={startEnroll}
                    className="px-3 py-1.5 text-xs bg-amber-500/20 text-amber-400 border border-amber-500/30 rounded-lg hover:bg-amber-500/30">
                    Ativar via app autenticador
                  </button>
                  <button onClick={startEnrollEmail}
                    className="px-3 py-1.5 text-xs bg-gray-800 text-gray-300 border border-gray-700 rounded-lg hover:bg-gray-700">
                    Ativar via email
                  </button>
                </div>
                {twofaErr && <p className="text-xs text-red-400">{twofaErr}</p>}
              </div>
            )}
          </Section>

          {/* Privacidade (LGPD) */}
          <Section title="Privacidade (LGPD)" icon={<FileLock2 size={14}/>} saved={false}>
            <p className="text-xs text-gray-400 mb-3">
              Baixe uma cópia de todos os dados pessoais que a plataforma guarda sobre você (cadastro e histórico de auditoria).
            </p>
            <button onClick={exportMyData} disabled={exporting}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs bg-gray-800 text-gray-300 border border-gray-700 rounded-lg hover:bg-gray-700 disabled:opacity-50">
              <Download size={12}/> {exporting ? 'Gerando...' : 'Exportar meus dados (.json)'}
            </button>
            <p className="text-xs text-gray-500 mt-3">
              Para solicitar a remoção completa dos seus dados pessoais, entre em contato com o administrador da sua conta.
            </p>
          </Section>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════ */}
      {/* ABA 2: INFRAESTRUTURA & CONECTIVIDADE (SUPER ADMIN)               */}
      {/* ═══════════════════════════════════════════════════════════════════ */}
      {settingsTab === 'admin' && (
        <div className="space-y-5">
          <div className="p-3 bg-blue-950/30 border border-blue-500/30 rounded-xl text-xs text-blue-300 flex items-center gap-2">
            <ShieldCheck size={16} className="text-blue-400 flex-shrink-0"/>
            <span>Parâmetros de infraestrutura sensíveis, endpoints WebSocket, chaves de autenticação de agentes e orquestração do cluster. Visível exclusivamente para Super Administradores.</span>
          </div>

          {/* Servidor & Agente */}
          <Section title="Servidor & Conectividade de Agentes" icon={<Server size={14}/>} saved={saved === 'server'}>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="URL da API (REST)">
                <input value={server.apiUrl}
                  onChange={e => setServer(s => ({...s, apiUrl: e.target.value}))}
                  className={inputCls}/>
              </Field>
              <Field label="URL WebSocket (Gateway RMM)">
                <input value={server.wsUrl}
                  onChange={e => setServer(s => ({...s, wsUrl: e.target.value}))}
                  className={inputCls}/>
              </Field>
              <Field label="API Key dos agentes">
                <div className="relative">
                  <input value={server.agentApiKey} type={showKey ? 'text' : 'password'}
                    onChange={e => setServer(s => ({...s, agentApiKey: e.target.value}))}
                    className={inputCls + ' pr-10'}/>
                  <button onClick={() => setShowKey(v => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 hover:text-gray-300">
                    {showKey ? <EyeOff size={14}/> : <Eye size={14}/>}
                  </button>
                </div>
              </Field>
              <Field label="Telemetria (segundos)">
                <input value={server.telemetryEvery} type="number"
                  onChange={e => setServer(s => ({...s, telemetryEvery: e.target.value}))}
                  className={inputCls}/>
              </Field>
              <Field label="Inventário (minutos)">
                <input value={server.inventoryEvery} type="number"
                  onChange={e => setServer(s => ({...s, inventoryEvery: e.target.value}))}
                  className={inputCls}/>
              </Field>
            </div>
            <SaveBtn onClick={() => saveSection('server')}/>
          </Section>

          {/* IA */}
          <Section title="Motor de IA Preditiva" icon={<Shield size={14}/>} saved={saved === 'ai'}>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="Provedor Ativo">
                <select value={ai.provider}
                  onChange={e => setAi(a => ({...a, provider: e.target.value}))}
                  className={inputCls}>
                  <option value="gemini">Spektr Antigravity Autonomous Engine (Padrão Autônomo)</option>
                  <option value="anthropic">Google Gemini 1.5 Flash (API Externa Opcional)</option>
                </select>
              </Field>
              <Field label="Modelo">
                <select value={ai.model}
                  onChange={e => setAi(a => ({...a, model: e.target.value}))}
                  className={inputCls}>
                  <option value="gemini-1.5-flash">Spektr Heuristic Predictor (Zero-Cost)</option>
                  <option value="gemini-2.0-flash">gemini-1.5-flash-latest</option>
                  <option value="gemini-1.5-pro">gemini-2.0-flash</option>
                </select>
              </Field>
              <Field label="Frequência (cron)">
                <input value={ai.cronSchedule}
                  onChange={e => setAi(a => ({...a, cronSchedule: e.target.value}))}
                  className={inputCls} placeholder="0 */6 * * *"/>
              </Field>
              <Field label="Status">
                <div className="flex items-center gap-3 h-9">
                  <Toggle value={ai.enabled} onChange={v => setAi(a => ({...a, enabled: v}))}/>
                  <span className="text-sm text-gray-300">{ai.enabled ? '● Worker Ativo' : '○ Worker Inativo'}</span>
                </div>
              </Field>
            </div>
            <SaveBtn onClick={() => saveSection('ai')}/>
          </Section>

          {/* Banco de dados */}
          <Section title="Banco de Dados & Armazenamento" icon={<Database size={14}/>} saved={saved === 'db'}>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="Host">
                <input defaultValue="Gerenciado via ambiente (Hostinger)" readOnly className={inputCls + ' opacity-50 cursor-not-allowed'}/>
              </Field>
              <Field label="Banco">
                <input defaultValue="Configurado no servidor" readOnly className={inputCls + ' opacity-50 cursor-not-allowed'}/>
              </Field>
              <Field label="Status">
                <div className="flex items-center gap-2 h-9 text-sm text-emerald-400">
                  <CheckCircle size={14}/> Conectado — Hostinger MySQL Enterprise
                </div>
              </Field>
            </div>
            <p className="text-xs text-gray-500 mt-2">Configurações de banco são gerenciadas via variáveis de ambiente no servidor.</p>
          </Section>
        </div>
      )}

    </div>
  );
}

// -- Componentes auxiliares -------------------------------------

const inputCls = 'w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-gray-200 focus:outline-none focus:border-amber-500 transition-colors';

function Section({ title, icon, children, saved }: {
  title: string; icon: React.ReactNode; children: React.ReactNode; saved: boolean;
}) {
  return (
    <div className={`bg-gray-900 border rounded-xl p-4 transition-colors ${saved ? 'border-emerald-500/50' : 'border-gray-800'}`}>
      <div className="flex items-center gap-2 mb-4">
        <span className="text-amber-400">{icon}</span>
        <span className="text-sm font-medium text-gray-300">{title}</span>
        {saved && (
          <span className="ml-auto flex items-center gap-1 text-xs text-emerald-400">
            <CheckCircle size={12}/> Salvo
          </span>
        )}
      </div>
      {children}
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="text-xs text-gray-500 mb-1 block">{label}</label>
      {children}
    </div>
  );
}

function SaveBtn({ onClick }: { onClick: () => void }) {
  return (
    <button onClick={onClick}
      className="mt-4 flex items-center gap-2 px-4 py-2 bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/30 rounded-lg text-sm text-amber-400 transition-colors">
      <Save size={13}/> Salvar
    </button>
  );
}

function Toggle({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) {
  return (
    <button onClick={() => onChange(!value)}
      className={`relative w-10 h-5 rounded-full transition-colors ${value ? 'bg-amber-500' : 'bg-gray-700'}`}>
      <span className={`absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform ${value ? 'translate-x-5' : 'translate-x-0.5'}`}/>
    </button>
  );
}
