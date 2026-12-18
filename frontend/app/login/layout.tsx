import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Entrar na Plataforma',
  description:
    'Acesse o painel corporativo Spektr RMM da Objetiva Atacadista da Construção para monitoramento remoto, inventário, patches e segurança de TI.',
  alternates: {
    canonical: '/login',
  },
};

export default function LoginLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
