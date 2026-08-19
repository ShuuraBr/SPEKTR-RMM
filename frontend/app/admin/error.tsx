'use client';
// frontend/app/admin/error.tsx
// Captura erros não tratados na rota /admin
import { useEffect } from 'react';

export default function AdminError({ error, reset }: { error: Error; reset: () => void }) {
  useEffect(() => { console.error('[Admin Error]', error); }, [error]);
  return (
    <div className="min-h-screen bg-gray-950 flex items-center justify-center">
      <div className="text-center space-y-4 max-w-md">
        <p className="text-red-400 text-lg font-semibold">Erro no Painel Admin</p>
        <p className="text-gray-500 text-sm font-mono bg-gray-900 rounded p-3 text-left break-all">
          {error.message}
        </p>
        <button onClick={reset}
          className="px-4 py-2 bg-amber-500 text-black rounded-lg text-sm font-medium hover:bg-amber-400">
          Tentar novamente
        </button>
      </div>
    </div>
  );
}
