export const metadata = { title: 'Termos de Serviço — Spektr RMM' };

export default function TermosPage() {
  return (
    <div className="min-h-screen bg-gray-950 text-gray-300 py-12 px-4">
      <div className="max-w-3xl mx-auto space-y-8">
        <div>
          <h1 className="text-2xl font-bold text-white mb-1">Termos de Serviço</h1>
          <p className="text-xs text-gray-500">Última atualização: a definir na publicação</p>
        </div>

        <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-4 text-sm text-amber-300">
          <strong>Rascunho — não é um documento jurídico final.</strong> Este texto é um ponto de
          partida com a estrutura padrão de contratos de SaaS B2B. Precisa ser revisado por um
          advogado antes de valer como termo contratual real, principalmente as cláusulas de
          responsabilidade, SLA, cancelamento e foro.
        </div>

        <Section title="1. Definições">
          <p><strong>Plataforma</strong>: o serviço Spektr RMM, de monitoramento e gestão remota de dispositivos de TI.</p>
          <p><strong>Contratante / Cliente</strong>: a empresa (MSP ou usuário final) que contrata o serviço.</p>
          <p><strong>Contratada</strong>: a empresa responsável pela operação da Plataforma.</p>
          <p><strong>Agente</strong>: o software instalado nos dispositivos monitorados do Cliente.</p>
        </Section>

        <Section title="2. Objeto">
          <p>
            A Plataforma oferece monitoramento remoto, inventário de hardware e software,
            telemetria, acesso remoto autorizado, automação e demais funcionalidades descritas no
            plano contratado pelo Cliente, conforme especificado no momento da contratação.
          </p>
        </Section>

        <Section title="3. Cadastro e conta">
          <p>
            O Cliente é responsável por manter a confidencialidade das credenciais de acesso à
            Plataforma e por todas as atividades realizadas em sua conta. Contas de usuário devem
            ser individuais — o compartilhamento de credenciais entre pessoas distintas não é
            permitido.
          </p>
        </Section>

        <Section title="4. Planos, preços e pagamento">
          <p>
            O Cliente contrata um dos planos disponíveis, com valor mensal e taxa de setup conforme
            tabela vigente no momento da contratação. Alterações de plano (upgrade ou downgrade)
            seguem as condições comerciais informadas pela Contratada. Em caso de inadimplência, a
            Contratada pode suspender o acesso à Plataforma após aviso prévio.
          </p>
        </Section>

        <Section title="5. Obrigações do Cliente">
          <ul className="list-disc pl-5 space-y-1">
            <li>Possuir autorização legal para instalar o Agente nos dispositivos monitorados.</li>
            <li>Não utilizar a Plataforma para fins ilícitos ou que violem direitos de terceiros.</li>
            <li>Informar previamente os usuários finais dos dispositivos monitorados sobre a coleta de dados, quando aplicável, conforme a LGPD.</li>
            <li>Manter os dados cadastrais atualizados.</li>
          </ul>
        </Section>

        <Section title="6. Obrigações da Contratada">
          <ul className="list-disc pl-5 space-y-1">
            <li>Manter a Plataforma operacional, ressalvadas janelas de manutenção programada e eventos fora de seu controle razoável.</li>
            <li>Adotar medidas técnicas e administrativas de segurança para proteção dos dados processados.</li>
            <li>Comunicar o Cliente em caso de incidente de segurança que envolva seus dados, conforme exigido pela LGPD.</li>
          </ul>
        </Section>

        <Section title="7. Propriedade intelectual">
          <p>
            A Plataforma, incluindo software, marca, layout e documentação, é de propriedade
            exclusiva da Contratada. Este contrato não transfere ao Cliente nenhum direito de
            propriedade intelectual, apenas uma licença de uso não exclusiva, limitada à vigência
            do contrato.
          </p>
        </Section>

        <Section title="8. Proteção de dados (LGPD)">
          <p>
            O tratamento de dados pessoais realizado pela Plataforma segue o disposto na Lei Geral
            de Proteção de Dados (Lei 13.709/2018), detalhado no aviso de privacidade apresentado
            no primeiro acesso. Dados de telemetria são retidos por até 90 dias, salvo configuração
            distinta acordada com o Cliente.
          </p>
        </Section>

        <Section title="9. Limitação de responsabilidade">
          <p>
            A Contratada não se responsabiliza por danos indiretos, lucros cessantes ou perda de
            dados decorrentes de uso indevido da Plataforma, falhas de conectividade do Cliente, ou
            eventos de força maior. A responsabilidade total da Contratada, em qualquer hipótese,
            está limitada ao valor pago pelo Cliente nos 3 (três) meses anteriores ao evento.
          </p>
        </Section>

        <Section title="10. Vigência e cancelamento">
          <p>
            O contrato vigora por prazo indeterminado, com cobrança mensal, podendo ser cancelado
            por qualquer das partes mediante aviso prévio conforme condições comerciais informadas
            no momento da contratação. Dados do Cliente são mantidos por período razoável após o
            cancelamento para fins de exportação, sendo excluídos definitivamente após esse prazo.
          </p>
        </Section>

        <Section title="11. Alterações nestes termos">
          <p>
            Estes Termos podem ser atualizados periodicamente. Alterações relevantes serão
            comunicadas ao Cliente, e o uso continuado da Plataforma após a comunicação constitui
            aceite dos novos termos.
          </p>
        </Section>

        <Section title="12. Foro">
          <p>
            Fica eleito o foro da comarca de Brasília/DF para dirimir quaisquer controvérsias
            decorrentes deste contrato, com renúncia a qualquer outro, por mais privilegiado que
            seja.
          </p>
        </Section>

        <p className="text-xs text-gray-600 pt-4 border-t border-gray-800">
          Dúvidas sobre estes termos: entre em contato pelos canais informados no painel.
        </p>
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2">
      <h2 className="text-white font-semibold text-base">{title}</h2>
      <div className="text-sm leading-relaxed space-y-2">{children}</div>
    </section>
  );
}
