'use client';
import { useEffect } from 'react';

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';

export default function AuthProvider({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    // Intercepta TODOS os fetch calls e injeta o token automaticamente
    const _fetch = window.fetch.bind(window);
    window.fetch = function(input: RequestInfo | URL, init?: RequestInit) {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : (input as Request).url;
      
      // Só injeta em chamadas para a API do Spektr
      if (url.includes(':3001') || url.includes(API)) {
        let token = localStorage.getItem('spektr_token');
        
        // Fallback: lê do cookie se não tiver no localStorage
        if (!token) {
          const m = document.cookie.match(/(?:^|;\s*)spektr_token=([^;]+)/);
          if (m && m[1]) {
            token = decodeURIComponent(m[1]);
            localStorage.setItem('spektr_token', token);
          }
        }
        
        if (token) {
          init = init ?? {};
          const existingHeaders = init.headers instanceof Headers
            ? Object.fromEntries((init.headers as Headers).entries())
            : (init.headers as Record<string, string> ?? {});
          
          init = {
            ...init,
            headers: {
              'Content-Type': 'application/json',
              ...existingHeaders,
              'Authorization': `Bearer ${token}`,
            },
          };
        }
      }
      
      return _fetch(input, init);
    };

    return () => {
      // Restaura o fetch original ao desmontar
      window.fetch = _fetch;
    };
  }, []);

  return <>{children}</>;
}
