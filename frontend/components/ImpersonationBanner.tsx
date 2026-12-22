'use client';
import { useEffect, useState } from 'react';
import { ShieldAlert, ArrowLeft, Clock } from 'lucide-react';
import { getImpersonationMeta, restoreSuperadminSession, ImpersonationMeta } from '@/lib/auth';

export default function ImpersonationBanner() {
  const [meta, setMeta] = useState<ImpersonationMeta | null>(null);
  const [minutesLeft, setMinutesLeft] = useState<number | null>(null);

  useEffect(() => {
    const sync = () => {
      const m = getImpersonationMeta();
      setMeta(m);
      if (m?.expires_at) {
        const diff = Math.max(0, Math.ceil((new Date(m.expires_at).getTime() - Date.now()) / 60_000));
        setMinutesLeft(diff);
      } else {
        setMinutesLeft(null);
      }
    };
    sync();
    const timer = setInterval(sync, 15_000);
    return () => clearInterval(timer);
  }, []);

  if (!meta) return null;

  const handleExit = () => {
    restoreSuperadminSession();
    window.location.href = '/admin';
  };

  return (
    <div className="w-full bg-[#000928] border-b border-amber-500/60 px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs z-50 flex-shrink-0">
      <div className="flex flex-wrap items-center gap-2 text-amber-200">
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/40 font-bold text-[10px] tracking-wider uppercase">
          <ShieldAlert size={12} /> Modo Suporte Auditado
        </span>
        <span>
          Visualizando <strong className="text-white">{meta.client_name}</strong> como{' '}
          <strong className="text-amber-300">{meta.target_name}</strong>{' '}
          <span className="text-gray-400">({meta.target_email})</span>
        </span>
        {meta.reason && (
          <span className="hidden lg:inline text-gray-400 truncate max-w-[300px]" title={meta.reason}>
            · Motivo: {meta.reason}
          </span>
        )}
      </div>

      <div className="flex items-center gap-3">
        {minutesLeft !== null && (
          <span className={`inline-flex items-center gap-1 font-mono text-[11px] ${
            minutesLeft <= 5 ? 'text-red-400 font-bold' : 'text-amber-300/80'
          }`}>
            <Clock size={12} />
            {minutesLeft > 0 ? `${minutesLeft}m restantes` : 'Sessão expirada'}
          </span>
        )}
        <button
          onClick={handleExit}
          className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-black font-bold text-xs transition-colors"
        >
          <ArrowLeft size={13} /> Voltar ao Superadmin
        </button>
      </div>
    </div>
  );
}
