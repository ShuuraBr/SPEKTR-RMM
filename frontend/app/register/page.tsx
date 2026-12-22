'use client';
import { useState, useEffect, useRef } from 'react';
import Script from 'next/script';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { CheckCircle2, Eye, EyeOff, ShieldCheck, ArrowRight } from 'lucide-react';
import { SpektrLogo } from '@/components/SpektrLogo';
import { maskCpfCnpj, maskPhone } from '@/lib/utils';

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';
const TURNSTILE_SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? '';

export default function RegisterPage() {
  const router = useRouter();
  const [companyName, setCompanyName] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [cnpj, setCnpj] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [password2, setPassword2] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [acceptTerms, setAcceptTerms] = useState(true);
  const [turnstileToken, setTurnstileToken] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const turnstileRef = useRef<HTMLDivElement>(null);

  const renderTurnstile = () => {
    if (!TURNSTILE_SITE_KEY || !turnstileRef.current) return;
    const ts = (window as any).turnstile;
    if (!ts) return;
    turnstileRef.current.innerHTML = '';
    ts.render(turnstileRef.current, {
      sitekey: TURNSTILE_SITE_KEY,
      theme: 'dark',
      callback: (token: string) => setTurnstileToken(token),
    });
  };

  useEffect(() => {
    if ((window as any).turnstile) renderTurnstile();
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (password.length < 8) {
      setError('A senha deve ter no mínimo 8 caracteres.');
      return;
    }
    if (password !== password2) {
      setError('As senhas não coincidem.');
      return;
    }
    if (!acceptTerms) {
      setError('Aceite os Termos de Serviço e a Política de Privacidade para continuar.');
      return;
    }
    setLoading(true);
    try {
      const r = await fetch(`${API}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          company_name: companyName.trim(),
          name: name.trim(),
          email: email.trim(),
          password,
          cnpj: cnpj.trim() || undefined,
          phone: phone.trim() || undefined,
          accept_terms: true,
          turnstile_token: turnstileToken || undefined,
        }),
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok || !data.token) {
        setError(data.error || 'Não foi possível concluir o cadastro.');
        setLoading(false);
        return;
      }
      localStorage.setItem('spektr_token', data.token);
      if (data.refresh_token) localStorage.setItem('spektr_refresh_token', data.refresh_token);
      localStorage.setItem('spektr_user', JSON.stringify(data.user));
      document.cookie = `spektr_token=${data.token}; path=/; max-age=86400; SameSite=Lax`;
      router.replace('/');
    } catch {
      setError('Erro de conexão com a API. Tente novamente.');
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#050810] flex items-center justify-center p-4 relative overflow-hidden">
      <div className="spektr-spectrum-bar fixed top-0 inset-x-0 h-[3px] z-30" />
      {TURNSTILE_SITE_KEY && (
        <Script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer onLoad={renderTurnstile} />
      )}

      <div className="w-full max-w-4xl grid grid-cols-1 lg:grid-cols-5 gap-6 relative z-10 items-center">
        {/* Coluna de Valor (Benefícios do Piloto) */}
        <div className="lg:col-span-2 space-y-5 text-left">
          <SpektrLogo variant="hero" subtitle="Piloto Gratuito · 14 Dias" />
          <div className="space-y-2.5 text-sm text-gray-300">
            {[
              'Até 10 endpoints Windows, Linux e macOS grátis por 14 dias',
              'Acesso Remoto GPU (DXGI) com Chat, Laser Pointer e Auditoria LGPD',
              'Patching automático (Windows Update + Winget + apt/dnf/brew)',
              'Monitoramento SNMP de Impressoras, Rede e Help Desk integrado',
              'Sem cartão de crédito e sem fidelidade contratual',
            ].map((item, i) => (
              <div key={i} className="flex items-start gap-2.5 text-xs leading-relaxed">
                <CheckCircle2 size={15} className="text-[#00965E] shrink-0 mt-0.5" />
                <span>{item}</span>
              </div>
            ))}
          </div>
          <div className="bg-[#000928] border border-blue-500/20 rounded-xl p-3.5 text-xs text-gray-400 flex items-center gap-2.5">
            <ShieldCheck size={18} className="text-[#00965E] shrink-0" />
            <span>Ambiente isolado multi-tenant com chave de agente gerada na hora e trilha SHA-256 LGPD.</span>
          </div>
        </div>

        {/* Formulário Self-Service */}
        <div className="lg:col-span-3 bg-[#0A0F1E] border border-gray-800/90 rounded-2xl p-6 sm:p-7 shadow-2xl relative overflow-hidden">
          <div className="spektr-spectrum-bar absolute top-0 inset-x-0 h-[2px]" />
          <h1 className="text-white font-bold text-xl">Crie sua conta no Spektr RMM</h1>
          <p className="text-xs text-gray-400 mt-1 mb-5">
            Seu ambiente e instalador do agente ficam prontos em menos de 30 segundos.
          </p>

          <form onSubmit={handleSubmit} className="space-y-3.5 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-gray-400 block mb-1">Empresa / MSP *</label>
                <input
                  required
                  value={companyName}
                  onChange={e => setCompanyName(e.target.value)}
                  placeholder="Ex: TechSul TI Ltda"
                  className="w-full bg-gray-900 border border-gray-700 rounded-lg px-3 py-2.5 text-sm text-white focus:outline-none focus:border-[#0E2E9B]"
                />
              </div>
              <div>
                <label className="text-gray-400 block mb-1">Seu Nome *</label>
                <input
                  required
                  value={name}
                  onChange={e => setName(e.target.value)}
                  placeholder="Nome completo"
                  className="w-full bg-gray-900 border border-gray-700 rounded-lg px-3 py-2.5 text-sm text-white focus:outline-none focus:border-[#0E2E9B]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-gray-400 block mb-1">E-mail Corporativo *</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                  placeholder="ti@suaempresa.com.br"
                  className="w-full bg-gray-900 border border-gray-700 rounded-lg px-3 py-2.5 text-sm text-white focus:outline-none focus:border-[#0E2E9B]"
                />
              </div>
              <div>
                <label className="text-gray-400 block mb-1">WhatsApp / Telefone (opcional)</label>
                <input
                  type="tel"
                  inputMode="tel"
                  maxLength={15}
                  value={phone}
                  onChange={e => setPhone(maskPhone(e.target.value))}
                  placeholder="(11) 99999-9999"
                  className="w-full bg-gray-900 border border-gray-700 rounded-lg px-3 py-2.5 text-sm text-white font-mono focus:outline-none focus:border-[#0E2E9B]"
                />
              </div>
            </div>

            <div>
              <label className="text-gray-400 block mb-1">CPF / CNPJ (opcional)</label>
              <input
                type="text"
                inputMode="numeric"
                maxLength={18}
                value={cnpj}
                onChange={e => setCnpj(maskCpfCnpj(e.target.value))}
                placeholder="000.000.000-00 ou 00.000.000/0001-00"
                className="w-full bg-gray-900 border border-gray-700 rounded-lg px-3 py-2.5 text-sm text-white font-mono focus:outline-none focus:border-[#0E2E9B]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-gray-400 block mb-1">Senha (mín. 8 caracteres) *</label>
                <div className="relative">
                  <input
                    type={showPass ? 'text' : 'password'}
                    required
                    minLength={8}
                    value={password}
                    onChange={e => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full bg-gray-900 border border-gray-700 rounded-lg px-3 py-2.5 pr-9 text-sm text-white focus:outline-none focus:border-[#0E2E9B]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPass(v => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-500 hover:text-gray-300"
                  >
                    {showPass ? <EyeOff size={14} /> : <Eye size={14} />}
                  </button>
                </div>
              </div>
              <div>
                <label className="text-gray-400 block mb-1">Confirmar Senha *</label>
                <input
                  type={showPass ? 'text' : 'password'}
                  required
                  minLength={8}
                  value={password2}
                  onChange={e => setPassword2(e.target.value)}
                  placeholder="••••••••"
                  className="w-full bg-gray-900 border border-gray-700 rounded-lg px-3 py-2.5 text-sm text-white focus:outline-none focus:border-[#0E2E9B]"
                />
              </div>
            </div>

            <label className="flex items-start gap-2 text-gray-400 pt-1 cursor-pointer">
              <input
                type="checkbox"
                checked={acceptTerms}
                onChange={e => setAcceptTerms(e.target.checked)}
                className="mt-0.5 accent-[#00965E]"
              />
              <span>
                Concordo com os{' '}
                <Link href="/termos" target="_blank" className="text-amber-400 hover:underline">Termos de Serviço</Link> e a{' '}
                <Link href="/privacidade" target="_blank" className="text-amber-400 hover:underline">Política de Privacidade (LGPD)</Link>.
              </span>
            </label>

            {TURNSTILE_SITE_KEY && <div ref={turnstileRef} />}

            {error && (
              <div className="bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2 text-xs text-red-400">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading || (!!TURNSTILE_SITE_KEY && !turnstileToken)}
              className="w-full bg-[#00965E] hover:bg-emerald-600 disabled:opacity-50 text-white font-semibold rounded-lg py-2.5 text-sm flex items-center justify-center gap-2 transition-colors mt-2"
            >
              {loading ? 'Criando ambiente...' : 'Ativar Piloto Grátis Agora'}
              {!loading && <ArrowRight size={15} />}
            </button>
          </form>

          <p className="text-center text-xs text-gray-400 mt-5">
            Já possui conta?{' '}
            <Link href="/login" className="text-amber-400 hover:text-amber-300 font-semibold">
              Fazer login
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
