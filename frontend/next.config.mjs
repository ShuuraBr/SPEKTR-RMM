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

const nextConfig = {
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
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
