import type { Metadata, Viewport } from 'next';
import { Inter, Geist, Space_Grotesk, JetBrains_Mono } from 'next/font/google';
import './globals.css';
import ClientLayout from '@/components/ClientLayout';
import AuthProvider from '@/components/AuthProvider';
import ServiceWorkerRegister from '@/components/ServiceWorkerRegister';
import WebMcpRegistrar from '@/components/WebMcpRegistrar';
import { I18nProvider } from '@/lib/i18n';
import { SITE_URL, buildStructuredData } from '@/lib/agent-content';
import { cn } from "@/lib/utils";

const geist = Geist({ subsets: ['latin'], variable: '--font-sans' });
const inter = Inter({ subsets: ['latin'], variable: '--font-inter' });
const spaceGrotesk = Space_Grotesk({
  subsets: ['latin'],
  weight: ['500', '600', '700'],
  variable: '--font-display',
});
const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-mono',
});

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: 'Spektr RMM — Monitoramento e Gestão Remota de TI',
    template: '%s — Spektr RMM',
  },
  description:
    'Plataforma RMM corporativa da Objetiva Atacadista da Construção — monitoramento remoto, inventário em tempo real, patching Winget, acesso remoto e IA preditiva em conformidade com a LGPD.',
  alternates: {
    canonical: '/',
  },
  manifest: '/manifest.webmanifest',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'Spektr RMM',
  },
  // A plain static file in public/, not the app/icon.png convention —
  // that route generates favicon.ico by converting the PNG at request
  // time (needs sharp's native binary), which produced a generic
  // black-circle-white-triangle placeholder in production on Hostinger
  // instead of the actual icon. Same class of native-binding issue that
  // forced Turbopack off for the production build. A pre-made static
  // PNG needs no server-side conversion at all.
  icons: {
    icon: [
      { url: '/favicon.svg', type: 'image/svg+xml' },
      { url: '/favicon.png', type: 'image/png' },
    ],
    apple: [{ url: '/icon-180.png', sizes: '180x180', type: 'image/png' }],
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  viewportFit: 'cover',
  themeColor: '#0A0F1E',
};

const STRUCTURED_DATA_JSON = JSON.stringify(buildStructuredData());

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR" className={cn("font-sans", geist.variable, inter.variable, spaceGrotesk.variable, jetbrainsMono.variable)}>
      <head>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: STRUCTURED_DATA_JSON }}
        />
      </head>
      <body className={`${inter.className} bg-[#050810] text-[#F0F6FF]`}>
        <I18nProvider>
          <AuthProvider>
            <ClientLayout>{children}</ClientLayout>
          </AuthProvider>
          <ServiceWorkerRegister />
          <WebMcpRegistrar />
        </I18nProvider>
      </body>
    </html>
  );
}
