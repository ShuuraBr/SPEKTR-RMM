import type { Metadata } from 'next';
import { Inter, Geist } from 'next/font/google';
import './globals.css';
import ClientLayout from '@/components/ClientLayout';
import AuthProvider from '@/components/AuthProvider';
import { cn } from "@/lib/utils";

const geist = Geist({ subsets: ['latin'], variable: '--font-sans' });
const inter = Inter({ subsets: ['latin'] });

export const metadata: Metadata = {
  title: 'Spektr RMM',
  description: 'Remote Monitoring & Management',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR" className={cn("font-sans", geist.variable)}>
      <body className={`${inter.className} bg-gray-950 text-gray-100`}>
        <AuthProvider>
          <ClientLayout>{children}</ClientLayout>
        </AuthProvider>
      </body>
    </html>
  );
}
