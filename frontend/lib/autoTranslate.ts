// frontend/lib/autoTranslate.ts
// Spektr RMM — Motor Universal de Tradução DOM (PT -> EN / ES) para 100% de cobertura no Painel
// Preserva o texto original em PT via WeakMap (zero degradação ao alternar idiomas).

import type { Language } from './i18n';

const origTextMap = new WeakMap<Text, string>();
const origAttrMap = new WeakMap<Element, Record<string, string>>();

// Frases exatas de todas as telas do painel (máxima fidelidade e naturalidade)
const EXACT_PHRASES: Record<'en' | 'es', Record<string, string>> = {
  en: {
    // Navegação & Geral
    'Máquinas': 'Machines',
    'Inventário': 'Inventory',
    'Telemetria': 'Telemetry',
    'IA Preditiva': 'Predictive AI',
    'Políticas': 'Policies',
    'Deploy': 'Deploy',
    'Relatórios': 'Reports',
    'Auditoria': 'Audit',
    'Scripts': 'Scripts',
    'Patches': 'Patches',
    'Mapa': 'Map',
    'Processos': 'Processes',
    'Backstage': 'Backstage',
    'Rede & Impr.': 'Network & Printers',
    'Chamados TI': 'IT Tickets',
    'Resiliência': 'Resilience',
    'Acesso Remoto': 'Remote Desktop',
    'Configurações': 'Settings',
    'Atualizar': 'Refresh',
    'Carregando...': 'Loading...',
    'Salvar': 'Save',
    'Salvando...': 'Saving...',
    'Cancelar': 'Cancel',
    'Fechar': 'Close',
    'Excluir': 'Delete',
    'Remover': 'Remove',
    'Editar': 'Edit',
    'Adicionar': 'Add',
    'Todos': 'All',
    'Todas': 'All',
    'Ações': 'Actions',
    'Ação': 'Action',
    'Status': 'Status',
    'Nome': 'Name',
    'Tipo': 'Type',
    'Descrição': 'Description',
    'Assunto': 'Subject',
    'Urgência': 'Priority',
    'Prioridade': 'Priority',
    'Ver detalhes': 'View details',
    'Baixar Agente': 'Download Agent',
    '⬇ Baixar Agente': '⬇ Download Agent',
    'Ativas': 'Active',
    'Inativas / Removidas': 'Inactive / Removed',
    'Grupos': 'Groups',
    'Filtrar por grupo:': 'Filter by group:',
    'Último acesso': 'Last seen',
    'Sistema': 'System',
    'ATUALIZAR': 'UPDATE',
    'Ligando...': 'Waking...',
    'Inativar máquina': 'Deactivate machine',
    'Remover máquina': 'Remove machine',
    'Restaurar máquina': 'Restore machine',
    'Esta ação pode ser revertida': 'This action can be reversed',
    'Nenhuma máquina encontrada.': 'No machines found.',
    'Nenhuma máquina neste grupo.': 'No machines in this group.',
    'Nenhum grupo criado ainda.': 'No groups created yet.',
    'Selecione uma máquina online.': 'Select an online machine.',
    'Selecionar máquina...': 'Select machine...',

    // Processos Agrupados
    'Processos & Tarefas': 'Processes & Tasks',
    'Memória MB': 'Memory MB',
    'Encerrar': 'End Task',
    'Encerrar processo': 'End process',
    'Encerrar grupo de processos': 'End process group',
    'apps/grupos': 'apps/groups',
    'Filtrar...': 'Filter...',

    // Rede & Impressoras
    'Rede & Impressoras (SNMP / Ping / Discovery)': 'Network & Printers (SNMP / Ping / Discovery)',
    'Monitore impressoras (toner e páginas RFC 3805), switches, roteadores, firewalls e NAS via agentes Spektr na LAN.': 'Monitor printers (toner & RFC 3805 page count), switches, routers, firewalls and NAS via LAN Spektr agents.',
    'Descobrir na Rede': 'Discover Network',
    'Escaneando LAN...': 'Scanning LAN...',
    'Verificar Tudo': 'Probe All',
    'Verificando...': 'Probing...',
    'TOTAL MONITORADO': 'TOTAL MONITORED',
    'TONER BAIXO (<=20%)': 'LOW TONER (<=20%)',
    'Nome do Equipamento': 'Device Name',
    'IP Local (IPv4)': 'Local IP (IPv4)',
    'Porta / SNMP': 'Port / SNMP',
    'Impressora (SNMP)': 'Printer (SNMP)',
    'Roteador': 'Router',
    'Outro Host': 'Other Host',
    'Monitorar': 'Monitor',
    'Monitorado': 'Monitored',
    '+ Adicionar': '+ Add',
    'Total de Páginas Impressas': 'Total Printed Pages',
    'Aguardando': 'Waiting',
    'Agente Proxy na LAN...': 'LAN Proxy Agent...',
    'Nenhum dispositivo de rede monitorado ainda.': 'No network devices monitored yet.',

    // Help Desk / Tickets
    'Help Desk & Chamados TI': 'Help Desk & IT Tickets',
    'Chamados abertos pelo ícone da bandeja do colaborador (com screenshot + telemetria) e acesso remoto 1-clique.': 'Tickets opened via employee Windows Tray icon (with screenshot + telemetry) and 1-click Remote Desktop.',
    'Novo Chamado': 'New Ticket',
    'Abertos': 'Open',
    'Em Atendimento': 'In Progress',
    'Alta / Crítica': 'High / Critical',
    'Resolvidos': 'Resolved',
    'Fechados': 'Closed',
    'Aberto': 'Open',
    'Resolvido': 'Resolved',
    'Fechado': 'Closed',
    'Baixa': 'Low',
    'Normal': 'Normal',
    'Alta': 'High',
    'Crítica': 'Critical',
    'Ver Tela': 'View Screen',
    'Assumir': 'Assign to Me',
    'Resolver': 'Resolve',
    'Resolução:': 'Resolution:',
    'Notas da resolução (auditoria)': 'Resolution notes (audit)',
    'Confirmar Resolução': 'Confirm Resolution',
    'Abrir Novo Chamado': 'Open New Ticket',
    'Solicitante *': 'Requester *',
    'Máquina': 'Machine',
    'Sem vínculo': 'Unlinked',
    'Assunto *': 'Subject *',
    'Criar Chamado': 'Create Ticket',
    'Carregando chamados...': 'Loading tickets...',
    'Nenhum chamado encontrado.': 'No tickets found.',

    // Acesso Remoto (RDP)
    'Conectar': 'Connect',
    'Conectando...': 'Connecting...',
    'Travar Local': 'Lock Input',
    'Input Travado': 'Input Locked',
    'Laser': 'Laser',
    'Laser ON': 'Laser ON',
    'Chat': 'Chat',
    'Chat com Colaborador': 'Chat with User',
    'Chat com Usuário Local': 'Chat with Local User',
    'Gravar': 'Record',
    'Tela cheia': 'Fullscreen',
    'Sair tela cheia': 'Exit Fullscreen',
    'Enviar': 'Send',
    'Digite uma mensagem...': 'Type a message...',
    'Arquivo': 'File',
    'Copiar': 'Copy',
    'Colar': 'Paste',
    'Qualidade': 'Quality',
    'Rápido': 'Fast',
    'Equilibrado': 'Balanced',
    'Absoluto': 'Absolute',
    'Controle': 'Control',
    'Somente ver': 'View Only',

    // Backstage
    'Backstage Nativo (Zero Interrupção)': 'Native Backstage (Zero Interruption)',
    'Arquivos': 'Files',
    'Serviços': 'Services',
    'Registro': 'Registry',
    'Terminal': 'Terminal',
    'Subir': 'Up',
    'Enviar Arquivo': 'Upload File',
    'Baixar': 'Download',
    'Iniciar': 'Start',
    'Parar': 'Stop',
    'Reiniciar': 'Restart',

    // Relatórios & Compliance & Email Mensal
    'Relatório Executivo de Retorno sobre Investimento (ROI)': 'Executive Return on Investment (ROI) Report',
    'Baixar PDF Executivo do Cliente': 'Download Client Executive PDF',
    'PDF Executivo Completo': 'Full Executive PDF',
    'Auditar Parque Agora': 'Audit Fleet Now',
    'Auditando...': 'Auditing...',
    'Postura de Segurança & Compliance LGPD do Parque': 'Fleet Security Posture & LGPD Compliance',
    'Envio Mensal Automático por E-mail (ROI + Compliance + Patches + Impressoras)': 'Automated Monthly Executive Email (ROI + Compliance + Patches + Printers)',
    'Agendamento Ativo': 'Schedule Active',
    'Ativar envio automático': 'Enable automated schedule',
    'E-mails da diretoria / cliente (separados por vírgula)': 'Executive / client emails (comma-separated)',
    'Dia do mês (08h)': 'Day of month (08:00)',
    'Salvar Agenda': 'Save Schedule',
    'Enviar Agora': 'Send Now',
    'Enviando...': 'Sending...',
    'SMTP pendente no servidor': 'SMTP pending on server',
    'Nome do Cliente / Empresa Atendida:': 'Client / Company Name:',
    'Nome do Prestador / MSP (White-Label):': 'Provider / MSP Name (White-Label):',
    'Custo da Hora Técnica Evitada (R$/h):': 'Technical Hourly Rate Saved:',
    'Protegido': 'Protected',
    'Desativado': 'Disabled',
    '100% Conforme': '100% Compliant',
    'Antivírus': 'Antivirus',
    'Portas TCP': 'TCP Ports',
    'Alertas de Risco': 'Risk Alerts',

    // Patches & Janelas de Manutenção
    'Janelas de Manutenção': 'Maintenance Windows',
    'Nova Janela': 'New Window',
    'Atualizar Selecionados': 'Upgrade Selected',
    'Escanear Agora': 'Scan Now',

    // Login & Register
    'Entrar na plataforma': 'Sign in to platform',
    'Entrar': 'Sign in',
    'Entrando...': 'Signing in...',
    'E-mail': 'Email',
    'Senha': 'Password',
    'Novo por aqui?': 'New here?',
    'Criar Piloto Grátis (14 dias · até 10 máquinas)': 'Start Free Pilot (14 days · up to 10 endpoints)',
    'Crie sua conta no Spektr RMM': 'Create your Spektr RMM account',
    'Seu ambiente e instalador do agente ficam prontos em menos de 30 segundos.': 'Your workspace and agent installer are ready in under 30 seconds.',
    'Empresa / MSP *': 'Company / MSP *',
    'Seu Nome *': 'Your Name *',
    'E-mail Corporativo *': 'Work Email *',
    'WhatsApp / Telefone (opcional)': 'WhatsApp / Phone (optional)',
    'CNPJ (opcional)': 'Tax ID / CNPJ (optional)',
    'Senha (mín. 8 caracteres) *': 'Password (min. 8 chars) *',
    'Confirmar Senha *': 'Confirm Password *',
    'Ativar Piloto Grátis Agora': 'Activate Free Pilot Now',
    'Criando ambiente...': 'Creating workspace...',
    'Já possui conta?': 'Already have an account?',
    'Fazer login': 'Sign in',
    'Termos de Serviço': 'Terms of Service',
    'Política de Privacidade (LGPD)': 'Privacy Policy (LGPD)',
  },
  es: {
    // Navegación y General
    'Máquinas': 'Equipos',
    'Inventário': 'Inventario',
    'Telemetria': 'Telemetría',
    'IA Preditiva': 'IA Predictiva',
    'Políticas': 'Políticas',
    'Deploy': 'Despliegue',
    'Relatórios': 'Informes',
    'Auditoria': 'Auditoría',
    'Scripts': 'Scripts',
    'Patches': 'Parches',
    'Mapa': 'Mapa',
    'Processos': 'Procesos',
    'Backstage': 'Backstage',
    'Rede & Impr.': 'Red e Impr.',
    'Chamados TI': 'Tickets TI',
    'Resiliência': 'Resiliencia',
    'Acesso Remoto': 'Acceso Remoto',
    'Configurações': 'Configuración',
    'Atualizar': 'Actualizar',
    'Carregando...': 'Cargando...',
    'Salvar': 'Guardar',
    'Salvando...': 'Guardando...',
    'Cancelar': 'Cancelar',
    'Fechar': 'Cerrar',
    'Excluir': 'Eliminar',
    'Remover': 'Quitar',
    'Editar': 'Editar',
    'Adicionar': 'Añadir',
    'Todos': 'Todos',
    'Todas': 'Todas',
    'Ações': 'Acciones',
    'Ação': 'Acción',
    'Status': 'Estado',
    'Nome': 'Nombre',
    'Tipo': 'Tipo',
    'Descrição': 'Descripción',
    'Assunto': 'Asunto',
    'Urgência': 'Urgencia',
    'Prioridade': 'Prioridad',
    'Ver detalhes': 'Ver detalles',
    'Baixar Agente': 'Descargar Agente',
    '⬇ Baixar Agente': '⬇ Descargar Agente',
    'Ativas': 'Activos',
    'Inativas / Removidas': 'Inactivos / Eliminados',
    'Grupos': 'Grupos',
    'Filtrar por grupo:': 'Filtrar por grupo:',
    'Último acesso': 'Último acceso',
    'Sistema': 'Sistema',
    'ATUALIZAR': 'ACTUALIZAR',
    'Ligando...': 'Encendiendo...',
    'Inativar máquina': 'Inactivar equipo',
    'Remover máquina': 'Eliminar equipo',
    'Restaurar máquina': 'Restaurar equipo',
    'Esta ação pode ser revertida': 'Esta acción puede revertirse',
    'Nenhuma máquina encontrada.': 'No se encontraron equipos.',
    'Nenhuma máquina neste grupo.': 'Ningún equipo en este grupo.',
    'Nenhum grupo criado ainda.': 'Aún no hay grupos creados.',
    'Selecione uma máquina online.': 'Seleccione un equipo en línea.',
    'Selecionar máquina...': 'Seleccionar equipo...',

    // Procesos Agrupados
    'Processos & Tarefas': 'Procesos y Tareas',
    'Memória MB': 'Memoria MB',
    'Encerrar': 'Finalizar',
    'Encerrar processo': 'Finalizar proceso',
    'Encerrar grupo de processos': 'Finalizar grupo de procesos',
    'apps/grupos': 'apps/grupos',
    'Filtrar...': 'Filtrar...',

    // Red e Impresoras
    'Rede & Impressoras (SNMP / Ping / Discovery)': 'Red e Impresoras (SNMP / Ping / Discovery)',
    'Monitore impressoras (toner e páginas RFC 3805), switches, roteadores, firewalls e NAS via agentes Spektr na LAN.': 'Monitoree impresoras (tóner y páginas RFC 3805), switches, routers, firewalls y NAS mediante agentes Spektr en la LAN.',
    'Descobrir na Rede': 'Descubrir en Red',
    'Escaneando LAN...': 'Escaneando LAN...',
    'Verificar Tudo': 'Verificar Todo',
    'Verificando...': 'Verificando...',
    'TOTAL MONITORADO': 'TOTAL MONITOREADO',
    'TONER BAIXO (<=20%)': 'TÓNER BAJO (<=20%)',
    'Nome do Equipamento': 'Nombre del Equipo',
    'IP Local (IPv4)': 'IP Local (IPv4)',
    'Porta / SNMP': 'Puerto / SNMP',
    'Impressora (SNMP)': 'Impresora (SNMP)',
    'Roteador': 'Router',
    'Outro Host': 'Otro Host',
    'Monitorar': 'Monitorear',
    'Monitorado': 'Monitoreado',
    '+ Adicionar': '+ Añadir',
    'Total de Páginas Impressas': 'Total de Páginas Impresas',
    'Aguardando': 'Esperando',
    'Agente Proxy na LAN...': 'Agente Proxy en LAN...',
    'Nenhum dispositivo de rede monitorado ainda.': 'Aún no hay dispositivos de red monitoreados.',

    // Help Desk / Tickets
    'Help Desk & Chamados TI': 'Mesa de Ayuda y Tickets TI',
    'Chamados abertos pelo ícone da bandeja do colaborador (com screenshot + telemetria) e acesso remoto 1-clique.': 'Tickets abiertos desde la bandeja del colaborador (con captura + telemetría) y acceso remoto en 1 clic.',
    'Novo Chamado': 'Nuevo Ticket',
    'Abertos': 'Abiertos',
    'Em Atendimento': 'En Atención',
    'Alta / Crítica': 'Alta / Crítica',
    'Resolvidos': 'Resueltos',
    'Fechados': 'Cerrados',
    'Aberto': 'Abierto',
    'Resolvido': 'Resuelto',
    'Fechado': 'Cerrado',
    'Baixa': 'Baja',
    'Normal': 'Normal',
    'Alta': 'Alta',
    'Crítica': 'Crítica',
    'Ver Tela': 'Ver Pantalla',
    'Assumir': 'Tomar Ticket',
    'Resolver': 'Resolver',
    'Resolução:': 'Resolución:',
    'Notas da resolução (auditoria)': 'Notas de resolución (auditoría)',
    'Confirmar Resolução': 'Confirmar Resolución',
    'Abrir Novo Chamado': 'Abrir Nuevo Ticket',
    'Solicitante *': 'Solicitante *',
    'Máquina': 'Equipo',
    'Sem vínculo': 'Sin vínculo',
    'Assunto *': 'Asunto *',
    'Criar Chamado': 'Crear Ticket',
    'Carregando chamados...': 'Cargando tickets...',
    'Nenhum chamado encontrado.': 'No se encontraron tickets.',

    // Acceso Remoto (RDP)
    'Conectar': 'Conectar',
    'Conectando...': 'Conectando...',
    'Travar Local': 'Bloquear Entrada',
    'Input Travado': 'Entrada Bloqueada',
    'Laser': 'Láser',
    'Laser ON': 'Láser ON',
    'Chat': 'Chat',
    'Chat com Colaborador': 'Chat con Colaborador',
    'Chat com Usuário Local': 'Chat con Usuario Local',
    'Gravar': 'Grabar',
    'Tela cheia': 'Pantalla completa',
    'Sair tela cheia': 'Salir pantalla completa',
    'Enviar': 'Enviar',
    'Digite uma mensagem...': 'Escribe un mensaje...',
    'Arquivo': 'Archivo',
    'Copiar': 'Copiar',
    'Colar': 'Pegar',
    'Qualidade': 'Calidad',
    'Rápido': 'Rápido',
    'Equilibrado': 'Equilibrado',
    'Absoluto': 'Absoluto',
    'Controle': 'Control',
    'Somente ver': 'Solo ver',

    // Backstage
    'Backstage Nativo (Zero Interrupção)': 'Backstage Nativo (Cero Interrupción)',
    'Arquivos': 'Archivos',
    'Serviços': 'Servicios',
    'Registro': 'Registro',
    'Terminal': 'Terminal',
    'Subir': 'Subir',
    'Enviar Arquivo': 'Subir Archivo',
    'Baixar': 'Descargar',
    'Iniciar': 'Iniciar',
    'Parar': 'Detener',
    'Reiniciar': 'Reiniciar',

    // Informes y Compliance
    'Relatório Executivo de Retorno sobre Investimento (ROI)': 'Informe Ejecutivo de Retorno sobre Inversión (ROI)',
    'Baixar PDF Executivo do Cliente': 'Descargar PDF Ejecutivo del Cliente',
    'PDF Executivo Completo': 'PDF Ejecutivo Completo',
    'Auditar Parque Agora': 'Auditar Parque Ahora',
    'Auditando...': 'Auditando...',
    'Postura de Segurança & Compliance LGPD do Parque': 'Postura de Seguridad y Cumplimiento del Parque',
    'Envio Mensal Automático por E-mail (ROI + Compliance + Patches + Impressoras)': 'Envío Mensual Automático por Correo (ROI + Seguridad + Parches + Impresoras)',
    'Agendamento Ativo': 'Programación Activa',
    'Ativar envio automático': 'Activar envío automático',
    'E-mails da diretoria / cliente (separados por vírgula)': 'Correos de dirección / cliente (separados por coma)',
    'Dia do mês (08h)': 'Día del mes (08h)',
    'Salvar Agenda': 'Guardar Agenda',
    'Enviar Agora': 'Enviar Ahora',
    'Enviando...': 'Enviando...',
    'SMTP pendente no servidor': 'SMTP pendiente en el servidor',
    'Nome do Cliente / Empresa Atendida:': 'Nombre del Cliente / Empresa:',
    'Nome do Prestador / MSP (White-Label):': 'Nombre del Proveedor / MSP (Marca Blanca):',
    'Custo da Hora Técnica Evitada (R$/h):': 'Costo de Hora Técnica Ahorrada:',
    'Protegido': 'Protegido',
    'Desativado': 'Desactivado',
    '100% Conforme': '100% Conforme',
    'Antivírus': 'Antivirus',
    'Portas TCP': 'Puertos TCP',
    'Alertas de Risco': 'Alertas de Riesgo',

    // Patches
    'Janelas de Manutenção': 'Ventanas de Mantenimiento',
    'Nova Janela': 'Nueva Ventana',
    'Atualizar Selecionados': 'Actualizar Seleccionados',
    'Escanear Agora': 'Escanear Ahora',

    // Login & Register
    'Entrar na plataforma': 'Ingresar a la plataforma',
    'Entrar': 'Ingresar',
    'Entrando...': 'Ingresando...',
    'E-mail': 'Correo',
    'Senha': 'Contraseña',
    'Novo por aqui?': '¿Nuevo por aquí?',
    'Criar Piloto Grátis (14 dias · até 10 máquinas)': 'Crear Piloto Gratis (14 días · hasta 10 equipos)',
    'Crie sua conta no Spektr RMM': 'Crea tu cuenta en Spektr RMM',
    'Seu ambiente e instalador do agente ficam prontos em menos de 30 segundos.': 'Tu entorno e instalador del agente estarán listos en menos de 30 segundos.',
    'Empresa / MSP *': 'Empresa / MSP *',
    'Seu Nome *': 'Tu Nombre *',
    'E-mail Corporativo *': 'Correo Corporativo *',
    'WhatsApp / Telefone (opcional)': 'WhatsApp / Teléfono (opcional)',
    'CNPJ (opcional)': 'CIF / RUC / CNPJ (opcional)',
    'Senha (mín. 8 caracteres) *': 'Contraseña (mín. 8 caracteres) *',
    'Confirmar Senha *': 'Confirmar Contraseña *',
    'Ativar Piloto Grátis Agora': 'Activar Piloto Gratis Ahora',
    'Criando ambiente...': 'Creando entorno...',
    'Já possui conta?': '¿Ya tienes una cuenta?',
    'Fazer login': 'Iniciar sesión',
    'Termos de Serviço': 'Términos de Servicio',
    'Política de Privacidade (LGPD)': 'Política de Privacidad',
  },
};

