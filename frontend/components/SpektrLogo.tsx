'use client';

import { useId } from 'react';

interface SpektrMarkProps {
  size?: number;
  className?: string;
}

/**
 * Emblema oficial Spektr RMM v3.0:
 * Cápsula Obsidian (#0A0F1E) + Coluna Espectral 6 faixas + Raio Âmbar (#EF9F27).
 * Usa useId() para evitar colisão de IDs de linearGradient quando mobile (display:none)
 * e desktop coexistem no DOM.
 */
export function SpektrMark({ size = 34, className = '' }: SpektrMarkProps) {
  const uid = useId().replace(/:/g, '');
  const bgId = `spektr-bg-${uid}`;
  const boltId = `spektr-bolt-${uid}`;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 512 512"
      width={size}
      height={size}
      fill="none"
      className={`spektr-mark shrink-0 ${className}`}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={bgId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#121C36" />
          <stop offset="100%" stopColor="#050810" />
        </linearGradient>
        <linearGradient id={boltId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#F9CA72" />
          <stop offset="100%" stopColor="#EF9F27" />
        </linearGradient>
      </defs>
      <rect width="512" height="512" rx="116" fill={`url(#${bgId})`} />
      <rect x="6" y="6" width="500" height="500" rx="110" stroke="#24355B" strokeWidth="8" />
      <rect x="44" y="106" width="22" height="44" rx="11" fill="#534AB7" />
      <rect x="44" y="157" width="22" height="44" rx="11" fill="#185FA5" />
      <rect x="44" y="208" width="22" height="44" rx="11" fill="#378ADD" />
      <rect x="44" y="259" width="22" height="44" rx="11" fill="#EF9F27" />
      <rect x="44" y="310" width="22" height="44" rx="11" fill="#1D9E75" />
      <rect x="44" y="361" width="22" height="44" rx="11" fill="#5DCAA5" />
      <path
        d="M294 86 L158 274 L254 274 L196 426 L372 198 L276 198 Z"
        fill={`url(#${boltId})`}
      />
    </svg>
  );
}

interface SpektrLogoProps {
  variant?: 'sidebar' | 'mobile' | 'hero';
  subtitle?: string;
  asHeading?: boolean;
}

export function SpektrLogo({ variant = 'sidebar', subtitle, asHeading = false }: SpektrLogoProps) {
  if (variant === 'hero') {
    const TitleTag = asHeading ? 'h1' : 'div';
    return (
      <div className="flex flex-col items-center text-center">
        <div className="relative mb-4">
          <div
            className="absolute inset-0 rounded-2xl blur-xl opacity-35 pointer-events-none"
            style={{ background: 'radial-gradient(circle, #EF9F27 0%, transparent 70%)' }}
          />
          <SpektrMark size={60} className="relative drop-shadow-[0_0_18px_rgba(239,159,39,0.28)]" />
        </div>
        <TitleTag className="flex items-center gap-2">
          <span className="font-display text-3xl font-bold tracking-[0.22em] text-white">
            SPEKTR
          </span>
          <span className="font-mono text-[11px] font-bold tracking-[0.2em] uppercase px-2 py-0.5 rounded-md bg-[#EF9F27] text-[#050810] spektr-pill-rmm">
            RMM
          </span>
        </TitleTag>
        <p className="font-mono text-[11px] tracking-[0.22em] uppercase text-gray-400 mt-2">
          {subtitle ?? 'Full Spectrum Control'}
        </p>
      </div>
    );
  }

  if (variant === 'mobile') {
    return (
      <div className="flex items-center gap-2">
        <SpektrMark size={28} />
        <span className="font-display text-base font-bold tracking-[0.18em] text-white">
          SPEKTR
        </span>
        <span className="font-mono text-[9px] font-bold tracking-widest uppercase px-1.5 py-0.5 rounded border border-amber-500/40 text-amber-400 bg-amber-500/10">
          RMM
        </span>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2.5 min-w-0">
      <SpektrMark size={34} />
      <div className="flex flex-col leading-none min-w-0">
        <div className="flex items-center gap-1.5">
          <span className="font-display text-lg font-bold tracking-[0.16em] text-white">
            SPEKTR
          </span>
          <span className="font-mono text-[9px] font-bold tracking-widest uppercase px-1.5 py-0.5 rounded border border-amber-500/40 text-amber-400 bg-amber-500/10">
            RMM
          </span>
        </div>
        <span className="font-mono text-[8.5px] tracking-[0.16em] uppercase text-gray-500 mt-1 truncate">
          Full Spectrum
        </span>
      </div>
    </div>
  );
}
