'use client';
import { useEffect, useState } from 'react';
import {
  Users, UserPlus, Shield, KeyRound, Power, Trash2, Copy, Check,
  CheckCircle, AlertTriangle, Loader2, Crown, Wrench, Eye, Building2
} from 'lucide-react';
import { authFetch } from '@/lib/auth';

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';

type CompanyRole = 'owner' | 'admin' | 'technician' | 'viewer';

interface CompanyUser {
  id: string;
  name: string;
  email: string;
  role: CompanyRole | 'superadmin';
  is_active: number | boolean;
  mfa_method: string | null;
  must_change_password: number | boolean;
  last_login: string | null;
  created_at: string;
}

interface CompanySummary {
  id: string;
  name: string;
  plan: string;
}

const ROLE_META: Record<string, { label: string; desc: string; badge: string }> = {
  superadmin: {
    label: 'Super Admin',
    desc: 'Acesso global à plataforma Spektr',
    badge: 'bg-purple-500/15 text-purple-300 border-purple-500/30',
  },
  owner: {
    label: 'Master da Empresa',
    desc: 'Acesso total às máquinas da empresa e cria/gerencia toda a equipe (sem Super Admin)',
    badge: 'bg-amber-500/15 text-amber-300 border-amber-500/35',
  },
  admin: {
    label: 'Administrador',
    desc: 'Controla máquinas da empresa e cria técnicos/visualizadores',
    badge: 'bg-blue-500/15 text-blue-300 border-blue-500/30',
  },
  technician: {
    label: 'Técnico / Controle',
    desc: 'Opera máquinas, acesso remoto, scripts, deploy e chamados da empresa',
    badge: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  },
  viewer: {
    label: 'Visualizador',
    desc: 'Consulta painéis e relatórios da empresa sem gerir acessos',
    badge: 'bg-gray-700/60 text-gray-300 border-gray-600/60',
  },
};

