// backend/src/lib/app-catalog.ts
// Spektr RMM — Catálogo Corporativo Curado (App Store 1-Clique via Winget)

export interface AppCatalogItem {
  id: string;
  name: string;
  publisher: string;
  category: 'Navegadores' | 'Produtividade' | 'Utilitários' | 'Comunicação' | 'Segurança & TI' | 'Desenvolvimento';
  description: string;
  popular?: boolean;
}

export const WINGET_APP_CATALOG: AppCatalogItem[] = [
  {
    id: 'Google.Chrome',
    name: 'Google Chrome',
    publisher: 'Google',
    category: 'Navegadores',
    description: 'Navegador corporativo padrão com atualizações de segurança contínuas.',
    popular: true,
  },
  {
    id: 'Mozilla.Firefox',
    name: 'Mozilla Firefox',
    publisher: 'Mozilla',
    category: 'Navegadores',
    description: 'Navegador focado em privacidade e compatibilidade corporativa.',
  },
  {
    id: 'Brave.Brave',
    name: 'Brave Browser',
    publisher: 'Brave Software',
    category: 'Navegadores',
    description: 'Navegador baseado em Chromium com bloqueio nativo de rastreadores.',
  },
  {
    id: 'Adobe.Acrobat.Reader.64-bit',
    name: 'Adobe Acrobat Reader (64-bit)',
    publisher: 'Adobe',
    category: 'Produtividade',
    description: 'Leitor oficial de PDFs e assinatura digital corporativa.',
    popular: true,
  },
  {
    id: 'TheDocumentFoundation.LibreOffice',
    name: 'LibreOffice',
    publisher: 'The Document Foundation',
    category: 'Produtividade',
    description: 'Suíte completa de escritório gratuita (documentos, planilhas e slides).',
    popular: true,
  },
  {
    id: 'Notion.Notion',
    name: 'Notion',
    publisher: 'Notion Labs',
    category: 'Produtividade',
    description: 'Workspace colaborativo de documentação, wikis e gestão de projetos.',
  },
  {
    id: '7zip.7zip',
    name: '7-Zip',
    publisher: 'Igor Pavlov',
    category: 'Utilitários',
    description: 'Compactador de arquivos ultraleve com suporte ZIP, RAR e 7z.',
    popular: true,
  },
  {
    id: 'Notepad++.Notepad++',
    name: 'Notepad++',
    publisher: 'Don Ho',
    category: 'Utilitários',
    description: 'Editor avançado de texto, logs e código-fonte para Windows.',
    popular: true,
  },
  {
    id: 'VideoLAN.VLC',
    name: 'VLC Media Player',
    publisher: 'VideoLAN',
    category: 'Utilitários',
    description: 'Reprodutor multimídia universal para treinamentos e arquivos de vídeo.',
  },
  {
    id: 'Greenshot.Greenshot',
    name: 'Greenshot',
    publisher: 'Greenshot',
    category: 'Utilitários',
    description: 'Captura de tela rápida com anotações para suporte e documentação.',
  },
  {
    id: 'ShareX.ShareX',
    name: 'ShareX',
    publisher: 'ShareX Team',
    category: 'Utilitários',
    description: 'Captura avançada de tela, gravação de GIF/MP4 e automação.',
  },
  {
    id: 'Microsoft.Teams',
    name: 'Microsoft Teams',
    publisher: 'Microsoft',
    category: 'Comunicação',
    description: 'Comunicação corporativa, reuniões e colaboração Microsoft 365.',
    popular: true,
  },
  {
    id: 'Zoom.Zoom',
    name: 'Zoom Workplace',
    publisher: 'Zoom',
    category: 'Comunicação',
    description: 'Videoconferências e reuniões externas em alta definição.',
    popular: true,
  },
  {
    id: 'SlackTechnologies.Slack',
    name: 'Slack',
    publisher: 'Salesforce',
    category: 'Comunicação',
    description: 'Mensageria corporativa organizada por canais para times ágeis.',
  },
  {
    id: 'WhatsApp.WhatsApp',
    name: 'WhatsApp Desktop',
    publisher: 'Meta',
    category: 'Comunicação',
    description: 'Cliente oficial do WhatsApp para equipes comerciais e atendimento.',
  },
  {
    id: 'AnyDesk.AnyDesk',
    name: 'AnyDesk',
    publisher: 'AnyDesk Software',
    category: 'Segurança & TI',
    description: 'Acesso remoto auxiliar para suporte pontual.',
  },
  {
    id: 'WireGuard.WireGuard',
    name: 'WireGuard VPN',
    publisher: 'WireGuard',
    category: 'Segurança & TI',
    description: 'Túnel VPN criptográfico moderno de baixíssima latência.',
  },
  {
    id: 'Microsoft.VisualStudioCode',
    name: 'Visual Studio Code',
    publisher: 'Microsoft',
    category: 'Desenvolvimento',
    description: 'Editor de código padrão de mercado para equipes de engenharia.',
    popular: true,
  },
  {
    id: 'Git.Git',
    name: 'Git for Windows',
    publisher: 'Git',
    category: 'Desenvolvimento',
    description: 'Controle de versão distribuído e Git Bash para Windows.',
  },
  {
    id: 'OpenJS.NodeJS.LTS',
    name: 'Node.js (LTS)',
    publisher: 'OpenJS Foundation',
    category: 'Desenvolvimento',
    description: 'Runtime JavaScript Long Term Support para desenvolvimento e automação.',
  },
  {
    id: 'Python.Python.3.12',
    name: 'Python 3.12',
    publisher: 'Python Software Foundation',
    category: 'Desenvolvimento',
    description: 'Interpretador Python 3.12 para scripts, dados e automação corporativa.',
  },
];
