/** @type {import('next').NextConfig} */

// The Mapa page pulls tile styles/imagery from CartoDB's CDN (see
// components/ui/map.tsx) — img-src/connect-src have to allow it or the map
// silently breaks. Everything else stays same-origin; the backend API/WS
// origins are covered by 'https:'/'wss:' since they vary by environment
// (localhost, LAN IP, or the real domain) and aren't known at build time.
// Next.js dev mode uses eval() for HMR/React debugging (never in a
// production build) — without 'unsafe-eval' here, dev mode's own
// devtools trip the CSP and the browser refuses to run the dev bundle.
const isDev = process.env.NODE_ENV !== 'production';

const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com${isDev ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: https://*.basemaps.cartocdn.com https:",
  "font-src 'self' data:",
  "connect-src 'self' https: wss: ws:",
  // Turnstile's widget renders in an iframe from Cloudflare's own domain.
  "frame-src https://challenges.cloudflare.com",
  "frame-ancestors 'self'",
  "object-src 'none'",
  "base-uri 'self'",
].join('; ');

const securityHeaders = [
  { key: 'Content-Security-Policy', value: csp },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(self)' },
  // Superseded by frame-ancestors above on CSP-aware browsers, kept as a
  // fallback for the handful that only honor the older header.
  { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
];

const agentLinkHeader = [
  '</llms.txt>; rel="describedby"; type="text/markdown"',
  '</>; rel="alternate"; type="text/markdown"',
  '</.well-known/mcp/server-card.json>; rel="service-desc"; type="application/json"',
  '</sitemap.xml>; rel="sitemap"; type="application/xml"',
].join(', ');

const nextConfig = {
  async headers() {
    return [
      { source: '/:path*', headers: securityHeaders },
      {
        source: '/',
        headers: [
          { key: 'Link', value: agentLinkHeader },
          { key: 'Vary', value: 'Accept' },
        ],
      },
      {
        source: '/login',
        headers: [
          { key: 'Link', value: agentLinkHeader },
          { key: 'Vary', value: 'Accept' },
        ],
      },
      {
        source: '/llms.txt',
        headers: [
          { key: 'Content-Type', value: 'text/plain; charset=utf-8' },
          { key: 'Cache-Control', value: 'public, max-age=3600' },
        ],
      },
      {
        source: '/robots.txt',
        headers: [
          { key: 'Content-Type', value: 'text/plain; charset=utf-8' },
          { key: 'Cache-Control', value: 'public, max-age=3600' },
        ],
      },
    ];
  },
  async rewrites() {
    return [
      {
        source: '/.well-known/mcp/server-card.json',
        destination: '/api/mcp/server-card',
      },
    ];
  },
  async redirects() {
    return [
      {
        source: '/:path*',
        has: [{ type: 'host', value: 'localhost:3002' }],
        destination: 'http://192.168.2.16:3002/:path*',
        permanent: false,
      },
      {
        source: '/:path*',
        has: [{ type: 'host', value: 'localhost:3001' }],
        destination: 'http://192.168.2.16:3001/:path*',
        permanent: false,
      },
    ];
  },
};

export default nextConfig;
