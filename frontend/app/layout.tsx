import type { Metadata, Viewport } from 'next';
import { Inter, Geist } from 'next/font/google';
import './globals.css';
import ClientLayout from '@/components/ClientLayout';
import AuthProvider from '@/components/AuthProvider';
import ServiceWorkerRegister from '@/components/ServiceWorkerRegister';
import { I18nProvider } from '@/lib/i18n';
import { cn } from "@/lib/utils";

const geist = Geist({ subsets: ['latin'], variable: '--font-sans' });
const inter = Inter({ subsets: ['latin'] });

export const metadata: Metadata = {
  title: 'Spektr RMM',
  description: 'Remote Monitoring & Management',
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
    apple: [{ url: '/favicon.svg' }],
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  viewportFit: 'cover',
  themeColor: '#030712',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR" className={cn("font-sans", geist.variable)}>
      <body className={`${inter.className} bg-gray-950 text-gray-100`}>
        <I18nProvider>
          <AuthProvider>
            <ClientLayout>{children}</ClientLayout>
          </AuthProvider>
          <ServiceWorkerRegister />
        </I18nProvider>
      </body>
    </html>
  );
}
