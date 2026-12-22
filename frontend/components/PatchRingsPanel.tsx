'use client';
import { useEffect, useMemo, useState, useCallback } from 'react';
import {
  Layers, Play, PauseCircle, FastForward, RefreshCw, CheckCircle2,
  AlertTriangle, Clock, Search, ShieldCheck, Loader2,
} from 'lucide-react';
import { authFetch } from '@/lib/auth';
import { formatIntBR, formatPercentBR } from '@/lib/utils';

type PatchRingName = 'canary' | 'pilot' | 'production';

interface RingAssignment {
  machine_id: string;
  hostname: string;
  status: string;
  ring: PatchRingName;
  updated_at?: string | null;
}

interface RingRollout {
  id: string;
  name: string;
  patch_kind: 'windows' | 'third_party';
  targets: string[];
  rings: Record<PatchRingName, string[]>;
  current_ring: PatchRingName;
  current_job_id: string | null;
  status: 'running' | 'halted' | 'completed' | 'cancelled';
  max_failure_pct: number;
  bake_minutes: number;
  halt_reason: string | null;
  stage_started_at: string;
  completed_at: string | null;
  created_at: string;
}

const RING_META: Record<PatchRingName, { label: string; cls: string }> = {
  canary:     { label: 'Canary',   cls: 'bg-amber-500/15 text-amber-300 border-amber-500/40' },
  pilot:      { label: 'Piloto',   cls: 'bg-[#0E2E9B]/30 text-blue-200 border-blue-500/50' },
  production: { label: 'Produção', cls: 'bg-[#00965E]/20 text-emerald-300 border-[#00965E]/40' },
};

const ROLLOUT_STATUS_BADGE: Record<string, { label: string; cls: string }> = {
  running:   { label: 'Em andamento', cls: 'bg-blue-500/15 text-blue-300 border-blue-500/30' },
  halted:    { label: 'Pausado (Halt)', cls: 'bg-red-500/15 text-red-300 border-red-500/40' },
  completed: { label: 'Concluído', cls: 'bg-[#00965E]/20 text-emerald-300 border-[#00965E]/40' },
  cancelled: { label: 'Cancelado', cls: 'bg-gray-800 text-gray-400 border-gray-700' },
};

const RING_STEPS: PatchRingName[] = ['canary', 'pilot', 'production'];

