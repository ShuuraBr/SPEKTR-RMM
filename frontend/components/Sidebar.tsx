'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { authFetch, getApiBase } from '@/lib/auth';
import PlanModal from './PlanModal';
import { SpektrLogo, SpektrMark } from './SpektrLogo';
import {
  Monitor, Cpu, Activity, Shield, Settings, Zap, Package, Code,
  BarChart2, Globe, MonitorPlay, LogOut, ShieldCheck, FileText,
  Menu, X, Sun, Moon, ChevronLeft, ChevronRight, ChevronDown, RefreshCw,
  HeartPulse, Sliders, Layers, Printer, LifeBuoy, Smartphone
} from 'lucide-react';
import { useEffect, useState } from 'react';
import UpgradeModal from './UpgradeModal';
import { useI18n, Language } from '@/lib/i18n';

const API = process.env.NEXT_PUBLIC_API_URL ?? '';

interface NavItem {
  href: string;
  labelKey: string;
  defaultLabel: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
  feature: string;
  highlight?: boolean;
}

interface NavGroup {
  id: string;
  label: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
  defaultOpen: boolean;
  items: NavItem[];
}

const primaryLinks: NavItem[] = [
  { href: '/',    labelKey: 'nav.dashboard', defaultLabel: 'Máquinas',      icon: Monitor,     feature: 'machines' },
  { href: '/rdp', labelKey: 'nav.rdp',       defaultLabel: 'Acesso Remoto', icon: MonitorPlay, feature: 'rdp', highlight: true },
];

const navGroups: NavGroup[] = [
  {
    id: 'monitoring',
    label: 'Monitoramento',
    icon: Activity,
    defaultOpen: true,
    items: [
      { href: '/inventory', labelKey: 'nav.inventory', defaultLabel: 'Inventário',   icon: Cpu,        feature: 'inventory' },
      { href: '/telemetry', labelKey: 'nav.telemetry', defaultLabel: 'Telemetria',   icon: Activity,   feature: 'telemetry' },
      { href: '/ai',        labelKey: 'nav.ai',        defaultLabel: 'IA Preditiva', icon: Zap,        feature: 'ai'        },
      { href: '/map',       labelKey: 'nav.map',       defaultLabel: 'Mapa',         icon: Globe,      feature: 'map'       },
      { href: '/network',   labelKey: 'nav.network',   defaultLabel: 'Rede & Impr.', icon: Printer,    feature: 'machines'  },
      { href: '/mobile',    labelKey: 'nav.mobile',    defaultLabel: 'Celulares',    icon: Smartphone, feature: 'machines'  },
    ],
  },
  {
    id: 'operations',
    label: 'Operações',
    icon: Layers,
    defaultOpen: true,
    items: [
      { href: '/deploy',    labelKey: 'nav.deploys',   defaultLabel: 'Deploy',    icon: Package,   feature: 'deploy'    },
      { href: '/scripts',   labelKey: 'nav.scripts',   defaultLabel: 'Scripts',   icon: Code,      feature: 'scripts'   },
      { href: '/patches',   labelKey: 'nav.patches',   defaultLabel: 'Patches',   icon: RefreshCw, feature: 'patches'   },
      { href: '/processes', labelKey: 'nav.processes', defaultLabel: 'Processos', icon: Sliders,   feature: 'processes' },
      { href: '/backstage', labelKey: 'nav.backstage', defaultLabel: 'Backstage', icon: Layers,    feature: 'processes' },
    ],
  },
  {
    id: 'support',
    label: 'Suporte & Saúde',
    icon: HeartPulse,
    defaultOpen: false,
    items: [
      { href: '/tickets',    labelKey: 'nav.tickets',    defaultLabel: 'Chamados TI', icon: LifeBuoy,   feature: 'machines'   },
      { href: '/resilience', labelKey: 'nav.resilience', defaultLabel: 'Resiliência', icon: HeartPulse, feature: 'resilience' },
    ],
  },
  {
    id: 'governance',
    label: 'Governança',
    icon: Shield,
    defaultOpen: false,
    items: [
      { href: '/policies', labelKey: 'nav.policies', defaultLabel: 'Políticas',  icon: Shield,    feature: 'usb'     },
      { href: '/reports',  labelKey: 'nav.reports',  defaultLabel: 'Relatórios', icon: BarChart2, feature: 'reports' },
      { href: '/audit',    labelKey: 'nav.audit',    defaultLabel: 'Auditoria',  icon: FileText,  feature: 'audit'   },
    ],
  },
];

