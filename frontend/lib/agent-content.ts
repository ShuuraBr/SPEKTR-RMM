export const SITE_URL = 'https://spektr.objetivaatacadista.com.br';
export const INSTITUTIONAL_URL = 'https://institucional.spektr.objetivaatacadista.com.br';
export const COMPANY_URL = 'https://objetivaatacadista.com.br';
export const API_URL = 'https://api-spektr.objetivaatacadista.com.br';
export const APP_VERSION = '2.50.65';

export const CONTACT_EMAIL = 'contato@objetivaatacadista.com.br';
export const DPO_EMAIL = 'privacidade@spektr.com.br';

export const SAME_AS_URLS = [
  `${INSTITUTIONAL_URL}/`,
  `${COMPANY_URL}/`,
];

export const AGENT_LINK_HEADER = [
  '</llms.txt>; rel="describedby"; type="text/markdown"',
  '</>; rel="alternate"; type="text/markdown"',
  '</.well-known/mcp/server-card.json>; rel="service-desc"; type="application/json"',
  '</sitemap.xml>; rel="sitemap"; type="application/xml"',
].join(', ');

export const PLATFORM_INFO = {
  name: 'Spektr RMM',
  tagline: 'Full Spectrum Control — Remote Monitoring & Management',
  version: APP_VERSION,
  organization: 'Objetiva Atacadista da Construção',
  url: SITE_URL,
  institutionalUrl: `${INSTITUTIONAL_URL}/`,
  apiUrl: `${API_URL}/`,
  language: 'pt-BR',
  compliance: ['LGPD (Lei 13.709/2018)', 'Zero Trust', 'TLS 1.3', 'HMAC-SHA256'],
  highlights: [
    'Agente nativo em Go (~12MB, <16MB RAM) com auto-update atômico e verificação SHA-256',
    'Inventário em tempo real, telemetria contínua e IA preditiva de falhas de hardware/SMART',
    'Patching corporativo Winget, deploy remoto e fila persistente de comandos offline (TTL 7 dias)',
    'Acesso remoto integrado com controle multi-monitor, transferência de arquivos e gravação LGPD',
    'Auto-remediação condicional (Self-Healing), webhooks em tempo real e Smart Billing Guard',
  ],
  plansBrl: [
    { name: 'Básico', pricePerMachineMonth: 4.9, currency: 'BRL' },
    { name: 'Intermediário', pricePerMachineMonth: 8.9, currency: 'BRL' },
    { name: 'Premium', pricePerMachineMonth: 14.9, currency: 'BRL' },
    { name: 'Enterprise', pricePerMachineMonth: 19.9, currency: 'BRL' },
  ],
  publicPages: {
    home: `${SITE_URL}/`,
    login: `${SITE_URL}/login`,
    register: `${SITE_URL}/register`,
    about: `${SITE_URL}/sobre`,
    contact: `${SITE_URL}/contato`,
    terms: `${SITE_URL}/termos`,
    privacy: `${SITE_URL}/privacidade`,
    llmsTxt: `${SITE_URL}/llms.txt`,
    mcpServerCard: `${SITE_URL}/.well-known/mcp/server-card.json`,
  },
} as const;

export const CONTACT_INFO = {
  organization: 'Objetiva Atacadista da Construção',
  product: 'Spektr RMM',
  commercialEmail: CONTACT_EMAIL,
  supportEmail: CONTACT_EMAIL,
  dpoEmail: DPO_EMAIL,
  contactPage: `${SITE_URL}/contato`,
  aboutPage: `${SITE_URL}/sobre`,
  privacyPage: `${SITE_URL}/privacidade`,
  termsPage: `${SITE_URL}/termos`,
  sameAs: SAME_AS_URLS,
} as const;

