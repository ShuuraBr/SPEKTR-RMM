'use client';
import React, { createContext, useContext, useState, useEffect } from 'react';

export type Language = 'pt' | 'en' | 'es';
export type Currency = 'BRL' | 'USD' | 'EUR';

interface I18nContextType {
  locale: Language;
  setLocale: (lang: Language) => void;
  currency: Currency;
  currencySymbol: string;
  t: (key: string, fallback?: string) => string;
  formatCurrency: (value: number) => string;
}

const DICTIONARY: Record<Language, Record<string, string>> = {
  pt: {
    // Nav
    'nav.dashboard': 'Máquinas',
    'nav.inventory': 'Inventário',
    'nav.telemetry': 'Telemetria',
    'nav.ai': 'IA Preditiva',
    'nav.policies': 'Políticas',
    'nav.deploys': 'Deploy',
    'nav.reports': 'Relatórios',
    'nav.audit': 'Auditoria',
    'nav.scripts': 'Scripts',
    'nav.patches': 'Patches',
    'nav.map': 'Mapa',
    'nav.processes': 'Processos',
    'nav.resilience': 'Resiliência',
    'nav.rdp': 'Acesso Remoto',
    'nav.settings': 'Configurações',
    'nav.client_settings': 'Preferências',
    'nav.admin_settings': 'Painel Admin',
    'nav.download_agent': 'Instalar Agente Windows',
    'nav.desktop_app': 'App Desktop Spektr',

    // Status
    'status.online': 'Online',
    'status.offline': 'Offline',
    'status.warning': 'Atenção',
    'status.critical': 'Crítico',
    'status.success': 'Sucesso',
    'status.error': 'Erro',

    // General UI
    'ui.search': 'Buscar...',
    'ui.refresh': 'Atualizar',
    'ui.export_pdf': 'Exportar PDF',
    'ui.export_excel': 'Exportar Excel (XLSX)',
    'ui.export_csv': 'Exportar CSV',
    'ui.save': 'Salvar Alterações',
    'ui.cancel': 'Cancelar',
    'ui.delete': 'Excluir',
    'ui.edit': 'Editar',
    'ui.loading': 'Carregando...',
    'ui.all_machines': 'Todas as Máquinas',
    'ui.by_group': 'Por Grupo de Máquinas',
    'ui.by_machine': 'Máquina Específica',
    'ui.scope': 'Escopo do Relatório',
    'ui.period': 'Período',
    'ui.connected_now': 'Conectado Agora',
    'ui.last_seen': 'Visto por último',
    'ui.theme_dark': 'Modo Escuro',
    'ui.theme_light': 'Modo Claro',
    'ui.check_updates': 'Verificar Atualizações',
    'ui.up_to_date': 'Versão atualizada',
    'ui.update_available': 'Atualização disponível',
    'ui.logout': 'Sair da conta',
    'ui.desktop_installed': 'Modo Desktop Ativo',

    // Dashboard
    'dash.active_machines': 'Máquinas Ativas',
    'dash.inactive_machines': 'Máquinas Inativas',
    'dash.groups': 'Grupos',
    'dash.alerts': 'Alertas',
    'dash.install_agent': 'Instalar Agente',
    'dash.new_group': 'Novo Grupo',
    'dash.edit_group': 'Editar Grupo',
    'dash.filter_by_group': 'Filtrar por grupo:',
    'dash.all': 'Todos',
    'dash.col_status': 'Status',
    'dash.col_hostname': 'Hostname',
    'dash.col_groups': 'Grupos',
    'dash.col_system': 'Sistema',
    'dash.col_cpu': 'CPU',
    'dash.col_ram': 'RAM',
    'dash.col_last_seen': 'Último acesso',
    'dash.col_actions': 'Ações',

    // Map
    'map.title': 'Mapa de Dispositivos',
    'map.subtitle': 'Localização geográfica — GPS · Grupo · IP',
    'map.pin_exact': 'Definir localização exata (estou aqui)',
    'map.set_manual': 'Definir Coordenadas Manualmente',
    'map.legend': 'Legenda',
    'map.by_country': 'Por país',

    // Reports Tabs & Sections
    'reports.title': 'Relatórios & Analytics',
    'reports.subtitle': 'Indicadores dinâmicos, gráficos e exportações do parque',
    'reports.overview': 'Visão Geral',
    'reports.telemetry': 'Telemetria',
    'reports.inventory': 'Inventário',
    'reports.rankings': 'Rankings',
    'reports.compare': 'Comparativo',
    'reports.history': 'Histórico',
    'reports.licenses': 'Licenças de Software',
    'reports.logins': 'Histórico de Logins',
    'reports.os_licenses': 'Licenças de Sistema Operacional (Windows)',
    'reports.total_machines': 'Total: {count} máquinas',
    'reports.no_licenses': 'Nenhum dado de licença no escopo selecionado.',
    'reports.software_installed_title': 'Softwares Instalados, Office, Antivírus & Comerciais',
    'reports.software_search_ph': 'Filtrar por nome, máquina, fabricante...',
    'reports.software_count': '{filtered} de {total} softwares catalogados',
    'reports.no_software': 'Nenhum software catalogado para o escopo.',
    'reports.logins_title': 'Histórico de Logins & Usuários (Máquinas Rotativas e Físicas)',
    'reports.logins_desc': 'Auditoria de sessões interativas, conexões remotas RDP e trocas de operador.',
    'reports.logins_count': '{count} sessões registradas',
    'reports.no_logins': 'Nenhum evento de login registrado para o escopo selecionado.',

    // Column Headers
    'col.machine': 'Máquina',
    'col.os_edition': 'Edição do Windows',
    'col.license_status': 'Status de Licença',
    'col.partial_key': 'Chave Parcial',
    'col.last_seen': 'Último Acesso',
    'col.software': 'Software',
    'col.version': 'Versão',
    'col.publisher': 'Fabricante',
    'col.category': 'Categoria',
    'col.domain': 'Domínio / Host',
    'col.user_operator': 'Usuário / Operador',
    'col.session_type': 'Tipo de Sessão',
    'col.datetime': 'Data e Hora',
    'col.status': 'Status',
    'status.connected_now': '● Conectado Agora',
    'status.ended': 'Encerrado',
    'status.last_active': 'Última Sessão',

    // Inventory & Hardware
    'inv.tab_overview': 'Visão Geral',
    'inv.tab_hardware': 'Hardware',
    'inv.tab_network': 'Rede',
    'inv.tab_software': 'Software',
    'inv.tab_license': 'Licenças & Ativações',
    'inv.tab_logins': 'Histórico de Logins',
    'inv.system_info': 'Sistema Operacional',
    'inv.processor': 'Processador (CPU)',
    'inv.ram_memory': 'Memória RAM',
    'inv.motherboard_bios': 'Placa-Mãe & BIOS',
    'inv.storage_disks': 'Armazenamento & Partições',
    'inv.gpu_cards': 'Placa de Vídeo (GPU)',
    'inv.network_connectivity': 'Rede & Conectividade',
    'inv.windows_license': 'Licença do Windows',
    'inv.uptime_title': 'Tempo de Atividade (Uptime)',
    'inv.uptime_desc': 'Diagnóstico contínuo do ciclo de vida da máquina e integridade de memória',
    'inv.uptime_healthy': 'Excelente (Estável)',
    'inv.uptime_healthy_desc': 'Sistema reiniciado recentemente. Caches limpos e pools de memória saudáveis.',
    'inv.uptime_normal': 'Normal / Regular',
    'inv.uptime_normal_desc': 'Operação dentro dos padrões recomendados pela engenharia.',
    'inv.uptime_warning': 'Atenção (Recomendado Reiniciar)',
    'inv.uptime_warning_desc': 'Acúmulo de fragmentação de memória não-paginável e handles órfãos. Recomendado reiniciar fora do expediente.',
    'inv.uptime_critical': 'Crítico (Alto Risco de Degradação)',
    'inv.uptime_critical_desc': 'Máquina ligada há mais de 14 dias contínuos. Alto risco de travamentos e degradação de performance.',
    'inv.wired_network': '🔌 Rede Cabeada (Ethernet)',
    'inv.wireless_network': '📶 Rede Sem Fio (Wi-Fi)',
    'inv.vpn_network': '🔒 Conexão Virtual / VPN',
    'inv.active_connection': '⭐ Conexão Principal Ativa',
    'inv.restart_agent': 'Reiniciar agente',
    'inv.restart_machine': 'Reiniciar Máquina (Windows)',
    'inv.terminal': 'Terminal',
    'inv.ram_slot': 'Slot de Memória',
    'inv.bios_date': 'Data da BIOS',
    'inv.bios_serial': 'Serial da BIOS',
    'inv.mb_serial': 'Serial da Placa-Mãe',
  },
  en: {
    // Nav
    'nav.dashboard': 'Machines',
    'nav.inventory': 'Inventory',
    'nav.telemetry': 'Telemetry',
    'nav.ai': 'Predictive AI',
    'nav.policies': 'Policies',
    'nav.deploys': 'Deploy',
    'nav.reports': 'Reports',
    'nav.audit': 'Audit',
    'nav.scripts': 'Scripts',
    'nav.patches': 'Patches',
    'nav.map': 'Map',
    'nav.processes': 'Processes',
    'nav.resilience': 'Resilience',
    'nav.rdp': 'Remote Access',
    'nav.settings': 'Settings',
    'nav.client_settings': 'Preferences',
    'nav.admin_settings': 'Admin Panel',
    'nav.download_agent': 'Install Windows Agent',
    'nav.desktop_app': 'Spektr Desktop App',

    // Status
    'status.online': 'Online',
    'status.offline': 'Offline',
    'status.warning': 'Warning',
    'status.critical': 'Critical',
    'status.success': 'Success',
    'status.error': 'Error',

    // General UI
    'ui.search': 'Search...',
    'ui.refresh': 'Refresh',
    'ui.export_pdf': 'Export PDF',
    'ui.export_excel': 'Export Excel (XLSX)',
    'ui.export_csv': 'Export CSV',
    'ui.save': 'Save Changes',
    'ui.cancel': 'Cancel',
    'ui.delete': 'Delete',
    'ui.edit': 'Edit',
    'ui.loading': 'Loading...',
    'ui.all_machines': 'All Devices',
    'ui.by_group': 'By Device Group',
    'ui.by_machine': 'Specific Device',
    'ui.scope': 'Report Scope',
    'ui.period': 'Period',
    'ui.connected_now': 'Connected Now',
    'ui.last_seen': 'Last Seen',
    'ui.theme_dark': 'Dark Mode',
    'ui.theme_light': 'Light Mode',
    'ui.check_updates': 'Check for Updates',
    'ui.up_to_date': 'Up to date',
    'ui.update_available': 'Update available',
    'ui.logout': 'Sign Out',
    'ui.desktop_installed': 'Desktop App Active',

    // Dashboard
    'dash.active_machines': 'Active Devices',
    'dash.inactive_machines': 'Inactive Devices',
    'dash.groups': 'Groups',
    'dash.alerts': 'Alerts',
    'dash.install_agent': 'Install Agent',
    'dash.new_group': 'New Group',
    'dash.edit_group': 'Edit Group',
    'dash.filter_by_group': 'Filter by group:',
    'dash.all': 'All',
    'dash.col_status': 'Status',
    'dash.col_hostname': 'Hostname',
    'dash.col_groups': 'Groups',
    'dash.col_system': 'System',
    'dash.col_cpu': 'CPU',
    'dash.col_ram': 'RAM',
    'dash.col_last_seen': 'Last Access',
    'dash.col_actions': 'Actions',

    // Map
    'map.title': 'Device Map',
    'map.subtitle': 'Geographic location — GPS · Group · IP',
    'map.pin_exact': 'Set exact location (I am here)',
    'map.set_manual': 'Set Coordinates Manually',
    'map.legend': 'Legend',
    'map.by_country': 'By country',

    // Reports Tabs & Sections
    'reports.title': 'Reports & Analytics',
    'reports.subtitle': 'Dynamic fleet metrics, charts and exports',
    'reports.overview': 'Overview',
    'reports.telemetry': 'Telemetry',
    'reports.inventory': 'Inventory',
    'reports.rankings': 'Rankings',
    'reports.compare': 'Comparison',
    'reports.history': 'History',
    'reports.licenses': 'Software Licenses',
    'reports.logins': 'User Login History',
    'reports.os_licenses': 'Operating System Licenses (Windows)',
    'reports.total_machines': 'Total: {count} devices',
    'reports.no_licenses': 'No license data in the selected scope.',
    'reports.software_installed_title': 'Installed Software, Office, Antivirus & Commercial',
    'reports.software_search_ph': 'Filter by name, machine, publisher...',
    'reports.software_count': '{filtered} of {total} cataloged software',
    'reports.no_software': 'No software cataloged for this scope.',
    'reports.logins_title': 'User & Login History (Shared & Physical Devices)',
    'reports.logins_desc': 'Audit of interactive sessions, remote RDP connections and operator switches.',
    'reports.logins_count': '{count} sessions recorded',
    'reports.no_logins': 'No login events recorded for the selected scope.',

    // Column Headers
    'col.machine': 'Device',
    'col.os_edition': 'Windows Edition',
    'col.license_status': 'License Status',
    'col.partial_key': 'Partial Key',
    'col.last_seen': 'Last Access',
    'col.software': 'Software',
    'col.version': 'Version',
    'col.publisher': 'Publisher',
    'col.category': 'Category',
    'col.domain': 'Domain / Host',
    'col.user_operator': 'User / Operator',
    'col.session_type': 'Session Type',
    'col.datetime': 'Date & Time',
    'col.status': 'Status',
    'status.connected_now': '● Connected Now',
    'status.ended': 'Closed',
    'status.last_active': 'Last Session',

    // Inventory & Hardware
    'inv.tab_overview': 'Overview',
    'inv.tab_hardware': 'Hardware',
    'inv.tab_network': 'Network',
    'inv.tab_software': 'Software',
    'inv.tab_license': 'Licenses & Activations',
    'inv.tab_logins': 'Login History',
    'inv.system_info': 'Operating System',
    'inv.processor': 'Processor (CPU)',
    'inv.ram_memory': 'RAM Memory',
    'inv.motherboard_bios': 'Motherboard & BIOS',
    'inv.storage_disks': 'Storage & Partitions',
    'inv.gpu_cards': 'Graphics Card (GPU)',
    'inv.network_connectivity': 'Network & Connectivity',
    'inv.windows_license': 'Windows License',
    'inv.uptime_title': 'System Uptime',
    'inv.uptime_desc': 'Continuous lifecycle health check and memory integrity diagnostics',
    'inv.uptime_healthy': 'Healthy (Stable)',
    'inv.uptime_healthy_desc': 'System rebooted recently. Memory pools and caches are clean.',
    'inv.uptime_normal': 'Normal / Regular',
    'inv.uptime_normal_desc': 'Operation within standard operating engineering thresholds.',
    'inv.uptime_warning': 'Warning (Reboot Recommended)',
    'inv.uptime_warning_desc': 'Accumulation of non-paged memory fragmentation and orphan handles. Reboot after work hours.',
    'inv.uptime_critical': 'Critical (High Degradation Risk)',
    'inv.uptime_critical_desc': 'Machine active for over 14 consecutive days. High risk of crashes and performance degradation.',
    'inv.wired_network': '🔌 Wired Network (Ethernet)',
    'inv.wireless_network': '📶 Wireless Network (Wi-Fi)',
    'inv.vpn_network': '🔒 Virtual Connection / VPN',
    'inv.active_connection': '⭐ Active Primary Connection',
    'inv.restart_agent': 'Restart agent',
    'inv.restart_machine': 'Reboot Machine (Windows)',
    'inv.terminal': 'Terminal',
    'inv.ram_slot': 'Memory Slot',
    'inv.bios_date': 'BIOS Date',
    'inv.bios_serial': 'BIOS Serial',
    'inv.mb_serial': 'Motherboard Serial',
  },
  es: {
    // Nav
    'nav.dashboard': 'Equipos',
    'nav.inventory': 'Inventario',
    'nav.telemetry': 'Telemetría',
    'nav.ai': 'IA Predictiva',
    'nav.policies': 'Políticas',
    'nav.deploys': 'Deploy',
    'nav.reports': 'Informes',
    'nav.audit': 'Auditoría',
    'nav.scripts': 'Scripts',
    'nav.patches': 'Parches',
    'nav.map': 'Mapa',
    'nav.processes': 'Procesos',
    'nav.resilience': 'Resiliencia',
    'nav.rdp': 'Acceso Remoto',
    'nav.settings': 'Configuración',
    'nav.client_settings': 'Preferencias',
    'nav.admin_settings': 'Panel de Administración',
    'nav.download_agent': 'Instalar Agente Windows',
    'nav.desktop_app': 'App Desktop Spektr',

    // Status
    'status.online': 'En línea',
    'status.offline': 'Desconectado',
    'status.warning': 'Advertencia',
    'status.critical': 'Crítico',
    'status.success': 'Éxito',
    'status.error': 'Error',

    // General UI
    'ui.search': 'Buscar...',
    'ui.refresh': 'Actualizar',
    'ui.export_pdf': 'Exportar PDF',
    'ui.export_excel': 'Exportar Excel (XLSX)',
    'ui.export_csv': 'Exportar CSV',
    'ui.save': 'Guardar Cambios',
    'ui.cancel': 'Cancelar',
    'ui.delete': 'Eliminar',
    'ui.edit': 'Editar',
    'ui.loading': 'Cargando...',
    'ui.all_machines': 'Todos los Dispositivos',
    'ui.by_group': 'Por Grupo de Equipos',
    'ui.by_machine': 'Dispositivo Específico',
    'ui.scope': 'Alcance del Informe',
    'ui.period': 'Período',
    'ui.connected_now': 'Conectado Ahora',
    'ui.last_seen': 'Visto por última vez',
    'ui.theme_dark': 'Modo Oscuro',
    'ui.theme_light': 'Modo Claro',
    'ui.check_updates': 'Buscar Actualizaciones',
    'ui.up_to_date': 'Versión actualizada',
    'ui.update_available': 'Actualización disponible',
    'ui.logout': 'Cerrar Sesión',
    'ui.desktop_installed': 'Modo Desktop Activo',

    // Dashboard
    'dash.active_machines': 'Equipos Activos',
    'dash.inactive_machines': 'Equipos Inactivos',
    'dash.groups': 'Grupos',
    'dash.alerts': 'Alertas',
    'dash.install_agent': 'Instalar Agente',
    'dash.new_group': 'Nuevo Grupo',
    'dash.edit_group': 'Editar Grupo',
    'dash.filter_by_group': 'Filtrar por grupo:',
    'dash.all': 'Todos',
    'dash.col_status': 'Estado',
    'dash.col_hostname': 'Hostname',
    'dash.col_groups': 'Grupos',
    'dash.col_system': 'Sistema',
    'dash.col_cpu': 'CPU',
    'dash.col_ram': 'RAM',
    'dash.col_last_seen': 'Último Acceso',
    'dash.col_actions': 'Acciones',

    // Map
    'map.title': 'Mapa de Dispositivos',
    'map.subtitle': 'Ubicación geográfica — GPS · Grupo · IP',
    'map.pin_exact': 'Fijar ubicación exacta (estoy aquí)',
    'map.set_manual': 'Definir Coordenadas Manualmente',
    'map.legend': 'Leyenda',
    'map.by_country': 'Por país',

    // Reports Tabs & Sections
    'reports.title': 'Informes & Analytics',
    'reports.subtitle': 'Indicadores dinámicos, gráficos y exportaciones del parque',
    'reports.overview': 'Visión General',
    'reports.telemetry': 'Telemetría',
    'reports.inventory': 'Inventario',
    'reports.rankings': 'Rankings',
    'reports.compare': 'Comparativo',
    'reports.history': 'Historial',
    'reports.licenses': 'Licencias de Software',
    'reports.logins': 'Historial de Inicios de Sesión',
    'reports.os_licenses': 'Licencias de Sistema Operativo (Windows)',
    'reports.total_machines': 'Total: {count} dispositivos',
    'reports.no_licenses': 'No hay datos de licencia en el alcance seleccionado.',
    'reports.software_installed_title': 'Software Instalado, Office, Antivirus y Comercial',
    'reports.software_search_ph': 'Filtrar por nombre, equipo, fabricante...',
    'reports.software_count': '{filtered} de {total} software catalogados',
    'reports.no_software': 'No hay software catalogado para este alcance.',
    'reports.logins_title': 'Historial de Inicios de Sesión y Usuarios',
    'reports.logins_desc': 'Auditoría de sesiones interactivas, conexiones RDP y cambios de operador.',
    'reports.logins_count': '{count} sesiones registradas',
    'reports.no_logins': 'No hay eventos de inicio de sesión registrados.',

    // Column Headers
    'col.machine': 'Dispositivo',
    'col.os_edition': 'Edición de Windows',
    'col.license_status': 'Estado de Licencia',
    'col.partial_key': 'Clave Parcial',
    'col.last_seen': 'Último Acceso',
    'col.software': 'Software',
    'col.version': 'Versión',
    'col.publisher': 'Fabricante',
    'col.category': 'Categoría',
    'col.domain': 'Dominio / Host',
    'col.user_operator': 'Usuario / Operador',
    'col.session_type': 'Tipo de Sesión',
    'col.datetime': 'Fecha y Hora',
    'col.status': 'Estado',
    'status.connected_now': '● Conectado Ahora',
    'status.ended': 'Cerrado',
    'status.last_active': 'Última Sesión',

    // Inventory & Hardware
    'inv.tab_overview': 'Visión General',
    'inv.tab_hardware': 'Hardware',
    'inv.tab_network': 'Red',
    'inv.tab_software': 'Software',
    'inv.tab_license': 'Licencias y Activaciones',
    'inv.tab_logins': 'Historial de Inicios de Sesión',
    'inv.system_info': 'Sistema Operativo',
    'inv.processor': 'Procesador (CPU)',
    'inv.ram_memory': 'Memoria RAM',
    'inv.motherboard_bios': 'Placa Base y BIOS',
    'inv.storage_disks': 'Almacenamiento y Particiones',
    'inv.gpu_cards': 'Tarjeta Gráfica (GPU)',
    'inv.network_connectivity': 'Red y Conectividad',
    'inv.windows_license': 'Licencia de Windows',
    'inv.uptime_title': 'Tiempo de Actividad (Uptime)',
    'inv.uptime_desc': 'Diagnóstico continuo del ciclo de vida del equipo e integridad de memoria',
    'inv.uptime_healthy': 'Excelente (Estable)',
    'inv.uptime_healthy_desc': 'Sistema reiniciado recientemente. Caches limpios y memoria saludable.',
    'inv.uptime_normal': 'Normal / Regular',
    'inv.uptime_normal_desc': 'Operación dentro de los estándares recomendados de ingeniería.',
    'inv.uptime_warning': 'Atención (Se recomienda reiniciar)',
    'inv.uptime_warning_desc': 'Acumulación de fragmentación de memoria y procesos huérfanos. Se recomienda reiniciar fuera del horario.',
    'inv.uptime_critical': 'Crítico (Alto riesgo de degradación)',
    'inv.uptime_critical_desc': 'Equipo encendido durante más de 14 días continuos. Alto riesgo de bloqueos y lentitud.',
    'inv.wired_network': '🔌 Red Cableada (Ethernet)',
    'inv.wireless_network': '📶 Red Inalámbrica (Wi-Fi)',
    'inv.vpn_network': '🔒 Conexión Virtual / VPN',
    'inv.active_connection': '⭐ Conexión Principal Activa',
    'inv.restart_agent': 'Reiniciar agente',
    'inv.restart_machine': 'Reiniciar Equipo (Windows)',
    'inv.terminal': 'Terminal',
    'inv.ram_slot': 'Ranura de Memoria',
    'inv.bios_date': 'Fecha de la BIOS',
    'inv.bios_serial': 'Serial de la BIOS',
    'inv.mb_serial': 'Serial de la Placa Base',
  },
};

