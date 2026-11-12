'use client';
import { useState, useEffect, useRef } from 'react';
import Script from 'next/script';
import { useRouter } from 'next/navigation';
import { Eye, EyeOff, Zap } from 'lucide-react';
import { useI18n, Language } from '@/lib/i18n';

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
  const turnstileRef  = useRef<HTMLDivElement>(null);
  const turnstileId   = useRef<string | null>(null);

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
      if (forcedChange.consent_required) { setNeedsConsent(forcedChange); setForcedChange(null); setLoading(false); return; }
      router.push(forcedChange.user.role === 'superadmin' ? '/admin' : '/');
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
    <div className="min-h-screen bg-gray-950 flex items-center justify-center p-4">
      {TURNSTILE_SITE_KEY && (
        <Script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer onLoad={renderTurnstile}/>
      )}
      <div className="w-full max-w-sm">
        {/* Language switcher */}
        <div className="flex justify-end mb-4">
          <div className="inline-flex items-center gap-0.5 bg-gray-900 border border-gray-800 p-1 rounded-lg">
            {(['pt', 'en', 'es'] as Language[]).map(l => (
              <button
                key={l}
                onClick={() => setLocale(l)}
                className={`px-2 py-0.5 text-xs rounded font-medium transition-colors ${
                  locale === l ? 'bg-amber-500 text-black font-bold' : 'text-gray-400 hover:text-white'
                }`}
              >
                {l === 'pt' ? '🇧🇷 PT' : l === 'en' ? '🇺🇸 EN' : '🇪🇸 ES'}
              </button>
            ))}
          </div>
        </div>

        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center w-14 h-14 bg-amber-500/20 border border-amber-500/30 rounded-2xl mb-4">
            <Zap size={28} className="text-amber-400 fill-amber-400/20"/>
          </div>
          <h1 className="text-2xl font-bold tracking-widest text-amber-400">SPEKTR</h1>
          <p className="text-gray-500 text-sm mt-1">{t('login.title', 'Remote Monitoring & Management')}</p>
        </div>
        <div className="bg-gray-900 border border-gray-800 rounded-2xl p-6 shadow-xl">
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
        <p className="text-center text-gray-700 text-xs mt-6">{'Spektr RMM v2.50.43'}</p>
      </div>
    </div>
  );
}

