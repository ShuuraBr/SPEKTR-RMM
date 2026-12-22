'use client';
import { useEffect, useState, useCallback, useRef } from 'react';
import {
  Users, Search, ShieldCheck, ShieldOff, KeyRound, UserCheck,
  Power, RefreshCw, Copy, Check, AlertTriangle, X, Building2, LogIn,
} from 'lucide-react';
import { apiFetch, startImpersonationSession } from '@/lib/auth';
import { KpiCard, Badge } from './admin-shared';

interface GlobalUser {
  id: string;
  client_id: string | null;
  client_name: string | null;
  client_plan: string | null;
  name: string;
  email: string;
  role: string;
  is_active: number | boolean;
  mfa_method: string | null;
  mfa_enabled: number | boolean;
  must_change_password: number | boolean;
  last_login: string | null;
  created_at: string | null;
}

interface UsersSummary {
  total: number;
  active: number;
  inactive: number;
  mfa_enabled: number;
  superadmins: number;
}

const ROLE_LABELS: Record<string, { label: string; cls: string }> = {
  superadmin: { label: 'Superadmin', cls: 'bg-amber-500/20 text-amber-300 border-amber-500/40' },
  owner:      { label: 'Proprietário', cls: 'bg-[#378ADD]/20 text-sky-300 border-[#378ADD]/50' },
  admin:      { label: 'Admin', cls: 'bg-purple-500/20 text-purple-300 border-purple-500/40' },
  technician: { label: 'Técnico', cls: 'bg-sky-500/20 text-sky-300 border-sky-500/40' },
  viewer:     { label: 'Visualizador', cls: 'bg-gray-500/20 text-gray-300 border-gray-500/40' },
};

function fmtDateTime(val: string | null): string {
  if (!val) return 'Nunca';
  try {
    return new Date(val).toLocaleString('pt-BR', {
      day: '2-digit', month: '2-digit', year: '2-digit',
      hour: '2-digit', minute: '2-digit',
    });
  } catch {
    return '—';
  }
}

