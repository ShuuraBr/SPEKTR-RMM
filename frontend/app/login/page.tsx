'use client';
import { useState, useEffect, useRef } from 'react';
import Script from 'next/script';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Eye, EyeOff, KeyRound } from 'lucide-react';
import { useI18n, Language } from '@/lib/i18n';
import { SpektrLogo } from '@/components/SpektrLogo';
import { APP_VERSION, CONTACT_EMAIL } from '@/lib/agent-content';

const TURNSTILE_SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;

declare global {
  interface Window { turnstile?: any; }
}

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';

// ── Auth helper (injetado automaticamente) ──────────────────
function authFetch(url: string, opts: RequestInit = {}) {
  const token = typeof window !== 'undefined' ? localStorage.getItem('spektr_token') : null;
  return fetch(url, {
    ...opts,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(opts.headers ?? {}),
    },
  });
}
// ────────────────────────────────────────────────────────────

export default function LoginPage() {
  const router = useRouter();
  const { t, locale, setLocale } = useI18n();
  const [email, setEmail]       = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [loading, setLoading]   = useState(false);
  const [error, setError]       = useState('');
  const [pendingToken, setPendingToken] = useState('');
  const [totpCode, setTotpCode]         = useState('');
  const [twofaMethod, setTwofaMethod]   = useState<'totp'|'email'>('totp');
  const [forcedChange, setForcedChange] = useState<any>(null);
  const [newPwd, setNewPwd]   = useState('');
  const [newPwd2, setNewPwd2] = useState('');
  const [needsConsent, setNeedsConsent] = useState<any>(null);
  const [turnstileToken, setTurnstileToken] = useState('');
  const [ssoProviders, setSsoProviders] = useState<Array<{ id: string; provider_type: string; display_name: string; start_url: string }>>([]);
  const turnstileRef  = useRef<HTMLDivElement>(null);
  const turnstileId   = useRef<string | null>(null);

  // Lê eventual erro retornado no callback OIDC (?sso_error=...)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const sp = new URLSearchParams(window.location.search);
    const ssoErr = sp.get('sso_error');
    if (ssoErr) setError(`SSO: ${ssoErr}`);
  }, []);

  // Descoberta automática de provedor SSO pelo domínio do e-mail (debounce 400ms)
  useEffect(() => {
    const clean = email.trim().toLowerCase();
    if (!clean.includes('@') || clean.split('@')[1].length < 3) {
      setSsoProviders([]);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const r = await fetch(`${API}/api/auth/sso/discover?email=${encodeURIComponent(clean)}`);
        if (r.ok) {
          const d = await r.json();
          setSsoProviders(Array.isArray(d.providers) ? d.providers : []);
        }
      } catch {
        // Ignora silenciosamente
      }
    }, 400);
    return () => clearTimeout(timer);
  }, [email]);

  // Renders on script load and after a failed attempt (tokens are
  // single-use — Turnstile has to re-issue one for the retry).
  const renderTurnstile = () => {
    if (!TURNSTILE_SITE_KEY || !window.turnstile || !turnstileRef.current) return;
    turnstileId.current = window.turnstile.render(turnstileRef.current, {
      sitekey: TURNSTILE_SITE_KEY,
      callback: (token: string) => setTurnstileToken(token),
      'expired-callback': () => setTurnstileToken(''),
      'error-callback': () => setTurnstileToken(''),
    });
  };

  // Se já tiver token salvo, redireciona direto
  useEffect(() => {
    const token = localStorage.getItem('spektr_token');
    const user  = localStorage.getItem('spektr_user');
    if (token && user) {
      try {
        const u = JSON.parse(user);
        router.replace(u.role === 'superadmin' ? '/admin' : '/');
      } catch {}
    }
  }, [router]);

  const finishAuth = (data: any) => {
    localStorage.setItem('spektr_token', data.token);
    if (data.refresh_token) localStorage.setItem('spektr_refresh_token', data.refresh_token);
    localStorage.setItem('spektr_user', JSON.stringify(data.user));
    if (data.client) localStorage.setItem('spektr_client', JSON.stringify(data.client));
    // Cookie sem domain — acessível no mesmo hostname independente de porta
    document.cookie = `spektr_token=${data.token}; path=/; max-age=86400; SameSite=Lax`;
    if (data.must_change_password) { setForcedChange(data); return; }
    if (data.consent_required) { setNeedsConsent(data); return; }
    router.push(data.user.role === 'superadmin' ? '/admin' : '/');
  };

  const handleAcceptConsent = async () => {
    if (!needsConsent) return;
    setLoading(true);
    try {
      await fetch(`${API}/api/auth/consent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${needsConsent.token}` },
        body: '{}',
      });
    } catch {}
    router.push(needsConsent.user.role === 'superadmin' ? '/admin' : '/');
  };

  const handleForcedChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (newPwd !== newPwd2) { setError('As senhas não conferem.'); return; }
    if (newPwd.length < 8) { setError('A nova senha precisa ter pelo menos 8 caracteres.'); return; }
    setLoading(true);
    try {
      const res = await fetch(`${API}/api/auth/change-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${forcedChange.token}` },
        body: JSON.stringify({ current_password: password, new_password: newPwd }),
      });
      const data = await res.json();
      if (!res.ok) { setError(data.error ?? 'Erro ao trocar senha.'); setLoading(false); return; }
      const nextSession = { ...forcedChange };
      if (data.token) {
        localStorage.setItem('spektr_token', data.token);
        document.cookie = `spektr_token=${data.token}; path=/; max-age=86400; SameSite=Lax`;
        nextSession.token = data.token;
      }
      if (data.refresh_token) {
        localStorage.setItem('spektr_refresh_token', data.refresh_token);
        nextSession.refresh_token = data.refresh_token;
      }
      if (nextSession.consent_required) { setNeedsConsent(nextSession); setForcedChange(null); setLoading(false); return; }
      router.push(nextSession.user.role === 'superadmin' ? '/admin' : '/');
    } catch {
      setError('Erro de conexão com o servidor.');
    }
    setLoading(false);
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await fetch(`${API}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, turnstile_token: turnstileToken }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? 'Erro ao autenticar.');
        setLoading(false);
        setTurnstileToken('');
        if (turnstileId.current) window.turnstile?.reset(turnstileId.current);
        return;
      }

      if (data.requires_2fa) { setPendingToken(data.pending_token); setTwofaMethod(data.method ?? 'totp'); setLoading(false); return; }
      finishAuth(data);
    } catch {
      setError('Erro de conexão com o servidor.');
    }
    setLoading(false);
  };

  const handleVerify2fa = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await fetch(`${API}/api/auth/2fa/login-verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pending_token: pendingToken, code: totpCode }),
      });
      const data = await res.json();
      if (!res.ok) { setError(data.error ?? 'Código inválido.'); setLoading(false); return; }
      finishAuth(data);
    } catch {
      setError('Erro de conexão com o servidor.');
    }
    setLoading(false);
  };

  return (
    <div className="min-h-screen bg-[#050810] flex items-center justify-center p-4 relative overflow-hidden">
      <div className="spektr-spectrum-bar fixed top-0 inset-x-0 h-[3px] z-30" />
      {TURNSTILE_SITE_KEY && (
        <Script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer onLoad={renderTurnstile}/>
      )}
      <div className="w-full max-w-sm relative z-10">
        {/* Language switcher */}
        <div className="flex justify-end mb-4">
          <div className="inline-flex items-center gap-0.5 bg-[#0A0F1E] border border-gray-800 p-1 rounded-lg">
            {(['pt', 'en', 'es'] as Language[]).map(l => (
              <button
                key={l}
                onClick={() => setLocale(l)}
                className={`px-2 py-0.5 text-xs rounded font-medium transition-colors ${
                  locale === l ? 'bg-[#EF9F27] text-[#050810] font-bold' : 'text-gray-400 hover:text-white'
                }`}
              >
                {l === 'pt' ? '🇧🇷 PT' : l === 'en' ? '🇺🇸 EN' : '🇪🇸 ES'}
              </button>
            ))}
          </div>
        </div>

        <div className="mb-8">
          <SpektrLogo variant="hero" asHeading subtitle={t('login.title', 'Full Spectrum Control')} />
        </div>
        <div className="bg-[#0A0F1E] border border-gray-800/90 rounded-2xl p-6 shadow-2xl overflow-hidden relative">
          <div className="spektr-spectrum-bar absolute top-0 inset-x-0 h-[2px]" />
          {needsConsent ? (
            <>
              <h2 className="text-white font-semibold text-lg mb-1">Termos de Serviço e Privacidade</h2>
              <p className="text-gray-400 text-xs mb-3 leading-relaxed">
                A Spektr RMM coleta e processa dados técnicos das máquinas monitoradas (inventário de hardware, telemetria,
                software instalado) e dados de acesso dos usuários da plataforma, conforme a Lei Geral de Proteção de Dados
                (LGPD). Esses dados são usados exclusivamente para a prestação do serviço de monitoramento contratado e
                retidos por até 90 dias para dados de telemetria.
              </p>
              <p className="text-gray-400 text-xs mb-4 leading-relaxed">
                Ao continuar, você confirma estar ciente desse processamento e concorda com os{' '}
                <a href="/termos" target="_blank" rel="noopener noreferrer" className="text-amber-400 hover:text-amber-300 underline">
                  Termos de Serviço
                </a>.
              </p>
              <button onClick={handleAcceptConsent} disabled={loading}
                className="w-full bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-gray-950 font-semibold rounded-lg py-2.5 text-sm transition-colors">
                {loading ? 'Continuando...' : 'Li e concordo'}
              </button>
            </>
          ) : forcedChange ? (
            <>
              <h2 className="text-white font-semibold text-lg mb-1">Defina uma nova senha</h2>
              <p className="text-gray-500 text-xs mb-5">Por segurança, você precisa trocar a senha inicial antes de continuar.</p>
              <form onSubmit={handleForcedChange} className="space-y-4">
                <div>
                  <label className="text-xs text-gray-500 mb-1.5 block">Nova senha</label>
                  <input type="password" autoFocus value={newPwd} onChange={e => setNewPwd(e.target.value)}
                    placeholder="••••••••" required
                    className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2.5 text-sm text-gray-200 placeholder-gray-600 focus:outline-none focus:border-amber-500 transition-colors"/>
                </div>
                <div>
                  <label className="text-xs text-gray-500 mb-1.5 block">Confirmar nova senha</label>
                  <input type="password" value={newPwd2} onChange={e => setNewPwd2(e.target.value)}
                    placeholder="••••••••" required
                    className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2.5 text-sm text-gray-200 placeholder-gray-600 focus:outline-none focus:border-amber-500 transition-colors"/>
                </div>
                {error && <div className="bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2 text-xs text-red-400">{error}</div>}
                <button type="submit" disabled={loading}
                  className="w-full bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-gray-950 font-semibold rounded-lg py-2.5 text-sm transition-colors mt-2">
                  {loading ? 'Salvando...' : 'Salvar e continuar'}
                </button>
              </form>
            </>
          ) : !pendingToken ? (
            <>
              <h2 className="text-white font-semibold text-lg mb-5">{t('login.submit', 'Entrar na plataforma')}</h2>
              <form onSubmit={handleLogin} className="space-y-4">
                <div>
                  <label className="text-xs text-gray-500 mb-1.5 block">{t('login.email', 'E-mail')}</label>
                  <input type="email" value={email} onChange={e => setEmail(e.target.value)}
                    placeholder="seu@email.com" required
                    className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2.5 text-sm text-gray-200 placeholder-gray-600 focus:outline-none focus:border-amber-500 transition-colors"/>
                </div>
                <div>
                  <label className="text-xs text-gray-500 mb-1.5 block">{t('login.password', 'Senha')}</label>
                  <div className="relative">
                    <input type={showPass ? 'text' : 'password'} value={password} onChange={e => setPassword(e.target.value)}
                      placeholder="••••••••" required
                      className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2.5 pr-10 text-sm text-gray-200 placeholder-gray-600 focus:outline-none focus:border-amber-500 transition-colors"/>
                    <button type="button" onClick={() => setShowPass(v => !v)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 hover:text-gray-300">
                      {showPass ? <EyeOff size={14}/> : <Eye size={14}/>}
                    </button>
                  </div>
                </div>
                {TURNSTILE_SITE_KEY && <div ref={turnstileRef}/>}
                {error && <div className="bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2 text-xs text-red-400">{error}</div>}
                <button type="submit" disabled={loading || (!!TURNSTILE_SITE_KEY && !turnstileToken)}
                  className="w-full bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-gray-950 font-semibold rounded-lg py-2.5 text-sm transition-colors mt-2">
                  {loading ? 'Entrando...' : t('login.submit', 'Entrar')}
                </button>
              </form>
              {ssoProviders.length > 0 && (
                <div className="mt-4 space-y-2">
                  <div className="flex items-center gap-2 text-[11px] text-gray-500">
                    <span className="flex-1 h-px bg-gray-800" />
                    <span>ou acesse com SSO corporativo</span>
                    <span className="flex-1 h-px bg-gray-800" />
                  </div>
                  {ssoProviders.map((sp) => (
                    <a
                      key={sp.id}
                      href={`${API}${sp.start_url}?email=${encodeURIComponent(email.trim())}`}
                      className="w-full inline-flex items-center justify-center gap-2 bg-[#0E2E9B] hover:bg-blue-700 text-white font-semibold rounded-lg py-2.5 text-sm transition-colors"
                    >
                      <KeyRound size={15} />
                      {sp.display_name}
                    </a>
                  ))}
                </div>
              )}
              <div className="mt-5 pt-4 border-t border-gray-800 text-center text-xs text-gray-400">
                Novo por aqui?{' '}
                <a href="/register" className="text-emerald-400 hover:text-emerald-300 font-semibold">
                  Criar Piloto Grátis (14 dias · até 10 máquinas)
                </a>
              </div>
            </>
          ) : (
            <>
              <h2 className="text-white font-semibold text-lg mb-1">Verificação em duas etapas</h2>
              <p className="text-gray-500 text-xs mb-5">
                {twofaMethod === 'email' ? 'Enviamos um código de 6 dígitos pro seu email.' : 'Digite o código de 6 dígitos do seu app autenticador.'}
              </p>
              <form onSubmit={handleVerify2fa} className="space-y-4">
                <div>
                  <label className="text-xs text-gray-500 mb-1.5 block">Código</label>
                  <input type="text" inputMode="numeric" autoFocus maxLength={6} value={totpCode}
                    onChange={e => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="000000" required
                    className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2.5 text-center text-lg tracking-[0.5em] text-gray-200 placeholder-gray-600 focus:outline-none focus:border-amber-500 transition-colors"/>
                </div>
                {error && <div className="bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2 text-xs text-red-400">{error}</div>}
                <button type="submit" disabled={loading || totpCode.length !== 6}
                  className="w-full bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-gray-950 font-semibold rounded-lg py-2.5 text-sm transition-colors mt-2">
                  {loading ? 'Verificando...' : 'Verificar'}
                </button>
                <button type="button" onClick={() => { setPendingToken(''); setTotpCode(''); setError(''); }}
                  className="w-full text-gray-500 hover:text-gray-300 text-xs py-1">
                  Voltar
                </button>
              </form>
            </>
          )}
        </div>
        <footer className="mt-6 text-center space-y-2.5 text-xs text-gray-400">
          <nav aria-label="Links institucionais e legais" className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1">
            <Link href="/sobre" className="hover:text-amber-400 transition-colors">
              Sobre
            </Link>
            <span aria-hidden="true" className="text-gray-700">·</span>
            <Link href="/contato" className="hover:text-amber-400 transition-colors">
              Contato
            </Link>
            <span aria-hidden="true" className="text-gray-700">·</span>
            <Link href="/termos" className="hover:text-amber-400 transition-colors">
              Termos de Uso
            </Link>
            <span aria-hidden="true" className="text-gray-700">·</span>
            <Link href="/privacidade" className="hover:text-amber-400 transition-colors">
              Privacidade
            </Link>
          </nav>
          <p className="text-gray-500">
            Suporte e comercial:{' '}
            <a href={`mailto:${CONTACT_EMAIL}`} className="text-gray-300 hover:text-amber-400 underline transition-colors">
              {CONTACT_EMAIL}
            </a>
          </p>
          <p className="text-gray-600">
            {`Spektr RMM v${APP_VERSION} · Objetiva Atacadista da Construção`}
          </p>
        </footer>
      </div>
    </div>
  );
}

