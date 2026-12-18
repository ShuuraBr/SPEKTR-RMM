import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft, Mail, ShieldCheck, Globe, Building2 } from 'lucide-react';
import {
  APP_VERSION,
  CONTACT_EMAIL,
  DPO_EMAIL,
  INSTITUTIONAL_URL,
  PLATFORM_INFO,
} from '@/lib/agent-content';

export const metadata: Metadata = {
  title: 'Contato e Suporte',
  description:
    'Entre em contato com a equipe comercial, suporte técnico ou Encarregado de Proteção de Dados (DPO) do Spektr RMM.',
  alternates: {
    canonical: '/contato',
  },
};

export default function ContatoPage() {
  return (
    <main className="min-h-screen bg-[#050810] text-gray-300 py-12 px-4">
      <div className="max-w-3xl mx-auto space-y-8">
        <header className="border-b border-gray-800 pb-6">
          <Link
            href="/login"
            className="inline-flex items-center gap-1.5 text-xs text-gray-400 hover:text-amber-400 transition-colors mb-4"
          >
            <ArrowLeft size={14} /> Voltar para o Login
          </Link>
          <div className="flex items-center gap-3">
            <span className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-400">
              <Mail size={24} />
            </span>
            <div>
              <h1 className="text-2xl font-bold text-white tracking-tight">
                Contato e Suporte — Spektr RMM
              </h1>
              <p className="text-xs text-gray-400 mt-0.5">
                Canais oficiais de atendimento comercial, suporte técnico e privacidade (LGPD).
              </p>
            </div>
          </div>
        </header>

        <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="bg-[#0A0F1E] border border-gray-800 rounded-2xl p-6 space-y-3">
            <h2 className="text-base font-semibold text-white flex items-center gap-2">
              <Mail size={18} className="text-amber-400" />
              Comercial e Suporte Técnico
            </h2>
            <p className="text-xs text-gray-400 leading-relaxed">
              Dúvidas sobre planos em Reais, demonstrações, onboarding de MSPs e suporte à plataforma.
            </p>
            <a
              href={`mailto:${CONTACT_EMAIL}`}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-gray-950 font-semibold text-xs transition-colors"
            >
              {CONTACT_EMAIL}
            </a>
          </div>

          <div className="bg-[#0A0F1E] border border-gray-800 rounded-2xl p-6 space-y-3">
            <h2 className="text-base font-semibold text-white flex items-center gap-2">
              <ShieldCheck size={18} className="text-emerald-400" />
              Privacidade e DPO (LGPD)
            </h2>
            <p className="text-xs text-gray-400 leading-relaxed">
              Canal oficial do Encarregado de Proteção de Dados para titulares e requisições da ANPD.
            </p>
            <a
              href={`mailto:${DPO_EMAIL}`}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-semibold text-xs transition-colors"
            >
              {DPO_EMAIL}
            </a>
          </div>
        </section>

        <section className="bg-[#0A0F1E] border border-gray-800 rounded-2xl p-6 space-y-3">
          <h2 className="text-base font-semibold text-white flex items-center gap-2">
            <Building2 size={18} className="text-gray-300" />
            Organização Responsável
          </h2>
          <p className="text-sm text-gray-300 leading-relaxed">
            <strong>{PLATFORM_INFO.organization}</strong> — responsável pelo desenvolvimento,
            operação e suporte do <strong>Spektr RMM</strong> (v{APP_VERSION}).
          </p>
          <p className="text-xs text-gray-400 flex items-center gap-1.5">
            <Globe size={14} />
            Site institucional:{' '}
            <a
              href={`${INSTITUTIONAL_URL}/`}
              target="_blank"
              rel="noopener noreferrer"
              className="text-amber-400 hover:text-amber-300 underline"
            >
              {INSTITUTIONAL_URL}/
            </a>
          </p>
        </section>

        <footer className="border-t border-gray-800 pt-6 flex flex-wrap items-center justify-between gap-4 text-xs text-gray-500">
          <span>{`© 2026 ${PLATFORM_INFO.organization}`}</span>
          <nav aria-label="Rodapé" className="flex flex-wrap gap-4">
            <Link href="/login" className="hover:text-amber-400">Entrar</Link>
            <Link href="/sobre" className="hover:text-amber-400">Sobre</Link>
            <Link href="/termos" className="hover:text-amber-400">Termos</Link>
            <Link href="/privacidade" className="hover:text-amber-400">Privacidade</Link>
          </nav>
        </footer>
      </div>
    </main>
  );
}
