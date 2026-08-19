'use client';
// frontend/app/auth/page.tsx
// Recebe token via query param quando redireciona de localhost→IP
import { useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense } from 'react';

function AuthReceiver() {
  const router = useRouter();
  const params = useSearchParams();

  useEffect(() => {
    const token = params.get('_t');
    const user  = params.get('_u');
    if (token) {
      localStorage.setItem('spektr_token', token);
      document.cookie = `spektr_token=${token}; path=/; max-age=86400; SameSite=Lax`;
    }
    if (user) {
      try {
        const u = JSON.parse(decodeURIComponent(user));
        localStorage.setItem('spektr_user', JSON.stringify(u));
        router.replace(u.role === 'superadmin' ? '/admin' : '/');
      } catch {
        router.replace('/');
      }
    } else {
      router.replace('/');
    }
  }, [params, router]);

  return (
    <div className="min-h-screen bg-gray-950 flex items-center justify-center">
      <div className="text-amber-400 text-sm">Autenticando...</div>
    </div>
  );
}

export default function AuthPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-gray-950"/>}>
      <AuthReceiver />
    </Suspense>
  );
}