const I18nContext = createContext<I18nContextType | null>(null);

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocaleState] = useState<Language>('pt');

  useEffect(() => {
    try {
      const saved = localStorage.getItem('spektr_locale') as Language;
      if (saved && (saved === 'pt' || saved === 'en' || saved === 'es')) {
        setLocaleState(saved);
        return;
      }
      // Detecção automática por navegador / fuso
      const navLang = (navigator.language || '').toLowerCase();
      if (navLang.startsWith('es')) {
        setLocaleState('es');
      } else if (navLang.startsWith('en')) {
        setLocaleState('en');
      } else {
        setLocaleState('pt');
      }
    } catch {}
  }, []);

  const setLocale = (lang: Language) => {
    setLocaleState(lang);
    try {
      localStorage.setItem('spektr_locale', lang);
    } catch {}
  };

  const currency: Currency = locale === 'pt' ? 'BRL' : locale === 'es' ? 'EUR' : 'USD';
  const currencySymbol = locale === 'pt' ? 'R$' : locale === 'es' ? '€' : '$';

  const t = (key: string, fallback?: string): string => {
    return DICTIONARY[locale]?.[key] || DICTIONARY['pt']?.[key] || fallback || key;
  };

  const formatCurrency = (val: number): string => {
    try {
      if (locale === 'pt') {
        return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(val);
      }
      if (locale === 'es') {
        return new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' }).format(val);
      }
      return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(val);
    } catch {
      return `${currencySymbol} ${val.toFixed(2)}`;
    }
  };

  return (
    <I18nContext.Provider value={{ locale, setLocale, currency, currencySymbol, t, formatCurrency }}>
      {children}
    </I18nContext.Provider>
  );
}

export function useI18n() {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    return {
      locale: 'pt' as Language,
      setLocale: () => {},
      currency: 'BRL' as Currency,
      currencySymbol: 'R$',
      t: (k: string, fb?: string) => fb || k,
      formatCurrency: (v: number) => `R$ ${v.toFixed(2)}`,
    };
  }
  return ctx;
}