// Substituições de trechos/termos para frases compostas dinâmicas (ex: "Encerrar (16)", "3 máquinas")
const SEGMENT_REPLACEMENTS: Record<'en' | 'es', Array<[RegExp, string]>> = {
  en: [
    [/\bEncerrar todos \((\d+)\)/g, 'End all ($1)'],
    [/\bEncerrar \((\d+)\)/g, 'End ($1)'],
    [/\b(\d+)\s+máquinas\b/gi, '$1 machines'],
    [/\b(\d+)\s+máquina\b/gi, '$1 machine'],
    [/\b(\d+)\s+dispositivos\b/gi, '$1 devices'],
    [/\b(\d+)\s+dispositivo\b/gi, '$1 device'],
    [/\b(\d+)\s+processos\b/gi, '$1 processes'],
    [/\b(\d+)\s+selecionadas\b/gi, '$1 selected'],
    [/\bAtualizado:/g, 'Updated:'],
    [/\bÚltimo envio registrado:/g, 'Last sent at:'],
    [/\bTécnico:/g, 'Technician:'],
    [/\bImpressora\s*·/g, 'Printer ·'],
    [/\bRoteador\s*·/g, 'Router ·'],
    [/\bOutro Host\s*·/g, 'Other Host ·'],
    [/\bDispositivos encontrados em\b/g, 'Devices found in'],
    [/\bNenhuma captura de tela anexada\./g, 'No screenshot attached.'],
    [/\bAtualize agente para\b/g, 'Update agent to'],
    [/\bSem dados\b/gi, 'No data'],
    [/\bNenhum registro\b/gi, 'No records'],
    [/\bCarregando dados\.\.\./g, 'Loading data...'],
    [/\bDesmarcar todas\b/g, 'Unselect all'],
    [/\bSelecionar todas\b/g, 'Select all'],
    [/\bVisão Geral\b/g, 'Overview'],
    [/\bResumo Executivo\b/g, 'Executive Summary'],
    [/\bHistórico\b/g, 'History'],
    [/\bComparar\b/g, 'Compare'],
    [/\bLicenças\b/g, 'Licenses'],
    [/\bSegurança & Compliance\b/g, 'Security & Compliance'],
    [/\bPáginas Impressas\b/g, 'Printed Pages'],
    [/\bConfigurações\b/g, 'Settings'],
    [/\bRelatório\b/g, 'Report'],
    [/\bRelatórios\b/g, 'Reports'],
    [/\bChamados\b/g, 'Tickets'],
    [/\bChamado\b/g, 'Ticket'],
    [/\bImpressoras\b/g, 'Printers'],
    [/\bImpressora\b/g, 'Printer'],
    [/\bMáquinas\b/g, 'Machines'],
    [/\bMáquina\b/g, 'Machine'],
    [/\bUsuário\b/g, 'User'],
    [/\bUsuários\b/g, 'Users'],
    [/\bSenha\b/g, 'Password'],
    [/\bSalvar\b/g, 'Save'],
    [/\bCancelar\b/g, 'Cancel'],
    [/\bFechar\b/g, 'Close'],
    [/\bExcluir\b/g, 'Delete'],
    [/\bAtualizar\b/g, 'Refresh'],
  ],
  es: [
    [/\bEncerrar todos \((\d+)\)/g, 'Finalizar todos ($1)'],
    [/\bEncerrar \((\d+)\)/g, 'Finalizar ($1)'],
    [/\b(\d+)\s+máquinas\b/gi, '$1 equipos'],
    [/\b(\d+)\s+máquina\b/gi, '$1 equipo'],
    [/\b(\d+)\s+dispositivos\b/gi, '$1 dispositivos'],
    [/\b(\d+)\s+processos\b/gi, '$1 procesos'],
    [/\b(\d+)\s+selecionadas\b/gi, '$1 seleccionados'],
    [/\bAtualizado:/g, 'Actualizado:'],
    [/\bÚltimo envio registrado:/g, 'Último envío registrado:'],
    [/\bTécnico:/g, 'Técnico:'],
    [/\bImpressora\s*·/g, 'Impresora ·'],
    [/\bRoteador\s*·/g, 'Router ·'],
    [/\bOutro Host\s*·/g, 'Otro Host ·'],
    [/\bDispositivos encontrados em\b/g, 'Dispositivos encontrados en'],
    [/\bAtualize agente para\b/g, 'Actualice el agente a'],
    [/\bSem dados\b/gi, 'Sin datos'],
    [/\bNenhum registro\b/gi, 'Sin registros'],
    [/\bCarregando dados\.\.\./g, 'Cargando datos...'],
    [/\bDesmarcar todas\b/g, 'Desmarcar todas'],
    [/\bSelecionar todas\b/g, 'Seleccionar todas'],
    [/\bVisão Geral\b/g, 'Vista General'],
    [/\bResumo Executivo\b/g, 'Resumen Ejecutivo'],
    [/\bHistórico\b/g, 'Historial'],
    [/\bComparar\b/g, 'Comparar'],
    [/\bLicenças\b/g, 'Licencias'],
    [/\bSegurança & Compliance\b/g, 'Seguridad y Cumplimiento'],
    [/\bPáginas Impressas\b/g, 'Páginas Impresas'],
    [/\bConfigurações\b/g, 'Configuración'],
    [/\bRelatório\b/g, 'Informe'],
    [/\bRelatórios\b/g, 'Informes'],
    [/\bChamados\b/g, 'Tickets'],
    [/\bChamado\b/g, 'Ticket'],
    [/\bImpressoras\b/g, 'Impresoras'],
    [/\bImpressora\b/g, 'Impresora'],
    [/\bMáquinas\b/g, 'Equipos'],
    [/\bMáquina\b/g, 'Equipo'],
    [/\bUsuário\b/g, 'Usuario'],
    [/\bUsuários\b/g, 'Usuarios'],
    [/\bSenha\b/g, 'Contraseña'],
    [/\bSalvar\b/g, 'Guardar'],
    [/\bCancelar\b/g, 'Cancelar'],
    [/\bFechar\b/g, 'Cerrar'],
    [/\bExcluir\b/g, 'Eliminar'],
    [/\bAtualizar\b/g, 'Actualizar'],
  ],
};