export function UsersGlobalTab({
  clients,
  onSelectClient,
}: {
  clients: any[];
  onSelectClient: (clientId: string) => void;
}) {
  const [users, setUsers] = useState<GlobalUser[]>([]);
  const [summary, setSummary] = useState<UsersSummary>({
    total: 0, active: 0, inactive: 0, mfa_enabled: 0, superadmins: 0,
  });
  const [loading, setLoading] = useState(true);
  const [searchInput, setSearchInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [filterClient, setFilterClient] = useState('');
  const [filterRole, setFilterRole] = useState('');
  const [filterMfa, setFilterMfa] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);

  // Modals
  const [impersonateTarget, setImpersonateTarget] = useState<GlobalUser | null>(null);
  const [impersonateReason, setImpersonateReason] = useState('');
  const [reset2faTarget, setReset2faTarget] = useState<GlobalUser | null>(null);
  const [resetPwdTarget, setResetPwdTarget] = useState<GlobalUser | null>(null);
  const [sendResetEmail, setSendResetEmail] = useState(true);
  const [resetPwdResult, setResetPwdResult] = useState<{
    email: string;
    password: string;
    emailSent: boolean;
  } | null>(null);
  const [copiedPwd, setCopiedPwd] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showToast = useCallback((type: 'ok' | 'err', msg: string) => {
    setToast({ type, msg });
    setTimeout(() => setToast(null), 4500);
  }, []);

  // Debounce 350ms na busca
  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => setSearchQuery(searchInput.trim()), 350);
    return () => { if (debounceRef.current) clearTimeout(debounceRef.current); };
  }, [searchInput]);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (searchQuery) qs.set('search', searchQuery);
      if (filterClient) qs.set('client_id', filterClient);
      if (filterRole) qs.set('role', filterRole);
      if (filterMfa) qs.set('mfa', filterMfa);
      if (filterStatus) qs.set('status', filterStatus);
      const url = `/api/admin/users${qs.toString() ? `?${qs.toString()}` : ''}`;
      const res = await apiFetch<{ users: GlobalUser[]; summary: UsersSummary }>(url);
      setUsers(res.users ?? []);
      if (res.summary) setSummary(res.summary);
    } catch (e: any) {
      showToast('err', e?.message || 'Falha ao carregar usuários globais.');
    } finally {
      setLoading(false);
    }
  }, [searchQuery, filterClient, filterRole, filterMfa, filterStatus, showToast]);

  useEffect(() => { loadUsers(); }, [loadUsers]);

  const handleToggleStatus = async (u: GlobalUser) => {
    const nextActive = !u.is_active;
    const prev = users;
    setTogglingId(u.id);
    // Optimistic UI com rollback
    setUsers((cur) => cur.map((row) => (row.id === u.id ? { ...row, is_active: nextActive ? 1 : 0 } : row)));
    try {
      await apiFetch(`/api/admin/users/${u.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ is_active: nextActive }),
      });
      showToast('ok', `Usuário ${u.email} ${nextActive ? 'reativado' : 'desativado'} com sucesso.`);
      loadUsers();
    } catch (e: any) {
      setUsers(prev);
      showToast('err', e?.message || 'Erro ao alterar status do usuário.');
    } finally {
      setTogglingId(null);
    }
  };

  const handleReset2fa = async () => {
    if (!reset2faTarget) return;
    setSubmitting(true);
    try {
      await apiFetch(`/api/admin/users/${reset2faTarget.id}/reset-2fa`, {
        method: 'POST',
        body: '{}',
      });
      showToast('ok', `2FA resetado para ${reset2faTarget.email} (ação auditada).`);
      setReset2faTarget(null);
      loadUsers();
    } catch (e: any) {
      showToast('err', e?.message || 'Erro ao resetar 2FA.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetPassword = async () => {
    if (!resetPwdTarget) return;
    setSubmitting(true);
    try {
      const res = await apiFetch<{ ok: boolean; temporary_password: string; email_sent: boolean }>(
        `/api/admin/users/${resetPwdTarget.id}/reset-password`,
        {
          method: 'POST',
          body: JSON.stringify({ send_email: sendResetEmail }),
        }
      );
      setResetPwdResult({
        email: resetPwdTarget.email,
        password: res.temporary_password,
        emailSent: !!res.email_sent,
      });
      setCopiedPwd(false);
      setResetPwdTarget(null);
      loadUsers();
    } catch (e: any) {
      showToast('err', e?.message || 'Erro ao gerar senha temporária.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleImpersonate = async () => {
    if (!impersonateTarget) return;
    if (impersonateReason.trim().length < 5) {
      showToast('err', 'Informe o motivo do suporte (mínimo 5 caracteres).');
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiFetch<any>(`/api/admin/users/${impersonateTarget.id}/impersonate`, {
        method: 'POST',
        body: JSON.stringify({ reason: impersonateReason.trim() }),
      });
      startImpersonationSession({
        token: res.token,
        user: res.user,
        client: res.client,
        impersonation: res.impersonation,
        expires_in_minutes: res.expires_in_minutes,
      });
      window.location.href = '/';
    } catch (e: any) {
      showToast('err', e?.message || 'Erro ao iniciar sessão de suporte.');
      setSubmitting(false);
    }
  };

  const copyPassword = async (pwd: string) => {
    try {
      await navigator.clipboard.writeText(pwd);
      setCopiedPwd(true);
      setTimeout(() => setCopiedPwd(false), 2500);
    } catch {}
  };

  const mfaPct = summary.total > 0 ? Math.round((summary.mfa_enabled / summary.total) * 100) : 0;
  const noMfaCount = Math.max(0, summary.total - summary.mfa_enabled);

  return (
    <div className="p-6 space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-white flex items-center gap-2">
            <Users size={20} className="text-amber-400" />
            Usuários Globais &amp; Suporte Auditado
          </h1>
          <p className="text-xs text-gray-500 mt-0.5">
            Busca cross-tenant, cobertura 2FA, reset emergencial e impersonate auditado (TTL 30 min).
          </p>
        </div>
        <button
          onClick={loadUsers}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-gray-900 hover:bg-gray-800 border border-gray-800 text-xs text-gray-300 transition-colors self-start sm:self-auto"
        >
          <RefreshCw size={13} className={loading ? 'animate-spin text-amber-400' : ''} />
          Atualizar
        </button>
      </div>

      {/* Toast */}
      {toast && (
        <div className={`px-4 py-2.5 rounded-xl border text-xs flex items-center justify-between gap-3 ${
          toast.type === 'ok'
            ? 'bg-[#1D9E75]/15 border-[#1D9E75]/40 text-emerald-300'
            : 'bg-red-500/15 border-red-500/40 text-red-300'
        }`}>
          <span>{toast.msg}</span>
          <button onClick={() => setToast(null)} className="opacity-70 hover:opacity-100"><X size={13} /></button>
        </div>
      )}

      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label="Usuários (Filtro)"
          value={summary.total}
          sub={`${summary.active} ativos · ${summary.inactive} inativos`}
          icon={Users}
          color="amber"
        />
        <KpiCard
          label="Contas Ativas"
          value={summary.active}
          sub={`${summary.superadmins} superadmin(s)`}
          icon={UserCheck}
          color="emerald"
        />
        <KpiCard
          label="Cobertura 2FA"
          value={`${mfaPct}%`}
          sub={`${summary.mfa_enabled} de ${summary.total} protegidos`}
          icon={ShieldCheck}
          color="sky"
        />
        <KpiCard
          label="Sem 2FA Ativo"
          value={noMfaCount}
          sub={noMfaCount > 0 ? 'Recomendar ativação TOTP/Email' : '100% protegidos'}
          icon={ShieldOff}
          color={noMfaCount > 0 ? 'red' : 'emerald'}
        />
      </div>

      {/* Filtros */}
      <div className="bg-gray-900 border border-gray-800 rounded-xl p-3 flex flex-wrap items-center gap-2.5">
        <div className="relative flex-1 min-w-[220px]">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
          <input
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Buscar por nome, e-mail ou empresa..."
            className="w-full pl-9 pr-3 py-2 bg-gray-950 border border-gray-800 rounded-lg text-xs text-white placeholder-gray-600 focus:outline-none focus:border-[#EF9F27]"
          />
        </div>
        <select
          value={filterClient}
          onChange={(e) => setFilterClient(e.target.value)}
          className="px-2.5 py-2 bg-gray-950 border border-gray-800 rounded-lg text-xs text-gray-300 focus:outline-none focus:border-[#EF9F27] max-w-[210px]"
        >
          <option value="">Todas as empresas</option>
          {clients.map((c: any) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
        <select
          value={filterRole}
          onChange={(e) => setFilterRole(e.target.value)}
          className="px-2.5 py-2 bg-gray-950 border border-gray-800 rounded-lg text-xs text-gray-300 focus:outline-none focus:border-[#EF9F27]"
        >
          <option value="">Todos perfis</option>
          <option value="owner">Proprietário</option>
          <option value="admin">Admin</option>
          <option value="technician">Técnico</option>
          <option value="viewer">Visualizador</option>
          <option value="superadmin">Superadmin</option>
        </select>
        <select
          value={filterMfa}
          onChange={(e) => setFilterMfa(e.target.value)}
          className="px-2.5 py-2 bg-gray-950 border border-gray-800 rounded-lg text-xs text-gray-300 focus:outline-none focus:border-[#EF9F27]"
        >
          <option value="">2FA: Todos</option>
          <option value="enabled">2FA Ativo</option>
          <option value="disabled">Sem 2FA</option>
        </select>
        <select
          value={filterStatus}
          onChange={(e) => setFilterStatus(e.target.value)}
          className="px-2.5 py-2 bg-gray-950 border border-gray-800 rounded-lg text-xs text-gray-300 focus:outline-none focus:border-[#EF9F27]"
        >
          <option value="">Status: Todos</option>
          <option value="active">Ativos</option>
          <option value="inactive">Inativos</option>
        </select>
      </div>

      {/* Tabela */}
      <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-gray-800 bg-[#0A0F1E]/80 text-[11px] uppercase tracking-wider text-gray-500">
                <th className="py-3 px-4 font-semibold">Usuário</th>
                <th className="py-3 px-4 font-semibold">Empresa</th>
                <th className="py-3 px-4 font-semibold">Perfil</th>
                <th className="py-3 px-4 font-semibold">2FA</th>
                <th className="py-3 px-4 font-semibold">Último Login</th>
                <th className="py-3 px-4 font-semibold">Status</th>
                <th className="py-3 px-4 font-semibold text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-800/70 text-xs">
              {loading ? (
                Array.from({ length: 5 }).map((_, i) => (
                  <tr key={i} className="animate-pulse">
                    <td className="py-3.5 px-4"><div className="h-3.5 w-36 bg-gray-800 rounded" /></td>
                    <td className="py-3.5 px-4"><div className="h-3.5 w-28 bg-gray-800 rounded" /></td>
                    <td className="py-3.5 px-4"><div className="h-4 w-16 bg-gray-800 rounded-full" /></td>
                    <td className="py-3.5 px-4"><div className="h-4 w-16 bg-gray-800 rounded-full" /></td>
                    <td className="py-3.5 px-4"><div className="h-3.5 w-24 bg-gray-800 rounded" /></td>
                    <td className="py-3.5 px-4"><div className="h-4 w-12 bg-gray-800 rounded-full" /></td>
                    <td className="py-3.5 px-4"><div className="h-6 w-28 bg-gray-800 rounded ml-auto" /></td>
                  </tr>
                ))
              ) : users.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-gray-500">
                    Nenhum usuário encontrado com os filtros atuais.
                  </td>
                </tr>
              ) : (
                users.map((u) => {
                  const roleMeta = ROLE_LABELS[u.role] ?? { label: u.role, cls: 'bg-gray-700/40 text-gray-300 border-gray-600' };
                  const isSuper = u.role === 'superadmin';
                  const isActive = !!u.is_active;
                  const mfaOn = !!u.mfa_enabled;

                  return (
                    <tr key={u.id} className="hover:bg-white/[0.02] transition-colors">
                      <td className="py-3 px-4">
                        <p className="font-medium text-white">{u.name || '—'}</p>
                        <p className="text-[11px] text-gray-500">{u.email}</p>
                        {!!u.must_change_password && (
                          <span className="inline-block mt-0.5 text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-400 border border-amber-500/30">
                            Troca de senha pendente
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        {u.client_id ? (
                          <button
                            onClick={() => onSelectClient(u.client_id!)}
                            className="text-left group flex flex-col gap-1"
                            title="Abrir ficha do cliente"
                          >
                            <span className="text-gray-200 group-hover:text-amber-400 flex items-center gap-1 transition-colors">
                              <Building2 size={11} className="text-gray-500 flex-shrink-0" />
                              <span className="truncate max-w-[180px]">{u.client_name || u.client_id}</span>
                            </span>
                            {u.client_plan && <Badge plan={u.client_plan} />}
                          </button>
                        ) : (
                          <span className="text-gray-500 italic">Plataforma</span>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <span className={`px-2 py-0.5 rounded-full text-[11px] border font-medium ${roleMeta.cls}`}>
                          {roleMeta.label}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        {mfaOn ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] bg-[#1D9E75]/15 text-emerald-400 border border-[#1D9E75]/30">
                            <ShieldCheck size={11} />
                            {u.mfa_method === 'email' ? 'E-mail' : 'TOTP'}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] bg-gray-800 text-gray-500 border border-gray-700">
                            <ShieldOff size={11} /> Off
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-gray-400 font-mono text-[11px]">
                        {fmtDateTime(u.last_login)}
                      </td>
                      <td className="py-3 px-4">
                        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium ${
                          isActive
                            ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                            : 'bg-red-500/15 text-red-400 border border-red-500/30'
                        }`}>
                          {isActive ? 'Ativo' : 'Inativo'}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        {isSuper ? (
                          <span className="block text-right text-[11px] text-gray-600 italic">Protegido</span>
                        ) : (
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              disabled={!isActive || !u.client_id}
                              onClick={() => { setImpersonateTarget(u); setImpersonateReason(''); }}
                              title="Acessar como este usuário (Suporte Auditado 30m)"
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#EF9F27]/15 hover:bg-[#EF9F27]/30 disabled:opacity-35 disabled:cursor-not-allowed text-amber-300 border border-[#EF9F27]/45 text-[11px] font-medium transition-colors"
                            >
                              <LogIn size={12} /> Suporte
                            </button>
                            <button
                              disabled={!mfaOn}
                              onClick={() => setReset2faTarget(u)}
                              title="Resetar 2FA do usuário"
                              className="p-1.5 rounded-lg bg-gray-800 hover:bg-amber-500/20 disabled:opacity-30 disabled:cursor-not-allowed text-gray-300 hover:text-amber-300 border border-gray-700 transition-colors"
                            >
                              <ShieldOff size={13} />
                            </button>
                            <button
                              onClick={() => { setResetPwdTarget(u); setSendResetEmail(true); }}
                              title="Resetar senha de emergência"
                              className="p-1.5 rounded-lg bg-gray-800 hover:bg-sky-500/20 text-gray-300 hover:text-sky-300 border border-gray-700 transition-colors"
                            >
                              <KeyRound size={13} />
                            </button>
                            <button
                              disabled={togglingId === u.id}
                              onClick={() => handleToggleStatus(u)}
                              title={isActive ? 'Desativar conta' : 'Reativar conta'}
                              className={`p-1.5 rounded-lg border transition-colors ${
                                isActive
                                  ? 'bg-gray-800 hover:bg-red-500/20 text-gray-300 hover:text-red-400 border-gray-700'
                                  : 'bg-[#1D9E75]/20 hover:bg-[#1D9E75]/35 text-emerald-300 border-[#1D9E75]/40'
                              }`}
                            >
                              <Power size={13} />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal: Impersonate Auditado */}
      {impersonateTarget && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-[#0A0F1E] border border-[#EF9F27]/50 rounded-2xl p-6 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-white flex items-center gap-2">
                  <LogIn size={16} className="text-amber-400" />
                  Acesso de Suporte Auditado
                </h2>
                <p className="text-xs text-gray-400 mt-0.5">
                  Sessão temporária de 30 minutos com registro imutável em <code>audit_log</code>.
                </p>
              </div>
              <button onClick={() => setImpersonateTarget(null)} className="text-gray-500 hover:text-white">
                <X size={16} />
              </button>
            </div>

            <div className="bg-gray-900/80 border border-gray-800 rounded-xl p-3 text-xs space-y-1">
              <p className="text-gray-400">Usuário alvo: <span className="text-white font-semibold">{impersonateTarget.name}</span></p>
              <p className="text-gray-400">E-mail: <span className="text-gray-200">{impersonateTarget.email}</span></p>
              <p className="text-gray-400">Empresa: <span className="text-amber-300 font-medium">{impersonateTarget.client_name}</span></p>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-gray-300">
                Motivo do acesso (obrigatório para trilha LGPD/Auditoria)
              </label>
              <textarea
                rows={3}
                value={impersonateReason}
                onChange={(e) => setImpersonateReason(e.target.value)}
                placeholder="Ex.: Chamado #482 — diagnosticar política de patches não aplicada nas máquinas do cliente."
                className="w-full px-3 py-2 bg-gray-950 border border-gray-700 rounded-xl text-xs text-white placeholder-gray-600 focus:outline-none focus:border-amber-500"
              />
            </div>

            <div className="flex items-center gap-2 text-[11px] text-amber-300/90 bg-amber-500/10 border border-amber-500/30 rounded-lg p-2.5">
              <AlertTriangle size={14} className="flex-shrink-0" />
              <span>Um banner permanecerá visível no topo com botão para retornar ao Superadmin a qualquer instante.</span>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                onClick={() => setImpersonateTarget(null)}
                className="px-3.5 py-2 rounded-lg bg-gray-800 hover:bg-gray-700 text-xs text-gray-300"
              >
                Cancelar
              </button>
              <button
                disabled={submitting || impersonateReason.trim().length < 5}
                onClick={handleImpersonate}
                className="px-4 py-2 rounded-lg bg-[#EF9F27] hover:bg-[#F9CA72] disabled:opacity-40 text-xs font-bold text-[#050810] flex items-center gap-1.5"
              >
                <LogIn size={13} />
                {submitting ? 'Iniciando...' : 'Entrar em Modo Suporte'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Confirmar Reset 2FA */}
      {reset2faTarget && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-gray-900 border border-amber-500/40 rounded-2xl p-6 space-y-4">
            <div className="flex items-start justify-between">
              <h2 className="text-base font-bold text-white flex items-center gap-2">
                <ShieldOff size={16} className="text-amber-400" />
                Resetar 2FA de Emergência
              </h2>
              <button onClick={() => setReset2faTarget(null)} className="text-gray-500 hover:text-white"><X size={16} /></button>
            </div>
            <p className="text-xs text-gray-300 leading-relaxed">
              Remover a autenticação em dois fatores (TOTP/E-mail) de <strong className="text-white">{reset2faTarget.email}</strong>?
              O usuário poderá acessar apenas com senha até reconfigurar o 2FA. A ação será registrada em auditoria.
            </p>
            <div className="flex justify-end gap-2">
              <button onClick={() => setReset2faTarget(null)} className="px-3.5 py-2 rounded-lg bg-gray-800 text-xs text-gray-300">
                Cancelar
              </button>
              <button
                disabled={submitting}
                onClick={handleReset2fa}
                className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-xs font-bold text-black"
              >
                {submitting ? 'Resetando...' : 'Confirmar Reset 2FA'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Confirmar Reset Senha */}
      {resetPwdTarget && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-gray-900 border border-sky-500/40 rounded-2xl p-6 space-y-4">
            <div className="flex items-start justify-between">
              <h2 className="text-base font-bold text-white flex items-center gap-2">
                <KeyRound size={16} className="text-sky-400" />
                Resetar Senha de Emergência
              </h2>
              <button onClick={() => setResetPwdTarget(null)} className="text-gray-500 hover:text-white"><X size={16} /></button>
            </div>
            <p className="text-xs text-gray-300 leading-relaxed">
              Gerar nova senha temporária forte para <strong className="text-white">{resetPwdTarget.email}</strong>?
              A troca será exigida obrigatoriamente no próximo login.
            </p>
            <label className="flex items-center gap-2 text-xs text-gray-300 cursor-pointer">
              <input
                type="checkbox"
                checked={sendResetEmail}
                onChange={(e) => setSendResetEmail(e.target.checked)}
                className="rounded border-gray-700 bg-gray-950 accent-[#EF9F27]"
              />
              Enviar senha temporária por e-mail ao usuário
            </label>
            <div className="flex justify-end gap-2">
              <button onClick={() => setResetPwdTarget(null)} className="px-3.5 py-2 rounded-lg bg-gray-800 text-xs text-gray-300">
                Cancelar
              </button>
              <button
                disabled={submitting}
                onClick={handleResetPassword}
                className="px-4 py-2 rounded-lg bg-[#EF9F27] hover:bg-[#F9CA72] disabled:opacity-50 text-xs font-bold text-[#050810]"
              >
                {submitting ? 'Gerando...' : 'Gerar Senha Temporária'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Exibição Única da Senha Temporária */}
      {resetPwdResult && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-[#0A0F1E] border border-[#1D9E75]/60 rounded-2xl p-6 space-y-4">
            <div className="flex items-start justify-between">
              <h2 className="text-base font-bold text-white flex items-center gap-2">
                <Check size={16} className="text-[#1D9E75]" />
                Senha Temporária Gerada
              </h2>
              <button onClick={() => setResetPwdResult(null)} className="text-gray-500 hover:text-white"><X size={16} /></button>
            </div>
            <p className="text-xs text-gray-300">
              Usuário: <strong className="text-white">{resetPwdResult.email}</strong>
            </p>
            <div className="flex items-center justify-between gap-2 bg-gray-950 border border-gray-800 rounded-xl px-3.5 py-2.5">
              <code className="text-sm font-mono text-amber-300 select-all">{resetPwdResult.password}</code>
              <button
                onClick={() => copyPassword(resetPwdResult.password)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-gray-800 hover:bg-gray-700 text-xs text-white"
              >
                {copiedPwd ? <><Check size={12} className="text-emerald-400" /> Copiado</> : <><Copy size={12} /> Copiar</>}
              </button>
            </div>
            <p className="text-[11px] text-gray-400">
              {resetPwdResult.emailSent
                ? '✅ E-mail enviado com sucesso ao usuário. Esta senha não será exibida novamente.'
                : '⚠️ E-mail não enviado (ou SMTP indisponível). Copie e envie ao usuário por canal seguro — não será exibida novamente.'}
            </p>
            <div className="flex justify-end">
              <button
                onClick={() => setResetPwdResult(null)}
                className="px-4 py-2 rounded-lg bg-[#1D9E75] hover:bg-emerald-600 text-xs font-semibold text-white"
              >
                Concluir
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
