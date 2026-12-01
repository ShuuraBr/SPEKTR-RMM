'use client';
import { useEffect, useState } from 'react';
import {
  Activity, Plus, Trash2, RefreshCw, Zap, Power, CheckCircle, AlertTriangle, Clock, Shield,
} from 'lucide-react';
import ConfirmDialog from '@/components/ConfirmDialog';
import { useI18n } from '@/lib/i18n';
import MachineSelect from '@/components/MachineSelect';
import { authFetch } from '@/lib/auth';

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';

interface SelfHealingRule {
  id: string;
  name: string;
  metric: 'cpu_pct' | 'ram_pct' | 'disk_pct';
  threshold: number;
  action_type: 'clean_temp' | 'restart_service' | 'run_script';
  action_target: string | null;
  target_machine_id: string | null;
  target_hostname: string | null;
  cooldown_minutes: number;
  notify_on_trigger: number;
  enabled: number;
  last_triggered_at: string | null;
}

interface SelfHealingLog {
  id: string;
  rule_name: string | null;
  hostname: string | null;
  machine_id: string;
  metric: string;
  metric_value: number;
  action_dispatched: string;
  status: string;
  details: string | null;
  created_at: string;
}

export default function ResiliencePage() {
  const { t } = useI18n();
  const [tab, setTab] = useState<'selfhealing' | 'services'>('selfhealing');
  const [machines, setMachines] = useState<any[]>([]);
  const [scripts, setScripts] = useState<any[]>([]);

  // ── Tab 1: Self-Healing Condicional ──────────────────────────
  const [shRules, setShRules] = useState<SelfHealingRule[]>([]);
  const [shLogs, setShLogs] = useState<SelfHealingLog[]>([]);
  const [shLoading, setShLoading] = useState(false);
  const [shAdding, setShAdding] = useState(false);
  const [shForm, setShForm] = useState({
    name: '',
    metric: 'disk_pct' as 'cpu_pct' | 'ram_pct' | 'disk_pct',
    threshold: 90,
    action_type: 'clean_temp' as 'clean_temp' | 'restart_service' | 'run_script',
    action_target: '',
    target_machine_id: '',
    cooldown_minutes: 30,
    notify_on_trigger: true,
  });

  // ── Tab 2: Watchdog de Serviços Windows ──────────────────────
  const [sel, setSel] = useState('');
  const [rules, setRules] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [form, setForm] = useState({ name: '', service_name: '', auto_restart: true });
  const [adding, setAdding] = useState(false);
  const [confirmDelRule, setConfirmDelRule] = useState<string | null>(null);

  const loadSelfHealing = async () => {
    setShLoading(true);
    try {
      const [r, l] = await Promise.all([
        authFetch(`${API}/api/self-healing/rules`).then(x => x.json()).catch(() => []),
        authFetch(`${API}/api/self-healing/logs`).then(x => x.json()).catch(() => []),
      ]);
      setShRules(Array.isArray(r) ? r : []);
      setShLogs(Array.isArray(l) ? l : []);
    } finally {
      setShLoading(false);
    }
  };

  useEffect(() => {
    authFetch(`${API}/api/machines`).then(r => r.json()).then(d => setMachines(Array.isArray(d) ? d : [])).catch(() => {});
    authFetch(`${API}/api/scripts`).then(r => r.json()).then(d => setScripts(Array.isArray(d) ? d : [])).catch(() => {});
    loadSelfHealing();
  }, []);

  useEffect(() => {
    if (!sel) { setRules([]); return; }
    setLoading(true);
    authFetch(`${API}/api/machines/${sel}/resilience`).then(r => r.json())
      .then(d => setRules(Array.isArray(d) ? d : [])).finally(() => setLoading(false));
  }, [sel]);

  const addSelfHealingRule = async () => {
    if (!shForm.name.trim()) return;
    if (shForm.action_type !== 'clean_temp' && !shForm.action_target.trim()) return;
    setShAdding(true);
    try {
      const r = await authFetch(`${API}/api/self-healing/rules`, {
        method: 'POST',
        body: JSON.stringify({
          ...shForm,
          target_machine_id: shForm.target_machine_id || null,
          action_target: shForm.action_type === 'clean_temp' ? null : shForm.action_target.trim(),
        }),
      });
      if (r.ok) {
        setShForm({
          name: '', metric: 'disk_pct', threshold: 90, action_type: 'clean_temp',
          action_target: '', target_machine_id: '', cooldown_minutes: 30, notify_on_trigger: true,
        });
        await loadSelfHealing();
      }
    } finally {
      setShAdding(false);
    }
  };

  const toggleSelfHealing = async (id: string) => {
    await authFetch(`${API}/api/self-healing/rules/${id}/toggle`, { method: 'PATCH', body: '{}' });
    await loadSelfHealing();
  };

  const deleteSelfHealing = async (id: string) => {
    await authFetch(`${API}/api/self-healing/rules/${id}`, { method: 'DELETE' });
    setShRules(r => r.filter(x => x.id !== id));
  };

  const addRule = async () => {
    if (!form.name || !form.service_name || !sel) return;
    setAdding(true);
    try {
      await authFetch(`${API}/api/machines/${sel}/resilience`, { method: 'POST', body: JSON.stringify(form) });
      const r = await authFetch(`${API}/api/machines/${sel}/resilience`);
      setRules(await r.json());
      setForm({ name: '', service_name: '', auto_restart: true });
    } finally {
      setAdding(false);
    }
  };

  const delRule = async (ruleId: string) => {
    setConfirmDelRule(null);
    await authFetch(`${API}/api/machines/${sel}/resilience/${ruleId}`, { method: 'DELETE' });
    setRules(r => r.filter(x => x.id !== ruleId));
  };

  const metricLabel = (m: string) => ({ cpu_pct: 'CPU', ram_pct: 'RAM', disk_pct: 'Disco' }[m] ?? m);
  const actionLabel = (a: string, target: string | null) => {
    if (a === 'clean_temp') return 'Limpar arquivos temporários (%TEMP% + Windows\\Temp)';
    if (a === 'restart_service') return `Reiniciar serviço Windows (${target})`;
    if (a === 'run_script') {
      const s = scripts.find(x => x.id === target);
      return `Executar script (${s?.name || target})`;
    }
    return a;
  };

  const inputCls = 'bg-gray-800 border border-gray-700 text-gray-200 text-sm rounded-lg px-3 py-2 focus:outline-none focus:border-amber-500';

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-3">
          <Activity size={20} className="text-amber-400" />
          <div>
            <h1 className="text-xl font-bold text-white">{t('resil.title', 'Auto-Remediação & Resiliência')}</h1>
            <p className="text-xs text-gray-500">
              {t('resil.subtitle', 'Gatilhos condicionais de Self-Healing (CPU/RAM/Disco) e Watchdog automático de serviços Windows')}
            </p>
          </div>
        </div>
        <button onClick={loadSelfHealing}
          className="flex items-center gap-1.5 px-3 py-2 bg-gray-800 hover:bg-gray-700 border border-gray-700 rounded-lg text-xs text-gray-300">
          <RefreshCw size={12} className={shLoading ? 'animate-spin' : ''} /> Atualizar
        </button>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 border-b border-gray-800">
        {([
          ['selfhealing', `Auto-Remediação / Self-Healing (${shRules.length})`, Zap],
          ['services', 'Watchdog de Serviços Windows', Shield],
        ] as const).map(([k, label, Icon]) => (
          <button key={k} onClick={() => setTab(k)}
            className={`flex items-center gap-1.5 px-4 py-2 text-sm border-b-2 -mb-px transition-colors ${
              tab === k ? 'border-amber-400 text-amber-400 font-medium' : 'border-transparent text-gray-500 hover:text-gray-300'
            }`}>
            <Icon size={14} />{label}
          </button>
        ))}
      </div>

      {/* ── TAB 1: SELF-HEALING CONDICIONAL ── */}
      {tab === 'selfhealing' && (
        <div className="space-y-5">
          <div className="bg-gray-900 border border-gray-800 rounded-xl p-5 space-y-4">
            <h2 className="text-sm font-semibold text-white flex items-center gap-2">
              <Zap size={14} className="text-amber-400" /> Criar regra condicional de Self-Healing
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label className="text-xs text-gray-500 block mb-1">Nome da regra</label>
                <input value={shForm.name} onChange={e => setShForm(f => ({ ...f, name: e.target.value }))}
                  placeholder="Ex: Auto-limpeza Disco Crítico" className={`${inputCls} w-full`} />
              </div>
              <div>
                <label className="text-xs text-gray-500 block mb-1">Quando a métrica atingir</label>
                <div className="flex gap-2">
                  <select value={shForm.metric} onChange={e => setShForm(f => ({ ...f, metric: e.target.value as any }))}
                    className={`${inputCls} flex-1`}>
                    <option value="disk_pct">Disco usado (%)</option>
                    <option value="ram_pct">RAM usada (%)</option>
                    <option value="cpu_pct">CPU usada (%)</option>
                  </select>
                  <input type="number" min={50} max={99} value={shForm.threshold}
                    onChange={e => setShForm(f => ({ ...f, threshold: Number(e.target.value) }))}
                    className={`${inputCls} w-20 text-center`} />
                </div>
              </div>
              <div>
                <label className="text-xs text-gray-500 block mb-1">Executar ação automática</label>
                <select value={shForm.action_type} onChange={e => setShForm(f => ({ ...f, action_type: e.target.value as any, action_target: '' }))}
                  className={`${inputCls} w-full`}>
                  <option value="clean_temp">Limpar Temp + Cache Update</option>
                  <option value="restart_service">Reiniciar Serviço Windows</option>
                  <option value="run_script">Executar Script Salvo</option>
                </select>
              </div>
              <div>
                <label className="text-xs text-gray-500 block mb-1">Alvo (Escopo)</label>
                <select value={shForm.target_machine_id} onChange={e => setShForm(f => ({ ...f, target_machine_id: e.target.value }))}
                  className={`${inputCls} w-full`}>
                  <option value="">Todas as máquinas do parque</option>
                  {machines.map(m => <option key={m.id} value={m.id}>{m.hostname}</option>)}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
              {shForm.action_type === 'restart_service' && (
                <div>
                  <label className="text-xs text-gray-500 block mb-1">Nome do serviço Windows</label>
                  <input value={shForm.action_target} onChange={e => setShForm(f => ({ ...f, action_target: e.target.value }))}
                    placeholder="Ex: Spooler, MSSQLSERVER" className={`${inputCls} w-full`} />
                </div>
              )}
              {shForm.action_type === 'run_script' && (
                <div>
                  <label className="text-xs text-gray-500 block mb-1">Script remoto aprovado</label>
                  <select value={shForm.action_target} onChange={e => setShForm(f => ({ ...f, action_target: e.target.value }))}
                    className={`${inputCls} w-full`}>
                    <option value="">Selecione um script...</option>
                    {scripts.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                </div>
              )}
              <div>
                <label className="text-xs text-gray-500 block mb-1">Cooldown anti-loop (minutos)</label>
                <input type="number" min={5} max={1440} value={shForm.cooldown_minutes}
                  onChange={e => setShForm(f => ({ ...f, cooldown_minutes: Number(e.target.value) }))}
                  className={`${inputCls} w-full`} />
              </div>
              <div className="flex items-center justify-between gap-3">
                <label className="flex items-center gap-2 text-xs text-gray-400 cursor-pointer">
                  <input type="checkbox" checked={shForm.notify_on_trigger}
                    onChange={e => setShForm(f => ({ ...f, notify_on_trigger: e.target.checked }))}
                    className="accent-amber-500" />
                  Alertar via Webhooks (WhatsApp/Teams)
                </label>
                <button onClick={addSelfHealingRule}
                  disabled={shAdding || !shForm.name.trim() || (shForm.action_type !== 'clean_temp' && !shForm.action_target.trim())}
                  className="flex items-center gap-1.5 px-4 py-2 bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-gray-950 font-semibold text-xs rounded-lg">
                  {shAdding ? <RefreshCw size={12} className="animate-spin" /> : <Plus size={12} />}
                  Ativar regra
                </button>
              </div>
            </div>
          </div>

          {/* Lista de regras Self-Healing */}
          <div className="space-y-2">
            {shRules.length === 0 && (
              <div className="bg-gray-900 border border-gray-800 rounded-xl p-8 text-center text-gray-500 text-sm">
                Nenhuma regra de auto-remediação configurada ainda. Crie sua primeira regra acima (ex.: Disco ≥ 90% → Limpar Temp).
              </div>
            )}
            {shRules.map(r => (
              <div key={r.id} className="bg-gray-900 border border-gray-800 rounded-xl p-4 flex items-center justify-between gap-3 flex-wrap">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className={`font-semibold text-sm ${r.enabled ? 'text-white' : 'text-gray-500 line-through'}`}>{r.name}</span>
                    <span className="text-xs px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30 font-mono">
                      SE {metricLabel(r.metric)} ≥ {r.threshold}%
                    </span>
                    <span className="text-xs px-2 py-0.5 rounded-full bg-gray-800 text-gray-400">
                      {r.target_hostname ? `Máquina: ${r.target_hostname}` : 'Todo o parque'}
                    </span>
                  </div>
                  <div className="text-xs text-gray-400 mt-1">
                    → {actionLabel(r.action_type, r.action_target)} · Cooldown: {r.cooldown_minutes}min
                    {r.last_triggered_at && ` · Último disparo: ${new Date(r.last_triggered_at).toLocaleString('pt-BR')}`}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <button onClick={() => toggleSelfHealing(r.id)}
                    className={`p-2 rounded-lg border transition-colors ${
                      r.enabled
                        ? 'text-emerald-400 border-emerald-500/30 bg-emerald-500/10'
                        : 'text-gray-500 border-gray-700 bg-gray-800'
                    }`}>
                    <Power size={14} />
                  </button>
                  <button onClick={() => deleteSelfHealing(r.id)}
                    className="p-2 text-red-400 hover:bg-red-500/10 rounded-lg transition-colors">
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            ))}
          </div>

          {/* Histórico de Execuções Automáticas */}
          {shLogs.length > 0 && (
            <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-gray-800 text-xs font-semibold text-gray-400 uppercase flex items-center gap-2">
                <Clock size={12} className="text-amber-400" /> Histórico de Auto-Remediações Acionadas
              </div>
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-gray-800 text-gray-500 uppercase">
                    <th className="text-left px-4 py-2">Data</th>
                    <th className="text-left px-4 py-2">Máquina</th>
                    <th className="text-left px-4 py-2">Regra</th>
                    <th className="text-left px-4 py-2">Gatilho</th>
                    <th className="text-left px-4 py-2">Ação</th>
                    <th className="text-left px-4 py-2">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {shLogs.map(log => (
                    <tr key={log.id} className="border-b border-gray-800/50 hover:bg-white/5">
                      <td className="px-4 py-2.5 text-gray-500">{new Date(log.created_at).toLocaleString('pt-BR')}</td>
                      <td className="px-4 py-2.5 text-gray-200 font-medium">{log.hostname || log.machine_id}</td>
                      <td className="px-4 py-2.5 text-gray-300">{log.rule_name || '—'}</td>
                      <td className="px-4 py-2.5 font-mono text-amber-300">{metricLabel(log.metric)} {Number(log.metric_value).toFixed(1)}%</td>
                      <td className="px-4 py-2.5 text-gray-400">{log.details || log.action_dispatched}</td>
                      <td className="px-4 py-2.5">
                        {log.status === 'triggered'
                          ? <span className="text-emerald-400 flex items-center gap-1"><CheckCircle size={11} />Acionado</span>
                          : <span className="text-red-400 flex items-center gap-1"><AlertTriangle size={11} />Erro</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ── TAB 2: WATCHDOG DE SERVIÇOS WINDOWS ── */}
      {tab === 'services' && (
        <div className="space-y-4">
          <MachineSelect
            machines={machines}
            value={sel}
            onChange={val => setSel(val === 'all' ? '' : val)}
            placeholder={t('tel.select_ph', 'Selecionar máquina...')}
            showAllOption={false}
          />
          {sel && <>
            <div className="bg-gray-900 border border-gray-800 rounded-xl p-4">
              <h2 className="text-sm font-semibold text-gray-300 mb-3">{t('resil.add_rule', 'Adicionar regra de monitoramento de serviço')}</h2>
              <div className="flex items-end gap-3 flex-wrap">
                <div>
                  <label className="text-xs text-gray-500 block mb-1">{t('resil.rule_name', 'Nome da regra')}</label>
                  <input value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} placeholder="Ex: SQL Server"
                    className={`${inputCls} w-48`} />
                </div>
                <div>
                  <label className="text-xs text-gray-500 block mb-1">{t('resil.service_name', 'Nome do serviço Windows')}</label>
                  <input value={form.service_name} onChange={e => setForm(f => ({ ...f, service_name: e.target.value }))} placeholder="Ex: MSSQLSERVER"
                    className={`${inputCls} w-48`} />
                </div>
                <div className="flex items-center gap-2 pb-2">
                  <input type="checkbox" checked={form.auto_restart} onChange={e => setForm(f => ({ ...f, auto_restart: e.target.checked }))}
                    className="accent-amber-500" id="ar" />
                  <label htmlFor="ar" className="text-sm text-gray-400 cursor-pointer">{t('resil.auto_restart', 'Reiniciar automaticamente')}</label>
                </div>
                <button onClick={addRule} disabled={adding || !form.name || !form.service_name}
                  className="flex items-center gap-2 px-4 py-2 bg-amber-500 text-black font-semibold text-sm rounded-lg disabled:opacity-50 hover:bg-amber-400">
                  {adding ? <RefreshCw size={13} className="animate-spin" /> : <Plus size={13} />}Adicionar
                </button>
              </div>
            </div>
            <div className="space-y-2">
              {loading && <div className="text-center py-8 text-gray-500"><RefreshCw size={16} className="animate-spin mx-auto" /></div>}
              {!loading && rules.length === 0 && <div className="text-center py-8 text-gray-500">Nenhuma regra configurada.</div>}
              {!loading && rules.map(r => (
                <div key={r.id} className="bg-gray-900 border border-gray-800 rounded-xl p-4 flex items-center justify-between">
                  <div>
                    <div className="text-white font-medium">{r.name}</div>
                    <div className="text-gray-500 text-sm font-mono">{r.service_name}</div>
                    {r.auto_restart && <span className="text-xs text-emerald-400 bg-emerald-400/10 px-2 py-0.5 rounded-full mt-1 inline-block">Auto-reinício</span>}
                  </div>
                  <button onClick={() => setConfirmDelRule(r.id)} className="p-2 text-red-400 hover:bg-red-500/10 rounded-lg transition-colors">
                    <Trash2 size={15} />
                  </button>
                </div>
              ))}
            </div>
          </>}
        </div>
      )}

      <ConfirmDialog
        open={confirmDelRule !== null}
        title="Remover regra"
        message="Remover esta regra de resiliência?"
        confirmLabel="Remover"
        onConfirm={() => confirmDelRule && delRule(confirmDelRule)}
        onCancel={() => setConfirmDelRule(null)}
      />
    </div>
  );
}
