import Link from 'next/link';
import { FileText, ArrowLeft, Shield, Scale } from 'lucide-react';

export const metadata = {
  title: 'Termos de Serviço e Contrato de Licença de Software',
  description: 'Termos de Serviço oficiais e condições gerais de contratação do Spektr RMM para Provedores de Serviços Gerenciados (MSPs) e departamentos de TI.',
  alternates: {
    canonical: '/termos',
  },
};

export default function TermosPage() {
  return (
    <div className="min-h-screen bg-gray-950 text-gray-300 py-12 px-4 selection:bg-amber-500 selection:text-gray-950">
      <div className="max-w-4xl mx-auto space-y-8">
        
        {/* Header com navegação */}
        <div className="border-b border-gray-800 pb-6">
          <Link
            href="/login"
            className="inline-flex items-center gap-1.5 text-xs text-gray-500 hover:text-amber-400 transition-colors mb-4"
          >
            <ArrowLeft size={14} /> Voltar para o Login
          </Link>
          <div className="flex items-center gap-2.5">
            <span className="p-2 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-400">
              <Scale size={24} />
            </span>
            <div>
              <h1 className="text-2xl font-bold text-white tracking-tight">Termos de Serviço & Contrato de Licença (SaaS B2B)</h1>
              <p className="text-xs text-gray-500 mt-0.5">
                Vigência oficial: 2026 · Aplicável a todas as contas corporativas, parceiros MSP e clientes da plataforma Spektr RMM.
              </p>
            </div>
          </div>
        </div>

        {/* 1. Definições */}
        <Section title="1. Definições Contratuais">
          <p>
            Para os fins deste Contrato de Licença de Uso de Software como Serviço (SaaS):
          </p>
          <ul className="list-disc pl-5 space-y-1 text-sm">
            <li><strong>Plataforma / Spektr RMM:</strong> Conjunto integrado de sistemas web, APIs, serviços de telemetria, gateway de comunicação em tempo real e inteligência preditiva.</li>
            <li><strong>Contratada / Licenciante:</strong> Spektr RMM Tecnologia da Informação, titular exclusiva dos direitos de propriedade intelectual da plataforma.</li>
            <li><strong>Contratante / Cliente:</strong> A pessoa jurídica (Provedor de Serviços Gerenciados - MSP ou departamento interno de TI) que adere a este contrato e contrata planos de monitoramento.</li>
            <li><strong>Agente de Software:</strong> Programa executável estático instalado nos computadores e servidores (endpoints) do Contratante ou de clientes deste para fins de inventário e telemetria.</li>
          </ul>
        </Section>

        {/* 2. Objeto e Licença de Uso */}
        <Section title="2. Objeto e Concessão de Licença de Uso">
          <p>
            O presente instrumento tem como objeto a concessão de <strong>licença de uso temporária, não exclusiva, revogável e intransferível</strong> da plataforma Spektr RMM, permitindo o gerenciamento, inventário, monitoramento remoto e aplicação de automações nos limites de dispositivos contratados no plano comercial escolhido.
          </p>
          <p>
            A contratação não transfere ao Contratante nenhum direito de propriedade intelectual, código-fonte, patente ou marca referente à plataforma Spektr RMM.
          </p>
        </Section>

        {/* 3. Obrigações e Responsabilidades do Contratante (MSP) */}
        <Section title="3. Obrigações do Contratante & Relações de Trabalho">
          <p>
            O Contratante declara e garante que:
          </p>
          <ul className="list-disc pl-5 space-y-1.5 text-sm">
            <li>
              <strong>Legitimidade de Instalação:</strong> Possui autorização formal e jurídica dos proprietários dos equipamentos para instalar e executar o Agente em cada endpoint monitorado.
            </li>
            <li>
              <strong>Ciência e Conformidade Trabalhista (CLT / TST):</strong> Assume a responsabilidade exclusiva de cientificar formal e previamente seus empregados e terceiros sobre o monitoramento operacional de equipamentos corporativos, nos termos das diretrizes do Tribunal Superior do Trabalho e do Art. 5º, X da Constituição Federal.
            </li>
            <li>
              <strong>Confidencialidade de Credenciais:</strong> É o único responsável pela guarda, confidencialidade e correta gestão das contas de usuário e papéis de acesso (RBAC), devendo ativar a Autenticação de Dois Fatores (2FA) para todos os operadores privilegiados.
            </li>
          </ul>
        </Section>

        {/* 4. Planos, Cobrança e Arrependimento */}
        <Section title="4. Planos Comerciais, Faturamento e Direito de Arrependimento">
          <p>
            A cobrança dos serviços é realizada de forma mensal e recorrente com base na quantidade de dispositivos ativos monitorados:
          </p>
          <ul className="list-disc pl-5 space-y-1 text-sm">
            <li>
              <strong>Direito de Arrependimento (Art. 49 do CDC):</strong> Para contratações realizadas via internet, o Contratante poderá solicitar o cancelamento e a devolução integral dos valores eventualmente pagos no prazo legal de até <strong>7 (sete) dias corridos</strong> contados da data de ativação inicial da conta.
            </li>
            <li>
              <strong>Inadimplência:</strong> O atraso no pagamento superior a 10 (dez) dias corridos autoriza a Contratada a suspender temporariamente o acesso à plataforma, após notificação prévia por e-mail, sem prejuízo da cobrança dos encargos legais.
            </li>
          </ul>
        </Section>

        {/* 5. Proteção de Dados e DPA */}
        <Section title="5. Proteção de Dados Pessoais (LGPD) e Papéis Regulatórios">
          <p>
            As partes comprometem-se a cumprir integralmente a Lei nº 13.709/2018 (LGPD):
          </p>
          <ul className="list-disc pl-5 space-y-1.5 text-sm">
            <li>
              O Contratante atua como <strong>Controlador</strong> dos dados de seus clientes finais e empregados, cabendo-lhe definir a base legal adequada e atender aos pedidos de titulares.
            </li>
            <li>
              A Spektr RMM atua como <strong>Operadora</strong>, processando telemetria e registros exclusivamente para a execução do contrato de suporte técnico contratado.
            </li>
            <li>
              O tratamento de dados detalhado, prazos de retenção de 90 dias para telemetria e o canal do Encarregado (DPO) são regidos pela nossa <Link href="/privacidade" className="text-amber-400 hover:text-amber-300 underline font-medium">Política de Privacidade</Link>, que integra este contrato para todos os efeitos de direito.
            </li>
          </ul>
        </Section>

        {/* 6. Nível de Serviço (SLA) & Manutenções */}
        <Section title="6. Disponibilidade e Nível de Serviço (SLA)">
          <p>
            A Contratada emprega esforços comercialmente razoáveis para manter a infraestrutura da plataforma disponível com meta de <strong>99,5% (noventa e nove inteiros e cinco décimos por cento)</strong> de uptime mensal, excluídas:
          </p>
          <ul className="list-disc pl-5 space-y-1 text-sm">
            <li>Janelas de manutenção programada, informadas previamente com antecedência mínima de 24 horas;</li>
            <li>Falhas de conectividade originadas em provedores de telecomunicações do Contratante;</li>
            <li>Eventos de caso fortuito ou força maior (Art. 393 do Código Civil Brasileiro).</li>
          </ul>
        </Section>

        {/* 7. Limitação de Responsabilidade Balanceada */}
        <Section title="7. Responsabilidade Civil e Limitações Legais">
          <p>
            Em observância aos artigos 186, 402 e 927 do Código Civil Brasileiro:
          </p>
          <ul className="list-disc pl-5 space-y-1.5 text-sm">
            <li>
              A Contratada responde exclusivamente por danos materiais diretos e comprovados decorrentes de dolo ou culpa exclusiva na operação de seus servidores e sistemas centrais.
            </li>
            <li>
              A Contratada <strong>não responderá</strong> por perdas de dados decorrentes de scripts arbitrários criados ou executados pelo próprio Contratante, invasões resultantes de compartilhamento indevido de senhas ou perda de hardware provocada por mau uso dos equipamentos monitorados.
            </li>
            <li>
              Em contratos de natureza empresarial (B2B), a responsabilidade total e acumulada da Contratada por perdas e danos diretos limita-se ao montante total efetivamente faturado e pago pelo Contratante nos 12 (doze) meses anteriores ao evento danoso.
            </li>
          </ul>
        </Section>

        {/* 8. Salvaguardas Específicas: Inteligência Artificial e HIPAA */}
        <Section title="8. Regras Setoriais e Inteligência Artificial">
          <p>
            <strong>Inteligência Artificial (EU AI Act):</strong> As predições de falhas de hardware emitidas pela plataforma têm caráter puramente consultivo e probabilístico, cabendo ao técnico humano avaliar as condições físicas do equipamento antes de proceder com substituições ou manutenções físicas.
          </p>
          <p>
            <strong>Setor de Saúde / HIPAA (EUA):</strong> A plataforma destina-se ao gerenciamento de TI corporativa em geral. O Contratante que prestar serviços para entidades de saúde sujeitas ao regulamento HIPAA nos Estados Unidos deve comunicar a Spektr para assinatura de aditivo específico contendo o Acordo de Associação Comercial (<em>BAA</em>).
          </p>
        </Section>

        {/* 9. Vigência, Rescisão e Foro */}
        <Section title="9. Vigência, Cancelamento e Foro Competente">
          <p>
            O contrato vigora por prazo indeterminado a partir da criação da conta. Qualquer das partes poderá rescindi-lo mediante aviso prévio de 30 (trinta) dias por meio do painel administrativo.
          </p>
          <p>
            Após o encerramento do contrato, os dados cadastrais e de inventário do Contratante permanecerão disponíveis para exportação pelo prazo de 30 dias, sendo em seguida definitivamente eliminados ou anonimizados.
          </p>
          <p>
            Para dirimir quaisquer controvérsias oriundas deste Contrato, as partes elegem o Foro da Comarca de domicílio do Contratante (quando caracterizada relação sob o CDC) ou o Foro da Comarca de Brasília/DF para relações estritamente corporativas (B2B), com renúncia expressa a qualquer outro.
          </p>
        </Section>

        {/* Rodapé */}
        <div className="pt-6 border-t border-gray-800 flex flex-wrap items-center justify-between gap-4 text-xs text-gray-500">
          <p>© {new Date().getFullYear()} Spektr RMM. Todos os direitos reservados.</p>
          <div className="flex gap-4">
            <Link href="/privacidade" className="text-amber-400 hover:text-amber-300 transition-colors">Política de Privacidade</Link>
            <Link href="/login" className="hover:text-amber-400 transition-colors">Acessar Plataforma</Link>
          </div>
        </div>

      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2.5">
      <h2 className="text-white font-semibold text-base flex items-center gap-2">
        <Shield size={15} className="text-amber-400" />
        {title}
      </h2>
      <div className="text-sm leading-relaxed space-y-2 text-gray-300">{children}</div>
    </section>
  );
}