export function buildStructuredData() {
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Organization',
        '@id': `${SITE_URL}/#organization`,
        name: 'Objetiva Atacadista da Construção',
        alternateName: 'Spektr RMM',
        url: `${SITE_URL}/`,
        logo: {
          '@type': 'ImageObject',
          url: `${SITE_URL}/icon-512.png`,
          width: 512,
          height: 512,
        },
        email: CONTACT_EMAIL,
        sameAs: SAME_AS_URLS,
        contactPoint: [
          {
            '@type': 'ContactPoint',
            contactType: 'customer support',
            email: CONTACT_EMAIL,
            availableLanguage: ['Portuguese', 'English', 'Spanish'],
          },
          {
            '@type': 'ContactPoint',
            contactType: 'data protection officer',
            email: DPO_EMAIL,
            availableLanguage: ['Portuguese'],
          },
        ],
      },
      {
        '@type': 'WebSite',
        '@id': `${SITE_URL}/#website`,
        url: `${SITE_URL}/`,
        name: 'Spektr RMM',
        description:
          'Plataforma corporativa RMM (Remote Monitoring & Management) com telemetria em tempo real, patching, acesso remoto e IA preditiva.',
        inLanguage: 'pt-BR',
        publisher: {
          '@id': `${SITE_URL}/#organization`,
        },
      },
      {
        '@type': 'WebPage',
        '@id': `${SITE_URL}/#webpage`,
        url: `${SITE_URL}/`,
        name: 'Spektr RMM — Monitoramento e Gestão Remota de TI',
        description:
          'Acesse o painel Spektr RMM para monitoramento remoto, inventário, patches Winget, acesso remoto e segurança LGPD.',
        inLanguage: 'pt-BR',
        isPartOf: {
          '@id': `${SITE_URL}/#website`,
        },
        about: {
          '@id': `${SITE_URL}/#software`,
        },
      },
      {
        '@type': 'SoftwareApplication',
        '@id': `${SITE_URL}/#software`,
        name: 'Spektr RMM',
        applicationCategory: 'BusinessApplication',
        operatingSystem: 'Windows 10, Windows 11, Windows Server, Linux',
        softwareVersion: APP_VERSION,
        url: `${SITE_URL}/`,
        description:
          'Plataforma RMM brasileira com agente nativo em Go (<16MB RAM), telemetria em tempo real, acesso remoto integrado, auditoria criptográfica e IA preditiva.',
        author: {
          '@id': `${SITE_URL}/#organization`,
        },
        provider: {
          '@id': `${SITE_URL}/#organization`,
        },
        offers: {
          '@type': 'AggregateOffer',
          priceCurrency: 'BRL',
          lowPrice: '4.90',
          highPrice: '19.90',
          offerCount: '4',
        },
      },
      {
        '@type': 'FAQPage',
        '@id': `${SITE_URL}/#faq`,
        mainEntity: [
          {
            '@type': 'Question',
            name: 'O que é o Spektr RMM?',
            acceptedAnswer: {
              '@type': 'Answer',
              text: 'O Spektr RMM é uma plataforma corporativa brasileira de monitoramento e gerenciamento remoto de TI desenvolvida pela Objetiva Atacadista da Construção, com agente nativo em Go, telemetria em tempo real, acesso remoto e IA preditiva.',
            },
          },
          {
            '@type': 'Question',
            name: 'O Spektr RMM está em conformidade com a LGPD?',
            acceptedAnswer: {
              '@type': 'Answer',
              text: 'Sim. O Spektr RMM adota arquitetura Zero Trust, retenção controlada de telemetria, trilha de auditoria criptográfica e canal dedicado do Encarregado de Proteção de Dados (DPO) em privacidade@spektr.com.br.',
            },
          },
          {
            '@type': 'Question',
            name: 'Como entrar em contato com o suporte ou comercial do Spektr RMM?',
            acceptedAnswer: {
              '@type': 'Answer',
              text: 'O atendimento comercial e suporte técnico está disponível pelo e-mail contato@objetivaatacadista.com.br e na página oficial de contato em https://spektr.objetivaatacadista.com.br/contato.',
            },
          },
        ],
      },
    ],
  };
}

