import Link from 'next/link';
import { ShieldCheck, Mail, Lock, Server, FileText, ArrowLeft } from 'lucide-react';

export const metadata = {
  title: 'Política de Privacidade e Proteção de Dados',
  description: 'Diretrizes oficiais de privacidade, tratamento de dados e conformidade sob a Lei Geral de Proteção de Dados (LGPD) e regulamentos internacionais.',
  alternates: {
    canonical: '/privacidade',
  },
};

export default function PrivacidadePage() {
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
              <ShieldCheck size={24} />
            </span>
            <div>
              <h1 className="text-2xl font-bold text-white tracking-tight">Política de Privacidade & Proteção de Dados</h1>
              <p className="text-xs text-gray-500 mt-0.5">
                Vigência oficial: 2026 · Em estrita conformidade com a Lei nº 13.709/2018 (LGPD), Marco Civil da Internet e padrões internacionais (GDPR).
              </p>
            </div>
          </div>
        </div>

        {/* Quadro informativo do DPO / Encarregado */}
        <div className="bg-blue-950/20 border border-blue-500/30 rounded-2xl p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <span className="text-xs font-semibold text-blue-400 uppercase tracking-wider flex items-center gap-1.5">
              <Mail size={13} /> Encarregado de Proteção de Dados (DPO)
            </span>
            <p className="text-sm text-gray-200 font-medium">Canal Oficial de Atendimento a Titulares e à ANPD</p>
            <p className="text-xs text-gray-400">
              Resolução CD/ANPD nº 18/2024 e Art. 41 da Lei nº 13.709/2018
            </p>
          </div>
          <a
            href="mailto:privacidade@spektr.com.br"
            className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold rounded-xl shadow-lg transition-colors whitespace-nowrap"
          >
            privacidade@spektr.com.br
          </a>
        </div>

        {/* 1. Visão Geral e Papéis LGPD */}
        <Section title="1. Visão Geral e Papéis no Tratamento de Dados (Controlador vs. Operador)">
          <p>
            A plataforma <strong>Spektr RMM</strong> é um sistema corporativo de monitoramento remoto, gestão de infraestrutura de TI, inventário e automação de endpoints, voltado para Provedores de Serviços Gerenciados (MSPs) e departamentos internos de TI.
          </p>
          <p>
            Na relação de tratamento de dados sob a LGPD (Lei nº 13.709/2018):
          </p>
          <ul className="list-disc pl-5 space-y-1">
            <li>
              <strong>Spektr RMM como Operadora:</strong> Quando processa telemetria técnica, logs e inventários dos equipamentos pertencentes aos clientes finais do MSP contratante, a Spektr atua estritamente como <em>Operadora</em> (Art. 5º, VII), executando o tratamento segundo as instruções lícitas e o contrato firmado com o MSP.
            </li>
            <li>
              <strong>O Cliente (MSP/Empresa) como Controlador:</strong> O MSP contratante é o <em>Controlador</em> dos dados (Art. 5º, VI), sendo o responsável direto por definir as finalidades e garantir a ciência prévia aos seus colaboradores e usuários finais.
            </li>
            <li>
              <strong>Spektr RMM como Controladora:</strong> A Spektr atua como Controladora unicamente em relação aos dados cadastrais e de faturamento dos operadores cadastrados diretamente em seu painel.
            </li>
          </ul>
        </Section>

        {/* 2. Dados Coletados & Princípio da Minimização */}
        <Section title="2. Dados Pessoais Coletados e Princípio da Minimização (Art. 6º, III)">
          <p>
            Aplicando o princípio da <strong>minimização</strong> e da <strong>necessidade</strong>, a Spektr RMM coleta apenas as informações estritamente necessárias para a estabilidade, segurança e inventário dos parques de TI:
          </p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2">
            <div className="p-3.5 bg-gray-900 border border-gray-800 rounded-xl space-y-1.5">
              <span className="text-xs font-semibold text-amber-400 flex items-center gap-1.5">
                <FileText size={13} /> Dados dos Operadores da Plataforma
              </span>
              <ul className="text-xs text-gray-400 list-disc pl-4 space-y-1">
                <li>Nome completo e e-mail corporativo;</li>
                <li>Credenciais de acesso criptografadas via salt e hash bcrypt;</li>
                <li>Registros de autenticação, endereço IP de origem e carimbo de data/hora (logs);</li>
                <li>Papel atribuído na organização (RBAC).</li>
              </ul>
            </div>
            <div className="p-3.5 bg-gray-900 border border-gray-800 rounded-xl space-y-1.5">
              <span className="text-xs font-semibold text-emerald-400 flex items-center gap-1.5">
                <Server size={13} /> Dados Técnicos dos Dispositivos (Endpoints)
              </span>
              <ul className="text-xs text-gray-400 list-disc pl-4 space-y-1">
                <li>Identificadores de hardware (Hostname, BIOS, Processador, Memória RAM);</li>
                <li>Telemetria de performance (uso de CPU, temperatura, espaço em disco e rede);</li>
                <li>Lista de programas instalados e patches do sistema operacional;</li>
                <li>Nome do usuário local ativo no Windows (para correlação de suporte);</li>
                <li>Endereço IP público e geolocalização aproximada por IP.</li>
              </ul>
            </div>
          </div>
          <div className="p-3 bg-red-950/20 border border-red-500/20 rounded-xl text-xs text-red-300 mt-2">
            <strong>O que NÃO é coletado:</strong> O agente do Spektr RMM <strong>NÃO</strong> inspeciona arquivos pessoais, <strong>NÃO</strong> monitora histórico de navegação na web, <strong>NÃO</strong> captura conversas ou e-mails, <strong>NÃO</strong> realiza keylogging clandestino e <strong>NÃO</strong> processa nenhum dado sensível (como biometria, saúde, religião ou dados de menores).
          </div>
        </Section>

        {/* 3. Bases Legais */}
        <Section title="3. Finalidades e Bases Legais de Tratamento (Art. 7º da LGPD)">
          <p>
            Todo tratamento de dados pessoais realizado pela plataforma fundamenta-se nas seguintes bases legais:
          </p>
          <ul className="list-disc pl-5 space-y-1.5">
            <li>
              <strong>Execução de Contrato (Art. 7º, V):</strong> Necessário para a prestação dos serviços contratados de suporte técnico, manutenção preventiva, aplicação de patches e controle do parque de máquinas.
            </li>
            <li>
              <strong>Legítimo Interesse (Art. 7º, IX):</strong> Para detecção de anomalias, segurança cibernética, prevenção contra intrusões, controle de integridade de hardware via SHA-256 e otimização da estabilidade da infraestrutura.
            </li>
            <li>
              <strong>Cumprimento de Obrigação Legal (Art. 7º, II):</strong> Guarda obrigatória de registros de conexão e acesso a aplicações pelo prazo legal de 6 (seis) meses, conforme o Artigo 15 da Lei nº 12.965/2014 (Marco Civil da Internet).
            </li>
          </ul>
        </Section>

        {/* 4. Retenção & Expurgo Automatizado */}
        <Section title="4. Ciclo de Vida e Retenção de Dados (Expurgo de 90 Dias)">
          <p>
            Em atendimento aos artigos 15 e 16 da LGPD, os dados pessoais e técnicos são eliminados assim que atingem o término de sua finalidade:
          </p>
          <ul className="list-disc pl-5 space-y-1">
            <li>
              <strong>Telemetria de Performance:</strong> Dados de consumo de CPU, RAM e temperaturas são retidos por <strong>até 90 (noventa) dias</strong>, sendo expurgados permanentemente por rotinas automatizadas diárias de limpeza (CronJob).
            </li>
            <li>
              <strong>Registros de Acesso a Aplicações:</strong> Guardados por 6 (seis) meses em cumprimento estrito ao Marco Civil da Internet.
            </li>
            <li>
              <strong>Trilha de Auditoria Criptográfica:</strong> Mantida durante a vigência do contrato comercial para assegurar a rastreabilidade e a defesa em processos periciais e judiciais (Art. 16, I e II da LGPD).
            </li>
            <li>
              <strong>Endpoints Descomissionados / Órfãos:</strong> Dispositivos sem comunicação com o gateway há mais de 30 (trinta) dias são automaticamente arquivados, cessando a cobrança e o processamento de telemetria.
            </li>
          </ul>
        </Section>

        {/* 5. Acesso Remoto Transparente & Direitos Trabalhistas */}
        <Section title="5. Acesso Remoto Visual (RDP) & Transparência Laboral">
          <p>
            O módulo de acesso remoto do Spektr RMM adota o princípio da <strong>transparência ostensiva</strong>:
          </p>
          <ul className="list-disc pl-5 space-y-1">
            <li>
              Toda sessão remota realizada em computadores com sessão de usuário interativa exibe um <strong>banner visual flutuante</strong> no topo da tela indicando expressamente: <em>&ldquo;Sessão Remota Ativa — Operador: [Nome do Técnico]&rdquo;</em>.
            </li>
            <li>
              O usuário local possui à disposição o botão <strong>&ldquo;Encerrar&rdquo;</strong>, permitindo desativar a conexão remota a qualquer instante.
            </li>
            <li>
              Todas as ações de conexão geram registros imutáveis de início, término, duração e operador responsável no módulo de auditoria da plataforma.
            </li>
          </ul>
        </Section>

        {/* 6. Direitos dos Titulares de Dados */}
        <Section title="6. Direitos dos Titulares de Dados (Art. 18 da LGPD & GDPR)">
          <p>
            Os titulares de dados pessoais podem exercer a qualquer momento os direitos previstos em lei:
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs pt-1">
            <div className="p-2.5 bg-gray-900 border border-gray-800 rounded-lg">
              <strong className="text-gray-200">Acesso & Confirmação:</strong> Saber quais dados a plataforma armazena e exportar uma cópia em formato JSON diretamente no painel de configurações.
            </div>
            <div className="p-2.5 bg-gray-900 border border-gray-800 rounded-lg">
              <strong className="text-gray-200">Correção:</strong> Solicitar a retificação imediata de dados cadastrais incompletos, inexatos ou desatualizados.
            </div>
            <div className="p-2.5 bg-gray-900 border border-gray-800 rounded-lg">
              <strong className="text-gray-200">Anonimização & Eliminação:</strong> Requerer a exclusão de dados pessoais excessivos ou o direito ao esquecimento após o encerramento do contrato.
            </div>
            <div className="p-2.5 bg-gray-900 border border-gray-800 rounded-lg">
              <strong className="text-gray-200">Revogação de Consentimento:</strong> Revogar autorizações concedidas nos termos da lei.
            </div>
          </div>
          <p className="text-xs text-gray-400 mt-2">
            Para exercer seus direitos, basta entrar em contato com o Encarregado pelo e-mail <strong>privacidade@spektr.com.br</strong>. As solicitações serão atendidas no prazo legal de até 15 (quinze) dias.
          </p>
        </Section>

        {/* 7. Segurança da Informação */}
        <Section title="7. Medidas Técnicas e Administrativas de Segurança (Art. 46 da LGPD)">
          <p>
            A Spektr RMM adota rigorosos controles de cibersegurança e governança alinhados aos padrões ISO/IEC 27001 e CIS Benchmarks:
          </p>
          <ul className="list-disc pl-5 space-y-1 text-xs">
            <li>Criptografia de ponta em trânsito com protocolos TLS 1.3 / HTTPS e WebSocket Seguro (WSS);</li>
            <li>Assinatura criptográfica HMAC-SHA256 em todos os comandos remotos enviados aos agentes;</li>
            <li>Trilha de auditoria em hash encadeado para prevenção de adulteração de registros;</li>
            <li>Autenticação de Dois Fatores (2FA via TOTP / Google Authenticator / E-mail);</li>
            <li>Controle de Acesso Baseado em Funções (RBAC), bloqueando a execução de scripts arbitrários para usuários sem privilégios administrativos.</li>
          </ul>
        </Section>

        {/* 8. Salvaguardas Internacionais: GDPR, EU AI Act e HIPAA */}
        <Section title="8. Governança Internacional (GDPR, EU AI Act & HIPAA)">
          <p>
            Para operações envolvendo titulares ou organizações fora do território brasileiro:
          </p>
          <ul className="list-disc pl-5 space-y-1 text-xs">
            <li>
              <strong>União Europeia (GDPR):</strong> Quando aplicável, as transferências internacionais de dados observam as Cláusulas Contratuais Padrão (SCCs) aprovadas pela Comissão Europeia, garantindo nível equivalente de proteção.
            </li>
            <li>
              <strong>EU AI Act (Art. 50):</strong> Os modelos de Inteligência Artificial preditiva (Google Gemini) atuam estritamente como ferramentas de apoio à confiabilidade física de hardware, sem tomada de decisão autônoma com impacto jurídico sobre pessoas e sob supervisão humana contínua (<em>human-in-the-loop</em>).
            </li>
            <li>
              <strong>Setor de Saúde dos EUA (HIPAA):</strong> A plataforma destina-se a ambientes corporativos e de TI comuns. Organizações que tratem dados protegidos de saúde (<em>ePHI</em>) sob o regulamento HIPAA devem formalizar previamente um Acordo de Associação Comercial (<em>BAA - Business Associate Agreement</em>).
            </li>
          </ul>
        </Section>

        {/* Rodapé com links */}
        <div className="pt-6 border-t border-gray-800 flex flex-wrap items-center justify-between gap-4 text-xs text-gray-500">
          <p>© {new Date().getFullYear()} Spektr RMM. Todos os direitos reservados.</p>
          <div className="flex gap-4">
            <Link href="/termos" className="hover:text-amber-400 transition-colors">Termos de Serviço</Link>
            <Link href="/login" className="hover:text-amber-400 transition-colors">Acessar Painel</Link>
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
        <Lock size={15} className="text-amber-400" />
        {title}
      </h2>
      <div className="text-sm leading-relaxed space-y-2 text-gray-300">{children}</div>
    </section>
  );
}