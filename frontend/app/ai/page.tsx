'use client';
import { useEffect, useState } from 'react';
import { Zap, RefreshCw, CheckCircle, AlertTriangle, AlertOctagon, Clock, Cpu, HardDrive, Thermometer, Wifi } from 'lucide-react';
import { useI18n } from '@/lib/i18n';

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';

// ── Auth helper (injetado automaticamente) ──────────────────
import { authFetch } from '@/lib/auth';
// ────────────────────────────────────────────────────────────

const PRIORITY_CONFIG: Record<string, { color: string; bg: string; border: string; icon: any; label: string }> = {
  critical: { color: 'text-red-400',    bg: 'bg-red-500/10',    border: 'border-red-500/30',    icon: AlertOctagon,  label: 'Crítico'  },
  high:     { color: 'text-amber-400',  bg: 'bg-amber-500/10',  border: 'border-amber-500/30',  icon: AlertTriangle, label: 'Alto'     },
  medium:   { color: 'text-blue-400',   bg: 'bg-blue-500/10',   border: 'border-blue-500/30',   icon: AlertTriangle, label: 'Médio'    },
  low:      { color: 'text-gray-400',   bg: 'bg-gray-500/10',   border: 'border-gray-500/30',   icon: CheckCircle,   label: 'Baixo'    },
};

const COMPONENT_ICON: Record<string, any> = {
  cpu:     Cpu,
  disk:    HardDrive,
  thermal: Thermometer,
  ram:     HardDrive,
  network: Wifi,
  gpu:     Zap,
};

