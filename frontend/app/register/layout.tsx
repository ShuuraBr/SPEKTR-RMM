import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Criar Piloto Grátis (14 dias)',
  description:
    'Crie sua conta de teste gratuito por 14 dias no Spektr RMM com até 10 máquinas monitoradas e conformidade LGPD.',
  alternates: {
    canonical: '/register',
  },
};

export default function RegisterLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
