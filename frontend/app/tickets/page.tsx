'use client';
import { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import {
  LifeBuoy, RefreshCw, Plus, MonitorPlay, Layers, Image as ImageIcon,
  CheckCircle2, Clock, AlertTriangle, Trash2, X, Cpu, HardDrive, Wifi, User,
} from 'lucide-react';
import { authFetch } from '@/lib/auth';
import { useI18n } from '@/lib/i18n';
import { formatIntBR, formatPercentBR } from '@/lib/utils';

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';

interface TicketItem {
  id: string;
  ticket_number: string;
  machine_id: string | null;
  hostname: string | null;
  machine_status?: string | null;
  requester_name: string;
  subject: string;
  description: string;
  priority: 'low' | 'normal' | 'high' | 'critical';
  status: 'open' | 'in_progress' | 'resolved' | 'closed';
  assigned_to: string | null;
  has_screenshot: boolean;
  telemetry?: {
    ip?: string;
    cpu_pct?: number;
    ram_pct?: number;
    ram_total_mb?: number;
    os?: string;
    username?: string;
  } | null;
  resolution_notes: string | null;
  created_at: string;
  resolved_at: string | null;
}

interface MachineOpt { id: string; hostname: string; status: string; }

const PRIO_BADGE: Record<string, { label: string; cls: string }> = {
  critical: { label: 'Crítica', cls: 'bg-red-500/20 text-red-300 border-red-500/40' },
  high:     { label: 'Alta',    cls: 'bg-amber-500/20 text-amber-300 border-amber-500/40' },
  normal:   { label: 'Normal',  cls: 'bg-blue-500/20 text-blue-300 border-blue-500/40' },
  low:      { label: 'Baixa',   cls: 'bg-gray-700/60 text-gray-300 border-gray-600' },
};

const STATUS_BADGE: Record<string, { label: string; cls: string }> = {
  open:        { label: 'Aberto',         cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30' },
  in_progress: { label: 'Em Atendimento', cls: 'bg-blue-500/15 text-blue-300 border-blue-500/30' },
  resolved:    { label: 'Resolvido',      cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
  closed:      { label: 'Fechado',        cls: 'bg-gray-800 text-gray-400 border-gray-700' },
};

export default function TicketsPage() {
  const { t } = useI18n();
  const [tickets, setTickets] = useState<TicketItem[]>([]);
  const [machines, setMachines] = useState<MachineOpt[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterStatus, setFilterStatus] = useState<string>('');
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [showNew, setShowNew] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    machine_id: '',
    requester_name: '',
    subject: '',
    description: '',
    priority: 'normal' as 'low' | 'normal' | 'high' | 'critical',
  });
  const [shotModal, setShotModal] = useState<{ title: string; b64: string } | null>(null);
  const [loadingShotId, setLoadingShotId] = useState<string | null>(null);
  const [activeNoteId, setActiveNoteId] = useState<string | null>(null);
  const [noteText, setNoteText] = useState('');
  const [sla, setSla] = useState<{
    compliance_pct: number;
    breached_open: number;
    at_risk_open: number;
    total_evaluated: number;
  } | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const qs = filterStatus ? `?status=${encodeURIComponent(filterStatus)}` : '';
      const [tRes, mRes, sRes] = await Promise.all([
        authFetch(`${API}/api/tickets${qs}`).then(r => r.json()).catch(() => []),
        authFetch(`${API}/api/machines`).then(r => r.json()).catch(() => []),
        authFetch(`${API}/api/tickets/sla-summary`).then(r => r.json()).catch(() => null),
      ]);
      setTickets(Array.isArray(tRes) ? tRes : []);
      setMachines(Array.isArray(mRes) ? mRes.filter((m: any) => m.status !== 'inactive' && !m.deleted_at) : []);
      if (sRes && typeof sRes.compliance_pct === 'number') setSla(sRes);
    } finally {
      setLoading(false);
    }
  }, [filterStatus]);

  useEffect(() => {
    loadAll();
    const timer = setInterval(loadAll, 20000);
    return () => clearInterval(timer);
  }, [loadAll]);

  const currentUserName = () => {
    try {
      const u = JSON.parse(localStorage.getItem('spektr_user') || '{}');
      return u.name || u.email || 'Técnico TI';
    } catch { return 'Técnico TI'; }
  };

  const createTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.subject.trim() || !form.requester_name.trim()) return;
    setSaving(true);
    try {
      const r = await authFetch(`${API}/api/tickets`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      const d = await r.json().catch(() => ({}));
      if (r.ok) {
        setShowNew(false);
        setForm({ machine_id: '', requester_name: '', subject: '', description: '', priority: 'normal' });
        setNotice({ ok: true, text: `Chamado ${d.ticket_number || ''} criado com sucesso.` });
        await loadAll();
      } else {
        setNotice({ ok: false, text: d.error || 'Erro ao criar chamado.' });
      }
    } finally {
      setSaving(false);
    }
  };

  const updateTicket = async (id: string, patch: Record<string, any>) => {
    const r = await authFetch(`${API}/api/tickets/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    if (r.ok) {
      setActiveNoteId(null);
      await loadAll();
    }
  };

  const deleteTicket = async (tkt: TicketItem) => {
    if (!confirm(`Remover chamado ${tkt.ticket_number}?`)) return;
    await authFetch(`${API}/api/tickets/${tkt.id}`, { method: 'DELETE' });
    await loadAll();
  };

  const openScreenshot = async (tkt: TicketItem) => {
    setLoadingShotId(tkt.id);
    try {
      const r = await authFetch(`${API}/api/tickets/${tkt.id}/screenshot`);
      const d = await r.json().catch(() => ({}));
      if (d?.screenshot_b64) {
        setShotModal({ title: `${tkt.ticket_number} — ${tkt.hostname || tkt.requester_name}`, b64: d.screenshot_b64 });
      } else {
        setNotice({ ok: false, text: 'Nenhuma captura de tela anexada.' });
      }
    } finally {
      setLoadingShotId(null);
    }
  };

  const openCount = tickets.filter(x => x.status === 'open').length;
  const inProgCount = tickets.filter(x => x.status === 'in_progress').length;
  const critCount = tickets.filter(x => (x.status === 'open' || x.status === 'in_progress') && (x.priority === 'critical' || x.priority === 'high')).length;
  const resolvedCount = tickets.filter(x => x.status === 'resolved' || x.status === 'closed').length;

  return (
    <div className="p-4 sm:p-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-white flex items-center gap-2.5">
            <LifeBuoy className="text-emerald-400" size={24} />
            {t('tickets.title', 'Help Desk & Chamados TI')}
          </h1>
          <p className="text-xs text-gray-400 mt-1">
            {t('tickets.subtitle', 'Chamados abertos pelo ícone da bandeja do colaborador (com screenshot + telemetria) e acesso remoto 1-clique.')}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowNew(true)}
            className="flex items-center gap-1.5 px-3.5 py-2 bg-[#0E2E9B] hover:bg-blue-700 text-white rounded-lg text-xs font-semibold transition-colors"
          >
            <Plus size={14} /> Novo Chamado
          </button>
          <button
            onClick={loadAll}
            className="flex items-center gap-1.5 px-3 py-2 bg-gray-800 hover:bg-gray-700 border border-gray-700 text-gray-200 rounded-lg text-xs"
          >
            <RefreshCw size={13} /> Atualizar
          </button>
        </div>
      </div>

      {notice && (
        <div className={`flex items-center justify-between px-4 py-2.5 rounded-xl border text-xs ${notice.ok ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300' : 'bg-red-500/10 border-red-500/30 text-red-300'}`}>
          <span>{notice.text}</span>
          <button onClick={() => setNotice(null)}><X size={14} /></button>
        </div>
      )}

      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-gray-900 border border-gray-800 rounded-xl p-4">
          <p className="text-[11px] text-gray-500 uppercase tracking-wider">Abertos</p>
          <p className="text-3xl font-bold text-amber-400 mt-1">{openCount}</p>
        </div>
        <div className="bg-gray-900 border border-gray-800 rounded-xl p-4">
          <p className="text-[11px] text-gray-500 uppercase tracking-wider">Em Atendimento</p>
          <p className="text-3xl font-bold text-blue-400 mt-1">{inProgCount}</p>
        </div>
        <div className="bg-gray-900 border border-gray-800 rounded-xl p-4">
          <p className="text-[11px] text-gray-500 uppercase tracking-wider">Alta / Crítica</p>
          <p className="text-3xl font-bold text-red-400 mt-1">{critCount}</p>
        </div>
        <div className="bg-gray-900 border border-gray-800 rounded-xl p-4">
          <p className="text-[11px] text-gray-500 uppercase tracking-wider">Resolvidos</p>
          <p className="text-3xl font-bold text-emerald-400 mt-1">{resolvedCount}</p>
        </div>
      </div>

      {/* Barra de SLA (Critical 1h / High 4h / Normal 24h / Low 72h) */}
      {sla && (
        <div className="bg-[#000928]/80 border border-gray-800 rounded-xl px-4 py-3 flex items-center justify-between flex-wrap gap-3 text-xs">
          <div className="flex items-center gap-4 flex-wrap tabular-nums">
            <span className="text-gray-400">
              Conformidade SLA:{' '}
              <strong className={sla.compliance_pct >= 90 ? 'text-[#00965E]' : sla.compliance_pct >= 75 ? 'text-amber-400' : 'text-red-400'}>
                {formatPercentBR(sla.compliance_pct, 1)}
              </strong>
            </span>
            <span className="text-gray-400">
              SLA violado: <strong className={sla.breached_open > 0 ? 'text-red-400' : 'text-gray-200'}>{formatIntBR(sla.breached_open)}</strong>
            </span>
            <span className="text-gray-400">
              Em risco (&lt;25%): <strong className={sla.at_risk_open > 0 ? 'text-amber-400' : 'text-gray-200'}>{formatIntBR(sla.at_risk_open)}</strong>
            </span>
          </div>
          <span className="text-[11px] text-gray-500">Metas: Crítica 1h · Alta 4h · Normal 24h · Baixa 72h</span>
        </div>
      )}

      {/* Filtros de status */}
      <div className="flex items-center gap-2 flex-wrap">
        {[
          { k: '', label: 'Todos' },
          { k: 'open', label: 'Abertos' },
          { k: 'in_progress', label: 'Em Atendimento' },
          { k: 'resolved', label: 'Resolvidos' },
          { k: 'closed', label: 'Fechados' },
        ].map(f => (
          <button
            key={f.k}
            onClick={() => setFilterStatus(f.k)}
            className={`px-3 py-1.5 rounded-full text-xs border transition-colors ${
              filterStatus === f.k
                ? 'bg-[#0E2E9B]/30 border-blue-500/60 text-white font-semibold'
                : 'bg-gray-900 border-gray-800 text-gray-400 hover:text-gray-200'
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {/* Lista de chamados */}
      <div className="space-y-3">
        {loading && (
          <div className="bg-gray-900 border border-gray-800 rounded-xl p-8 text-center text-gray-500 text-sm">
            Carregando chamados...
          </div>
        )}
        {!loading && tickets.length === 0 && (
          <div className="bg-gray-900 border border-gray-800 rounded-xl p-10 text-center space-y-2">
            <LifeBuoy size={28} className="text-gray-600 mx-auto" />
            <p className="text-gray-400 text-sm">Nenhum chamado encontrado.</p>
            <p className="text-gray-600 text-xs">
              Colaboradores podem clicar no ícone do Spektr RMM na bandeja do Windows → <strong>Pedir Suporte TI</strong>.
            </p>
          </div>
        )}

        {!loading && tickets.map(tkt => {
          const pb = PRIO_BADGE[tkt.priority] || PRIO_BADGE.normal;
          const sb = STATUS_BADGE[tkt.status] || STATUS_BADGE.open;
          return (
            <div key={tkt.id} className="bg-gray-900 border border-gray-800 rounded-xl p-4 sm:p-5 space-y-3 hover:border-gray-700 transition-colors">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1.5 min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono text-xs font-bold text-amber-400">{tkt.ticket_number}</span>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${pb.cls}`}>{pb.label}</span>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${sb.cls}`}>{sb.label}</span>
                    {tkt.hostname && (
                      <span className="inline-flex items-center gap-1.5 px-2 py-0.5 bg-gray-800 border border-gray-700 rounded-md text-[11px] text-gray-200 font-mono">
                        <span className={`w-1.5 h-1.5 rounded-full ${tkt.machine_status === 'online' ? 'bg-emerald-400' : 'bg-gray-500'}`} />
                        {tkt.hostname}
                      </span>
                    )}
                  </div>
                  <h3 className="text-white font-semibold text-base">{tkt.subject}</h3>
                  {tkt.description && (
                    <p className="text-gray-300 text-xs whitespace-pre-wrap leading-relaxed">{tkt.description}</p>
                  )}
                  <div className="flex flex-wrap items-center gap-4 text-[11px] text-gray-400 pt-1">
                    <span className="flex items-center gap-1"><User size={12} className="text-gray-500" /> {tkt.requester_name}</span>
                    <span className="flex items-center gap-1"><Clock size={12} className="text-gray-500" /> {new Date(tkt.created_at).toLocaleString('pt-BR')}</span>
                    {tkt.assigned_to && <span className="text-blue-300">Técnico: {tkt.assigned_to}</span>}
                    {tkt.telemetry?.ip && <span className="flex items-center gap-1 font-mono"><Wifi size={11} /> {tkt.telemetry.ip}</span>}
                    {typeof tkt.telemetry?.cpu_pct === 'number' && <span className="flex items-center gap-1"><Cpu size={11} /> CPU {tkt.telemetry.cpu_pct}%</span>}
                    {typeof tkt.telemetry?.ram_pct === 'number' && <span className="flex items-center gap-1"><HardDrive size={11} /> RAM {tkt.telemetry.ram_pct}%</span>}
                  </div>
                </div>

                {/* Ações 1-clique */}
                <div className="flex flex-wrap items-center gap-2">
                  {tkt.has_screenshot && (
                    <button
                      onClick={() => openScreenshot(tkt)}
                      disabled={loadingShotId === tkt.id}
                      className="flex items-center gap-1.5 px-2.5 py-1.5 bg-gray-800 hover:bg-gray-700 border border-gray-700 text-gray-200 rounded-lg text-xs"
                    >
                      <ImageIcon size={13} className="text-sky-400" />
                      {loadingShotId === tkt.id ? 'Carregando...' : 'Ver Tela'}
                    </button>
                  )}
                  {tkt.machine_id && (
                    <>
                      <Link
                        href={`/rdp?machine_id=${encodeURIComponent(tkt.machine_id)}`}
                        className="flex items-center gap-1.5 px-3 py-1.5 bg-[#00965E] hover:bg-emerald-600 text-white font-semibold rounded-lg text-xs transition-colors"
                      >
                        <MonitorPlay size={13} /> Acesso Remoto
                      </Link>
                      <Link
                        href={`/backstage`}
                        className="flex items-center gap-1.5 px-2.5 py-1.5 bg-gray-800 hover:bg-gray-700 border border-gray-700 text-gray-300 rounded-lg text-xs"
                      >
                        <Layers size={13} /> Backstage
                      </Link>
                    </>
                  )}
                  {tkt.status === 'open' && (
                    <button
                      onClick={() => updateTicket(tkt.id, { status: 'in_progress', assigned_to: currentUserName() })}
                      className="px-2.5 py-1.5 bg-blue-500/20 hover:bg-blue-500/30 border border-blue-500/40 text-blue-300 rounded-lg text-xs font-medium"
                    >
                      Assumir
                    </button>
                  )}
                  {(tkt.status === 'open' || tkt.status === 'in_progress') && (
                    <button
                      onClick={() => { setActiveNoteId(tkt.id); setNoteText(tkt.resolution_notes || ''); }}
                      className="flex items-center gap-1 px-2.5 py-1.5 bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 rounded-lg text-xs font-medium"
                    >
                      <CheckCircle2 size={13} /> Resolver
                    </button>
                  )}
                  <button
                    onClick={() => deleteTicket(tkt)}
                    title="Excluir chamado"
                    className="p-1.5 text-gray-500 hover:text-red-400 hover:bg-gray-800 rounded-lg"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>

              {tkt.resolution_notes && activeNoteId !== tkt.id && (
                <div className="bg-emerald-950/30 border border-emerald-500/20 rounded-lg px-3 py-2 text-xs text-emerald-200">
                  <strong>Resolução:</strong> {tkt.resolution_notes}
                </div>
              )}

              {activeNoteId === tkt.id && (
                <div className="bg-gray-950 border border-gray-700 rounded-xl p-3 space-y-2">
                  <label className="text-xs text-gray-400 block">Notas da resolução (auditoria)</label>
                  <textarea
                    rows={2}
                    value={noteText}
                    onChange={e => setNoteText(e.target.value)}
                    placeholder="Ex: Reinstalado driver da impressora e limpo spooler via Backstage..."
                    className="w-full bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-500"
                  />
                  <div className="flex justify-end gap-2">
                    <button onClick={() => setActiveNoteId(null)} className="px-3 py-1.5 bg-gray-800 text-gray-300 rounded-lg text-xs">Cancelar</button>
                    <button
                      onClick={() => updateTicket(tkt.id, { status: 'resolved', assigned_to: tkt.assigned_to || currentUserName(), resolution_notes: noteText })}
                      className="px-3 py-1.5 bg-[#00965E] text-white font-semibold rounded-lg text-xs"
                    >
                      Confirmar Resolução
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Modal Novo Chamado Manual */}
      {showNew && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4" onClick={() => setShowNew(false)}>
          <form onSubmit={createTicket} onClick={e => e.stopPropagation()} className="bg-gray-900 border border-gray-700 rounded-2xl p-6 w-full max-w-md space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-white font-semibold flex items-center gap-2"><AlertTriangle size={16} className="text-amber-400" /> Abrir Novo Chamado</h2>
              <button type="button" onClick={() => setShowNew(false)} className="text-gray-500 hover:text-white"><X size={16} /></button>
            </div>
            <div className="space-y-3 text-xs">
              <div>
                <label className="text-gray-400 block mb-1">Solicitante *</label>
                <input required value={form.requester_name} onChange={e => setForm(f => ({ ...f, requester_name: e.target.value }))}
                  placeholder="Nome do colaborador" className="w-full bg-gray-950 border border-gray-700 rounded-lg px-3 py-2 text-white" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-gray-400 block mb-1">Máquina</label>
                  <select value={form.machine_id} onChange={e => setForm(f => ({ ...f, machine_id: e.target.value }))}
                    className="w-full bg-gray-950 border border-gray-700 rounded-lg px-3 py-2 text-white">
                    <option value="">Sem vínculo</option>
                    {machines.map(m => <option key={m.id} value={m.id}>{m.hostname} ({m.status})</option>)}
                  </select>
                </div>
                <div>
                  <label className="text-gray-400 block mb-1">Urgência</label>
                  <select value={form.priority} onChange={e => setForm(f => ({ ...f, priority: e.target.value as any }))}
                    className="w-full bg-gray-950 border border-gray-700 rounded-lg px-3 py-2 text-white">
                    <option value="low">Baixa</option>
                    <option value="normal">Normal</option>
                    <option value="high">Alta</option>
                    <option value="critical">Crítica</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="text-gray-400 block mb-1">Assunto *</label>
                <input required value={form.subject} onChange={e => setForm(f => ({ ...f, subject: e.target.value }))}
                  placeholder="Resumo do incidente" className="w-full bg-gray-950 border border-gray-700 rounded-lg px-3 py-2 text-white" />
              </div>
              <div>
                <label className="text-gray-400 block mb-1">Descrição</label>
                <textarea rows={3} value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value }))}
                  placeholder="Detalhes do problema..." className="w-full bg-gray-950 border border-gray-700 rounded-lg px-3 py-2 text-white" />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowNew(false)} className="px-4 py-2 bg-gray-800 text-gray-300 rounded-lg text-xs">Cancelar</button>
              <button type="submit" disabled={saving} className="px-4 py-2 bg-[#00965E] hover:bg-emerald-600 text-white font-semibold rounded-lg text-xs disabled:opacity-50">
                {saving ? 'Salvando...' : 'Criar Chamado'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Lightbox Screenshot */}
      {shotModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-sm p-4" onClick={() => setShotModal(null)}>
          <div className="max-w-5xl w-full bg-gray-900 border border-gray-700 rounded-2xl overflow-hidden" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between px-4 py-3 border-b border-gray-800">
              <span className="text-sm font-semibold text-white">{shotModal.title}</span>
              <button onClick={() => setShotModal(null)} className="text-gray-400 hover:text-white"><X size={18} /></button>
            </div>
            <div className="p-3 bg-black flex items-center justify-center max-h-[80vh] overflow-auto">
              <img src={`data:image/jpeg;base64,${shotModal.b64}`} alt={shotModal.title} className="max-w-full max-h-[75vh] rounded-lg" />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
