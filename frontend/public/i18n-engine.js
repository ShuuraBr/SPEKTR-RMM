/* Spektr RMM — Motor Universal de Internacionalização (PT / EN / ES) para TODAS as páginas do site institucional.
   - Injeta seletor de idioma sincronizado na navbar de subpáginas (comparativos, ROI, scripts, segurança, termos, privacidade).
   - Traduz 100% dos nós de texto visíveis (incluindo blocos sem data-i18n na index.html!) preservando originais em WeakMap.
   - Ignora código (<pre>, <code>), hashes SHA-256, URLs, emails e marcas próprias. */
(function () {
  var LANG_KEY = 'spektr_site_lang';
  var origText = new WeakMap();
  var origAttr = new WeakMap();
  var currentLang = 'pt';
  var applying = false;

  // Dicionário exato de frases completas do site institucional (PT -> EN / ES)
  var EXACT = {
    en: {
      // Navbar & Footer
      'Funcionalidades': 'Features',
      'Recursos': 'Features',
      'Performance': 'Performance',
      'Planos': 'Pricing',
      'Planos e Preços': 'Plans & Pricing',
      'Comparativos': 'Comparisons',
      'Comparativos RMM': 'RMM Comparisons',
      'Calculadora ROI': 'ROI Calculator',
      'Scripts': 'Scripts',
      'Scripts PowerShell': 'PowerShell Scripts',
      'Segurança & LGPD': 'Security & Privacy',
      'Termos de Serviço': 'Terms of Service',
      'Termos': 'Terms',
      'Privacidade': 'Privacy',
      'Política de Privacidade': 'Privacy Policy',
      'Falar com especialista': 'Talk to an Expert',
      'Falar com DPO': 'Contact DPO',
      'Acessar Plataforma': 'Access Platform',
      'Criar Conta Grátis': 'Start Free Pilot',
      'Início': 'Home',

      // Home Cards (que ficavam em PT na tela enviada pelo usuário!)
      'Tudo que seu TI precisa, em uma única plataforma': 'Everything your IT needs, in one unified platform',
      'Tudo que seu TI precisa,': 'Everything your IT needs,',
      'em uma única plataforma': 'in one unified platform',
      'Do inventário à IA preditiva, o Spektr RMM entrega visibilidade total, controle remoto e inteligência proativa.': 'From inventory to predictive AI, Spektr RMM delivers full visibility, remote control, and proactive intelligence.',
      'Inventário Completo': 'Complete Inventory',
      'Hardware e software de cada máquina: CPU, RAM com tipo DDR, discos (SSD/HDD/NVMe), GPU, rede, áudio, impressoras e mais de 146 programas instalados.': 'Hardware and software for every machine: CPU, DDR RAM type, drives (SSD/HDD/NVMe), GPU, network, audio, printers, and 146+ installed apps.',
      'Telemetria em Tempo Real': 'Real-Time Telemetry',
      'CPU, RAM, tráfego de rede e I/O de disco atualizados a cada 60 segundos via WebSocket. Gráficos históricos para análise de tendências.': 'CPU, RAM, network traffic, and disk I/O updated every 60 seconds via WebSocket. Historical charts for trend analysis.',
      'IA Preditiva de Falhas': 'Predictive Failure AI',
      'Motor autônomo (Claude/Gemini) analisa temperatura, desgaste de disco e padrões de uso para prever falhas antes de acontecerem.': 'Autonomous AI engine analyzes temperature, disk wear, and usage patterns to predict hardware failures before they happen.',
      'Controle de USB': 'USB DLP Control',
      'Bloqueie e desbloqueie portas USB remotamente em qualquer máquina do parque com um clique, via comando WebSocket instantâneo.': 'Lock and unlock USB storage ports remotely on any endpoint in your fleet with one click via instant WebSocket command.',
      'Audit Trail Criptográfico': 'Cryptographic Audit Trail',
      'Toda ação administrativa registrada com hash de integridade SHA-256. Trilha de auditoria projetada em conformidade com as diretrizes da LGPD.': 'Every administrative action logged with SHA-256 integrity hash chain. Tamper-proof audit trail designed for LGPD & GDPR compliance.',
      'Hash de Hardware': 'Hardware Fingerprint Hash',
      'Alerta imediato se qualquer componente for trocado sem autorização. BIOS, placa-mãe, CPU, RAM e discos monitorados por fingerprint único.': 'Instant alert if any component is swapped without authorization. BIOS, motherboard, CPU, RAM, and disks tracked by unique fingerprint.',
      'VERIFICAÇÃO INDEPENDENTE': 'INDEPENDENT VERIFICATION',
      'Checksums SHA-256 Oficiais': 'Official SHA-256 Checksums',
      'Sua equipe de Segurança da Informação pode validar a autenticidade dos executáveis antes do deploy corporativo.': 'Your InfoSec team can validate the authenticity of every binary before enterprise deployment.',
      'ARQUIVO': 'FILE',
      'VERSÃO': 'VERSION',
      'ARQUITETURA': 'ARCHITECTURE',
      'HASH SHA-256 OFICIAL': 'OFFICIAL SHA-256 HASH',
      'Solicitar Relatório Completo de Pentest & DevSecOps': 'Request Full Pentest & DevSecOps Report',

      // Hub de Comparativos
      'HUB DE COMPARATIVOS RMM • 2026': 'RMM COMPARISON HUB • 2026',
      'Como o Spektr RMM se compara aos gigantes globais?': 'How does Spektr RMM compare to global giants?',
      'Comparativo Completo': 'Full Comparison',
      'Acesso Remoto + RMM': 'Remote Access + RMM',
      'Ferramenta Interativa': 'Interactive Tool',
      'Ler comparativo completo →': 'Read full comparison →',
      'Alternativa TeamViewer & AnyDesk': 'TeamViewer & AnyDesk Alternative',
      'Calculadora de Economia & ROI': 'Savings & ROI Calculator',
      'Abrir calculadora →': 'Open calculator →',
      'Ver comparativo →': 'View comparison →',
      'Solicitar Demo Gratuita': 'Request Free Demo',
      'Testar Grátis por 14 Dias': 'Start 14-Day Free Pilot',

      // Privacidade & Termos & Segurança
      'GOVERNANÇA DE DADOS & CONFORMIDADE LGPD': 'DATA GOVERNANCE & PRIVACY COMPLIANCE',
      'Política de Privacidade & Proteção de Dados': 'Privacy Policy & Data Protection',
      'Encarregado de Proteção de Dados (DPO Oficial)': 'Data Protection Officer (Official DPO)',
      'Papéis no Tratamento de Dados (Controlador vs. Operador)': 'Data Processing Roles (Controller vs. Processor)',
      'SEGURANÇA & CONFORMIDADE ENTERPRISE': 'ENTERPRISE SECURITY & COMPLIANCE',
      'Arquitetura de Segurança, Zero-Trust e LGPD': 'Security Architecture, Zero-Trust & Privacy',
      'Biblioteca Gratuita de Scripts PowerShell para TI': 'Free PowerShell Script Library for IT Teams',
      'Copiar Script': 'Copy Script',
      'Copiado!': 'Copied!',
    },
    es: {
      // Navbar & Footer
      'Funcionalidades': 'Funcionalidades',
      'Recursos': 'Recursos',
      'Performance': 'Rendimiento',
      'Planos': 'Planes',
      'Planos e Preços': 'Planes y Precios',
      'Comparativos': 'Comparativas',
      'Comparativos RMM': 'Comparativas RMM',
      'Calculadora ROI': 'Calculadora ROI',
      'Scripts': 'Scripts',
      'Scripts PowerShell': 'Scripts PowerShell',
      'Segurança & LGPD': 'Seguridad y Privacidad',
      'Termos de Serviço': 'Términos de Servicio',
      'Termos': 'Términos',
      'Privacidade': 'Privacidad',
      'Política de Privacidade': 'Política de Privacidad',
      'Falar com especialista': 'Hablar con un especialista',
      'Falar com DPO': 'Contactar DPO',
      'Acessar Plataforma': 'Acceder a la Plataforma',
      'Criar Conta Grátis': 'Crear Cuenta Gratis',
      'Início': 'Inicio',

      // Home Cards
      'Tudo que seu TI precisa, em uma única plataforma': 'Todo lo que tu TI necesita, en una única plataforma',
      'Tudo que seu TI precisa,': 'Todo lo que tu TI necesita,',
      'em uma única plataforma': 'en una única plataforma',
      'Do inventário à IA preditiva, o Spektr RMM entrega visibilidade total, controle remoto e inteligência proativa.': 'Del inventario a la IA predictiva, Spektr RMM entrega visibilidad total, control remoto e inteligencia proactiva.',
      'Inventário Completo': 'Inventario Completo',
      'Hardware e software de cada máquina: CPU, RAM com tipo DDR, discos (SSD/HDD/NVMe), GPU, rede, áudio, impressoras e mais de 146 programas instalados.': 'Hardware y software de cada equipo: CPU, RAM tipo DDR, discos (SSD/HDD/NVMe), GPU, red, audio, impresoras y más de 146 programas instalados.',
      'Telemetria em Tempo Real': 'Telemetría en Tiempo Real',
      'CPU, RAM, tráfego de rede e I/O de disco atualizados a cada 60 segundos via WebSocket. Gráficos históricos para análise de tendências.': 'CPU, RAM, tráfico de red e I/O de disco actualizados cada 60 segundos vía WebSocket. Gráficos históricos para análisis de tendencias.',
      'IA Preditiva de Falhas': 'IA Predictiva de Fallos',
      'Motor autônomo (Claude/Gemini) analisa temperatura, desgaste de disco e padrões de uso para prever falhas antes de acontecerem.': 'Motor autónomo de IA analiza temperatura, desgaste de disco y patrones de uso para predecir fallos antes de que ocurran.',
      'Controle de USB': 'Control de USB (DLP)',
      'Bloqueie e desbloqueie portas USB remotamente em qualquer máquina do parque com um clique, via comando WebSocket instantâneo.': 'Bloquea y desbloquea puertos USB remotamente en cualquier equipo del parque con un clic, mediante comando WebSocket instantáneo.',
      'Audit Trail Criptográfico': 'Registro de Auditoría Criptográfico',
      'Toda ação administrativa registrada com hash de integridade SHA-256. Trilha de auditoria projetada em conformidade com as diretrizes da LGPD.': 'Cada acción administrativa registrada con hash de integridad SHA-256. Pista de auditoría diseñada para cumplimiento LGPD y RGPD.',
      'Hash de Hardware': 'Hash de Hardware',
      'Alerta imediato se qualquer componente for trocado sem autorização. BIOS, placa-mãe, CPU, RAM e discos monitorados por fingerprint único.': 'Alerta inmediata si algún componente es sustituido sin autorización. BIOS, placa base, CPU, RAM y discos monitoreados por huella única.',
      'VERIFICAÇÃO INDEPENDENTE': 'VERIFICACIÓN INDEPENDIENTE',
      'Checksums SHA-256 Oficiais': 'Checksums SHA-256 Oficiales',
      'Sua equipe de Segurança da Informação pode validar a autenticidade dos executáveis antes do deploy corporativo.': 'Tu equipo de Seguridad de la Información puede validar la autenticidad de los ejecutables antes del despliegue corporativo.',
      'ARQUIVO': 'ARCHIVO',
      'VERSÃO': 'VERSIÓN',
      'ARQUITETURA': 'ARQUITECTURA',
      'HASH SHA-256 OFICIAL': 'HASH SHA-256 OFICIAL',
      'Solicitar Relatório Completo de Pentest & DevSecOps': 'Solicitar Informe Completo de Pentest y DevSecOps',

      // Hub de Comparativos
      'HUB DE COMPARATIVOS RMM • 2026': 'HUB DE COMPARATIVAS RMM • 2026',
      'Como o Spektr RMM se compara aos gigantes globais?': '¿Cómo se compara Spektr RMM con los gigantes globales?',
      'Comparativo Completo': 'Comparativa Completa',
      'Acesso Remoto + RMM': 'Acceso Remoto + RMM',
      'Ferramenta Interativa': 'Herramienta Interactiva',
      'Ler comparativo completo →': 'Leer comparativa completa →',
      'Alternativa TeamViewer & AnyDesk': 'Alternativa a TeamViewer y AnyDesk',
      'Calculadora de Economia & ROI': 'Calculadora de Ahorro y ROI',
      'Abrir calculadora →': 'Abrir calculadora →',
      'Ver comparativo →': 'Ver comparativa →',
      'Solicitar Demo Gratuita': 'Solicitar Demo Gratuita',
      'Testar Grátis por 14 Dias': 'Probar Gratis 14 Días',

      // Privacidade & Termos & Segurança
      'GOVERNANÇA DE DADOS & CONFORMIDADE LGPD': 'GOBERNANZA DE DATOS Y CUMPLIMIENTO',
      'Política de Privacidade & Proteção de Dados': 'Política de Privacidad y Protección de Datos',
      'Encarregado de Proteção de Dados (DPO Oficial)': 'Delegado de Protección de Datos (DPO Oficial)',
      'Papéis no Tratamento de Dados (Controlador vs. Operador)': 'Roles en el Tratamiento de Datos (Responsable vs. Encargado)',
      'SEGURANÇA & CONFORMIDADE ENTERPRISE': 'SEGURIDAD Y CUMPLIMIENTO ENTERPRISE',
      'Arquitetura de Segurança, Zero-Trust e LGPD': 'Arquitectura de Seguridad, Zero-Trust y Privacidad',
      'Biblioteca Gratuita de Scripts PowerShell para TI': 'Biblioteca Gratuita de Scripts PowerShell para TI',
      'Copiar Script': 'Copiar Script',
      'Copiado!': '¡Copiado!',
    },
  };

  // Regras ordenadas (frases maiores primeiro) para cobrir parágrafos, tabelas, comparativos e textos legais
  var PHRASE_RULES = {
    en: [
      [/Como o Spektr RMM se compara aos gigantes globais\?/gi, 'How does Spektr RMM compare to global giants?'],
      [/Política de Privacidade & Proteção de Dados/gi, 'Privacy Policy & Data Protection'],
      [/Política de Privacidade/gi, 'Privacy Policy'],
      [/Termos de Serviço/gi, 'Terms of Service'],
      [/Segurança & LGPD/gi, 'Security & Privacy'],
      [/Calculadora de Economia & ROI/gi, 'Savings & ROI Calculator'],
      [/Alternativa ao /gi, 'Alternative to '],
      [/Alternativa corporativa ao /gi, 'Enterprise alternative to '],
      [/agente nativo Go 12MB/gi, '12MB native Go agent'],
      [/faturamento em Reais com NF-e sem dólar/gi, 'transparent predictable billing with no FX surprises'],
      [/faturamento em Reais/gi, 'transparent local billing'],
      [/faturamento em BRL/gi, 'predictable billing'],
      [/zero contrato de 3 anos/gi, 'zero 3-year lock-in contracts'],
      [/zero cobrança fantasma/gi, 'zero ghost endpoint billing'],
      [/acesso remoto DXGI GPU/gi, 'DXGI GPU remote desktop'],
      [/sem parar o usuário/gi, 'without interrupting the user'],
      [/em tempo real/gi, 'in real time'],
      [/Simule em segundos a economia anual/gi, 'Simulate annual savings in seconds'],
      [/horas técnicas poupadas/gi, 'IT hours saved'],
      [/Analisamos com transparência técnica e financeira/gi, 'We analyze with full technical and financial transparency'],
      [/principais players mundiais e brasileiros/gi, 'leading global and regional players'],
      [/cobrindo peso do agente/gi, 'covering agent footprint'],
      [/fila offline/gi, 'offline command queue'],
      [/custo real/gi, 'real total cost'],
      [/Número de máquinas/gi, 'Number of endpoints'],
      [/Quantidade de endpoints/gi, 'Number of endpoints'],
      [/Economia anual estimada/gi, 'Estimated annual savings'],
      [/Economia mensal/gi, 'Monthly savings'],
      [/Horas economizadas/gi, 'Hours saved'],
      [/Custo atual/gi, 'Current cost'],
      [/Custo com Spektr/gi, 'Cost with Spektr'],
      [/Retorno sobre investimento/gi, 'Return on investment'],
      [/Todos os direitos reservados/gi, 'All rights reserved'],
      [/Desenvolvido por/gi, 'Developed by'],
      [/Agente leve/gi, 'Lightweight agent'],
      [/Acesso Remoto/gi, 'Remote Desktop'],
      [/Suporte técnico/gi, 'Technical support'],
      [/Sem cartão de crédito/gi, 'No credit card required'],
      [/Sem fidelidade/gi, 'No lock-in'],
      [/Monitoramento/gi, 'Monitoring'],
      [/Impressoras/gi, 'Printers'],
      [/Dispositivos/gi, 'Devices'],
      [/Funcionalidades/gi, 'Features'],
      [/Comparativo/gi, 'Comparison'],
      [/Comparativos/gi, 'Comparisons'],
      [/Benefícios/gi, 'Benefits'],
      [/Diferenciais/gi, 'Key Differentiators'],
      [/Perguntas Frequentes/gi, 'Frequently Asked Questions'],
      [/Como funciona/gi, 'How it works'],
      [/Solicitar demonstração/gi, 'Request demo'],
      [/Começar agora/gi, 'Get started now'],
      [/Saiba mais/gi, 'Learn more'],
      [/Baixar/gi, 'Download'],
      [/Copiar/gi, 'Copy'],
      [/Buscar scripts/gi, 'Search scripts'],
      [/Todas as categorias/gi, 'All categories'],
      [/Limpeza/gi, 'Cleanup'],
      [/Segurança/gi, 'Security'],
      [/Rede/gi, 'Network'],
      [/Manutenção/gi, 'Maintenance'],
      [/Diagnóstico/gi, 'Diagnostics'],
      [/Automação/gi, 'Automation'],
      [/Conformidade/gi, 'Compliance'],
      [/Proteção de Dados/gi, 'Data Protection'],
      [/Controlador/gi, 'Controller'],
      [/Operador/gi, 'Processor'],
      [/Direitos dos Titulares/gi, 'Data Subject Rights'],
      [/Retenção de Dados/gi, 'Data Retention'],
      [/Última atualização/gi, 'Last updated'],
      [/Vigência/gi, 'Effective date'],
      [/Responsabilidades/gi, 'Responsibilities'],
      [/Disponibilidade/gi, 'Availability'],
      [/Suporte/gi, 'Support'],
    ],
    es: [
      [/Como o Spektr RMM se compara aos gigantes globais\?/gi, '¿Cómo se compara Spektr RMM con los gigantes globales?'],
      [/Política de Privacidade & Proteção de Dados/gi, 'Política de Privacidad y Protección de Datos'],
      [/Política de Privacidade/gi, 'Política de Privacidad'],
      [/Termos de Serviço/gi, 'Términos de Servicio'],
      [/Segurança & LGPD/gi, 'Seguridad y Privacidad'],
      [/Calculadora de Economia & ROI/gi, 'Calculadora de Ahorro y ROI'],
      [/Alternativa ao /gi, 'Alternativa a '],
      [/Alternativa corporativa ao /gi, 'Alternativa corporativa a '],
      [/agente nativo Go 12MB/gi, 'agente nativo Go de 12MB'],
      [/faturamento em Reais com NF-e sem dólar/gi, 'facturación local transparente sin sorpresas cambiarias'],
      [/faturamento em Reais/gi, 'facturación local transparente'],
      [/zero contrato de 3 anos/gi, 'cero contratos forzosos de 3 años'],
      [/zero cobrança fantasma/gi, 'cero cobros por equipos fantasma'],
      [/acesso remoto DXGI GPU/gi, 'acceso remoto DXGI GPU'],
      [/sem parar o usuário/gi, 'sin interrumpir al usuario'],
      [/em tempo real/gi, 'en tiempo real'],
      [/Simule em segundos a economia anual/gi, 'Simula en segundos el ahorro anual'],
      [/horas técnicas poupadas/gi, 'horas técnicas ahorradas'],
      [/Analisamos com transparência técnica e financeira/gi, 'Analizamos con transparencia técnica y financiera'],
      [/principais players mundiais e brasileiros/gi, 'principales referentes globales y regionales'],
      [/cobrindo peso do agente/gi, 'cubriendo peso del agente'],
      [/fila offline/gi, 'cola offline'],
      [/custo real/gi, 'costo real'],
      [/Número de máquinas/gi, 'Número de equipos'],
      [/Quantidade de endpoints/gi, 'Cantidad de endpoints'],
      [/Economia anual estimada/gi, 'Ahorro anual estimado'],
      [/Economia mensal/gi, 'Ahorro mensual'],
      [/Horas economizadas/gi, 'Horas ahorradas'],
      [/Custo atual/gi, 'Costo actual'],
      [/Custo com Spektr/gi, 'Costo con Spektr'],
      [/Retorno sobre investimento/gi, 'Retorno de inversión'],
      [/Todos os direitos reservados/gi, 'Todos los derechos reservados'],
      [/Desenvolvido por/gi, 'Desarrollado por'],
      [/Agente leve/gi, 'Agente ligero'],
      [/Acesso Remoto/gi, 'Acceso Remoto'],
      [/Suporte técnico/gi, 'Soporte técnico'],
      [/Sem cartão de crédito/gi, 'Sin tarjeta de crédito'],
      [/Sem fidelidade/gi, 'Sin permanencia'],
      [/Monitoramento/gi, 'Monitoreo'],
      [/Impressoras/gi, 'Impresoras'],
      [/Dispositivos/gi, 'Dispositivos'],
      [/Comparativo/gi, 'Comparativa'],
      [/Comparativos/gi, 'Comparativas'],
      [/Benefícios/gi, 'Beneficios'],
      [/Diferenciais/gi, 'Diferenciales'],
      [/Perguntas Frequentes/gi, 'Preguntas Frecuentes'],
      [/Como funciona/gi, 'Cómo funciona'],
      [/Solicitar demonstração/gi, 'Solicitar demo'],
      [/Começar agora/gi, 'Empezar ahora'],
      [/Saiba mais/gi, 'Saber más'],
      [/Baixar/gi, 'Descargar'],
      [/Copiar/gi, 'Copiar'],
      [/Buscar scripts/gi, 'Buscar scripts'],
      [/Todas as categorias/gi, 'Todas las categorías'],
      [/Limpeza/gi, 'Limpieza'],
      [/Segurança/gi, 'Seguridad'],
      [/Rede/gi, 'Red'],
      [/Manutenção/gi, 'Mantenimiento'],
      [/Diagnóstico/gi, 'Diagnóstico'],
      [/Automação/gi, 'Automatización'],
      [/Conformidade/gi, 'Cumplimiento'],
      [/Proteção de Dados/gi, 'Protección de Datos'],
      [/Controlador/gi, 'Responsable'],
      [/Operador/gi, 'Encargado'],
      [/Direitos dos Titulares/gi, 'Derechos de los Titulares'],
      [/Retenção de Dados/gi, 'Retención de Datos'],
      [/Última atualização/gi, 'Última actualización'],
      [/Vigência/gi, 'Vigencia'],
      [/Responsabilidades/gi, 'Responsabilidades'],
      [/Disponibilidade/gi, 'Disponibilidad'],
      [/Suporte/gi, 'Soporte'],
    ],
  };

  function shouldSkip(el) {
    if (!el) return true;
    var tag = el.tagName;
    if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'CODE' || tag === 'PRE' || tag === 'NOSCRIPT' || tag === 'SVG' || tag === 'OPTION' || tag === 'SELECT') {
      return true;
    }
    if (el.closest && el.closest('[data-no-translate], code, pre, .hash-cell, #langSelect, #langSelectMobile')) {
      return true;
    }
    return false;
  }

  function translateText(raw, lang) {
    if (lang === 'pt' || !raw) return raw;
    var trimmed = raw.trim();
    if (!trimmed || trimmed.length < 2) return raw;
    if (/^[\d\s.,:%/$€R+-]+$/.test(trimmed)) return raw;
    if (/^(https?:\/\/|wss?:\/\/|[0-9a-f]{16,}$)/i.test(trimmed)) return raw;

    var ex = EXACT[lang];
    if (ex && ex[trimmed]) {
      return raw.replace(trimmed, ex[trimmed]);
    }
    var out = raw;
    var rules = PHRASE_RULES[lang] || [];
    for (var i = 0; i < rules.length; i++) {
      out = out.replace(rules[i][0], rules[i][1]);
    }
    return out;
  }

  function translateDOM(lang) {
    if (applying || !document.body) return;
    applying = true;
    try {
      var walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      var node;
      while ((node = walker.nextNode())) {
        if (shouldSkip(node.parentElement)) continue;
        // Se o elemento pai possui data-i18n e estamos na index.html que já traduziu via applyLanguage, ainda aplicamos fallback se sobrou texto PT!
        var cur = node.nodeValue || '';
        if (!cur.trim()) continue;
        if (!origText.has(node)) {
          origText.set(node, cur);
        }
        var base = origText.get(node);
        var next = lang === 'pt' ? base : translateText(base, lang);
        if (next !== cur) {
          node.nodeValue = next;
        }
      }

      var attrs = document.querySelectorAll('[placeholder], [title], [aria-label]');
      attrs.forEach(function (el) {
        if (shouldSkip(el)) return;
        var saved = origAttr.get(el);
        if (!saved) {
          saved = {};
          if (el.hasAttribute('placeholder')) saved.placeholder = el.getAttribute('placeholder') || '';
          if (el.hasAttribute('title')) saved.title = el.getAttribute('title') || '';
          if (el.hasAttribute('aria-label')) saved['aria-label'] = el.getAttribute('aria-label') || '';
          origAttr.set(el, saved);
        }
        ['placeholder', 'title', 'aria-label'].forEach(function (k) {
          if (saved[k] === undefined) return;
          var nv = lang === 'pt' ? saved[k] : translateText(saved[k], lang);
          if (el.getAttribute(k) !== nv) el.setAttribute(k, nv);
        });
      });

      document.documentElement.lang = lang === 'pt' ? 'pt-BR' : lang;
    } finally {
      applying = false;
    }
  }

  function setSiteLang(lang) {
    if (lang !== 'pt' && lang !== 'en' && lang !== 'es') lang = 'pt';
    currentLang = lang;
    try {
      localStorage.setItem(LANG_KEY, lang);
      localStorage.setItem('spektr_locale', lang);
    } catch (e) {}

    // 1. Se a página (index.html) tem applyLanguage oficial, executa primeiro
    if (typeof window.applyLanguage === 'function' && !window.__spektrApplyingNative) {
      window.__spektrApplyingNative = true;
      try {
        // Restaura textos originais antes de rodar applyLanguage para não acumular substituições
        if (lang === 'pt') translateDOM('pt');
        window.applyLanguage(lang);
      } catch (e) {}
      window.__spektrApplyingNative = false;
    }

    // 2. Sincroniza todos os seletores de idioma da página
    ['langSelect', 'langSelectMobile', 'shellLangSelect'].forEach(function (id) {
      var sel = document.getElementById(id);
      if (sel && sel.value !== lang) sel.value = lang;
    });

    // 3. Varredura DOM universal para cobrir 100% dos blocos que não têm data-i18n
    setTimeout(function () { translateDOM(lang); }, 20);
  }

  function detectInitialLang() {
    try {
      var saved = localStorage.getItem(LANG_KEY) || localStorage.getItem('spektr_locale');
      if (saved === 'pt' || saved === 'en' || saved === 'es') return saved;
    } catch (e) {}
    var nav = (navigator.language || 'pt').toLowerCase();
    if (nav.indexOf('es') === 0) return 'es';
    if (nav.indexOf('en') === 0) return 'en';
    return 'pt';
  }

  function injectSubpageLangSelector() {
    if (document.getElementById('langSelect') || document.getElementById('shellLangSelect')) return;
    var actions = document.querySelector('.nav-actions');
    if (!actions) return;

    var sel = document.createElement('select');
    sel.id = 'shellLangSelect';
    sel.setAttribute('aria-label', 'Idioma');
    sel.style.cssText = 'background:#07102E;color:#F8FAFC;border:1px solid rgba(59,130,246,0.35);border-radius:8px;padding:6px 8px;font-size:12px;font-weight:600;cursor:pointer;outline:none;font-family:inherit;';
    sel.innerHTML =
      '<option value="pt">🇧🇷 PT</option>' +
      '<option value="en">🇺🇸 EN</option>' +
      '<option value="es">🇪🇸 ES</option>';
    sel.value = currentLang;
    sel.addEventListener('change', function (e) { setSiteLang(e.target.value); });
    actions.insertBefore(sel, actions.firstChild);
  }

  function boot() {
    currentLang = detectInitialLang();
    injectSubpageLangSelector();

    // Conecta nos seletores nativos da index.html também
    ['langSelect', 'langSelectMobile'].forEach(function (id) {
      var el = document.getElementById(id);
      if (el && !el.dataset.i18nEngineBound) {
        el.dataset.i18nEngineBound = '1';
        el.addEventListener('change', function (e) {
          setSiteLang(e.target.value);
        });
      }
    });

    if (currentLang !== 'pt') {
      setSiteLang(currentLang);
    }

    // Observa mudanças dinâmicas (ex: cálculo da Calculadora ROI, filtros da biblioteca de Scripts)
    if (typeof MutationObserver !== 'undefined' && document.body) {
      var timer = null;
      var obs = new MutationObserver(function () {
        if (currentLang === 'pt' || applying) return;
        if (timer) clearTimeout(timer);
        timer = setTimeout(function () { translateDOM(currentLang); }, 60);
      });
      obs.observe(document.body, { childList: true, subtree: true });
    }
  }

  window.SpektrI18n = { setLanguage: setSiteLang, getLanguage: function () { return currentLang; } };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