const systemLinks: NavItem[] = [
  { href: '/settings', labelKey: 'nav.settings', defaultLabel: 'Configurações', icon: Settings, feature: 'machines' },
];

const DEFAULT_OPEN_GROUPS: Record<string, boolean> = Object.fromEntries(
  navGroups.map((g) => [g.id, g.defaultOpen]),
);

export default function Sidebar() {
  const path   = usePathname();
  const router = useRouter();
  const { locale, setLocale, t } = useI18n();
  const [user, setUser] = useState<any>(null);
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);
  const [features, setFeatures] = useState<string[]>(['machines','inventory','telemetry','map']);
  const [upgradeFeature, setUpgradeFeature] = useState('');
  const [showPlanModal, setShowPlanModal] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [appVersion, setAppVersion] = useState('v2.50.65');

  // Sidebar compact / expand mode
  const [collapsed, setCollapsed] = useState(false);
  // Collapsible nav groups
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>(DEFAULT_OPEN_GROUPS);
  // Dark / Light theme
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  // Desktop app detection
  const [isDesktop, setIsDesktop] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateMsg, setUpdateMsg] = useState('');

  const isActive = (href: string) => {
    if (href === '/') return path === '/';
    return path === href || path.startsWith(href + '/');
  };

  useEffect(() => {
    try {
      const savedCollapsed = localStorage.getItem('spektr_sidebar_collapsed') === 'true';
      setCollapsed(savedCollapsed);

      const savedGroupsRaw = localStorage.getItem('spektr_sidebar_groups');
      if (savedGroupsRaw) {
        const parsed = JSON.parse(savedGroupsRaw);
        if (parsed && typeof parsed === 'object') {
          setOpenGroups((prev) => ({ ...prev, ...parsed }));
        }
      }

      const savedTheme = (localStorage.getItem('spektr_theme') as 'dark'|'light') || 'dark';
      setTheme(savedTheme);
      document.documentElement.classList.toggle('dark', savedTheme === 'dark');
      document.documentElement.classList.toggle('light', savedTheme === 'light');

      const isDesk = typeof window !== 'undefined' && (
        window.location.search.includes('app=desktop') ||
        navigator.userAgent.includes('SpektrDesktop') ||
        localStorage.getItem('spektr_is_desktop') === 'true'
      );
      if (isDesk) {
        setIsDesktop(true);
        localStorage.setItem('spektr_is_desktop', 'true');
      }
    } catch {}
  }, []);

  // Auto-expand the group containing the active route
  useEffect(() => {
    const activeGroup = navGroups.find((g) => g.items.some((item) => isActive(item.href)));
    if (activeGroup) {
      setOpenGroups((prev) => (prev[activeGroup.id] ? prev : { ...prev, [activeGroup.id]: true }));
    }
  }, [path]);

  const toggleGroup = (id: string) => {
    setOpenGroups((prev) => {
      const next = { ...prev, [id]: !prev[id] };
      try {
        localStorage.setItem('spektr_sidebar_groups', JSON.stringify(next));
      } catch {}
      return next;
    });
  };

  const toggleTheme = () => {
    const nextTheme = theme === 'dark' ? 'light' : 'dark';
    setTheme(nextTheme);
    try {
      localStorage.setItem('spektr_theme', nextTheme);
      document.documentElement.classList.toggle('dark', nextTheme === 'dark');
      document.documentElement.classList.toggle('light', nextTheme === 'light');
    } catch {}
  };

  const toggleCollapsed = () => {
    const next = !collapsed;
    setCollapsed(next);
    try {
      localStorage.setItem('spektr_sidebar_collapsed', String(next));
    } catch {}
  };

  const handleCheckUpdate = async () => {
    setCheckingUpdate(true);
    setUpdateMsg('');
    try {
      let r = await fetch(`${API}/api/agent/version`);
      if (!r.ok && API) r = await fetch('/api/agent/version');
      if (r.ok) {
        const d = await r.json();
        const serverVer = d?.version ? `v${d.version}` : appVersion;
        if (serverVer === appVersion) {
          setUpdateMsg(t('ui.up_to_date', 'Versão atualizada!'));
        } else {
          setUpdateMsg(`${t('ui.update_available', 'Atualização')}: ${serverVer}`);
        }
      }
    } catch {
      setUpdateMsg(t('ui.up_to_date', 'Versão atualizada!'));
    } finally {
      setTimeout(() => setCheckingUpdate(false), 600);
      setTimeout(() => setUpdateMsg(''), 4500);
    }
  };

  useEffect(() => {
    const fetchVer = async () => {
      try {
        let r = await fetch(`${API}/api/agent/version`);
        if (!r.ok && API) r = await fetch('/api/agent/version');
        if (r.ok) {
          const d = await r.json();
          if (d?.version) setAppVersion(`v${d.version}`);
        }
      } catch {}
    };
    fetchVer();
  }, []);

  useEffect(() => { setMobileOpen(false); }, [path]);

  useEffect(() => {
    try {
      const u = JSON.parse(localStorage.getItem('spektr_user') ?? 'null');
      if (u) { setUser(u); setIsSuperAdmin(u?.role === 'superadmin'); }
    } catch {}
    const token = localStorage.getItem('spektr_token');
    if (!token) return;
    authFetch('/api/auth/me')
      .then(r => r.ok ? r.json() : null).then(u => {
      if (!u) return;
      setUser(u);
      setIsSuperAdmin(u.role === 'superadmin');
      const all = ['machines','inventory','telemetry','map','terminal','deploy','scripts','patches','usb','rdp','ai','reports','audit','processes','resilience'];
      setFeatures(u.role === 'superadmin' ? all : (u.features?.length ? u.features : ['machines','inventory','telemetry','map']));
      localStorage.setItem('spektr_user', JSON.stringify(u));
    }).catch(() => {});
  }, []);

  const logout = () => {
    localStorage.removeItem('spektr_token');
    localStorage.removeItem('spektr_user');
    localStorage.removeItem('spektr_client');
    document.cookie = 'spektr_token=; path=/; max-age=0';
    router.push('/login');
  };

  const renderNavItem = (item: NavItem, nested = false) => {
    const { href, labelKey, defaultLabel, icon: Icon, feature, highlight } = item;
    const hasAccess = isSuperAdmin || features.includes(feature);
    const active = isActive(href);
    const label = t(labelKey, defaultLabel);

    if (!hasAccess) {
      return (
        <button
          key={href}
          onClick={() => setUpgradeFeature(label)}
          title={collapsed ? `${label} (Requer Upgrade)` : undefined}
          className={`w-full flex items-center rounded-lg text-[13px] text-gray-600 hover:text-gray-500 transition-colors ${
            collapsed ? 'justify-center p-2' : nested ? 'gap-2.5 px-2.5 py-1.5' : 'gap-2.5 px-3 py-2'
          }`}
        >
          <Icon size={nested ? 14 : 16} className="opacity-40 flex-shrink-0"/>
          {!collapsed && <span className="flex-1 text-left truncate">{label}</span>}
          {!collapsed && <Zap size={11} className="text-amber-600 opacity-60"/>}
        </button>
      );
    }

    const activeCls = highlight
      ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40 font-semibold shadow-sm'
      : 'bg-amber-500/15 text-amber-400 font-medium';
    const idleCls = highlight
      ? 'bg-amber-500/10 text-amber-400/90 border border-amber-500/20 hover:bg-amber-500/20 hover:text-amber-300 font-medium'
      : 'text-gray-400 hover:bg-gray-800/80 hover:text-gray-100';

    return (
      <Link
        key={href}
        href={href}
        onClick={() => setMobileOpen(false)}
        title={collapsed ? label : undefined}
        className={`flex items-center rounded-lg transition-colors ${
          nested ? 'text-[13px]' : 'text-sm'
        } ${
          collapsed ? 'justify-center p-2' : nested ? 'gap-2.5 px-2.5 py-1.5' : 'gap-2.5 px-3 py-2'
        } ${active ? activeCls : idleCls}`}
      >
        <Icon size={nested ? 14 : 16} className={`${active || highlight ? 'text-amber-400' : ''} flex-shrink-0`}/>
        {!collapsed && <span className="truncate">{label}</span>}
      </Link>
    );
  };

  return (
    <>
      {/* Mobile top bar */}
      <div className="md:hidden fixed top-0 inset-x-0 z-40 h-14 bg-[#0A0F1E] border-b border-gray-800 flex items-center justify-between px-4">
        <div className="spektr-spectrum-bar absolute top-0 inset-x-0 h-[2px]" />
        <SpektrLogo variant="mobile" />
        <button onClick={() => setMobileOpen(true)} aria-label="Abrir menu"
          className="p-2 -mr-2 text-gray-300 hover:text-white">
          <Menu size={22}/>
        </button>
      </div>

      {mobileOpen && (
        <div className="md:hidden fixed inset-0 z-40 bg-black/60" onClick={() => setMobileOpen(false)}/>
      )}

      <aside className={`${collapsed ? 'w-16' : 'w-64 md:w-60'} bg-[#0A0F1E] border-r border-gray-800/90 flex-col
        fixed md:static inset-y-0 left-0 z-50 flex transition-all duration-200 relative
        ${!mobileOpen ? 'max-md:hidden' : ''}`}>
      <div className="spektr-spectrum-bar h-[2px] w-full shrink-0" />

      {/* Logo — Identidade Visual Spektr RMM v3.0 */}
      <div className={`p-4 border-b border-gray-800/90 flex items-center ${collapsed ? 'justify-center' : 'justify-between'}`}>
        {!collapsed ? (
          <SpektrLogo variant="sidebar" />
        ) : (
          <div title="Spektr RMM — Full Spectrum Control">
            <SpektrMark size={34} />
          </div>
        )}
        <div className="flex items-center gap-1">
          <button
            onClick={toggleCollapsed}
            title={collapsed ? 'Expandir menu' : 'Recolher menu'}
            className="hidden md:flex p-1 text-gray-500 hover:text-amber-400 rounded hover:bg-gray-800 transition-colors"
          >
            {collapsed ? <ChevronRight size={15}/> : <ChevronLeft size={15}/>}
          </button>
          <button onClick={() => setMobileOpen(false)} aria-label="Fechar menu"
            className="md:hidden p-1 text-gray-400 hover:text-white">
            <X size={20}/>
          </button>
        </div>
      </div>

      {/* Hierarchical Nav */}
      <nav aria-label="Navegação principal" className="flex-1 p-2 space-y-2 overflow-y-auto [&::-webkit-scrollbar]:w-1 [&::-webkit-scrollbar-thumb]:bg-gray-800 [&::-webkit-scrollbar-thumb]:rounded-full">
        {upgradeFeature && (
          <UpgradeModal
            currentPlan={user?.plan ?? 'Básico'}
            requiredFeature={upgradeFeature}
            onClose={() => setUpgradeFeature('')}
          />
        )}

        {/* Acesso Rápido (topo) */}
        <div className="space-y-1">
          {primaryLinks.map((item) => renderNavItem(item, false))}
        </div>

        {/* Grupos Hierárquicos */}
        {navGroups.map((group) => {
          const GroupIcon = group.icon;
          const isOpen = !!openGroups[group.id];
          const hasActiveChild = group.items.some((i) => isActive(i.href));

          if (collapsed) {
            return (
              <div key={group.id} className="pt-2 border-t border-gray-800/80 space-y-1">
                {group.items.map((item) => renderNavItem(item, true))}
              </div>
            );
          }

          return (
            <div key={group.id} className="pt-1.5 border-t border-gray-800/60">
              <button
                type="button"
                onClick={() => toggleGroup(group.id)}
                aria-expanded={isOpen}
                className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-[11px] font-semibold uppercase tracking-wider transition-colors ${
                  hasActiveChild
                    ? 'text-amber-400/90 hover:bg-gray-800/50'
                    : 'text-gray-500 hover:text-gray-300 hover:bg-gray-800/40'
                }`}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <GroupIcon size={12} className="flex-shrink-0" />
                  <span className="truncate">{group.label}</span>
                  {hasActiveChild && !isOpen && (
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-400 flex-shrink-0" />
                  )}
                </span>
                <ChevronDown
                  size={13}
                  className={`flex-shrink-0 transition-transform duration-150 ${isOpen ? 'rotate-0' : '-rotate-90'}`}
                />
              </button>

              {isOpen && (
                <div className="mt-1 ml-3 pl-2.5 border-l border-gray-800/80 space-y-0.5">
                  {group.items.map((item) => renderNavItem(item, true))}
                </div>
              )}
            </div>
          );
        })}

        {/* Sistema & Admin */}
        <div className="pt-2 border-t border-gray-800/80 space-y-1">
          {!collapsed && (
            <p className="px-2.5 pb-0.5 text-[10px] font-semibold uppercase tracking-wider text-gray-600">
              Sistema
            </p>
          )}
          {systemLinks.map((item) => renderNavItem(item, false))}

          {isSuperAdmin && (
            <Link
              href="/admin"
              onClick={() => setMobileOpen(false)}
              title={collapsed ? t('nav.admin_settings', 'Painel Admin') : undefined}
              className={`flex items-center rounded-lg text-sm transition-colors ${
                isActive('/admin')
                  ? 'bg-amber-500/20 text-amber-300 font-medium'
                  : 'text-amber-500/80 hover:bg-amber-500/10 hover:text-amber-400'
              } ${collapsed ? 'justify-center p-2' : 'gap-2.5 px-3 py-2'}`}
            >
              <ShieldCheck size={16} className="flex-shrink-0"/>
              {!collapsed && <span className="truncate">{t('nav.admin_settings', 'Painel Admin')}</span>}
            </Link>
          )}
        </div>
      </nav>

      {/* Footer */}
      <div className="p-3 border-t border-gray-800 space-y-2">
        {/* Seletor de Idioma */}
        {!collapsed ? (
          <div className="flex items-center justify-between p-1 bg-gray-950 border border-gray-800 rounded-lg">
            <span className="text-[10px] text-gray-500 font-medium px-1.5 uppercase">🌐 {locale.toUpperCase()}</span>
            <div className="flex items-center gap-0.5">
              {(['pt', 'en', 'es'] as Language[]).map(l => (
                <button
                  key={l}
                  onClick={() => setLocale(l)}
                  className={`px-1.5 py-0.5 text-[10px] rounded font-medium transition-colors ${
                    locale === l ? 'bg-amber-500 text-black font-bold' : 'text-gray-400 hover:text-white'
                  }`}
                >
                  {l === 'pt' ? '🇧🇷 PT' : l === 'en' ? '🇺🇸 EN' : '🇪🇸 ES'}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="flex justify-center">
            <button
              onClick={() => setLocale(locale === 'pt' ? 'en' : locale === 'en' ? 'es' : 'pt')}
              className="p-1.5 rounded-lg bg-gray-950 border border-gray-800 text-[10px] font-bold text-amber-400"
              title={`Idioma atual: ${locale.toUpperCase()} (Clique para alternar)`}
            >
              {locale.toUpperCase()}
            </button>
          </div>
        )}

        {/* Alternador de Tema: Claro / Escuro */}
        <button
          onClick={toggleTheme}
          className="w-full flex items-center justify-center gap-2 p-1.5 bg-gray-800/60 hover:bg-gray-800 border border-gray-700/60 rounded-lg text-xs text-gray-300 transition-colors"
          title={theme === 'dark' ? 'Mudar para Modo Claro' : 'Mudar para Modo Escuro'}
        >
          {theme === 'dark' ? <Sun size={13} className="text-amber-400"/> : <Moon size={13} className="text-blue-400"/>}
          {!collapsed && <span>{theme === 'dark' ? t('ui.theme_light', 'Modo Claro') : t('ui.theme_dark', 'Modo Escuro')}</span>}
        </button>

        {/* Modo App Desktop vs Web */}
        {isDesktop ? (
          <button
            onClick={handleCheckUpdate}
            disabled={checkingUpdate}
            className="w-full flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-lg text-xs bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 font-medium transition-colors disabled:opacity-50"
            title="Verificar atualizações do Spektr Desktop"
          >
            <RefreshCw size={12} className={checkingUpdate ? 'animate-spin' : ''}/>
            {!collapsed && <span className="truncate">{updateMsg || t('ui.check_updates', 'Verificar Atualização')}</span>}
          </button>
        ) : (
          <a
            href={typeof window !== 'undefined' && window.location.hostname.includes('objetivaatacadista.com.br')
              ? 'https://api-spektr.objetivaatacadista.com.br/download/spektr-desktop.exe'
              : (getApiBase() ? `${getApiBase()}/download/spektr-desktop.exe` : '/spektr-desktop.exe')}
            download="spektr-desktop.exe"
            className="w-full flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs bg-amber-500/10 hover:bg-amber-500/20 text-amber-400 border border-amber-500/30 font-medium transition-colors cursor-pointer"
            title="Baixar Spektr RMM Desktop para Windows"
          >
            <Monitor size={12}/> {!collapsed && <span>{t('nav.desktop_app', 'App Desktop Spektr')}</span>}
          </a>
        )}

        {user && !collapsed && (
          <div className="flex items-center gap-2 pt-1">
            <div className="w-6 h-6 bg-amber-500/20 rounded-full flex items-center justify-center flex-shrink-0">
              <span className="text-amber-400 text-xs font-bold">{user.name?.[0]}</span>
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs text-gray-300 truncate font-medium">{user.name}</p>
              <p className="text-[10px] text-gray-500 truncate">{user.role}</p>
            </div>
            {!isSuperAdmin && user.plan && (
              <button onClick={() => setShowPlanModal(true)}
                className="px-1.5 py-0.5 rounded text-[9px] font-semibold hover:opacity-80 transition-opacity"
                style={{background: user.plan==='Premium'?'#f59e0b':user.plan==='Intermediário'?'#3b82f6':'#6b7280', color:'#0a0f1e'}}
                title="Plano">
                {user.plan}
              </button>
            )}
            {!isSuperAdmin && showPlanModal && (
              <PlanModal
                currentPlan={user.plan ?? 'Básico'}
                onClose={() => setShowPlanModal(false)}
                onPlanChanged={(plan, feats) => {
                  setUser((u: any) => ({ ...u, plan }));
                  setFeatures(feats);
                  localStorage.setItem('spektr_user', JSON.stringify({ ...user, plan }));
                }}
              />
            )}
          </div>
        )}

        {!collapsed ? (
          <div className="text-[11px] text-gray-600 truncate">{appVersion} — Spektr RMM</div>
        ) : (
          <div className="text-[9px] text-gray-600 text-center font-mono">{appVersion.replace('v','')}</div>
        )}

        <button onClick={logout}
          title={collapsed ? t('ui.logout', 'Sair da conta') : undefined}
          className={`w-full flex items-center text-xs text-gray-500 hover:text-red-400 transition-colors py-1 ${
            collapsed ? 'justify-center' : 'gap-2'
          }`}>
          <LogOut size={12}/> {!collapsed && <span>{t('ui.logout', 'Sair da conta')}</span>}
        </button>
      </div>
      </aside>
    </>
  );
}
