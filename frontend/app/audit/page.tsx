'use client';
import { useEffect, useState, useCallback, useMemo } from 'react';
import {
  Shield, CheckCircle, XCircle, RefreshCw, Filter, Monitor, Activity,
  Search, ArrowUpDown, ChevronDown, Eye, Copy, Check, X, FileText, Calendar, User
} from 'lucide-react';
import MachineSelect from '@/components/MachineSelect';
import { useI18n } from '@/lib/i18n';

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';
import { authFetch } from '@/lib/auth';

function getActionMeta(action: string, t: (k: string, fb?: string) => string) {
  const map: Record<string, { label: string; color: string; icon: string }> = {
    login: { label: t('audit.action_login', 'Login de Operador'), color: 'bg-blue-500/10 text-blue-400 border-blue-500/20', icon: '👤' },
    logout: { label: t('audit.action_logout', 'Logout'), color: 'bg-gray-500/10 text-gray-400 border-gray-500/20', icon: '🚪' },
    view_processes: { label: t('audit.action_view_processes', 'Ver Processos'), color: 'bg-cyan-500/10 text-cyan-400 border-cyan-500/20', icon: '⚡' },
    kill_process: { label: t('audit.action_kill_process', 'Encerrar Processo'), color: 'bg-red-500/10 text-red-400 border-red-500/20', icon: '🛑' },
    add_resilience_rule: { label: t('audit.action_add_resilience_rule', 'Regra de Resiliência'), color: 'bg-purple-500/10 text-purple-400 border-purple-500/20', icon: '🛡️' },
    resilience_restart: { label: t('audit.action_resilience_restart', 'Reinício Automático'), color: 'bg-amber-500/10 text-amber-400 border-amber-500/20', icon: '🔄' },
    rdp_start: { label: t('audit.action_rdp_start', 'Início Acesso Visual (RDP)'), color: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20', icon: '🖥️' },
    rdp_stop: { label: t('audit.action_rdp_stop', 'Fim Acesso Visual (RDP)'), color: 'bg-gray-500/10 text-gray-400 border-gray-500/20', icon: '⏹️' },
    terminal_start: { label: t('audit.action_terminal_start', 'Início Terminal Remoto'), color: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20', icon: '⌨️' },
    terminal_stop: { label: t('audit.action_terminal_stop', 'Fim Terminal Remoto'), color: 'bg-gray-500/10 text-gray-400 border-gray-500/20', icon: '⏹️' },
    view_inventory: { label: t('audit.action_view_inventory', 'Ver Inventário'), color: 'bg-indigo-500/10 text-indigo-400 border-indigo-500/20', icon: '📦' },
    ai_analysis_cycle: { label: t('audit.action_ai_analysis_cycle', 'Ciclo de IA Preditiva'), color: 'bg-amber-500/15 text-amber-400 border-amber-500/30', icon: '🤖' },
  };
  return map[action] || { label: action, color: 'bg-gray-700/30 text-gray-300 border-gray-600', icon: '📌' };
}

function formatDetailsSummary(action: string, rawDetails: any): string {
  if (!rawDetails) return '—';
  let details = rawDetails;
  if (typeof rawDetails === 'string') {
    try {
      details = JSON.parse(rawDetails);
    } catch {
      return rawDetails;
    }
  }

  if (typeof details !== 'object' || details === null) {
    return String(details);
  }

  if (action === 'ai_analysis_cycle') {
    const ma = details.machines_analyzed ?? 0;
    const ar = details.actions_recommended ?? 0;
    const dur = details.duration_ms ? `${(details.duration_ms / 1000).toFixed(1)}s` : '';
    return `Análise IA: ${ma} máquinas avaliadas · ${ar} anomalias detectadas ${dur ? `(${dur})` : ''}`;
  }

  if (action === 'kill_process') {
    const pid = details.pid ? `PID ${details.pid}` : '';
    const name = details.name || details.process_name || '';
    return `Processo finalizado: ${[name, pid].filter(Boolean).join(' · ')}`;
  }

  if (action === 'rdp_start' || action === 'rdp_stop') {
    const op = details.operator_name || details.operator || details.user || 'Administrador';
    const status = action === 'rdp_start' ? 'iniciado' : 'encerrado';
    return `Acesso visual ${status} por ${op}`;
  }

  if (action === 'terminal_start' || action === 'terminal_stop') {
    const shell = details.shell || 'cmd.exe';
    const op = details.operator_name || details.operator || details.user || 'Administrador';
    return `Terminal (${shell}) ${action === 'terminal_start' ? 'iniciado' : 'encerrado'} por ${op}`;
  }

  if (action === 'login') {
    const u = details.operator_name || details.operator || details.user || details.username || 'Usuário';
    return `Sessão iniciada por ${u}`;
  }

  if (action === 'resilience_restart') {
    return `Auto-recuperação do serviço ${details.service_name || details.target || 'crítico'}`;
  }

  // Generic fallback: format key=value up to 3 entries
  const entries = Object.entries(details)
    .filter(([k]) => !['client_id', 'raw'].includes(k))
    .slice(0, 3)
    .map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : v}`);

  return entries.length > 0 ? entries.join(' · ') : 'Detalhes registrados';
}

export default function AuditPage() {
  const { t } = useI18n();
  const [events, setEvents] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [chainValid, setChainValid] = useState<boolean|null>(null);
  const [brokenAt, setBrokenAt] = useState<number|null>(null);
  
  // Filtros por Máquina e Ação
  const [machines, setMachines] = useState<string[]>([]);
  const [selectedMachine, setSelectedMachine] = useState<string>('all');
  const [selectedAction, setSelectedAction] = useState<string>('all');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [sortOrder, setSortOrder] = useState<'desc' | 'asc'>('desc');

  // Modal para Visualização do JSON Detalhado
  const [selectedEventForModal, setSelectedEventForModal] = useState<any|null>(null);
  const [copied, setCopied] = useState(false);

  const limit = 50;

  const load = useCallback(async (off = 0, machine = selectedMachine, action = selectedAction) => {
    setLoading(true);
    try {
      const q = new URLSearchParams({
        limit: String(limit),
        offset: String(off),
      });
      if (machine && machine !== 'all') q.set('resource', machine);
      if (action && action !== 'all') q.set('action', action);

      const r = await authFetch(`/api/audit?${q.toString()}`);
      const d = await r.json();
      setEvents(d.events ?? []);
      setTotal(d.total ?? 0);
      setOffset(off);
    } finally {
      setLoading(false);
    }
  }, [selectedMachine, selectedAction]);

  const loadMachines = async () => {
    try {
      const r = await authFetch(`/api/audit/machines`);
      const d = await r.json();
      if (Array.isArray(d)) setMachines(d);
    } catch {}
  };

  const verify = async () => {
    try {
      const r = await authFetch(`/api/audit/verify`);
      const d = await r.json();
      setChainValid(d.valid);
      setBrokenAt(d.brokenAt ?? null);
    } catch {}
  };

  useEffect(() => {
    loadMachines();
    verify();
  }, []);

  useEffect(() => {
    load(0, selectedMachine, selectedAction);
  }, [selectedMachine, selectedAction, load]);

  // Client-side quick filter and sort
  const displayEvents = useMemo(() => {
    let list = [...events];
    if (searchTerm.trim()) {
      const q = searchTerm.toLowerCase();
      list = list.filter((e) => {
        const actionStr = (getActionMeta(e.action, t)?.label || e.action).toLowerCase();
        const resStr = (e.resource || '').toLowerCase();
        const ipStr = (e.ip || '').toLowerCase();
        const detailStr = JSON.stringify(e.details || '').toLowerCase();
        return actionStr.includes(q) || resStr.includes(q) || ipStr.includes(q) || detailStr.includes(q);
      });
    }

    if (sortOrder === 'asc') {
      list.sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
    } else {
      list.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    }

    return list;
  }, [events, searchTerm, sortOrder, t]);

  const copyJson = (data: any) => {
    navigator.clipboard.writeText(JSON.stringify(data, null, 2));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-400">
            <Shield size={22} />
          </div>
          <div>
            <h1 className="text-xl font-bold text-white tracking-tight">{t('audit.title', 'Trilha de Auditoria Imutável')}</h1>
            <p className="text-xs text-gray-500">
              {t('audit.events_count', '{total} eventos registrados · Encadeamento criptográfico de blocos SHA-256').replace('{total}', String(total))}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2.5">
          {chainValid !== null && (
            <div className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium border ${
              chainValid ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400' : 'border-red-500/30 bg-red-500/10 text-red-400'
            }`}>
              {chainValid ? <CheckCircle size={14} /> : <XCircle size={14} />}
              {chainValid ? t('audit.chain_valid', 'Cadeia SHA-256 Íntegra') : t('audit.chain_broken', 'Cadeia CORROMPIDA no ID {id}').replace('{id}', String(brokenAt))}
            </div>
          )}
          <button
            onClick={verify}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-gray-900 hover:bg-gray-800 border border-gray-700/80 rounded-lg text-xs text-gray-300 transition-colors"
          >
            <Shield size={13} className="text-amber-400" />
            {t('audit.verify_btn', 'Verificar integridade')}
          </button>
        </div>
      </div>

      {/* Barra de Filtros Avançados */}
      <div className="bg-gray-900/90 border border-gray-800 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3 shadow-lg">
        <div className="flex items-center gap-3 flex-wrap flex-1">
          {/* Busca Textual */}
          <div className="relative min-w-[200px] flex-1 max-w-xs">
            <Search size={13} className="absolute left-2.5 top-2.5 text-gray-500" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder={t('audit.search_ph', 'Buscar em ações, detalhes, IP...')}
              className="w-full bg-gray-950 border border-gray-700/80 rounded-lg pl-8 pr-3 py-1.5 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-amber-500"
            />
            {searchTerm && (
              <button onClick={() => setSearchTerm('')} className="absolute right-2 top-2 text-gray-500 hover:text-white">
                <X size={12} />
              </button>
            )}
          </div>

          {/* Seletor Otimizado de Máquina (MachineSelect Combobox) */}
          <div className="flex items-center gap-1.5">
            <MachineSelect
              machines={machines}
              value={selectedMachine}
              onChange={(val) => setSelectedMachine(val)}
              allLabel={t('audit.all_machines', '🖥️ Todas as Máquinas')}
              placeholder={t('audit.filter_machine_ph', 'Filtrar por Máquina...')}
            />
          </div>

          {/* Seletor de Ação */}
          <div className="flex items-center gap-1.5">
            <select
              value={selectedAction}
              onChange={(e) => setSelectedAction(e.target.value)}
              className="bg-gray-950 border border-gray-700/80 rounded-lg px-3 py-1.5 text-xs text-gray-200 focus:outline-none focus:border-amber-500 min-w-[180px]"
            >
              <option value="all">{t('audit.all_actions', 'Todas as Ações')}</option>
              <option value="login">👤 {t('audit.action_login', 'Login de Operador')}</option>
              <option value="rdp_start">🖥️ {t('audit.action_rdp_start', 'Início Acesso Visual (RDP)')}</option>
              <option value="rdp_stop">⏹️ {t('audit.action_rdp_stop', 'Fim Acesso Visual (RDP)')}</option>
              <option value="terminal_start">⌨️ {t('audit.action_terminal_start', 'Terminal Remoto')}</option>
              <option value="kill_process">🛑 {t('audit.action_kill_process', 'Encerramento de Processo')}</option>
              <option value="ai_analysis_cycle">🤖 {t('audit.action_ai_analysis_cycle', 'Ciclo de IA Preditiva')}</option>
              <option value="resilience_restart">🔄 {t('audit.action_resilience_restart', 'Reinício Automático')}</option>
              <option value="view_processes">⚡ {t('audit.action_view_processes', 'Visualização de Processos')}</option>
            </select>
          </div>

          {/* Ordenação por Data */}
          <button
            type="button"
            onClick={() => setSortOrder(sortOrder === 'desc' ? 'asc' : 'desc')}
            className="flex items-center gap-1.5 px-2.5 py-1.5 bg-gray-950 border border-gray-700/80 rounded-lg text-xs text-gray-300 hover:text-white transition-colors"
            title="Alternar ordem cronológica"
          >
            <ArrowUpDown size={12} className="text-amber-400" />
            <span>{sortOrder === 'desc' ? t('audit.most_recent', 'Mais recentes') : t('audit.oldest', 'Mais antigos')}</span>
          </button>

          {(selectedMachine !== 'all' || selectedAction !== 'all' || searchTerm) && (
            <button
              onClick={() => { setSelectedMachine('all'); setSelectedAction('all'); setSearchTerm(''); }}
              className="text-xs text-amber-400 hover:underline px-2 py-1 font-medium"
            >
              {t('audit.clear_filters', 'Limpar filtros')}
            </button>
          )}
        </div>

        <div className="text-xs text-gray-500 font-mono">
          {t('audit.records_count', '{count} de {total} registros').replace('{count}', String(displayEvents.length)).replace('{total}', String(total))}
        </div>
      </div>

      {/* Tabela de Eventos */}
      <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden shadow-xl">
        <div className="overflow-x-auto">
          <table className="w-full text-sm min-w-[750px]">
            <thead className="bg-gray-950/70 border-b border-gray-800 text-[11px] uppercase tracking-wider text-gray-400 font-medium">
              <tr>
                <th className="text-left px-3.5 py-2.5">{t('audit.col_datetime', 'Data & Hora')}</th>
                <th className="text-left px-3.5 py-2.5">{t('audit.col_action', 'Ação Executada')}</th>
                <th className="text-left px-3.5 py-2.5">{t('audit.col_target', 'Dispositivo / Alvo')}</th>
                <th className="text-left px-3.5 py-2.5">{t('audit.col_ip', 'IP Origem')}</th>
                <th className="text-left px-3.5 py-2.5">{t('audit.col_details', 'Resumo dos Detalhes')}</th>
                <th className="text-right px-3.5 py-2.5">{t('audit.col_inspect', 'Inspeção')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-800/60">
              {loading && (
                <tr>
                  <td colSpan={6} className="text-center py-12 text-gray-500">
                    <RefreshCw size={18} className="animate-spin mx-auto mb-2 text-amber-400" />
                    {t('audit.loading', 'Carregando registros de auditoria...')}
                  </td>
                </tr>
              )}
              {!loading && displayEvents.length === 0 && (
                <tr>
                  <td colSpan={6} className="text-center py-10 text-gray-500 text-xs">
                    {t('audit.empty', 'Nenhum registro encontrado para os filtros selecionados.')}
                  </td>
                </tr>
              )}
              {!loading && displayEvents.map((e) => {
                const actionMeta = getActionMeta(e.action, t);
                const summary = formatDetailsSummary(e.action, e.details);

                return (
                  <tr key={e.id} className="hover:bg-gray-800/30 transition-colors">
                    {/* Timestamp */}
                    <td className="px-3.5 py-2.5 text-gray-400 text-xs font-mono whitespace-nowrap">
                      {new Date(e.created_at).toLocaleString('pt-BR')}
                    </td>

                    {/* Action Badge */}
                    <td className="px-3.5 py-2.5 whitespace-nowrap">
                      <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium border ${actionMeta.color}`}>
                        <span>{actionMeta.icon}</span>
                        <span>{actionMeta.label}</span>
                      </span>
                    </td>

                    {/* Target / Resource */}
                    <td className="px-3.5 py-2.5 whitespace-nowrap">
                      {e.resource ? (
                        <button
                          onClick={() => setSelectedMachine(e.resource)}
                          className="flex items-center gap-1 text-amber-400 hover:text-amber-300 font-mono text-xs font-medium transition-colors"
                          title={t('audit.filter_this_machine', 'Filtrar por esta máquina')}
                        >
                          <Monitor size={12} className="opacity-70" />
                          <span>{e.resource}</span>
                        </button>
                      ) : (
                        <span className="text-gray-600 text-xs">—</span>
                      )}
                    </td>

                    {/* Client IP */}
                    <td className="px-3.5 py-2.5 text-gray-500 text-xs font-mono whitespace-nowrap">
                      {e.ip || '—'}
                    </td>

                    {/* Formatted Summary */}
                    <td className="px-3.5 py-2.5 text-gray-300 text-xs max-w-[340px] truncate" title={summary}>
                      {summary}
                    </td>

                    {/* View Details / Modal Trigger */}
                    <td className="px-3.5 py-2.5 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setSelectedEventForModal(e)}
                        className="inline-flex items-center gap-1 px-2 py-1 bg-gray-800/80 hover:bg-gray-700 border border-gray-700 rounded-md text-[11px] text-gray-300 hover:text-white transition-colors"
                        title="Ver JSON estruturado completo"
                      >
                        <Eye size={12} className="text-amber-400" />
                        <span>{t('audit.view_json', 'Ver JSON')}</span>
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Paginação */}
      {total > limit && (
        <div className="flex justify-center items-center gap-3 pt-2">
          <button
            onClick={() => load(Math.max(0, offset - limit))}
            disabled={offset === 0}
            className="px-3.5 py-1.5 bg-gray-900 border border-gray-800 text-xs font-medium text-gray-300 rounded-lg disabled:opacity-40 hover:bg-gray-800 hover:text-white transition-colors"
          >
            ← Página Anterior
          </button>
          <span className="text-gray-500 text-xs font-mono">
            Página {Math.floor(offset / limit) + 1} de {Math.ceil(total / limit)}
          </span>
          <button
            onClick={() => load(offset + limit)}
            disabled={offset + limit >= total}
            className="px-3.5 py-1.5 bg-gray-900 border border-gray-800 text-xs font-medium text-gray-300 rounded-lg disabled:opacity-40 hover:bg-gray-800 hover:text-white transition-colors"
          >
            Próxima Página →
          </button>
        </div>
      )}

      {/* Modal de Detalhes do Evento & JSON Viewer */}
      {selectedEventForModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-in fade-in duration-150">
          <div className="bg-gray-900 border border-gray-800 rounded-2xl w-full max-w-2xl max-h-[85vh] flex flex-col shadow-2xl overflow-hidden">
            {/* Modal Header */}
            <div className="px-5 py-4 border-b border-gray-800 flex items-center justify-between bg-gray-950/60">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-amber-500/10 border border-amber-500/20 rounded-lg text-amber-400">
                  <FileText size={18} />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-white">
                    Inspeção de Auditoria — Evento #{selectedEventForModal.id}
                  </h3>
                  <p className="text-[11px] text-gray-500">
                    Hash SHA-256 encadeado no registro imutável
                  </p>
                </div>
              </div>
              <button
                onClick={() => setSelectedEventForModal(null)}
                className="p-1 text-gray-400 hover:text-white rounded-lg hover:bg-gray-800 transition-colors"
              >
                <X size={18} />
              </button>
            </div>

            {/* Modal Content */}
            <div className="p-5 space-y-4 overflow-y-auto">
              {/* Event Attributes Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
                <div className="bg-gray-950/80 p-2.5 rounded-lg border border-gray-800/80">
                  <span className="text-gray-500 block text-[10px] uppercase font-semibold">{t('audit.col_datetime', 'Data / Hora')}</span>
                  <span className="text-white font-mono">{new Date(selectedEventForModal.created_at).toLocaleString('pt-BR')}</span>
                </div>
                <div className="bg-gray-950/80 p-2.5 rounded-lg border border-gray-800/80">
                  <span className="text-gray-500 block text-[10px] uppercase font-semibold">{t('audit.col_action', 'Ação')}</span>
                  <span className="text-amber-400 font-medium">
                    {getActionMeta(selectedEventForModal.action, t)?.label || selectedEventForModal.action}
                  </span>
                </div>
                <div className="bg-gray-950/80 p-2.5 rounded-lg border border-gray-800/80">
                  <span className="text-gray-500 block text-[10px] uppercase font-semibold">{t('audit.col_target', 'Máquina / Alvo')}</span>
                  <span className="text-white font-mono">{selectedEventForModal.resource || '—'}</span>
                </div>
                <div className="bg-gray-950/80 p-2.5 rounded-lg border border-gray-800/80">
                  <span className="text-gray-500 block text-[10px] uppercase font-semibold">{t('audit.col_ip', 'IP Origem')}</span>
                  <span className="text-white font-mono">{selectedEventForModal.ip || '—'}</span>
                </div>
                <div className="bg-gray-950/80 p-2.5 rounded-lg border border-gray-800/80 col-span-2">
                  <span className="text-gray-500 block text-[10px] uppercase font-semibold">{t('audit.col_details', 'Resumo Formatado')}</span>
                  <span className="text-gray-200">
                    {formatDetailsSummary(selectedEventForModal.action, selectedEventForModal.details)}
                  </span>
                </div>
              </div>

              {/* JSON Raw Viewer */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-gray-400 font-semibold uppercase text-[11px]">Payload Estruturado (JSON)</span>
                  <button
                    onClick={() => copyJson(selectedEventForModal.details)}
                    className="flex items-center gap-1 text-[11px] text-amber-400 hover:text-amber-300 font-medium"
                  >
                    {copied ? <Check size={12} className="text-emerald-400" /> : <Copy size={12} />}
                    <span>{copied ? 'Copiado!' : 'Copiar JSON'}</span>
                  </button>
                </div>
                <pre className="p-3 bg-gray-950 border border-gray-800 rounded-xl text-xs font-mono text-emerald-400 overflow-x-auto max-h-60 scrollbar-thin scrollbar-thumb-gray-800">
                  {JSON.stringify(
                    typeof selectedEventForModal.details === 'string'
                      ? (() => { try { return JSON.parse(selectedEventForModal.details); } catch { return selectedEventForModal.details; } })()
                      : selectedEventForModal.details,
                    null,
                    2
                  )}
                </pre>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="px-5 py-3 border-t border-gray-800 bg-gray-950/60 flex justify-end">
              <button
                onClick={() => setSelectedEventForModal(null)}
                className="px-4 py-1.5 bg-gray-800 hover:bg-gray-700 text-xs font-medium text-white rounded-lg transition-colors"
              >
                {t('ui.cancel', 'Fechar')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
