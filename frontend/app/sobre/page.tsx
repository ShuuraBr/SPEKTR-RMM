import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft, Cpu, ShieldCheck, Globe, Mail, ExternalLink } from 'lucide-react';
import {
  APP_VERSION,
  CONTACT_EMAIL,
  DPO_EMAIL,
  INSTITUTIONAL_URL,
  PLATFORM_INFO,
} from '@/lib/agent-content';

export const metadata: Metadata = {
  title: 'Sobre o Spektr RMM',
  description:
    'Conheça o Spektr RMM, plataforma brasileira de monitoramento e gestão remota de TI desenvolvida pela Objetiva Atacadista da Construção.',
  alternates: {
    canonical: '/sobre',
  },
};

export default function SobrePage() {
  return (
    <main className="min-h-screen bg-[#050810] text-gray-300 py-12 px-4">
      <div className="max-w-4xl mx-auto space-y-8">
        <header className="border-b border-gray-800 pb-6">
          <Link
            href="/login"
            className="inline-flex items-center gap-1.5 text-xs text-gray-400 hover:text-amber-400 transition-colors mb-4"
          >
            <ArrowLeft size={14} /> Voltar para o Login
          </Link>
          <div className="flex items-center gap-3">
            <span className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-400">
              <Cpu size={24} />
            </span>
            <div>
              <h1 className="text-2xl font-bold text-white tracking-tight">
                Sobre o Spektr RMM
              </h1>
              <p className="text-xs text-gray-400 mt-0.5">
                {`Versão ${APP_VERSION} · Desenvolvido por ${PLATFORM_INFO.organization}`}
              </p>
            </div>
          </div>
        </header>

        <section className="bg-[#0A0F1E] border border-gray-800 rounded-2xl p-6 space-y-3">
          <h2 className="text-lg font-semibold text-white">Quem somos</h2>
          <p className="text-sm leading-relaxed text-gray-300">
            O <strong>Spektr RMM</strong> é uma plataforma corporativa brasileira de
            Monitoramento e Gerenciamento Remoto (Remote Monitoring &amp; Management)
            desenvolvida pela <strong>{PLATFORM_INFO.organization}</strong>. Criada para
            equipes internas de TI e Provedores de Serviços Gerenciados (MSPs), reúne
            telemetria em tempo real, inventário completo, patching automatizado, acesso
            remoto integrado e inteligência preditiva de falhas com faturamento 100% em
            Reais (BRL) e conformidade com a LGPD.
          </p>
        </section>

        <section className="bg-[#0A0F1E] border border-gray-800 rounded-2xl p-6 space-y-4">
          <h2 className="text-lg font-semibold text-white">Capacidades Principais</h2>
          <ul className="list-disc pl-5 space-y-2 text-sm text-gray-300">
            {PLATFORM_INFO.highlights.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </section>

        <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="bg-[#0A0F1E] border border-gray-800 rounded-2xl p-5 space-y-2">
            <h2 className="text-sm font-semibold text-white flex items-center gap-2">
              <ShieldCheck size={16} className="text-emerald-400" />
              Segurança e Conformidade
            </h2>
            <p className="text-xs text-gray-400 leading-relaxed">
              Arquitetura Zero Trust, TLS 1.3, assinatura HMAC-SHA256, retenção controlada de
              telemetria e atendimento à Lei nº 13.709/2018 (LGPD) com canal dedicado do DPO.
            </p>
            <div className="pt-2 flex flex-wrap gap-3 text-xs">
              <Link href="/privacidade" className="text-amber-400 hover:text-amber-300 underline">
                Política de Privacidade
              </Link>
              <Link href="/termos" className="text-amber-400 hover:text-amber-300 underline">
                Termos de Serviço
              </Link>
            </div>
          </div>

          <div className="bg-[#0A0F1E] border border-gray-800 rounded-2xl p-5 space-y-2">
            <h2 className="text-sm font-semibold text-white flex items-center gap-2">
              <Mail size={16} className="text-amber-400" />
              Canais Oficiais
            </h2>
            <p className="text-xs text-gray-400 leading-relaxed">
              Comercial e suporte:{' '}
              <a href={`mailto:${CONTACT_EMAIL}`} className="text-gray-200 hover:text-amber-400 underline">
                {CONTACT_EMAIL}
              </a>
              <br />
              Encarregado de Dados (DPO):{' '}
              <a href={`mailto:${DPO_EMAIL}`} className="text-gray-200 hover:text-amber-400 underline">
                {DPO_EMAIL}
              </a>
            </p>
            <div className="pt-2 flex flex-wrap gap-3 text-xs">
              <Link href="/contato" className="text-amber-400 hover:text-amber-300 underline">
                Página de Contato
              </Link>
              <a
                href={`${INSTITUTIONAL_URL}/`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-emerald-400 hover:text-emerald-300 underline"
              >
                <Globe size={12} /> Site Institucional <ExternalLink size={11} />
              </a>
            </div>
          </div>
        </section>

        <footer className="border-t border-gray-800 pt-6 flex flex-wrap items-center justify-between gap-4 text-xs text-gray-500">
          <span>{`© 2026 ${PLATFORM_INFO.organization} · Spektr RMM`}</span>
          <nav aria-label="Rodapé" className="flex flex-wrap gap-4">
            <Link href="/login" className="hover:text-amber-400">Entrar</Link>
            <Link href="/register" className="hover:text-amber-400">Piloto Grátis</Link>
            <Link href="/contato" className="hover:text-amber-400">Contato</Link>
            <Link href="/termos" className="hover:text-amber-400">Termos</Link>
            <Link href="/privacidade" className="hover:text-amber-400">Privacidade</Link>
          </nav>
        </footer>
      </div>
    </main>
  );
}
