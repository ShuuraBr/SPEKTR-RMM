import Link from 'next/link';
import { AlertTriangle, ArrowLeft } from 'lucide-react';
import { CONTACT_EMAIL } from '@/lib/agent-content';

export default function NotFound() {
  return (
    <main className="min-h-screen bg-[#050810] text-gray-300 flex items-center justify-center p-6">
      <div className="w-full max-w-md bg-[#0A0F1E] border border-gray-800 rounded-2xl p-8 text-center space-y-5">
        <div className="mx-auto w-12 h-12 rounded-xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-400">
          <AlertTriangle size={24} />
        </div>
        <div className="space-y-1.5">
          <p className="font-mono text-xs uppercase tracking-widest text-amber-400">HTTP 404</p>
          <h1 className="text-xl font-bold text-white">Página não encontrada</h1>
          <p className="text-sm text-gray-400">
            O endereço solicitado não existe ou foi movido no Spektr RMM.
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
          <Link
            href="/login"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-gray-950 font-semibold text-xs transition-colors"
          >
            <ArrowLeft size={14} /> Ir para o Login
          </Link>
          <Link
            href="/sobre"
            className="px-4 py-2 rounded-lg border border-gray-700 hover:border-gray-500 text-gray-200 text-xs transition-colors"
          >
            Sobre
          </Link>
          <Link
            href="/contato"
            className="px-4 py-2 rounded-lg border border-gray-700 hover:border-gray-500 text-gray-200 text-xs transition-colors"
          >
            Contato
          </Link>
        </div>
        <p className="text-xs text-gray-500 pt-2">
          Precisa de ajuda?{' '}
          <a href={`mailto:${CONTACT_EMAIL}`} className="text-gray-300 hover:text-amber-400 underline">
            {CONTACT_EMAIL}
          </a>
        </p>
      </div>
    </main>
  );
}
