'use client';
import type { ReactNode } from 'react';

export function Stat({ label, value, sub }: { label: string; value?: string | null; sub?: string }) {
  return (
    <div className="bg-gray-900 border border-gray-800 rounded-xl p-3">
      <p className="text-gray-500 text-xs mb-1">{label}</p>
      <p className="text-white font-medium text-sm truncate">{value ?? '—'}</p>
      {sub && <p className="text-gray-400 text-xs mt-0.5 truncate">{sub}</p>}
    </div>
  );
}

export function Card({ title, icon, children }: { title: string; icon: ReactNode; children: ReactNode }) {
  return (
    <div className="bg-gray-900 border border-gray-800 rounded-xl p-4 shadow-sm">
      <div className="flex items-center gap-2 mb-3 text-sm font-semibold text-gray-200">
        <span className="text-amber-400">{icon}</span>
        <span>{title}</span>
      </div>
      {children}
    </div>
  );
}

export function Grid2({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-2 gap-x-4 gap-y-1">{children}</div>;
}

export function Field({ label, value, span }: { label: string; value?: string | number | null; span?: boolean }) {
  if (value === null || value === undefined || value === '') return null;
  return (
    <div className={`text-xs py-0.5 ${span ? 'col-span-2' : ''}`}>
      <span className="text-gray-500">{label}: </span>
      <span className="text-gray-200 font-medium">{String(value)}</span>
    </div>
  );
}