export default function CompanyUsersPanel({
  currentUserId,
  currentUserRole,
}: {
  currentUserId: string;
  currentUserRole: string;
}) {
  const isSuperAdmin = currentUserRole === 'superadmin';
  const isOwner = currentUserRole === 'owner';

  const [company, setCompany] = useState<CompanySummary | null>(null);
  const [companies, setCompanies] = useState<CompanySummary[]>([]);
  const [selectedClientId, setSelectedClientId] = useState<string>('');
  const [users, setUsers] = useState<CompanyUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Form novo usuário
  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<CompanyRole>(isSuperAdmin ? 'owner' : 'technician');
  const [password, setPassword] = useState('');
  const [creating, setCreating] = useState(false);

  // Credenciais recém-criadas ou resetadas
  const [issuedCreds, setIssuedCreds] = useState<{
    title: string;
    email: string;
    password: string;
    role?: string;
    emailSent?: boolean;
  } | null>(null);
  const [copied, setCopied] = useState(false);

  // Ações inline
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const loadUsers = async (clientIdOverride?: string) => {
    setLoading(true);
    setError('');
    try {
      const qs = clientIdOverride ? `?client_id=${encodeURIComponent(clientIdOverride)}` : '';
      const r = await authFetch(`${API}/api/company/users${qs}`);
      const d = await r.json();
      if (!r.ok) {
        setError(d.error ?? 'Erro ao carregar usuários da empresa.');
        setLoading(false);
        return;
      }
      setCompany(d.company ?? null);
      setUsers(Array.isArray(d.users) ? d.users : []);
      if (Array.isArray(d.companies)) setCompanies(d.companies);
      if (!clientIdOverride && d.company?.id) setSelectedClientId(d.company.id);
    } catch {
      setError('Falha de comunicação com o servidor.');
    }
    setLoading(false);
  };

  useEffect(() => {
    loadUsers();
  }, []);

  const handleSelectCompany = (cid: string) => {
    setSelectedClientId(cid);
    setIssuedCreds(null);
    loadUsers(cid);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setCreating(true);
    try {
      const body: Record<string, unknown> = {
        name: name.trim(),
        email: email.trim(),
        role,
        ...(password.trim() ? { password: password.trim() } : {}),
        ...(isSuperAdmin && selectedClientId ? { client_id: selectedClientId } : {}),
      };
      const r = await authFetch(`${API}/api/company/users`, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      const d = await r.json();
      if (!r.ok) {
        setError(d.error ?? 'Erro ao criar usuário.');
        setCreating(false);
        return;
      }
      setIssuedCreds({
        title: 'Acesso criado com sucesso',
        email: d.email,
        password: d.initial_password,
        role: ROLE_META[d.role]?.label ?? d.role,
        emailSent: d.email_sent,
      });
      setName('');
      setEmail('');
      setPassword('');
      setRole('technician');
      setShowForm(false);
      await loadUsers(isSuperAdmin ? selectedClientId : undefined);
    } catch {
      setError('Erro de conexão ao criar usuário.');
    }
    setCreating(false);
  };

  const handleUpdateUser = async (
    target: CompanyUser,
    patch: { role?: CompanyRole; is_active?: boolean },
  ) => {
    setError('');
    setBusyId(target.id);
    try {
      const qs = isSuperAdmin && selectedClientId ? `?client_id=${encodeURIComponent(selectedClientId)}` : '';
      const r = await authFetch(`${API}/api/company/users/${target.id}${qs}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      const d = await r.json();
      if (!r.ok) {
        setError(d.error ?? 'Erro ao atualizar usuário.');
      } else {
        setUsers((prev) =>
          prev.map((u) =>
            u.id === target.id
              ? { ...u, role: d.role ?? u.role, is_active: d.is_active ?? u.is_active }
              : u,
          ),
        );
      }
    } catch {
      setError('Erro ao comunicar com o servidor.');
    }
    setBusyId(null);
  };

  const handleResetPassword = async (target: CompanyUser) => {
    setError('');
    setBusyId(target.id);
    try {
      const qs = isSuperAdmin && selectedClientId ? `?client_id=${encodeURIComponent(selectedClientId)}` : '';
      const r = await authFetch(`${API}/api/company/users/${target.id}/reset-password${qs}`, {
        method: 'POST',
        body: '{}',
      });
      const d = await r.json();
      if (!r.ok) {
        setError(d.error ?? 'Erro ao redefinir senha.');
      } else {
        setIssuedCreds({
          title: `Senha temporária gerada para ${target.name}`,
          email: target.email,
          password: d.temporary_password,
          role: ROLE_META[target.role]?.label ?? target.role,
          emailSent: d.email_sent,
        });
      }
    } catch {
      setError('Erro ao redefinir senha.');
    }
    setBusyId(null);
  };

  const handleDeleteUser = async (target: CompanyUser) => {
    setError('');
    setBusyId(target.id);
    try {
      const qs = isSuperAdmin && selectedClientId ? `?client_id=${encodeURIComponent(selectedClientId)}` : '';
      const r = await authFetch(`${API}/api/company/users/${target.id}${qs}`, {
        method: 'DELETE',
      });
      const d = await r.json();
      if (!r.ok) {
        setError(d.error ?? 'Erro ao remover acesso.');
      } else {
        setConfirmDeleteId(null);
        setUsers((prev) => prev.filter((u) => u.id !== target.id));
      }
    } catch {
      setError('Erro ao remover acesso.');
    }
    setBusyId(null);
  };

  const copyCredentials = async () => {
    if (!issuedCreds) return;
    const text = `Acesso Spektr RMM (${company?.name ?? 'Empresa'})\nURL: https://spektr.objetivaatacadista.com.br/login\nE-mail: ${issuedCreds.email}\nSenha: ${issuedCreds.password}${issuedCreds.role ? `\nPerfil: ${issuedCreds.role}` : ''}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {}
  };

  const assignableRoles: CompanyRole[] = isSuperAdmin
    ? ['owner', 'admin', 'technician', 'viewer']
    : isOwner
      ? ['admin', 'technician', 'viewer']
      : ['technician', 'viewer'];

  return (
    <div className="space-y-5">
      {/* Barra superior: Empresa ativa + botão Novo Acesso */}
      <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-xl bg-gray-900/50 border border-gray-800">
        <div className="flex items-center gap-3 min-w-0">
          <span className="p-2 rounded-lg bg-amber-500/10 border border-amber-500/20 text-amber-400">
            <Building2 size={16} />
          </span>
          <div className="min-w-0">
            <p className="text-xs text-gray-400">Organização gerenciada</p>
            {isSuperAdmin && companies.length > 1 ? (
              <select
                value={selectedClientId}
                onChange={(e) => handleSelectCompany(e.target.value)}
                className="mt-0.5 bg-gray-950 border border-gray-700 rounded-lg px-2.5 py-1 text-sm font-semibold text-white focus:outline-none focus:border-amber-500"
              >
                {companies.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.id})
                  </option>
                ))}
              </select>
            ) : (
              <p className="text-sm font-semibold text-white truncate">
                {company?.name ?? 'Carregando...'}{' '}
                {company?.plan && (
                  <span className="ml-1.5 text-[10px] font-medium px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/25">
                    {company.plan}
                  </span>
                )}
              </p>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            setShowForm((v) => !v);
            setError('');
          }}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-gray-950 font-semibold text-xs transition-colors shadow-sm"
        >
          <UserPlus size={14} />{' '}
          {showForm
            ? 'Fechar formulário'
            : isSuperAdmin
              ? 'Novo acesso (Master ou Apoio)'
              : 'Novo usuário de apoio'}
        </button>
      </div>

      {/* Credenciais geradas (exibidas 1 vez para cópia) */}
      {issuedCreds && (
        <div className="p-4 rounded-xl bg-emerald-950/30 border border-emerald-500/40 space-y-2.5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2 text-emerald-400 text-sm font-semibold">
              <CheckCircle size={16} /> {issuedCreds.title}
            </div>
            <button
              type="button"
              onClick={copyCredentials}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-300 text-xs font-medium transition-colors"
            >
              {copied ? <Check size={13} /> : <Copy size={13} />}
              {copied ? 'Copiado!' : 'Copiar credenciais'}
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs bg-gray-950/70 border border-emerald-500/20 rounded-lg p-3 font-mono">
            <div>
              <span className="text-gray-500 block text-[10px] uppercase">E-mail</span>
              <span className="text-white select-all">{issuedCreds.email}</span>
            </div>
            <div>
              <span className="text-gray-500 block text-[10px] uppercase">Senha inicial</span>
              <span className="text-amber-300 select-all">{issuedCreds.password}</span>
            </div>
          </div>
          <p className="text-[11px] text-gray-400">
            {issuedCreds.emailSent
              ? 'Um e-mail de boas-vindas com estas credenciais também foi enviado.'
              : 'Guarde ou envie estas credenciais com segurança ao usuário — a senha não será exibida novamente.'}
          </p>
        </div>
      )}

      {/* Erro */}
      {error && (
        <div className="p-3 rounded-xl bg-red-950/30 border border-red-500/30 text-xs text-red-300 flex items-center gap-2">
          <AlertTriangle size={14} className="text-red-400 flex-shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Formulário de criação */}
      {showForm && (
        <form
          onSubmit={handleCreate}
          className="p-5 rounded-xl bg-gray-900/70 border border-amber-500/30 space-y-4"
        >
          <div>
            <h3 className="text-sm font-semibold text-white">Criar novo acesso para {company?.name ?? 'a empresa'}</h3>
            <p className="text-xs text-gray-400 mt-0.5">
              {isSuperAdmin
                ? 'Como Spektr, você cria o usuário Master da empresa (sem Super Admin global) ou usuários de apoio.'
                : 'Crie usuários de apoio para operar as máquinas da empresa. O acesso Master da empresa é gerenciado pela Spektr.'}
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            <div className="space-y-1">
              <label className="text-xs font-medium text-gray-300 block">Nome completo</label>
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ex.: TI Objetiva Master"
                className="w-full bg-gray-950 border border-gray-700 rounded-lg px-3 py-2 text-sm text-gray-100 placeholder-gray-500 focus:outline-none focus:border-amber-500"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-gray-300 block">E-mail de acesso</label>
              <input
                required
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="ti@objetivaatacadista.com.br"
                className="w-full bg-gray-950 border border-gray-700 rounded-lg px-3 py-2 text-sm text-gray-100 placeholder-gray-500 focus:outline-none focus:border-amber-500"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-gray-300 block">Perfil de permissão</label>
              <select
                value={role}
                onChange={(e) => setRole(e.target.value as CompanyRole)}
                className="w-full bg-gray-950 border border-gray-700 rounded-lg px-3 py-2 text-sm text-gray-100 focus:outline-none focus:border-amber-500"
              >
                {assignableRoles.map((r) => (
                  <option key={r} value={r}>
                    {ROLE_META[r].label}
                  </option>
                ))}
              </select>
              <p className="text-[11px] text-gray-500">{ROLE_META[role].desc}</p>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-gray-300 block">
                Senha inicial <span className="text-gray-500 font-normal">(opcional)</span>
              </label>
              <input
                type="password"
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Deixe vazio para gerar senha automática"
                className="w-full bg-gray-950 border border-gray-700 rounded-lg px-3 py-2 text-sm text-gray-100 placeholder-gray-500 focus:outline-none focus:border-amber-500"
              />
              <p className="text-[11px] text-gray-500">
                Se gerada automaticamente, o usuário troca a senha no 1º login.
              </p>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-gray-800">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="px-3.5 py-2 text-xs text-gray-400 hover:text-white border border-gray-700 rounded-lg hover:bg-gray-800"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={creating}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-gray-950 rounded-lg disabled:opacity-50"
            >
              {creating ? <Loader2 size={13} className="animate-spin" /> : <UserPlus size={13} />}
              {creating ? 'Criando...' : 'Criar acesso'}
            </button>
          </div>
        </form>
      )}

      {/* Legenda compacta dos perfis */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
        <div className="p-3 rounded-xl bg-gray-900/40 border border-gray-800/80 space-y-1">
          <div className="flex items-center gap-1.5 text-amber-300 font-semibold">
            <Crown size={13} /> Master da Empresa
          </div>
          <p className="text-[11px] text-gray-400">
            Acesso total às máquinas da empresa + cria e gerencia outros usuários de controle. Sem acesso Super Admin.
          </p>
        </div>
        <div className="p-3 rounded-xl bg-gray-900/40 border border-gray-800/80 space-y-1">
          <div className="flex items-center gap-1.5 text-emerald-300 font-semibold">
            <Wrench size={13} /> Técnico / Controle
          </div>
          <p className="text-[11px] text-gray-400">
            Opera máquinas, RDP, deploy, scripts, patches e chamados da empresa para ajudar no dia a dia.
          </p>
        </div>
        <div className="p-3 rounded-xl bg-gray-900/40 border border-gray-800/80 space-y-1">
          <div className="flex items-center gap-1.5 text-gray-300 font-semibold">
            <Eye size={13} /> Visualizador
          </div>
          <p className="text-[11px] text-gray-400">
            Acompanhamento de status, inventário e relatórios sem permissão para criar ou editar acessos.
          </p>
        </div>
      </div>

      {/* Lista de usuários */}
      <div className="space-y-2">
        <div className="flex items-center justify-between text-xs text-gray-400 px-1">
          <span className="flex items-center gap-1.5 font-medium text-gray-300">
            <Users size={14} className="text-amber-400" />
            Usuários com acesso ({users.length})
          </span>
        </div>

        {loading ? (
          <div className="p-8 text-center text-sm text-gray-500 flex items-center justify-center gap-2">
            <Loader2 size={15} className="animate-spin" /> Carregando equipe...
          </div>
        ) : users.length === 0 ? (
          <div className="p-8 text-center rounded-xl bg-gray-900/40 border border-gray-800 space-y-2">
            <p className="text-sm text-gray-300 font-medium">Nenhum usuário cadastrado para esta empresa ainda.</p>
            <p className="text-xs text-gray-500">
              Clique em &ldquo;Novo acesso da empresa&rdquo; acima para criar o usuário Master e os técnicos de apoio.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-gray-800/80 border border-gray-800 rounded-xl overflow-hidden bg-gray-900/30">
            {users.map((u) => {
              const meta = ROLE_META[u.role] ?? ROLE_META.viewer;
              const isSelf = u.id === currentUserId;
              const isRowSuperAdmin = u.role === 'superadmin';
              const locked =
                isSelf ||
                isRowSuperAdmin ||
                (!isSuperAdmin && u.role === 'owner') ||
                (currentUserRole === 'admin' && u.role === 'admin');
              const active = !!u.is_active;
              const isBusy = busyId === u.id;

              return (
                <div
                  key={u.id}
                  className={`p-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3 ${
                    !active ? 'opacity-60' : ''
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-full bg-amber-500/15 border border-amber-500/25 flex items-center justify-center text-amber-300 font-bold text-xs flex-shrink-0">
                      {(u.name?.[0] ?? u.email?.[0] ?? '?').toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-medium text-white truncate">{u.name}</span>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${meta.badge}`}>
                          {meta.label}
                        </span>
                        {isSelf && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] bg-gray-800 text-gray-400">
                            Você
                          </span>
                        )}
                        {!active && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] bg-red-500/15 text-red-400 border border-red-500/30">
                            Suspenso
                          </span>
                        )}
                        {u.mfa_method && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] bg-emerald-500/10 text-emerald-400 border border-emerald-500/25">
                            <Shield size={10} /> 2FA
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-gray-400 truncate mt-0.5">
                        {u.email}
                        {u.last_login && (
                          <span className="text-gray-600">
                            {' · '}Último acesso: {new Date(u.last_login).toLocaleString('pt-BR')}
                          </span>
                        )}
                      </p>
                    </div>
                  </div>

                  {/* Ações */}
                  {!locked && (
                    <div className="flex flex-wrap items-center gap-2 flex-shrink-0">
                      <select
                        value={u.role}
                        disabled={isBusy}
                        onChange={(e) => handleUpdateUser(u, { role: e.target.value as CompanyRole })}
                        aria-label={`Alterar perfil de ${u.name}`}
                        className="bg-gray-950 border border-gray-700 rounded-lg px-2 py-1.5 text-xs text-gray-200 focus:outline-none focus:border-amber-500 disabled:opacity-50"
                      >
                        {assignableRoles.map((r) => (
                          <option key={r} value={r}>
                            {ROLE_META[r].label}
                          </option>
                        ))}
                      </select>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleResetPassword(u)}
                        title="Gerar nova senha temporária"
                        className="p-1.5 rounded-lg bg-gray-800 hover:bg-gray-700 border border-gray-700 text-gray-300 hover:text-amber-300 disabled:opacity-50 transition-colors"
                      >
                        <KeyRound size={13} />
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleUpdateUser(u, { is_active: !active })}
                        title={active ? 'Suspender acesso' : 'Reativar acesso'}
                        className={`p-1.5 rounded-lg border disabled:opacity-50 transition-colors ${
                          active
                            ? 'bg-gray-800 hover:bg-amber-500/15 border-gray-700 text-gray-300 hover:text-amber-300'
                            : 'bg-emerald-500/15 hover:bg-emerald-500/25 border-emerald-500/30 text-emerald-400'
                        }`}
                      >
                        <Power size={13} />
                      </button>

                      {confirmDeleteId === u.id ? (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleDeleteUser(u)}
                            className="px-2 py-1 rounded-lg bg-red-500/20 hover:bg-red-500/30 border border-red-500/40 text-red-300 text-[11px] font-semibold"
                          >
                            Remover
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2 py-1 text-[11px] text-gray-400 hover:text-white"
                          >
                            Não
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setConfirmDeleteId(u.id)}
                          title="Remover acesso"
                          className="p-1.5 rounded-lg bg-gray-800 hover:bg-red-500/15 border border-gray-700 text-gray-400 hover:text-red-400 disabled:opacity-50 transition-colors"
                        >
                          <Trash2 size={13} />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
