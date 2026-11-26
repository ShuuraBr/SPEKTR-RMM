'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { authFetch, getApiBase } from '@/lib/auth';
import PlanModal from './PlanModal';
import {
  Monitor, Cpu, Activity, Shield, Settings, Zap, Package, Code,
  BarChart2, Globe, MonitorPlay, LogOut, ShieldCheck, FileText,
  Menu, X, Sun, Moon, ChevronLeft, ChevronRight, RefreshCw,
  HeartPulse, Sliders
} from 'lucide-react';
import { useEffect, useState } from 'react';
import UpgradeModal from './UpgradeModal';
import { useI18n, Language } from '@/lib/i18n';

const API = process.env.NEXT_PUBLIC_API_URL ?? '';

const links = [
  { href: '/',          labelKey: 'nav.dashboard',  defaultLabel: 'Máquinas',      icon: Monitor,     feature: 'machines'   },
  { href: '/inventory', labelKey: 'nav.inventory',  defaultLabel: 'Inventário',    icon: Cpu,         feature: 'inventory'  },
  { href: '/telemetry', labelKey: 'nav.telemetry',  defaultLabel: 'Telemetria',    icon: Activity,    feature: 'telemetry'  },
  { href: '/ai',        labelKey: 'nav.ai',         defaultLabel: 'IA Preditiva',  icon: Zap,         feature: 'ai'         },
  { href: '/policies',  labelKey: 'nav.policies',   defaultLabel: 'Políticas',     icon: Shield,      feature: 'usb'        },
  { href: '/deploy',    labelKey: 'nav.deploys',    defaultLabel: 'Deploy',        icon: Package,     feature: 'deploy'     },
  { href: '/reports',   labelKey: 'nav.reports',    defaultLabel: 'Relatórios',    icon: BarChart2,   feature: 'reports'    },
  { href: '/audit',     labelKey: 'nav.audit',      defaultLabel: 'Auditoria',     icon: FileText,    feature: 'audit'      },
  { href: '/scripts',   labelKey: 'nav.scripts',    defaultLabel: 'Scripts',       icon: Code,        feature: 'scripts'    },
  { href: '/patches',   labelKey: 'nav.patches',    defaultLabel: 'Patches',       icon: RefreshCw,   feature: 'patches'    },
  { href: '/map',       labelKey: 'nav.map',        defaultLabel: 'Mapa',          icon: Globe,       feature: 'map'        },
  { href: '/processes',  labelKey: 'nav.processes',  defaultLabel: 'Processos',     icon: Sliders,     feature: 'processes'  },
  { href: '/resilience', labelKey: 'nav.resilience', defaultLabel: 'Resiliência',   icon: HeartPulse,  feature: 'resilience' },
  { href: '/rdp',        labelKey: 'nav.rdp',        defaultLabel: 'Acesso Remoto', icon: MonitorPlay, feature: 'rdp'        },
  { href: '/settings',  labelKey: 'nav.settings',   defaultLabel: 'Configurações', icon: Settings,    feature: 'machines'   },
];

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
  const [appVersion, setAppVersion] = useState('v2.50.45');

  // Sidebar compact / expand mode
  const [collapsed, setCollapsed] = useState(false);
  // Dark / Light theme
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  // Desktop app detection
  const [isDesktop, setIsDesktop] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateMsg, setUpdateMsg] = useState('');

  useEffect(() => {
    try {
      const savedCollapsed = localStorage.getItem('spektr_sidebar_collapsed') === 'true';
      setCollapsed(savedCollapsed);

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

  const isActive = (href: string) => {
    if (href === '/') return path === '/';
    return path === href || path.startsWith(href + '/');
  };

  return (
    <>
      {/* Mobile top bar */}
      <div className="md:hidden fixed top-0 inset-x-0 z-40 h-14 bg-gray-900 border-b border-gray-800 flex items-center justify-between px-4">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-amber-500/20 border border-amber-500/40 flex items-center justify-center shrink-0">
            <Zap size={15} className="text-amber-400 fill-amber-400/20" />
          </div>
          <span className="text-lg font-black tracking-wider text-white">SPEKTR</span>
          <span className="text-[9px] font-bold tracking-widest uppercase px-1.5 py-0.5 rounded border border-amber-500/40 text-amber-400 bg-amber-500/10">
            RMM
          </span>
        </div>
        <button onClick={() => setMobileOpen(true)} aria-label="Abrir menu"
          className="p-2 -mr-2 text-gray-300 hover:text-white">
          <Menu size={22}/>
        </button>
      </div>

      {mobileOpen && (
        <div className="md:hidden fixed inset-0 z-40 bg-black/60" onClick={() => setMobileOpen(false)}/>
      )}

      <aside className={`${collapsed ? 'w-16' : 'w-64 md:w-56'} bg-gray-900 border-r border-gray-800 flex-col
        fixed md:static inset-y-0 left-0 z-50 flex transition-all duration-200
        ${!mobileOpen ? 'max-md:hidden' : ''}`}>

      {/* Logo — Padronizado com Raio em Âmbar */}
      <div className={`p-4 border-b border-gray-800 flex items-center ${collapsed ? 'justify-center' : 'justify-between'}`}>
        {!collapsed ? (
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-amber-500/20 border border-amber-500/40 flex items-center justify-center shrink-0">
              <Zap size={18} className="text-amber-400 fill-amber-400/20" />
            </div>
            <div className="flex items-center gap-1.5">
              <span className="text-xl font-black tracking-wider text-white">SPEKTR</span>
              <span className="text-[10px] font-bold tracking-widest uppercase px-1.5 py-0.5 rounded-md border border-amber-500/40 text-amber-400 bg-amber-500/10">
                RMM
              </span>
            </div>
          </div>
        ) : (
          <div className="w-9 h-9 rounded-lg bg-amber-500/20 border border-amber-500/40 flex items-center justify-center" title="Spektr RMM Platform">
            <Zap size={20} className="text-amber-400 fill-amber-400/20" />
          </div>
        )}
        <div className="flex items-center gap-1">
          <button
            onClick={toggleCollapsed}
            title={collapsed ? "Expandir menu" : "Recolher menu"}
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

      {/* Nav */}
      <nav className="flex-1 p-2 space-y-1 overflow-y-auto">
        {upgradeFeature && (
          <UpgradeModal
            currentPlan={user?.plan ?? 'Básico'}
            requiredFeature={upgradeFeature}
            onClose={() => setUpgradeFeature('')}
          />
        )}
        {links.map(({ href, labelKey, defaultLabel, icon: Icon, feature }: any) => {
          const hasAccess = isSuperAdmin || features.includes(feature);
          const active = isActive(href);
          const label = t(labelKey, defaultLabel);
          if (!hasAccess) {
            return (
              <button
                key={href}
                onClick={() => setUpgradeFeature(label)}
                title={collapsed ? `${label} (Requer Upgrade)` : undefined}
                className={`w-full flex items-center rounded-lg text-sm text-gray-600 hover:text-gray-500 transition-colors ${
                  collapsed ? 'justify-center p-2.5' : 'gap-2.5 px-3 py-2'
                }`}
              >
                <Icon size={16} className="opacity-40 flex-shrink-0"/>
                {!collapsed && <span className="flex-1 text-left truncate">{label}</span>}
                {!collapsed && <Zap size={11} className="text-amber-600 opacity-60"/>}
              </button>
            );
          }
          return (
            <Link
              key={href}
              href={href}
              onClick={() => setMobileOpen(false)}
              title={collapsed ? label : undefined}
              className={`flex items-center rounded-lg text-sm transition-colors ${
                collapsed ? 'justify-center p-2.5' : 'gap-3 px-3 py-2'
              } ${
                active
                  ? 'bg-amber-500/20 text-amber-400 font-medium'
                  : 'text-gray-400 hover:bg-gray-800 hover:text-gray-100'
              }`}
            >
              <Icon size={16} className={`${active ? 'text-amber-400' : ''} flex-shrink-0`}/>
              {!collapsed && <span className="truncate">{label}</span>}
            </Link>
          );
        })}

        {/* SuperAdmin link */}
        {isSuperAdmin && (
          <div className="pt-2 mt-2 border-t border-gray-800">
            <Link
              href="/admin"
              onClick={() => setMobileOpen(false)}
              title={collapsed ? t('nav.admin_settings', 'Painel Admin') : undefined}
              className={`flex items-center rounded-lg text-sm transition-colors text-amber-500/70 hover:bg-amber-500/10 hover:text-amber-400 ${
                collapsed ? 'justify-center p-2.5' : 'gap-3 px-3 py-2'
              }`}
            >
              <ShieldCheck size={16} className="flex-shrink-0"/>
              {!collapsed && <span className="truncate">{t('nav.admin_settings', 'Painel Admin')}</span>}
            </Link>
          </div>
        )}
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
          className={`w-full flex items-center justify-center gap-2 p-1.5 bg-gray-800/60 hover:bg-gray-800 border border-gray-700/60 rounded-lg text-xs text-gray-300 transition-colors`}
          title={theme === 'dark' ? 'Mudar para Modo Claro' : 'Mudar para Modo Escuro'}
        >
          {theme === 'dark' ? <Sun size={13} className="text-amber-400"/> : <Moon size={13} className="text-blue-400"/>}
          {!collapsed && <span>{theme === 'dark' ? t('ui.theme_light', 'Modo Claro') : t('ui.theme_dark', 'Modo Escuro')}</span>}
        </button>

        {/* Modo App Desktop vs Web: Se estiver no app desktop, oculta o download e exibe verificar atualizações */}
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
            {user.plan && (
              <button onClick={() => setShowPlanModal(true)}
                className="px-1.5 py-0.5 rounded text-[9px] font-semibold hover:opacity-80 transition-opacity"
                style={{background: user.plan==='Premium'?'#f59e0b':user.plan==='Intermediário'?'#3b82f6':'#6b7280', color:'#0a0f1e'}}
                title="Plano">
                {user.plan}
              </button>
            )}
            {showPlanModal && (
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
