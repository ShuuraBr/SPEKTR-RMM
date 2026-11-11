'use client';
import { useEffect, useState, useCallback } from 'react';
import { Shield, CheckCircle, XCircle, RefreshCw, Filter, Monitor, Activity, Search } from 'lucide-react';

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';
import { authFetch } from '@/lib/auth';

const ACTION_LABELS: Record<string, string> = {
  login: 'Login', logout: 'Logout', view_processes: 'Ver Processos',
  kill_process: 'Encerrar Processo', add_resilience_rule: 'Regra de Resiliência',
  resilience_restart: 'Reinício Automático', rdp_start: 'Início Acesso Visual (RDP)',
  rdp_stop: 'Fim Acesso Visual (RDP)', terminal_start: 'Início Terminal Remoto',
  terminal_stop: 'Fim Terminal Remoto', view_inventory: 'Ver Inventário',
  ai_analysis_cycle: 'Ciclo de IA Preditiva',
};

export default function AuditPage() {
  const [events, setEvents] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [chainValid, setChainValid] = useState<boolean|null>(null);
  const [brokenAt, setBrokenAt] = useState<number|null>(null);
  
  // Filtros por Máquina e Ação (Item 2)
  const [machines, setMachines] = useState<string[]>([]);
  const [selectedMachine, setSelectedMachine] = useState<string>('all');
  const [selectedAction, setSelectedAction] = useState<string>('all');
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

      const r = await authFetch(`${API}/api/audit?${q.toString()}`);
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
      const r = await authFetch(`${API}/api/audit/machines`);
      const d = await r.json();
      if (Array.isArray(d)) setMachines(d);
    } catch {}
  };

  const verify = async () => {
    const r = await authFetch(`${API}/api/audit/verify`);
    const d = await r.json();
    setChainValid(d.valid);
    setBrokenAt(d.brokenAt ?? null);
  };

  useEffect(() => {
    loadMachines();
    verify();
  }, []);

  useEffect(() => {
    load(0, selectedMachine, selectedAction);
  }, [selectedMachine, selectedAction, load]);

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-3">
          <Shield size={20} className="text-amber-400" />
          <div>
            <h1 className="text-xl font-bold text-white">Auditoria Imutável por Máquina</h1>
            <p className="text-xs text-gray-500">
              {total} eventos registrados · encadeamento criptográfico SHA-256
            </p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          {chainValid !== null && (
            <div className={`flex items-center gap-2 px-3 py-2 rounded-lg text-sm border ${
              chainValid ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400' : 'border-red-500/30 bg-red-500/10 text-red-400'
            }`}>
              {chainValid ? <CheckCircle size={14} /> : <XCircle size={14} />}
              {chainValid ? 'Cadeia íntegra' : `Cadeia CORROMPIDA no ID ${brokenAt}`}
            </div>
          )}
          <button onClick={verify} className="flex items-center gap-2 px-3 py-2 bg-gray-800 border border-gray-700 rounded-lg text-sm text-gray-400 hover:text-gray-200">
            <Shield size={13} />Verificar cadeia
          </button>
        </div>
      </div>

      {/* Barra de Filtros por Máquina e Ação (Item 2) */}
      <div className="bg-gray-900 border border-gray-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3 flex-wrap flex-1">
          {/* Seletor de Máquina */}
          <div className="flex items-center gap-2 min-w-[240px]">
            <Monitor size={15} className="text-amber-400" />
            <select
              value={selectedMachine}
              onChange={(e) => setSelectedMachine(e.target.value)}
              className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-gray-200 focus:outline-none focus:border-amber-500 transition-colors"
            >
              <option value="all">🖥️ Todas as Máquinas (Geral)</option>
              {machines.map((m) => (
                <option key={m} value={m}>{m}</option>
              ))}
            </select>
          </div>

          {/* Seletor de Ação */}
          <div className="flex items-center gap-2 min-w-[220px]">
            <Filter size={15} className="text-gray-400" />
            <select
              value={selectedAction}
              onChange={(e) => setSelectedAction(e.target.value)}
              className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-gray-200 focus:outline-none focus:border-amber-500 transition-colors"
            >
              <option value="all">Todas as Ações</option>
              <option value="rdp_start">Início Acesso Visual (RDP)</option>
              <option value="rdp_stop">Fim Acesso Visual (RDP)</option>
              <option value="terminal_start">Terminal Remoto</option>
              <option value="login">Login de Usuário</option>
              <option value="view_processes">Visualização de Processos</option>
              <option value="kill_process">Encerramento de Processo</option>
              <option value="ai_analysis_cycle">Ciclo de IA Preditiva</option>
            </select>
          </div>

          {(selectedMachine !== 'all' || selectedAction !== 'all') && (
            <button
              onClick={() => { setSelectedMachine('all'); setSelectedAction('all'); }}
              className="text-xs text-amber-400 hover:underline px-2 py-1"
            >
              Limpar filtros
            </button>
          )}
        </div>

        <div className="text-xs text-gray-500">
          Exibindo {events.length} de {total} registros
        </div>
      </div>

      <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-auto">
        <table className="w-full text-sm min-w-[600px]">
          <thead className="border-b border-gray-800">
            <tr>
              <th className="text-left text-xs text-gray-500 px-3 py-2">Data/Hora</th>
              <th className="text-left text-xs text-gray-500 px-3 py-2">Ação</th>
              <th className="text-left text-xs text-gray-500 px-3 py-2">Máquina / Recurso</th>
              <th className="text-left text-xs text-gray-500 px-3 py-2">IP de Origem</th>
              <th className="text-left text-xs text-gray-500 px-3 py-2">Detalhes</th>
            </tr>
          </thead>
          <tbody>
            {loading && (
              <tr>
                <td colSpan={5} className="text-center py-10 text-gray-500">
                  <RefreshCw size={16} className="animate-spin mx-auto mb-2" />Carregando registros...
                </td>
              </tr>
            )}
            {!loading && events.length === 0 && (
              <tr>
                <td colSpan={5} className="text-center py-8 text-gray-500">
                  Nenhum evento encontrado para o filtro selecionado.
                </td>
              </tr>
            )}
            {!loading && events.map((e) => (
              <tr key={e.id} className="border-t border-gray-800/40 hover:bg-gray-800/20">
                <td className="px-3 py-2 text-gray-500 text-xs font-mono whitespace-nowrap">
                  {new Date(e.created_at).toLocaleString('pt-BR')}
                </td>
                <td className="px-3 py-2">
                  <span className="bg-amber-500/10 text-amber-400 text-xs px-2 py-0.5 rounded-full font-medium">
                    {ACTION_LABELS[e.action] ?? e.action}
                  </span>
                </td>
                <td className="px-3 py-2">
                  {e.resource ? (
                    <button
                      onClick={() => setSelectedMachine(e.resource)}
                      className="text-amber-400 hover:underline text-xs font-mono font-medium text-left"
                      title="Filtrar apenas por esta máquina"
                    >
                      {e.resource}
                    </button>
                  ) : (
                    <span className="text-gray-600 text-xs">—</span>
                  )}
                </td>
                <td className="px-3 py-2 text-gray-500 text-xs font-mono">{e.ip}</td>
                <td className="px-3 py-2 text-gray-400 text-xs truncate max-w-[260px]">
                  {e.details && typeof e.details === 'object' ? JSON.stringify(e.details).slice(0, 100) : String(e.details ?? '')}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {total > limit && (
        <div className="flex justify-center gap-3">
          <button
            onClick={() => load(Math.max(0, offset - limit))}
            disabled={offset === 0}
            className="px-4 py-2 bg-gray-800 border border-gray-700 text-sm text-gray-400 rounded-lg disabled:opacity-50 hover:text-gray-200"
          >
            Anterior
          </button>
          <span className="self-center text-gray-500 text-sm">
            {Math.floor(offset / limit) + 1} / {Math.ceil(total / limit)}
          </span>
          <button
            onClick={() => load(offset + limit)}
            disabled={offset + limit >= total}
            className="px-4 py-2 bg-gray-800 border border-gray-700 text-sm text-gray-400 rounded-lg disabled:opacity-50 hover:text-gray-200"
          >
            Próxima
          </button>
        </div>
      )}
    </div>
  );
}
