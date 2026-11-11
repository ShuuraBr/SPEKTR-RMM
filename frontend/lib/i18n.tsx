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
    'nav.dashboard': 'Visão Geral',
    'nav.inventory': 'Inventário & Máquinas',
    'nav.map': 'Mapa de Dispositivos',
    'nav.rdp': 'Acesso Remoto RDP',
    'nav.terminal': 'Terminal Interativo',
    'nav.processes': 'Processos & Tarefas',
    'nav.policies': 'Políticas & Alertas',
    'nav.deploys': 'Deploys & Instalações',
    'nav.scripts': 'Automação & Scripts',
    'nav.patches': 'Gerenciamento de Patches',
    'nav.ai': 'IA Preditiva & Heurística',
    'nav.reports': 'Relatórios & Analytics',
    'nav.audit': 'Trilha de Auditoria',
    'nav.settings': 'Configurações',
    'nav.client_settings': 'Preferências do Cliente',
    'nav.admin_settings': 'Super Admin Master',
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

    // Reports Tabs
    'reports.overview': 'Visão Geral',
    'reports.telemetry': 'Telemetria',
    'reports.inventory': 'Inventário',
    'reports.rankings': 'Rankings',
    'reports.compare': 'Comparativo',
    'reports.history': 'Histórico',
    'reports.licenses': 'Licenças de Software',
    'reports.logins': 'Histórico de Logins',
  },
  en: {
    // Nav
    'nav.dashboard': 'Overview Dashboard',
    'nav.inventory': 'Inventory & Devices',
    'nav.map': 'Device Geolocation Map',
    'nav.rdp': 'Remote Desktop Access',
    'nav.terminal': 'Interactive Terminal',
    'nav.processes': 'Processes & Tasks',
    'nav.policies': 'Policies & Alert Rules',
    'nav.deploys': 'Deployments & Packages',
    'nav.scripts': 'Automation Scripts',
    'nav.patches': 'Patch Management',
    'nav.ai': 'Predictive AI Heuristics',
    'nav.reports': 'Reports & Analytics',
    'nav.audit': 'Audit Trail & Compliance',
    'nav.settings': 'Settings',
    'nav.client_settings': 'Client Preferences',
    'nav.admin_settings': 'Master Super Admin',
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
    'ui.period': 'Timeframe',
    'ui.connected_now': 'Connected Now',
    'ui.last_seen': 'Last seen',

    // Reports Tabs
    'reports.overview': 'Overview',
    'reports.telemetry': 'Telemetry',
    'reports.inventory': 'Inventory',
    'reports.rankings': 'Rankings',
    'reports.compare': 'Comparison',
    'reports.history': 'History',
    'reports.licenses': 'Software Licenses',
    'reports.logins': 'User Login History',
  },
  es: {
    // Nav
    'nav.dashboard': 'Panel General',
    'nav.inventory': 'Inventario y Dispositivos',
    'nav.map': 'Mapa de Dispositivos',
    'nav.rdp': 'Acceso Remoto RDP',
    'nav.terminal': 'Terminal Interactivo',
    'nav.processes': 'Procesos y Tareas',
    'nav.policies': 'Políticas y Alertas',
    'nav.deploys': 'Despliegues y Paquetes',
    'nav.scripts': 'Automatización y Scripts',
    'nav.patches': 'Gestión de Parches',
    'nav.ai': 'IA Predictiva y Heurística',
    'nav.reports': 'Informes y Analítica',
    'nav.audit': 'Registro de Auditoría',
    'nav.settings': 'Configuración',
    'nav.client_settings': 'Preferencias de Cliente',
    'nav.admin_settings': 'Super Admin Maestro',
    'nav.download_agent': 'Instalar Agente Windows',
    'nav.desktop_app': 'App de Escritorio Spektr',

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

    // Reports Tabs
    'reports.overview': 'Visión General',
    'reports.telemetry': 'Telemetría',
    'reports.inventory': 'Inventario',
    'reports.rankings': 'Rankings',
    'reports.compare': 'Comparativo',
    'reports.history': 'Historial',
    'reports.licenses': 'Licencias de Software',
    'reports.logins': 'Historial de Inicios de Sesión',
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