export function getMarkdownForPath(pathname: string): string | null {
  switch (pathname) {
    case '/':
    case '/login':
      return `# Spektr RMM

> Plataforma RMM (Remote Monitoring and Management) corporativa desenvolvida pela Objetiva Atacadista da Construção — monitoramento em tempo real, inventário, patching Winget, acesso remoto e IA preditiva em conformidade com a LGPD.

## Acesso à Plataforma
- [Entrar no Painel](${SITE_URL}/login): Autenticação segura com suporte a 2FA (TOTP/E-mail).
- [Criar Piloto Grátis](${SITE_URL}/register): Teste gratuito por 14 dias para até 10 máquinas.

## Recursos Principais (v${APP_VERSION})
${PLATFORM_INFO.highlights.map((h) => `- ${h}`).join('\n')}

## Planos (BRL / máquina / mês)
- **Básico**: R$ 4,90
- **Intermediário**: R$ 8,90
- **Premium**: R$ 14,90
- **Enterprise**: R$ 19,90

## Páginas Institucionais, Contato & Legal
- [Sobre o Spektr RMM](${SITE_URL}/sobre)
- [Contato e Suporte](${SITE_URL}/contato)
- [Termos de Serviço](${SITE_URL}/termos)
- [Política de Privacidade & LGPD](${SITE_URL}/privacidade)
- [Site Institucional](${INSTITUTIONAL_URL}/)

## Contato
- Comercial e Suporte: ${CONTACT_EMAIL}
- Encarregado de Dados (DPO): ${DPO_EMAIL}

## Descoberta para Agentes
- [llms.txt](${SITE_URL}/llms.txt)
- [MCP Server Card (SEP-1649)](${SITE_URL}/.well-known/mcp/server-card.json)
- [Sitemap XML](${SITE_URL}/sitemap.xml)
`;

    case '/sobre':
      return `# Sobre o Spektr RMM

> Plataforma brasileira de Monitoramento e Gerenciamento Remoto (RMM) desenvolvida pela Objetiva Atacadista da Construção.

## Missão e Arquitetura
O Spektr RMM (v${APP_VERSION}) foi projetado para departamentos internos de TI e Provedores de Serviços Gerenciados (MSPs) que precisam de alta performance, soberania nacional de dados e faturamento transparente em Reais (BRL).

## Diferenciais Técnicos
${PLATFORM_INFO.highlights.map((h) => `- ${h}`).join('\n')}

## Organização
- **Empresa**: Objetiva Atacadista da Construção
- **Site Institucional**: [${INSTITUTIONAL_URL}/](${INSTITUTIONAL_URL}/)
- **Contato**: ${CONTACT_EMAIL}
- **DPO / LGPD**: ${DPO_EMAIL}

## Links Relacionados
- [Acessar Painel](${SITE_URL}/login)
- [Contato](${SITE_URL}/contato)
- [Termos de Serviço](${SITE_URL}/termos)
- [Política de Privacidade](${SITE_URL}/privacidade)
`;

    case '/contato':
      return `# Contato — Spektr RMM

> Canais oficiais de atendimento comercial, suporte técnico e Encarregado de Proteção de Dados (DPO).

## Canais Oficiais
- **Comercial e Suporte Técnico**: [${CONTACT_EMAIL}](mailto:${CONTACT_EMAIL})
- **Privacidade e DPO (LGPD / ANPD)**: [${DPO_EMAIL}](mailto:${DPO_EMAIL})
- **Painel Operacional**: [${SITE_URL}/login](${SITE_URL}/login)
- **Site Institucional**: [${INSTITUTIONAL_URL}/](${INSTITUTIONAL_URL}/)

## Empresa Responsável
Objetiva Atacadista da Construção — Plataforma Spektr RMM (v${APP_VERSION}).

## Links Relacionados
- [Sobre](${SITE_URL}/sobre)
- [Criar Piloto Grátis](${SITE_URL}/register)
- [Termos de Serviço](${SITE_URL}/termos)
- [Política de Privacidade](${SITE_URL}/privacidade)
`;

    case '/termos':
      return `# Termos de Serviço — Spektr RMM

> Contrato de Licença de Uso de Software como Serviço (SaaS B2B) da plataforma Spektr RMM.

- **Versão completa em HTML**: [${SITE_URL}/termos](${SITE_URL}/termos)
- **Política de Privacidade**: [${SITE_URL}/privacidade](${SITE_URL}/privacidade)
- **Contato**: [${CONTACT_EMAIL}](mailto:${CONTACT_EMAIL})
`;

    case '/privacidade':
      return `# Política de Privacidade & Proteção de Dados — Spektr RMM

> Diretrizes oficiais de privacidade e tratamento de dados sob a LGPD (Lei nº 13.709/2018) e GDPR.

- **Versão completa em HTML**: [${SITE_URL}/privacidade](${SITE_URL}/privacidade)
- **Encarregado de Proteção de Dados (DPO)**: [${DPO_EMAIL}](mailto:${DPO_EMAIL})
- **Termos de Serviço**: [${SITE_URL}/termos](${SITE_URL}/termos)
`;

    case '/register':
      return `# Criar Piloto Grátis — Spektr RMM

> Teste o Spektr RMM gratuitamente por 14 dias com até 10 máquinas.

- **Cadastro**: [${SITE_URL}/register](${SITE_URL}/register)
- **Já possui conta?**: [${SITE_URL}/login](${SITE_URL}/login)
- **Contato**: [${CONTACT_EMAIL}](mailto:${CONTACT_EMAIL})
`;

    default:
      return null;
  }
}
