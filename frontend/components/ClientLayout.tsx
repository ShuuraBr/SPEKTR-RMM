'use client';
import { usePathname } from 'next/navigation';
import Sidebar from './Sidebar';

const APP_SHELL_PREFIXES = [
  '/ai',
  '/audit',
  '/auth',
  '/backstage',
  '/deploy',
  '/inventory',
  '/map',
  '/mobile',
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

function usesAppShell(path: string): boolean {
  if (path === '/') return true;
  if (path === '/mobile-agent') return false;
  return APP_SHELL_PREFIXES.some(
    (prefix) => path === prefix || path.startsWith(`${prefix}/`),
  );
}

export default function ClientLayout({ children }: { children: React.ReactNode }) {
  const path = usePathname();

  if (!usesAppShell(path)) return <>{children}</>;

  return (
    <div className="flex h-screen overflow-hidden">
      <Sidebar />
      {/* pt-16 clears the fixed mobile top bar (Sidebar renders it below
          md breakpoint); md:pt-6 keeps desktop's original spacing. */}
      <main className="flex-1 overflow-y-auto p-3 pt-16 sm:p-4 md:p-6 md:pt-6 [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-track]:bg-gray-950 [&::-webkit-scrollbar-thumb]:bg-gray-700 [&::-webkit-scrollbar-thumb]:rounded-full">
        {children}
      </main>
    </div>
  );
}