export default function AIPage() {
  const { t } = useI18n();
  const [predictions, setPredictions] = useState<any[]>([]);
  const [loading, setLoading]         = useState(true);
  const [triggering, setTriggering]   = useState(false);
  const [filter, setFilter]           = useState<string>('all');
  const [lastRun, setLastRun]         = useState<string>('');

  const fetchPredictions = async () => {
    setLoading(true);
    try {
      const res = await authFetch(`${API}/api/ai/predictions`);
      const data = await res.json();
      setPredictions(Array.isArray(data.predictions ?? data) ? (data.predictions ?? data) : []);
      if (data.generated_at) setLastRun(new Date(data.generated_at).toLocaleString('pt-BR'));
    } catch { setPredictions([]); }
    setLoading(false);
  };

  const triggerAnalysis = async () => {
    setTriggering(true);
    try {
      await authFetch(`${API}/api/ai/trigger`, { method: 'POST', body: '{}' });
      setTimeout(fetchPredictions, 3000);
    } catch {}
    setTriggering(false);
  };

  useEffect(() => { fetchPredictions(); }, []);

  const filtered = filter === 'all'
    ? predictions
    : predictions.filter(p => p.priority === filter);

  const counts = {
    critical: predictions.filter(p => p.priority === 'critical').length,
    high:     predictions.filter(p => p.priority === 'high').length,
    medium:   predictions.filter(p => p.priority === 'medium').length,
    low:      predictions.filter(p => p.priority === 'low').length,
  };

  return (
    <div className="w-full space-y-5">

      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white flex items-center gap-2">
            <Zap size={22} className="text-amber-400"/> {t('ai.title', 'IA Preditiva & Heurística')}
          </h1>
          <p className="text-gray-400 text-sm mt-1">
            {t('ai.subtitle', 'Spektr Antigravity Engine — Inteligência Preditiva Autônoma (Sem necessidade de API Key externa)')}
            {lastRun && <span className="ml-2 text-gray-600">· {t('ai.last_analysis', 'última análise')}: {lastRun}</span>}
          </p>
        </div>
        <div className="flex gap-2">
          <button onClick={fetchPredictions}
            className="flex items-center gap-2 px-3 py-2 bg-gray-800 hover:bg-gray-700 rounded-lg text-sm text-gray-300 transition-colors">
            <RefreshCw size={13}/> {t('ui.refresh', 'Atualizar')}
          </button>
          <button onClick={triggerAnalysis} disabled={triggering}
            className="flex items-center gap-2 px-4 py-2 bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/30 rounded-lg text-sm text-amber-400 transition-colors disabled:opacity-50">
            <Zap size={13}/> {triggering ? t('ai.analyzing', 'Analisando...') : t('ai.analyze_now', 'Analisar agora')}
          </button>
        </div>
      </div>

      {/* Summary cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {(['critical','high','medium','low'] as const).map(p => {
          const cfg = PRIORITY_CONFIG[p];
          const Icon = cfg.icon;
          const pLabel = p === 'critical' ? t('ai.priority_critical', 'Crítico') :
                        p === 'high' ? t('ai.priority_high', 'Alto') :
                        p === 'medium' ? t('ai.priority_medium', 'Médio') : t('ai.priority_low', 'Baixo');
          return (
            <button key={p} onClick={() => setFilter(filter === p ? 'all' : p)}
              className={`rounded-xl p-3 border text-left transition-all ${cfg.bg} ${cfg.border} ${filter === p ? 'ring-1 ring-amber-400' : ''}`}>
              <div className={`flex items-center gap-1.5 text-xs mb-1 ${cfg.color}`}>
                <Icon size={12}/>{pLabel}
              </div>
              <p className={`text-2xl font-bold ${cfg.color}`}>{counts[p]}</p>
            </button>
          );
        })}
      </div>

      {/* Loading */}
      {loading && (
        <div className="flex items-center justify-center h-48">
          <div className="text-center space-y-2">
            <div className="w-8 h-8 border-2 border-amber-400 border-t-transparent rounded-full animate-spin mx-auto"/>
            <p className="text-gray-500 text-sm">Buscando previsões...</p>
          </div>
        </div>
      )}

      {/* Empty */}
      {!loading && filtered.length === 0 && (
        <div className="flex flex-col items-center justify-center h-64 space-y-3">
          <div className="w-16 h-16 rounded-full bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center">
            <CheckCircle size={28} className="text-emerald-400"/>
          </div>
          <p className="text-white font-medium">
            {filter === 'all' ? 'Nenhuma anomalia detectada' : `Nenhum alerta ${PRIORITY_CONFIG[filter].label.toLowerCase()}`}
          </p>
          <p className="text-gray-500 text-sm text-center max-w-sm">
            {predictions.length === 0
              ? 'O worker de IA ainda não rodou ou não encontrou riscos. Clique em "Analisar agora" para forçar uma análise.'
              : 'Filtre por outra prioridade ou clique em "Todos" para ver todas as previsões.'}
          </p>
          {predictions.length === 0 && (
            <button onClick={triggerAnalysis} disabled={triggering}
              className="mt-2 px-4 py-2 bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/30 rounded-lg text-sm text-amber-400 transition-colors">
              {triggering ? 'Analisando...' : '⚡ Analisar agora'}
            </button>
          )}
        </div>
      )}

      {/* Predictions list */}
      {!loading && filtered.length > 0 && (
        <div className="space-y-3">
          {filter !== 'all' && (
            <button onClick={() => setFilter('all')} className="text-xs text-amber-400 hover:underline">
              ← Ver todas ({predictions.length})
            </button>
          )}
          {filtered.map((p, i) => {
            const cfg = PRIORITY_CONFIG[p.priority] ?? PRIORITY_CONFIG.low;
            const Icon = cfg.icon;
            const CompIcon = COMPONENT_ICON[p.component] ?? Zap;
            return (
              <div key={i} className={`rounded-xl border p-4 ${cfg.bg} ${cfg.border}`}>
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div className="flex items-start gap-3 flex-1 min-w-0">
                    <div className={`mt-0.5 shrink-0 ${cfg.color}`}>
                      <Icon size={16}/>
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap mb-1">
                        <span className="text-white font-medium text-sm">{p.hostname ?? p.machine_id}</span>
                        <span className={`text-xs px-2 py-0.5 rounded-full border flex items-center gap-1 ${cfg.color} ${cfg.bg} ${cfg.border}`}>
                          <CompIcon size={10}/>{p.component}
                        </span>
                        <span className={`text-xs font-medium ${cfg.color}`}>{cfg.label}</span>
                      </div>
                      <p className="text-gray-200 text-sm">{p.prediction}</p>
                      <p className="text-gray-500 text-xs mt-2 flex items-center gap-1">
                        <span className="text-gray-600">Ação recomendada:</span> {p.recommended_action}
                      </p>
                    </div>
                  </div>
                  <div className="text-right shrink-0 space-y-1">
                    <div className={`text-2xl font-bold ${cfg.color}`}>{p.risk_score}%</div>
                    <div className="text-gray-600 text-xs">risco</div>
                    {p.estimated_days_to_failure && (
                      <div className="flex items-center gap-1 text-xs text-gray-500 justify-end">
                        <Clock size={10}/>~{p.estimated_days_to_failure} dias
                      </div>
                    )}
                    <div className={`text-xs ${p.confidence === 'high' ? 'text-emerald-400' : p.confidence === 'medium' ? 'text-amber-400' : 'text-gray-500'}`}>
                      {p.confidence === 'high' ? 'alta' : p.confidence === 'medium' ? 'média' : 'baixa'} confiança
                    </div>
                  </div>
                </div>
                {p.raw_evidence && Object.keys(p.raw_evidence).length > 0 && (
                  <div className="mt-3 pt-3 border-t border-white/5 flex flex-wrap gap-3">
                    {Object.entries(p.raw_evidence).map(([k, v]: any) => (
                      <span key={k} className="text-xs text-gray-500">
                        <span className="text-gray-600">{k}:</span> {String(v)}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