function shouldSkipElement(el: Element | null): boolean {
  if (!el) return true;
  const tag = el.tagName;
  if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'CODE' || tag === 'PRE' || tag === 'NOSCRIPT' || tag === 'SVG' || tag === 'TEXTAREA' || tag === 'INPUT') {
    return true;
  }
  if (el.closest('[data-no-translate], code, pre, .font-mono')) {
    return true;
  }
  return false;
}

export function translateString(raw: string, locale: Language): string {
  if (locale === 'pt' || !raw) return raw;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length < 2) return raw;
  // Ignora números, IPs, URLs, emails, versões e hashes
  if (/^[\d\s.,:%/+-]+$/.test(trimmed)) return raw;
  if (/^(https?:\/\/|wss?:\/\/|v?\d+\.\d+)/i.test(trimmed)) return raw;
  if (/^[0-9a-f]{16,}$/i.test(trimmed)) return raw;

  const exactMap = EXACT_PHRASES[locale];
  if (exactMap[trimmed]) {
    return raw.replace(trimmed, exactMap[trimmed]);
  }
  let out = raw;
  for (const [rx, rep] of SEGMENT_REPLACEMENTS[locale]) {
    out = out.replace(rx, rep);
  }
  return out;
}

export function applyDomAutoTranslate(root: Node, locale: Language) {
  if (typeof document === 'undefined' || !root) return;

  // 1. Nós de texto
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let node: Text | null;
  while ((node = walker.nextNode() as Text | null)) {
    const parent = node.parentElement;
    if (shouldSkipElement(parent)) continue;
    const cur = node.nodeValue ?? '';
    if (!cur.trim()) continue;

    if (!origTextMap.has(node)) {
      origTextMap.set(node, cur);
    }
    const base = origTextMap.get(node) ?? cur;
    const next = locale === 'pt' ? base : translateString(base, locale);
    if (next !== cur) {
      node.nodeValue = next;
    }
  }

  // 2. Atributos placeholder e title
  if (root instanceof Element || root instanceof Document) {
    const els = root.querySelectorAll('[placeholder], [title]');
    els.forEach((el) => {
      if (el.closest('[data-no-translate]')) return;
      let saved = origAttrMap.get(el);
      if (!saved) {
        saved = {};
        if (el.hasAttribute('placeholder')) saved.placeholder = el.getAttribute('placeholder') || '';
        if (el.hasAttribute('title')) saved.title = el.getAttribute('title') || '';
        origAttrMap.set(el, saved);
      }
      for (const attr of ['placeholder', 'title'] as const) {
        if (saved[attr] === undefined) continue;
        const next = locale === 'pt' ? saved[attr] : translateString(saved[attr], locale);
        if (el.getAttribute(attr) !== next) {
          el.setAttribute(attr, next);
        }
      }
    });
  }
}
