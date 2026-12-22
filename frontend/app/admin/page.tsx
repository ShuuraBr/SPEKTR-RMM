'use client';
import { useEffect, useState, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import {
  LayoutDashboard, Package, CreditCard,
  Plus, Search, RefreshCw, LogOut, ShieldCheck,
  ChevronRight, TrendingUp, Monitor, AlertTriangle,
  Building2, ArrowLeft, Check, X,
  FileBarChart2, ScrollText, Settings,
  Rocket, Activity, Pencil, Users, LifeBuoy, Trash2, Power, Globe,
} from 'lucide-react';
import { useI18n, Language } from '@/lib/i18n';
import { apiFetch, getApiBase } from '@/lib/auth';
import {
  Badge, KpiCard, fmt, sortPlans,
} from '@/components/admin/admin-shared';
import { ClientDetailModal } from '@/components/admin/ClientDetailModal';
import { NewClientModal } from '@/components/admin/NewClientModal';
import { PlanEditModal, PLAN_FEATURE_LABELS } from '@/components/admin/PlanEditModal';
import { FinancialTab } from '@/components/admin/FinancialTab';
import { TrialsTab } from '@/components/admin/TrialsTab';
import { PlatformOpsTab } from '@/components/admin/PlatformOpsTab';
import { UsersGlobalTab } from '@/components/admin/UsersGlobalTab';
import { AdminReportsTab } from '@/components/admin/AdminReportsTab';
import { AdminAuditTab } from '@/components/admin/AdminAuditTab';
import { AdminSettingsTab } from '@/components/admin/AdminSettingsTab';
import { AdminFleetTab } from '@/components/admin/AdminFleetTab';
import { AdminTicketsTab } from '@/components/admin/AdminTicketsTab';

const API = getApiBase();

// ═══════════════════════════════════════════════════════════════════════════
// MAIN PAGE
// ═══════════════════════════════════════════════════════════════════════════
export default function AdminPage() {
  const router = useRouter();
  const { t, locale, setLocale } = useI18n();
  const [tab, setTab] = useState<'dashboard'|'clients'|'trials'|'plans'|'financial'|'fleet'|'tickets'|'platform'|'users'|'reports'|'audit'|'settings'>('dashboard');
  const [dash, setDash] = useState<any>(null);
  const [clients, setClients] = useState<any[]>([]);
  const [plans, setPlans] = useState<any[]>([]);
  const [editingPlan, setEditingPlan] = useState<any>(null);
  const [creatingPlan, setCreatingPlan] = useState(false);
  const [planFeedback, setPlanFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [search, setSearch] = useState('');
  const [filterPlan, setFilterPlan] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [showNew, setShowNew] = useState(false);
  const [selectedClient, setSelectedClient] = useState<string | null>(null);
  const [user, setUser] = useState<any>(null);

  useEffect(() => {
    const token = localStorage.getItem('spektr_token');
    const u = localStorage.getItem('spektr_user');
    if (!token) { router.push('/login'); return; }
    if (u) { const parsed = JSON.parse(u); if (parsed.role !== 'superadmin') { router.push('/'); return; } setUser(parsed); }
  }, [router]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [dashRes, clientsRes, plansRes] = await Promise.allSettled([
        apiFetch<any>('/api/admin/dashboard'),
        apiFetch<any[]>('/api/admin/clients'),
        apiFetch<any[]>('/api/admin/plans'),
      ]);

      if (dashRes.status === 'fulfilled' && dashRes.value) {
        setDash(dashRes.value);
      } else {
        console.error('Falha ao carregar dashboard admin:', dashRes.status === 'rejected' ? dashRes.reason : 'Vazio');
      }

      if (clientsRes.status === 'fulfilled') {
        setClients(clientsRes.value || []);
      } else {
        console.error('Falha ao carregar clientes:', clientsRes.status === 'rejected' ? clientsRes.reason : 'Vazio');
      }

      if (plansRes.status === 'fulfilled') {
        setPlans(plansRes.value || []);
      } else {
        console.error('Falha ao carregar planos:', plansRes.status === 'rejected' ? plansRes.reason : 'Vazio');
      }

      if (dashRes.status === 'rejected' && clientsRes.status === 'rejected') {
        const errMsg = (dashRes as PromiseRejectedResult).reason?.message || 'Falha de comunicação com a API / Banco de dados.';
        setLoadError(errMsg);
        if (errMsg.includes('401') || errMsg.includes('403')) router.push('/login');
      }
    } catch (e: any) {
      console.error('Erro ao carregar dados admin:', e);
      setLoadError(e?.message || 'Erro de conexão com a API.');
      if (e.message?.includes('401') || e.message?.includes('403')) router.push('/login');
    }
    setLoading(false);
  }, [router]);

  const loadPayments = useCallback(async () => {
    try {
      // Aggregate all overdue/pending from dashboard
    } catch {}
  }, []);

  useEffect(() => { if (user) loadAll(); }, [user, loadAll]);

  const logout = () => {
    localStorage.clear();
    document.cookie = 'spektr_token=; path=/; max-age=0';
    router.push('/login');
  };

  const togglePlanStatus = async (p: any) => {
    const nextActive = Number(p.is_active ?? 1) !== 1;
    setPlanFeedback(null);
    try {
      await apiFetch(`/api/admin/plans/${p.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ is_active: nextActive }),
      });
      setPlanFeedback({
        type: 'ok',
        text: `Plano "${p.name}" ${nextActive ? 'ativado' : 'inativado'} com sucesso.`,
      });
      await loadAll();
    } catch (e: any) {
      setPlanFeedback({ type: 'err', text: e?.message || 'Erro ao alterar status do plano.' });
    }
  };

  const deletePlan = async (p: any) => {
    if (!confirm(`Remover definitivamente o plano "${p.name}"? Só é permitido se não houver clientes vinculados.`)) return;
    setPlanFeedback(null);
    try {
      await apiFetch(`/api/admin/plans/${p.id}`, { method: 'DELETE' });
      setPlanFeedback({ type: 'ok', text: `Plano "${p.name}" removido.` });
      await loadAll();
    } catch (e: any) {
      setPlanFeedback({ type: 'err', text: e?.message || 'Não foi possível remover o plano.' });
    }
  };

  // Guard: garante que plans é sempre array de objetos válidos e ordenado (Básico → Enterprise)
  const safePlans = sortPlans((plans ?? []).filter((p: any) => p && p.slug && p.name));

const filtered = clients.filter((c: any) => {
    const q = search.toLowerCase();
    const matchQ = !q || c.name?.toLowerCase().includes(q) || c.contact_email?.toLowerCase().includes(q) || c.cnpj?.includes(q);
    const matchP = !filterPlan || c.plan === filterPlan || c.plan?.startsWith(filterPlan.slice(0,4));
    const matchS = !filterStatus || (filterStatus === 'active' ? c.is_active : !c.is_active);
    return matchQ && matchP && matchS;
  });

  // Matches the feature keys actually stored in plans.features (a JSON
  // array of enabled keys, e.g. ["machines","inventory",...] — see
  // db/spektr_schema_railway.sql) and gated on in Sidebar.tsx. Order here
  // is display order in the plan card.
  const FEAT_LABEL = PLAN_FEATURE_LABELS;

  return (
    <div className="min-h-screen bg-gray-950 text-white flex flex-col">
      {/* Top bar */}
      <header className="h-14 border-b border-gray-800 flex items-center justify-between px-6 flex-shrink-0">
        <div className="flex items-center gap-4">
          <span className="text-lg font-bold tracking-widest text-amber-400">SPEKTR</span>
          <span className="text-xs text-gray-600">|</span>
          <div className="flex items-center gap-1.5 text-xs text-amber-500/80">
            <ShieldCheck size={13}/>
            <span>{t('admin.title', 'Painel Superadmin')}</span>
          </div>
        </div>
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-0.5 bg-gray-900 border border-gray-800 p-0.5 rounded-lg">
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
          <button onClick={() => router.push('/')}
            className="flex items-center gap-1.5 text-xs text-gray-500 hover:text-gray-300">
            <ArrowLeft size={13}/> {t('admin.back_to_rmm', 'Painel RMM')}
          </button>
          <button onClick={() => loadAll()} className="text-gray-600 hover:text-amber-400">
            <RefreshCw size={14}/>
          </button>
          <div className="flex items-center gap-2 text-xs text-gray-400">
            <span>{user?.name}</span>
            <button onClick={logout} className="text-gray-600 hover:text-red-400"><LogOut size={13}/></button>
          </div>
        </div>
      </header>

      <div className="flex flex-col md:flex-row flex-1 overflow-hidden">
        {/* Sidebar Gerencial */}
        <aside className="w-full md:w-64 border-b md:border-b-0 md:border-r border-[#24355B]/60 bg-[#0A0F1E]/90 flex md:flex-col justify-between flex-shrink-0 overflow-x-auto md:overflow-y-auto">
          <div className="flex md:flex-col gap-1 p-2.5 md:p-3">
            <p className="hidden md:block px-3 pt-1 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-gray-500">
              Visão Executiva
            </p>
            <button
              onClick={() => setTab('dashboard')}
              className={`flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-xl text-xs sm:text-sm transition-all whitespace-nowrap ${
                tab === 'dashboard'
                  ? 'bg-[#EF9F27]/15 text-amber-300 border border-[#EF9F27]/45 font-semibold shadow-sm'
                  : 'text-gray-400 hover:text-white hover:bg-white/5 border border-transparent'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <LayoutDashboard size={15} className={tab === 'dashboard' ? 'text-amber-400' : 'text-gray-500'} />
                <span>{t('admin.dashboard', 'Dashboard')}</span>
              </span>
            </button>

            <p className="hidden md:block px-3 pt-4 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-gray-500">
              Comercial &amp; Receita
            </p>
            <button
              onClick={() => setTab('clients')}
              className={`flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-xl text-xs sm:text-sm transition-all whitespace-nowrap ${
                tab === 'clients'
                  ? 'bg-[#EF9F27]/15 text-amber-300 border border-[#EF9F27]/45 font-semibold shadow-sm'
                  : 'text-gray-400 hover:text-white hover:bg-white/5 border border-transparent'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <Building2 size={15} className={tab === 'clients' ? 'text-amber-400' : 'text-gray-500'} />
                <span>{t('admin.clients', 'Clientes')}</span>
              </span>
              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded-md bg-white/5 text-gray-300">
                {dash?.clients?.active ?? clients.filter((c: any) => c.is_active).length}/{dash?.clients?.total ?? clients.length}
              </span>
            </button>

            <button
              onClick={() => setTab('trials')}
              className={`flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-xl text-xs sm:text-sm transition-all whitespace-nowrap ${
                tab === 'trials'
                  ? 'bg-[#EF9F27]/15 text-amber-300 border border-[#EF9F27]/45 font-semibold shadow-sm'
                  : 'text-gray-400 hover:text-white hover:bg-white/5 border border-transparent'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <Rocket size={15} className={tab === 'trials' ? 'text-amber-400' : 'text-gray-500'} />
                <span>Pilotos &amp; Leads</span>
              </span>
            </button>

            <button
              onClick={() => setTab('plans')}
              className={`flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-xl text-xs sm:text-sm transition-all whitespace-nowrap ${
                tab === 'plans'
                  ? 'bg-[#EF9F27]/15 text-amber-300 border border-[#EF9F27]/45 font-semibold shadow-sm'
                  : 'text-gray-400 hover:text-white hover:bg-white/5 border border-transparent'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <Package size={15} className={tab === 'plans' ? 'text-amber-400' : 'text-gray-500'} />
                <span>{t('admin.plans', 'Planos')}</span>
              </span>
              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded-md bg-white/5 text-gray-400">
                {safePlans.length}
              </span>
            </button>

            <button
              onClick={() => setTab('financial')}
              className={`flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-xl text-xs sm:text-sm transition-all whitespace-nowrap ${
                tab === 'financial'
                  ? 'bg-[#EF9F27]/15 text-amber-300 border border-[#EF9F27]/45 font-semibold shadow-sm'
                  : 'text-gray-400 hover:text-white hover:bg-white/5 border border-transparent'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <CreditCard size={15} className={tab === 'financial' ? 'text-amber-400' : 'text-gray-500'} />
                <span>{t('admin.financial', 'Financeiro')}</span>
              </span>
              {(dash?.overdue?.count ?? 0) > 0 && (
                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-red-500/20 text-red-400 border border-red-500/30">
                  {dash.overdue.count}
                </span>
              )}
            </button>

            <p className="hidden md:block px-3 pt-4 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-gray-500">
              Operação Global
            </p>
            <button
              onClick={() => setTab('platform')}
              className={`flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-xl text-xs sm:text-sm transition-all whitespace-nowrap ${
                tab === 'platform'
                  ? 'bg-[#EF9F27]/15 text-amber-300 border border-[#EF9F27]/45 font-semibold shadow-sm'
                  : 'text-gray-400 hover:text-white hover:bg-white/5 border border-transparent'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <Activity size={15} className={tab === 'platform' ? 'text-[#1D9E75]' : 'text-gray-500'} />
                <span>Saúde &amp; NOC</span>
              </span>
            </button>

            <button
              onClick={() => setTab('users')}
              className={`flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-xl text-xs sm:text-sm transition-all whitespace-nowrap ${
                tab === 'users'
                  ? 'bg-[#EF9F27]/15 text-amber-300 border border-[#EF9F27]/45 font-semibold shadow-sm'
                  : 'text-gray-400 hover:text-white hover:bg-white/5 border border-transparent'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <Users size={15} className={tab === 'users' ? 'text-amber-400' : 'text-gray-500'} />
                <span>Usuários Globais</span>
              </span>
            </button>

            <button
              onClick={() => setTab('reports')}
              className={`flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-xl text-xs sm:text-sm transition-all whitespace-nowrap ${
                tab === 'reports'
                  ? 'bg-[#EF9F27]/15 text-amber-300 border border-[#EF9F27]/45 font-semibold shadow-sm'
                  : 'text-gray-400 hover:text-white hover:bg-white/5 border border-transparent'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <FileBarChart2 size={15} className={tab === 'reports' ? 'text-amber-400' : 'text-gray-500'} />
                <span>Relatórios &amp; ROI</span>
              </span>
            </button>

            <button
              onClick={() => setTab('audit')}
              className={`flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-xl text-xs sm:text-sm transition-all whitespace-nowrap ${
                tab === 'audit'
                  ? 'bg-[#EF9F27]/15 text-amber-300 border border-[#EF9F27]/45 font-semibold shadow-sm'
                  : 'text-gray-400 hover:text-white hover:bg-white/5 border border-transparent'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <ScrollText size={15} className={tab === 'audit' ? 'text-amber-400' : 'text-gray-500'} />
                <span>Auditoria &amp; Logs</span>
              </span>
            </button>

            <button
              onClick={() => setTab('fleet')}
              className={`flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-xl text-xs sm:text-sm transition-all whitespace-nowrap ${
                tab === 'fleet'
                  ? 'bg-[#EF9F27]/15 text-amber-300 border border-[#EF9F27]/45 font-semibold shadow-sm'
                  : 'text-gray-400 hover:text-white hover:bg-white/5 border border-transparent'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <Monitor size={15} className={tab === 'fleet' ? 'text-[#5DCAA5]' : 'text-gray-500'} />
                <span>Frota Global</span>
              </span>
              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded-md bg-[#1D9E75]/15 text-[#5DCAA5] tabular-nums">
                {dash?.machines?.online ?? 0}/{dash?.machines?.total ?? 0}
              </span>
            </button>

            <button
              onClick={() => setTab('tickets')}
              className={`flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-xl text-xs sm:text-sm transition-all whitespace-nowrap ${
                tab === 'tickets'
                  ? 'bg-[#EF9F27]/15 text-amber-300 border border-[#EF9F27]/45 font-semibold shadow-sm'
                  : 'text-gray-400 hover:text-white hover:bg-white/5 border border-transparent'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <LifeBuoy size={15} className={tab === 'tickets' ? 'text-amber-400' : 'text-gray-500'} />
                <span>Service Desk</span>
              </span>
            </button>

            <button
              onClick={() => setTab('settings')}
              className={`flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-xl text-xs sm:text-sm transition-all whitespace-nowrap ${
                tab === 'settings'
                  ? 'bg-[#EF9F27]/15 text-amber-300 border border-[#EF9F27]/45 font-semibold shadow-sm'
                  : 'text-gray-400 hover:text-white hover:bg-white/5 border border-transparent'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <Settings size={15} className={tab === 'settings' ? 'text-amber-400' : 'text-gray-500'} />
                <span>Configurações &amp; SSO</span>
              </span>
            </button>
          </div>

          {/* Mini resumo MRR / Frota no rodapé da sidebar */}
          <div className="hidden md:block p-3 border-t border-gray-800/80">
            <div className="rounded-xl bg-gray-900/90 border border-gray-800 p-3 space-y-2">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-gray-500">MRR Ativo</span>
                <span className="text-[#5DCAA5] font-bold">R$ {fmt(dash?.revenue?.mrr ?? 0)}</span>
              </div>
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-gray-500">Endpoints Online</span>
                <span className="text-sky-400 font-semibold">
                  {dash?.machines?.online ?? 0} / {dash?.machines?.total ?? 0}
                </span>
              </div>
              <button
                onClick={() => setShowNew(true)}
                className="w-full mt-1 py-1.5 px-2.5 rounded-lg bg-[#EF9F27] hover:bg-[#F9CA72] text-[#050810] text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
              >
                <Plus size={13} /> Novo Cliente
              </button>
            </div>
          </div>
        </aside>

        {/* Content */}
        <main className="flex-1 overflow-y-auto">
          {loading && (
            <div className="flex flex-col items-center justify-center h-64 text-gray-500 gap-3">
              <RefreshCw size={24} className="animate-spin text-amber-400" />
              <span className="text-sm">Carregando métricas e dados do sistema…</span>
            </div>
          )}

          {!loading && loadError && (
            <div className="p-6 m-6 bg-red-500/10 border border-red-500/30 rounded-2xl flex items-start gap-4">
              <AlertTriangle size={24} className="text-red-400 flex-shrink-0 mt-0.5" />
              <div className="space-y-1 flex-1">
                <p className="text-sm font-bold text-white">Falha na sincronização com o banco de dados / API</p>
                <p className="text-xs text-gray-400 leading-relaxed">
                  Não foi possível obter resposta completa do backend ({API}). Verifique se a aplicação Node.js do backend está em execução no painel da Hostinger e se as credenciais do MySQL estão corretas.
                </p>
                <p className="text-[11px] font-mono text-red-400 pt-1">Detalhe técnico: {loadError}</p>
                <div className="pt-2">
                  <button
                    onClick={() => loadAll()}
                    className="px-3 py-1.5 bg-amber-500 hover:bg-amber-400 text-black text-xs font-semibold rounded-lg flex items-center gap-1.5 transition-colors"
                  >
                    <RefreshCw size={13} /> Tentar Reconectar
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* ── DASHBOARD ── */}
          {!loading && tab === 'dashboard' && (
            <div className="p-6 space-y-6">
              <div className="flex items-center justify-between">
                <h1 className="text-xl font-bold text-white">Dashboard SuperAdmin</h1>
                <button
                  onClick={() => loadAll()}
                  className="px-3 py-1 bg-gray-900 border border-gray-800 hover:border-gray-700 text-xs text-gray-400 hover:text-white rounded-lg flex items-center gap-1.5 transition-colors"
                >
                  <RefreshCw size={12} /> Atualizar Dados
                </button>
              </div>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <KpiCard icon={Building2}   label="Total Clientes"   value={dash?.clients?.total ?? clients?.length ?? 0} sub={`${dash?.clients?.active ?? clients?.filter((c: any) => c.is_active)?.length ?? 0} ativos`} color="amber"/>
                <KpiCard icon={Monitor}     label="Máquinas"         value={dash?.machines?.total ?? 0}        sub={`${dash?.machines?.online ?? 0} online`} color="sky"/>
                <KpiCard icon={TrendingUp}  label="MRR"              value={`R$ ${fmt(dash?.revenue?.mrr ?? 0)}`} color="emerald"/>
                <KpiCard icon={AlertTriangle} label="Inadimplentes"  value={dash?.overdue?.count ?? 0}         color="red"/>
              </div>
              <div>
                <h2 className="text-sm font-semibold text-gray-400 mb-3">Clientes recentes</h2>
                <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
                  <table className="w-full">
                    <thead><tr className="border-b border-gray-800">
                      {['Nome','E-mail','Plano','Valor/mês','Status'].map(h => (
                        <th key={h} className="text-left text-xs text-gray-500 px-4 py-3 font-medium">{h}</th>
                      ))}
                    </tr></thead>
                    <tbody>
                      {(dash?.recent_clients ?? clients?.slice(0, 6) ?? []).map((c: any) => (
                        <tr key={c.id} onClick={() => setSelectedClient(c.id)}
                          className="border-b border-gray-800/50 hover:bg-gray-800/50 cursor-pointer transition-colors">
                          <td className="px-4 py-3 text-sm text-gray-200">{c?.name ?? '—'}</td>
                          <td className="px-4 py-3 text-sm text-gray-400">{c.contact_email || c.email || '—'}</td>
                          <td className="px-4 py-3"><Badge plan={c.plan}/></td>
                          <td className="px-4 py-3 text-sm text-amber-400">R$ {fmt(c.monthly_value)}</td>
                          <td className="px-4 py-3">
                            <span className={`text-xs px-2 py-0.5 rounded-full ${c.is_active ? 'bg-emerald-500/10 text-emerald-400' : 'bg-red-500/10 text-red-400'}`}>
                              {c.is_active ? 'Ativo' : 'Inativo'}
                            </span>
                          </td>
                        </tr>
                      ))}
                      {(dash?.recent_clients ?? clients ?? []).length === 0 && (
                        <tr>
                          <td colSpan={5} className="px-4 py-6 text-center text-xs text-gray-500">
                            Nenhum cliente cadastrado no momento.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* ── CLIENTS ── */}
          {!loading && tab === 'clients' && (
            <div className="p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h1 className="text-xl font-bold text-white">Clientes <span className="text-gray-600 font-normal text-base">({filtered.length})</span></h1>
                <button onClick={() => setShowNew(true)}
                  className="flex items-center gap-1.5 px-4 py-2 bg-amber-500 text-black rounded-lg font-medium text-sm hover:bg-amber-400">
                  <Plus size={14}/> Novo Cliente
                </button>
              </div>
              <div className="flex gap-3">
                <div className="relative flex-1">
                  <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500"/>
                  <input className="w-full bg-gray-900 border border-gray-800 rounded-lg pl-9 pr-4 py-2 text-sm text-gray-300 focus:outline-none focus:border-amber-500"
                    placeholder="Buscar por nome, e-mail ou CNPJ…" value={search} onChange={e => setSearch(e.target.value)}/>
                </div>
                <select className="bg-gray-900 border border-gray-800 rounded-lg px-3 py-2 text-sm text-gray-400"
                  value={filterPlan} onChange={e => setFilterPlan(e.target.value)}>
                  <option value="">Todos os planos</option>
                  <option value="basico">Básico</option>
                  <option value="inter">Intermediário</option>
                  <option value="premium">Premium</option>
                  <option value="empresa">Empresarial</option>
                </select>
                <select className="bg-gray-900 border border-gray-800 rounded-lg px-3 py-2 text-sm text-gray-400"
                  value={filterStatus} onChange={e => setFilterStatus(e.target.value)}>
                  <option value="">Todos</option>
                  <option value="active">Ativos</option>
                  <option value="inactive">Inativos</option>
                </select>
              </div>
              <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
                <table className="w-full">
                  <thead><tr className="border-b border-gray-800">
                    {['Cliente','Plano','Máquinas','Valor/mês','Vencimento','Status',''].map(h => (
                      <th key={h} className="text-left text-xs text-gray-500 px-4 py-3 font-medium">{h}</th>
                    ))}
                  </tr></thead>
                  <tbody>
                    {filtered.map((c: any) => (
                      <tr key={c.id} onClick={() => setSelectedClient(c.id)}
                        className="border-b border-gray-800/50 hover:bg-gray-800/50 cursor-pointer transition-colors">
                        <td className="px-4 py-3">
                          <p className="text-sm text-gray-200">{c?.name ?? '—'}</p>
                          <p className="text-xs text-gray-500">{c.contact_email}</p>
                        </td>
                        <td className="px-4 py-3"><Badge plan={c.plan}/></td>
                        <td className="px-4 py-3 text-sm text-gray-400">
                          <span className="text-emerald-400">{c.machines_online}</span>
                          <span className="text-gray-600">/{c.machines_count}</span>
                        </td>
                        <td className="px-4 py-3 text-sm text-amber-400">R$ {fmt(c.monthly_value)}</td>
                        <td className="px-4 py-3 text-xs text-gray-500">Dia {c.payment_day || '—'}</td>
                        <td className="px-4 py-3">
                          <div className="flex flex-col gap-1">
                            <span className={`text-xs px-2 py-0.5 rounded-full w-fit ${c.is_active ? 'bg-emerald-500/10 text-emerald-400' : 'bg-red-500/10 text-red-400'}`}>
                              {c.is_active ? 'Ativo' : 'Inativo'}
                            </span>
                            {c.payments_overdue > 0 && (
                              <span className="text-xs text-red-400 flex items-center gap-1">
                                <AlertTriangle size={10}/> {c.payments_overdue} vencida{c.payments_overdue > 1 ? 's' : ''}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-gray-600"><ChevronRight size={14}/></td>
                      </tr>
                    ))}
                    {filtered.length === 0 && (
                      <tr><td colSpan={7} className="px-4 py-10 text-center text-gray-600 text-sm">Nenhum cliente encontrado.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ── TRIALS / PILOTOS 14D ── */}
          {!loading && tab === 'trials' && (
            <TrialsTab
              onSelectClient={(cid) => setSelectedClient(cid)}
              onRefreshAll={loadAll}
            />
          )}

          {/* ── PLANS ── */}
          {!loading && tab === 'plans' && (
            <div className="p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="text-xl font-bold text-white">Planos &amp; Precificação</h1>
                  <p className="text-xs text-gray-500 mt-0.5 flex items-center gap-1.5">
                    <Globe size={12} className="text-[#00965E]" />
                    Planos ativos sincronizam com o site institucional via <code className="text-gray-400">/api/public/plans</code>. Crie, edite, inative ou remova livremente.
                  </p>
                </div>
                <button
                  onClick={() => { setPlanFeedback(null); setCreatingPlan(true); }}
                  className="px-3.5 py-2 rounded-lg bg-[#0E2E9B] hover:bg-blue-700 text-white text-xs font-semibold flex items-center gap-1.5"
                >
                  <Plus size={14} /> Novo Plano
                </button>
              </div>
              {planFeedback && (
                <div className={`text-xs rounded-xl px-4 py-2.5 border ${
                  planFeedback.type === 'ok'
                    ? 'bg-[#00965E]/15 border-[#00965E]/40 text-emerald-300'
                    : 'bg-red-500/10 border-red-500/30 text-red-300'
                }`}>
                  {planFeedback.text}
                </div>
              )}
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
                {safePlans.map((p: any) => {
                  const raw = typeof p.features === 'string' ? JSON.parse(p.features || '[]') : (p.features ?? []);
                  const enabled: string[] = Array.isArray(raw) ? raw : Object.keys(raw).filter(k => raw[k]);
                  const isPlanActive = Number(p.is_active ?? 1) === 1;
                  return (
                    <div
                      key={p.id}
                      className={`bg-gray-900 border rounded-xl p-5 space-y-4 flex flex-col justify-between transition-opacity ${
                        isPlanActive ? 'border-gray-800' : 'border-gray-800/60 opacity-60'
                      }`}
                    >
                      <div className="space-y-4">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <h3 className="text-white font-semibold truncate">{p.name}</h3>
                            {!isPlanActive && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-gray-800 text-gray-400 border border-gray-700">
                                Inativo
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1 flex-shrink-0">
                            <Badge plan={p.slug}/>
                            <button
                              onClick={() => setEditingPlan(p)}
                              className="p-1.5 rounded-lg text-gray-400 hover:text-amber-400 hover:bg-white/5 transition-colors"
                              title="Editar plano"
                            >
                              <Pencil size={13} />
                            </button>
                            <button
                              onClick={() => togglePlanStatus(p)}
                              className={`p-1.5 rounded-lg transition-colors ${
                                isPlanActive
                                  ? 'text-emerald-400 hover:text-amber-400 hover:bg-white/5'
                                  : 'text-gray-500 hover:text-emerald-400 hover:bg-white/5'
                              }`}
                              title={isPlanActive ? 'Inativar plano' : 'Reativar plano'}
                            >
                              <Power size={13} />
                            </button>
                            <button
                              onClick={() => deletePlan(p)}
                              className="p-1.5 rounded-lg text-gray-500 hover:text-red-400 hover:bg-red-500/10 transition-colors"
                              title="Remover plano"
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </div>
                        <p className="text-2xl font-bold text-amber-400">
                          {p.price_monthly > 0 ? `R$ ${fmt(p.price_monthly)}` : 'Sob consulta'}
                          {p.price_monthly > 0 && <span className="text-xs text-gray-500 font-normal">/mês</span>}
                        </p>
                        <div className="space-y-1 text-xs text-gray-400">
                          <p>Até {p.max_machines === 0 || p.max_machines >= 9999 ? 'ilimitadas' : p.max_machines} máquinas</p>
                        </div>
                        <div className="space-y-1">
                          {Object.entries(FEAT_LABEL).map(([k, label]) => {
                            const v = enabled.includes(k);
                            return (
                              <div key={k} className="flex items-center gap-2 text-xs">
                                {v
                                  ? <Check size={11} className="text-emerald-400 flex-shrink-0"/>
                                  : <X size={11} className="text-gray-600 flex-shrink-0"/>}
                                <span className={v ? 'text-gray-300' : 'text-gray-600'}>{label}</span>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                      <div className="pt-2 border-t border-gray-800 flex justify-between text-xs text-gray-500">
                        <span><span className="text-emerald-400 font-semibold">{p.active_clients}</span> ativos</span>
                        <span><span className="text-gray-400">{p.total_clients}</span> total</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* ── FINANCIAL ── */}
          {!loading && tab === 'financial' && (
            <FinancialTab
              dash={dash}
              clients={clients}
              onSelectClient={(cid) => setSelectedClient(cid)}
              onRefreshAll={loadAll}
            />
          )}

          {/* ── PLATFORM OPS / NOC ── */}
          {!loading && tab === 'platform' && (
            <PlatformOpsTab onSelectClient={(cid) => setSelectedClient(cid)} />
          )}

          {/* ── USERS GLOBAL ── */}
          {!loading && tab === 'users' && (
            <UsersGlobalTab
              clients={clients}
              onSelectClient={(cid) => setSelectedClient(cid)}
            />
          )}

          {/* ── RELATÓRIOS & ROI (NATIVO ADMIN) ── */}
          {!loading && tab === 'reports' && (
            <AdminReportsTab
              dash={dash}
              clients={clients}
              onSelectClient={(cid) => setSelectedClient(cid)}
            />
          )}

          {/* ── AUDITORIA & LOGS (NATIVO ADMIN) ── */}
          {!loading && tab === 'audit' && (
            <AdminAuditTab clients={clients} />
          )}

          {/* ── FROTA GLOBAL MULTI-TENANT (NATIVO ADMIN) ── */}
          {!loading && tab === 'fleet' && (
            <AdminFleetTab onSelectClient={(cid) => setSelectedClient(cid)} />
          )}

          {/* ── SERVICE DESK GLOBAL (NATIVO ADMIN) ── */}
          {!loading && tab === 'tickets' && (
            <AdminTicketsTab
              clients={clients}
              onSelectClient={(cid) => setSelectedClient(cid)}
            />
          )}

          {/* ── CONFIGURAÇÕES & SSO (NATIVO ADMIN) ── */}
          {!loading && tab === 'settings' && (
            <AdminSettingsTab clients={clients} />
          )}
        </main>
      </div>

      {showNew && <NewClientModal plans={safePlans} onClose={() => setShowNew(false)} onCreated={loadAll}/>}
      {(editingPlan || creatingPlan) && (
        <PlanEditModal
          plan={creatingPlan ? null : editingPlan}
          onClose={() => { setEditingPlan(null); setCreatingPlan(false); }}
          onSaved={loadAll}
        />
      )}
      {selectedClient && (
        <ClientDetailModal
          clientId={selectedClient}
          plans={safePlans}
          onClose={() => setSelectedClient(null)}
          onUpdated={loadAll}
        />
      )}
    </div>
  );
}

