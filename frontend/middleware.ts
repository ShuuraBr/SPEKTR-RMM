import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { AGENT_LINK_HEADER, getMarkdownForPath } from '@/lib/agent-content';

const PUBLIC_PAGES = new Set([
  '/login',
  '/auth',
  '/register',
  '/sobre',
  '/contato',
  '/termos',
  '/privacidade',
]);

const PROTECTED_PREFIXES = [
  '/admin',
  '/ai',
  '/audit',
  '/backstage',
  '/deploy',
  '/inventory',
  '/map',
  '/mobile',
  '/mobile-agent',
  '/network',
  '/patches',
  '/policies',
  '/processes',
  '/rdp',
  '/reports',
  '/resilience',
  '/scripts',
  '/settings',
  '/telemetry',
  '/terminal',
  '/tickets',
];

function isProtectedPath(pathname: string): boolean {
  if (pathname === '/') return true;
  return PROTECTED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

function isPublicStaticOrAgentPath(pathname: string): boolean {
  return (
    PUBLIC_PAGES.has(pathname) ||
    pathname.startsWith('/login/') ||
    pathname.startsWith('/_next') ||
    pathname.startsWith('/favicon') ||
    pathname.startsWith('/icon-') ||
    pathname.startsWith('/.well-known/') ||
    pathname.startsWith('/api/mcp') ||
    pathname.startsWith('/download/') ||
    pathname === '/robots.txt' ||
    pathname === '/sitemap.xml' ||
    pathname === '/llms.txt' ||
    pathname === '/manifest.webmanifest' ||
    pathname === '/manifest-mobile.json' ||
    pathname === '/sw.js' ||
    pathname === '/institucional.html' ||
    pathname === '/spektr-desktop.exe' ||
    pathname === '/spektr-switch.ps1' ||
    pathname.endsWith('.exe')
  );
}

function parseAcceptQuality(accept: string, mime: string): number {
  const parts = accept.split(',');
  for (const raw of parts) {
    const [typePart, ...params] = raw.trim().toLowerCase().split(';');
    if (typePart.trim() === mime) {
      const qParam = params.find((p) => p.trim().startsWith('q='));
      if (!qParam) return 1;
      const q = Number.parseFloat(qParam.trim().slice(2));
      return Number.isNaN(q) ? 1 : q;
    }
  }
  return 0;
}

function wantsMarkdown(request: NextRequest): boolean {
  if (request.method !== 'GET' && request.method !== 'HEAD') return false;
  const accept = request.headers.get('accept') ?? '';
  if (!accept.toLowerCase().includes('text/markdown')) return false;
  const mdQ = parseAcceptQuality(accept, 'text/markdown');
  const htmlQ = parseAcceptQuality(accept, 'text/html');
  return mdQ > 0 && mdQ >= htmlQ;
}

function attachAgentHeaders(res: NextResponse): NextResponse {
  res.headers.set('Link', AGENT_LINK_HEADER);
  const existingVary = res.headers.get('Vary');
  if (!existingVary) {
    res.headers.set('Vary', 'Accept');
  } else if (!existingVary.toLowerCase().includes('accept')) {
    res.headers.set('Vary', `${existingVary}, Accept`);
  }
  return res;
}

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Content negotiation: serve Markdown when an agent requests Accept: text/markdown
  if (wantsMarkdown(request)) {
    const markdown = getMarkdownForPath(pathname);
    if (markdown !== null) {
      return new NextResponse(request.method === 'HEAD' ? null : markdown, {
        status: 200,
        headers: {
          'Content-Type': 'text/markdown; charset=utf-8',
          'Vary': 'Accept',
          'Link': AGENT_LINK_HEADER,
          'Cache-Control': 'public, max-age=300',
        },
      });
    }
  }

  // Rotas públicas (páginas institucionais/legais, PWA, arquivos de descoberta de agentes e MCP)
  if (isPublicStaticOrAgentPath(pathname)) {
    const res = NextResponse.next();
    if (PUBLIC_PAGES.has(pathname)) {
      return attachAgentHeaders(res);
    }
    return res;
  }

  // Rotas protegidas exigem cookie de autenticação; rotas desconhecidas passam direto
  // para o Next.js retornar HTTP 404 real (app/not-found.tsx) em vez de 307 -> 200.
  if (isProtectedPath(pathname)) {
    const token = request.cookies.get('spektr_token')?.value;
    if (!token) {
      const res = NextResponse.redirect(new URL('/login', request.url));
      if (pathname === '/') {
        return attachAgentHeaders(res);
      }
      return res;
    }
    const res = NextResponse.next();
    if (pathname === '/') {
      return attachAgentHeaders(res);
    }
    return res;
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
