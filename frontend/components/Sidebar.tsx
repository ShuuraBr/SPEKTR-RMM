'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { authFetch } from '@/lib/auth';
import PlanModal from './PlanModal';
import { Monitor, Cpu, Activity, Shield, Settings, Zap, Package, Code, BarChart2, Globe, MonitorPlay, LogOut, ShieldCheck, FileText, Menu, X, Download } from 'lucide-react';
import { useEffect, useState } from 'react';
import UpgradeModal from './UpgradeModal';
import { useI18n, Language } from '@/lib/i18n';

const API = process.env.NEXT_PUBLIC_API_URL ?? '';

const links = [
  { href: '/',          labelKey: 'nav.dashboard',  defaultLabel: 'Máquinas',      icon: Monitor,     feature: 'machines'   },
  { href: '/inventory', labelKey: 'nav.inventory',  defaultLabel: 'Inventário',    icon: Cpu,         feature: 'inventory'  },
  { href: '/telemetry', labelKey: 'nav.inventory',  defaultLabel: 'Telemetria',    icon: Activity,    feature: 'telemetry'  },
  { href: '/ai',        labelKey: 'nav.ai',         defaultLabel: 'IA Preditiva',  icon: Zap,         feature: 'ai'         },
  { href: '/policies',  labelKey: 'nav.policies',   defaultLabel: 'Políticas',     icon: Shield,      feature: 'usb'        },
  { href: '/deploy',    labelKey: 'nav.deploys',    defaultLabel: 'Deploy',        icon: Package,     feature: 'deploy'     },
  { href: '/reports',   labelKey: 'nav.reports',    defaultLabel: 'Relatórios',    icon: BarChart2,   feature: 'reports'    },
  { href: '/audit',     labelKey: 'nav.audit',      defaultLabel: 'Auditoria',     icon: FileText,    feature: 'audit'      },
  { href: '/scripts',   labelKey: 'nav.scripts',    defaultLabel: 'Scripts',       icon: Code,        feature: 'scripts'    },
  { href: '/patches',   labelKey: 'nav.patches',    defaultLabel: 'Patches',       icon: Shield,      feature: 'patches'    },
  { href: '/map',       labelKey: 'nav.map',        defaultLabel: 'Mapa',          icon: Globe,       feature: 'map'        },
  { href: '/processes',  labelKey: 'nav.processes',  defaultLabel: 'Processos',     icon: Activity,    feature: 'processes'  },
  { href: '/resilience', labelKey: 'nav.policies',   defaultLabel: 'Resiliência',   icon: Shield,      feature: 'resilience' },
  { href: '/rdp',        labelKey: 'nav.rdp',        defaultLabel: 'Acesso Visual', icon: MonitorPlay, feature: 'rdp'        },
  { href: '/settings',  labelKey: 'nav.settings',   defaultLabel: 'Config',        icon: Settings,    feature: 'machines'   },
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

  // Close the drawer on route change (link tap) so it doesn't stay open
  // after navigating on mobile.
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
      {/* Mobile top bar — hidden on desktop, replaces the always-visible
          sidebar with a hamburger toggle since a 224px-wide fixed sidebar
          eats most of a phone screen otherwise. */}
      <div className="md:hidden fixed top-0 inset-x-0 z-40 h-14 bg-gray-900 border-b border-gray-800 flex items-center justify-between px-4">
        <span className="text-lg font-bold tracking-widest text-amber-400">SPEKTR</span>
        <button onClick={() => setMobileOpen(true)} aria-label="Abrir menu"
          className="p-2 -mr-2 text-gray-300 hover:text-white">
          <Menu size={22}/>
        </button>
      </div>

      {mobileOpen && (
        <div className="md:hidden fixed inset-0 z-40 bg-black/60" onClick={() => setMobileOpen(false)}/>
      )}

      <aside className={`w-64 md:w-56 bg-gray-900 border-r border-gray-800 flex-col
        fixed md:static inset-y-0 left-0 z-50 flex
        ${!mobileOpen ? 'max-md:hidden' : ''}`}>
      {/* Logo */}
      <div className="p-5 border-b border-gray-800 flex items-center justify-between">
        <div>
          <span className="text-xl font-bold tracking-widest text-amber-400">SPEKTR</span>
          <p className="text-xs text-gray-500 mt-0.5">RMM Platform</p>
        </div>
        <button onClick={() => setMobileOpen(false)} aria-label="Fechar menu"
          className="md:hidden p-1 text-gray-400 hover:text-white">
          <X size={20}/>
        </button>
      </div>

      {/* Nav */}
      <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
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
              <button key={href} onClick={() => setUpgradeFeature(label)}
                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm text-gray-600 hover:text-gray-500 transition-colors">
                <Icon size={15} className="opacity-40"/>
                <span className="flex-1 text-left">{label}</span>
                <Zap size={11} className="text-amber-600 opacity-60"/>
              </button>
            );
          }
          return (
            <Link key={href} href={href}
              className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm transition-colors
                ${active
                  ? 'bg-amber-500/20 text-amber-400 font-medium'
                  : 'text-gray-400 hover:bg-gray-800 hover:text-gray-100'}`}>
              <Icon size={16} className={active ? 'text-amber-400' : ''}/>
              {label}
            </Link>
          );
        })}

        {/* SuperAdmin link */}
        {isSuperAdmin && (
          <div className="pt-2 mt-2 border-t border-gray-800">
            <Link href="/admin"
              className="flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm transition-colors text-amber-500/70 hover:bg-amber-500/10 hover:text-amber-400">
              <ShieldCheck size={16}/>
              {t('nav.admin_settings', 'Painel Admin')}
            </Link>
          </div>
        )}
      </nav>

      {/* Footer */}
      <div className="p-4 border-t border-gray-800 space-y-2.5">
        {/* Seletor de Idioma & Moeda */}
        <div className="flex items-center justify-between p-1 bg-gray-900 border border-gray-800 rounded-lg">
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

        <a
          href="/spektr-desktop.exe"
          download
          className="w-full flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs bg-amber-500/10 hover:bg-amber-500/20 text-amber-400 border border-amber-500/30 font-medium transition-colors"
          title="Baixar Spektr RMM Desktop para Windows"
        >
          <Monitor size={12}/> {t('nav.desktop_app', 'App Desktop')}
        </a>

        {user && (
          <div className="flex items-center gap-2 mb-2">
            <div className="w-6 h-6 bg-amber-500/20 rounded-full flex items-center justify-center flex-shrink-0">
              <span className="text-amber-400 text-xs font-bold">{user.name?.[0]}</span>
            </div>
            <div className="min-w-0">
              <p className="text-xs text-gray-300 truncate font-medium">{user.name}</p>
              <p className="text-xs text-gray-600 truncate">{user.role}</p>
              {user.plan && (
                <button onClick={() => setShowPlanModal(true)}
                  className="inline-flex items-center gap-1 mt-1 px-2 py-0.5 rounded-full text-[10px] font-semibold hover:opacity-80 transition-opacity cursor-pointer"
                  style={{background: user.plan==='Premium'?'#f59e0b':user.plan==='Intermediário'?'#3b82f6':'#6b7280', color:'#0a0f1e'}}
                  title="Clique para ver planos disponíveis">
                  {user.plan} ↗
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
          </div>
        )}
        <div className="text-xs text-gray-600">{appVersion} — Spektr RMM</div>
        <button onClick={logout}
          className="w-full flex items-center gap-2 text-xs text-gray-500 hover:text-red-400 transition-colors py-1">
          <LogOut size={11}/> Sair da conta
        </button>
      </div>
      </aside>
    </>
  );
}