export default function PatchRingsPanel() {
  const [rings, setRings] = useState<RingAssignment[]>([]);
  const [rollouts, setRollouts] = useState<RingRollout[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [savingMachineId, setSavingMachineId] = useState<string | null>(null);
  const [actionRolloutId, setActionRolloutId] = useState<string | null>(null);

  // Form state for new rollout
  const [name, setName] = useState('');
  const [patchKind, setPatchKind] = useState<'windows' | 'third_party'>('windows');
  const [targetsRaw, setTargetsRaw] = useState('');
  const [maxFailurePct, setMaxFailurePct] = useState(10);
  const [bakeMinutes, setBakeMinutes] = useState(60);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [rRes, roRes] = await Promise.all([
        authFetch('/api/patches/rings').then((r) => r.json()).catch(() => []),
        authFetch('/api/patches/rollouts').then((r) => r.json()).catch(() => []),
      ]);
      const ringList = Array.isArray(rRes) ? rRes : [];
      setRings(ringList);
      setRollouts(Array.isArray(roRes) ? roRes : []);
      setSelectedIds((prev) => (prev.length ? prev : ringList.map((m: RingAssignment) => m.machine_id)));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadAll(); }, [loadAll]);

  const assignRing = async (machineId: string, nextRing: PatchRingName) => {
    const prevRings = rings;
    setSavingMachineId(machineId);
    // Optimistic UI update with rollback
    setRings((cur) => cur.map((m) => (m.machine_id === machineId ? { ...m, ring: nextRing } : m)));
    try {
      const r = await authFetch(`/api/patches/rings/${machineId}`, {
        method: 'PUT',
        body: JSON.stringify({ ring: nextRing }),
      });
      if (!r.ok) {
        setRings(prevRings);
        setNotice({ ok: false, text: 'Falha ao atualizar anel da máquina.' });
      }
    } catch {
      setRings(prevRings);
      setNotice({ ok: false, text: 'Erro de rede ao atualizar anel.' });
    } finally {
      setSavingMachineId(null);
    }
  };

  const createRollout = async (e: React.FormEvent) => {
    e.preventDefault();
    const targets = targetsRaw
      .split(/[\n,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (!name.trim() || !targets.length || !selectedIds.length) {
      setNotice({ ok: false, text: 'Preencha nome, ao menos um KB/pacote e selecione máquinas.' });
      return;
    }
    setSubmitting(true);
    setNotice(null);
    try {
      const r = await authFetch('/api/patches/rollouts', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          patch_kind: patchKind,
          machine_ids: selectedIds,
          targets,
          max_failure_pct: Number(maxFailurePct),
          bake_minutes: Number(bakeMinutes),
        }),
      });
      const data = await r.json().catch(() => ({}));
      if (r.ok) {
        setName('');
        setTargetsRaw('');
        setNotice({
          ok: true,
          text: `Rollout iniciado no anel ${String(data.current_ring || 'canary').toUpperCase()} (${data.delivered_count ?? 0} online, ${data.queued_count ?? 0} em fila offline).`,
        });
        await loadAll();
      } else {
        setNotice({ ok: false, text: data.error || 'Erro ao iniciar rollout progressivo.' });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const triggerRolloutAction = async (id: string, action: 'halt' | 'promote') => {
    setActionRolloutId(id);
    setNotice(null);
    try {
      const r = await authFetch(`/api/patches/rollouts/${id}/${action}`, { method: 'POST', body: '{}' });
      const data = await r.json().catch(() => ({}));
      if (r.ok) {
        setNotice({
          ok: true,
          text: action === 'halt'
            ? 'Rollout pausado com segurança.'
            : data.status === 'completed'
              ? 'Rollout concluído em todos os anéis.'
              : `Rollout promovido para o anel ${String(data.current_ring || '').toUpperCase()}.`,
        });
        await loadAll();
      } else {
        setNotice({ ok: false, text: data.error || 'Falha ao executar ação no rollout.' });
      }
    } finally {
      setActionRolloutId(null);
    }
  };

  const filteredRings = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rings;
    return rings.filter((r) => r.hostname.toLowerCase().includes(q) || r.ring.includes(q));
  }, [rings, search]);

  const counts = useMemo(() => ({
    canary: rings.filter((r) => r.ring === 'canary').length,
    pilot: rings.filter((r) => r.ring === 'pilot').length,
    production: rings.filter((r) => r.ring === 'production').length,
  }), [rings]);

  const toggleMachine = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  return (
    <div className="space-y-6">
      {notice && (
        <div className={`px-4 py-3 rounded-xl border text-xs flex items-center justify-between ${
          notice.ok
            ? 'bg-[#00965E]/15 border-[#00965E]/40 text-emerald-200'
            : 'bg-red-500/10 border-red-500/30 text-red-300'
        }`}>
          <span>{notice.text}</span>
          <button onClick={() => setNotice(null)} className="text-xs opacity-70 hover:opacity-100">Fechar</button>
        </div>
      )}

      {/* Resumo dos Anéis */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {RING_STEPS.map((rn) => (
          <div key={rn} className="bg-[#000928]/80 border border-gray-800 rounded-xl p-4 flex items-center justify-between">
            <div>
              <p className="text-[11px] uppercase tracking-wider text-gray-400">Anel {RING_META[rn].label}</p>
              <p className="text-2xl font-bold text-white mt-1 tabular-nums">{formatIntBR(counts[rn])}</p>
              <p className="text-[11px] text-gray-500 mt-0.5">
                {rn === 'canary' ? 'Validação inicial (primeira onda)' : rn === 'pilot' ? 'Grupo piloto ampliado' : 'Parque geral em produção'}
              </p>
            </div>
            <span className={`px-2.5 py-1 rounded-full text-xs border font-medium ${RING_META[rn].cls}`}>
              {RING_META[rn].label}
            </span>
          </div>
        ))}
      </div>

      {/* Formulário: Novo Rollout Progressivo */}
      <form onSubmit={createRollout} className="bg-[#000928]/70 border border-gray-800 rounded-xl p-5 space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div>
            <h3 className="text-sm font-semibold text-white flex items-center gap-2">
              <Layers size={16} className="text-[#00965E]" />
              Iniciar Rollout Progressivo (Canary → Piloto → Produção)
            </h3>
            <p className="text-xs text-gray-400 mt-0.5">
              Aplica primeiro no anel Canary. Se a taxa de falha ultrapassar o limite, o avanço para Produção é bloqueado automaticamente.
            </p>
          </div>
          <button
            type="button"
            onClick={loadAll}
            className="text-xs text-gray-400 hover:text-white flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-gray-900 border border-gray-800"
          >
            <RefreshCw size={12} className={loading ? 'animate-spin' : ''} /> Atualizar
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="lg:col-span-2">
            <label className="text-xs text-gray-400 block mb-1">Nome do Rollout</label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ex.: Patch Tuesday Dez/2026 — Segurança"
              className="w-full bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-[#0E2E9B]"
              required
            />
          </div>
          <div>
            <label className="text-xs text-gray-400 block mb-1">Tipo de Patch</label>
            <select
              value={patchKind}
              onChange={(e) => setPatchKind(e.target.value as 'windows' | 'third_party')}
              className="w-full bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-[#0E2E9B]"
            >
              <option value="windows">Windows Update (KBs)</option>
              <option value="third_party">Apps 3rd-Party (Winget / Unix)</option>
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-xs text-gray-400 block mb-1">Falha máx. (%)</label>
              <input
                type="number"
                min={0}
                max={100}
                value={maxFailurePct}
                onChange={(e) => setMaxFailurePct(Number(e.target.value))}
                className="w-full bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white"
              />
            </div>
            <div>
              <label className="text-xs text-gray-400 block mb-1">Bake (min)</label>
              <input
                type="number"
                min={0}
                max={10080}
                value={bakeMinutes}
                onChange={(e) => setBakeMinutes(Number(e.target.value))}
                className="w-full bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white"
              />
            </div>
          </div>
        </div>

        <div>
          <label className="text-xs text-gray-400 block mb-1">
            {patchKind === 'windows' ? 'KBs alvo (separados por vírgula ou linha)' : 'IDs de pacotes Winget/apt/dnf (ex.: Google.Chrome, * para todos)'}
          </label>
          <input
            value={targetsRaw}
            onChange={(e) => setTargetsRaw(e.target.value)}
            placeholder={patchKind === 'windows' ? 'KB5048652, KB5048685' : 'Google.Chrome, Mozilla.Firefox'}
            className="w-full bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-[#0E2E9B]"
            required
          />
        </div>

        <div className="flex items-center justify-between flex-wrap gap-3 pt-1">
          <div className="text-xs text-gray-400 flex items-center gap-3">
            <span>
              <strong className="text-white">{selectedIds.length}</strong>/{rings.length} máquinas selecionadas
            </span>
            <button
              type="button"
              onClick={() => setSelectedIds(rings.map((r) => r.machine_id))}
              className="text-blue-400 hover:underline"
            >
              Todas
            </button>
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="text-gray-400 hover:underline"
            >
              Limpar
            </button>
          </div>

          <button
            type="submit"
            disabled={submitting || !selectedIds.length}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0E2E9B] hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold transition-colors"
          >
            {submitting ? <Loader2 size={14} className="animate-spin" /> : <Play size={14} />}
            Disparar Rollout em Anéis
          </button>
        </div>
      </form>

      {/* Lista de Rollouts Ativos & Histórico */}
      <div className="space-y-3">
        <h3 className="text-sm font-semibold text-white flex items-center gap-2">
          <ShieldCheck size={16} className="text-blue-400" />
          Rollouts em Andamento & Histórico ({rollouts.length})
        </h3>

        {loading ? (
          <div className="h-24 rounded-xl bg-gray-900/60 border border-gray-800 animate-pulse" />
        ) : rollouts.length === 0 ? (
          <div className="bg-gray-900/50 border border-gray-800 rounded-xl p-6 text-center text-xs text-gray-500">
            Nenhum rollout progressivo executado ainda.
          </div>
        ) : (
          rollouts.map((ro) => {
            const st = ROLLOUT_STATUS_BADGE[ro.status] ?? ROLLOUT_STATUS_BADGE.running;
            const curIdx = RING_STEPS.indexOf(ro.current_ring);
            return (
              <div key={ro.id} className="bg-gray-900/70 border border-gray-800 rounded-xl p-4 space-y-3">
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-semibold text-white">{ro.name}</span>
                      <span className={`px-2 py-0.5 rounded-full text-[11px] border ${st.cls}`}>{st.label}</span>
                      <span className="text-[11px] text-gray-500 uppercase">{ro.patch_kind}</span>
                    </div>
                    <p className="text-xs text-gray-400 mt-1">
                      Alvos: <span className="text-gray-200">{(ro.targets ?? []).slice(0, 6).join(', ')}</span> · Limite falha ≤ {formatPercentBR(ro.max_failure_pct, 0)} · Bake {formatIntBR(ro.bake_minutes)} min
                    </p>
                  </div>

                  {(ro.status === 'running' || ro.status === 'halted') && (
                    <div className="flex items-center gap-2">
                      {ro.status === 'running' && (
                        <button
                          disabled={actionRolloutId === ro.id}
                          onClick={() => triggerRolloutAction(ro.id, 'halt')}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-500/15 hover:bg-red-500/25 border border-red-500/40 text-red-300 text-xs font-medium"
                        >
                          <PauseCircle size={13} /> Pausar (Halt)
                        </button>
                      )}
                      <button
                        disabled={actionRolloutId === ro.id}
                        onClick={() => triggerRolloutAction(ro.id, 'promote')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#00965E] hover:bg-emerald-600 text-white text-xs font-medium"
                      >
                        <FastForward size={13} /> Promover Anel
                      </button>
                    </div>
                  )}
                </div>

                {/* Pipeline visual Canary -> Pilot -> Production */}
                <div className="grid grid-cols-3 gap-2">
                  {RING_STEPS.map((step, idx) => {
                    const count = ro.rings?.[step]?.length ?? 0;
                    const done = ro.status === 'completed' || idx < curIdx;
                    const active = ro.status !== 'completed' && idx === curIdx;
                    return (
                      <div
                        key={step}
                        className={`rounded-lg px-3 py-2 border text-xs flex items-center justify-between ${
                          done
                            ? 'bg-[#00965E]/15 border-[#00965E]/40 text-emerald-200'
                            : active
                              ? 'bg-[#0E2E9B]/25 border-blue-500/50 text-white'
                              : 'bg-gray-950/60 border-gray-800 text-gray-500'
                        }`}
                      >
                        <span className="flex items-center gap-1.5 font-medium">
                          {done ? <CheckCircle2 size={13} /> : <Clock size={13} />}
                          {RING_META[step].label}
                        </span>
                        <span className="font-mono text-[11px]">{count} PCs</span>
                      </div>
                    );
                  })}
                </div>

                {ro.halt_reason && (
                  <div className="flex items-center gap-2 text-xs text-red-300 bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2">
                    <AlertTriangle size={14} className="shrink-0" />
                    <span>{ro.halt_reason}</span>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Tabela de Atribuição de Anéis por Máquina */}
      <div className="bg-gray-900/60 border border-gray-800 rounded-xl p-4 space-y-3">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <h3 className="text-sm font-semibold text-white">Atribuição de Anéis por Endpoint</h3>
          <div className="relative w-full sm:w-64">
            <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filtrar hostname ou anel..."
              className="w-full bg-gray-950 border border-gray-800 rounded-lg pl-8 pr-3 py-1.5 text-xs text-white focus:outline-none focus:border-[#0E2E9B]"
            />
          </div>
        </div>

        <div className="overflow-x-auto max-h-80 overflow-y-auto">
          <table className="w-full text-left text-xs">
            <thead className="text-gray-500 uppercase text-[11px] border-b border-gray-800 sticky top-0 bg-gray-900">
              <tr>
                <th className="py-2 pr-3 w-8">Sel.</th>
                <th className="py-2 pr-3">Hostname</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2 text-right">Anel de Patch</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-800/70">
              {filteredRings.map((m) => (
                <tr key={m.machine_id} className="hover:bg-gray-800/40">
                  <td className="py-2 pr-3">
                    <input
                      type="checkbox"
                      checked={selectedIds.includes(m.machine_id)}
                      onChange={() => toggleMachine(m.machine_id)}
                      className="accent-[#0E2E9B]"
                    />
                  </td>
                  <td className="py-2 pr-3 text-gray-200 font-medium">{m.hostname}</td>
                  <td className="py-2 pr-3">
                    <span className={`inline-block w-2 h-2 rounded-full mr-1.5 ${m.status === 'online' ? 'bg-[#00965E]' : 'bg-gray-600'}`} />
                    <span className="text-gray-400">{m.status}</span>
                  </td>
                  <td className="py-2 text-right">
                    <div className="inline-flex gap-1">
                      {RING_STEPS.map((rn) => (
                        <button
                          key={rn}
                          type="button"
                          disabled={savingMachineId === m.machine_id}
                          onClick={() => assignRing(m.machine_id, rn)}
                          className={`px-2 py-1 rounded text-[11px] border transition-colors ${
                            m.ring === rn
                              ? `${RING_META[rn].cls} font-semibold`
                              : 'bg-gray-950 border-gray-800 text-gray-500 hover:text-gray-200'
                          }`}
                        >
                          {RING_META[rn].label}
                        </button>
                      ))}
                    </div>
                  </td>
                </tr>
              ))}
              {!loading && filteredRings.length === 0 && (
                <tr>
                  <td colSpan={4} className="py-6 text-center text-gray-500">Nenhuma máquina encontrada.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
