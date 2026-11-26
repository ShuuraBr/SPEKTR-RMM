import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Rotas públicas — inclui os arquivos que o PWA precisa buscar sem
  // autenticação (o service worker falha ao registrar se receber o HTML
  // da tela de login em vez do JS/manifest reais).
  if (
    pathname.startsWith('/login') ||
    pathname.startsWith('/_next') ||
    pathname.startsWith('/favicon') ||
    pathname === '/manifest.webmanifest' ||
    pathname === '/sw.js' ||
    pathname.startsWith('/icon-') ||
    pathname === '/institucional.html' ||
    pathname === '/termos' ||
    pathname === '/spektr-desktop.exe' ||
    pathname.endsWith('.exe')
  ) {
    return NextResponse.next();
  }

  // Verifica token no localStorage via cookie
  const token = request.cookies.get('spektr_token')?.value;
  if (!token) {
    return NextResponse.redirect(new URL('/login', request.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};