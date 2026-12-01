'use client';
import { useEffect, useState } from 'react';
import {
  Webhook, Plus, Trash2, Send, CheckCircle, XCircle, Loader2, Power, MessageSquare,
} from 'lucide-react';
import { authFetch } from '@/lib/auth';

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';

interface HookItem {
  id: string;
  name: string;
  channel: 'whatsapp' | 'teams' | 'slack' | 'generic';
  webhook_url: string;
  whatsapp_target: string | null;
  has_secret: number;
  events: string[];
  enabled: number;
  last_status_code: number | null;
  last_error: string | null;
  last_triggered_at: string | null;
}

const EVENT_OPTIONS = [
  { id: 'machine_offline', label: 'Máquina Offline' },
  { id: 'resilience_event', label: 'Watchdog / Serviço Parado' },
  { id: 'self_healing', label: 'Auto-Remediação (Self-Healing)' },
  { id: 'hardware_change', label: 'Troca de Hardware (Hash)' },
] as const;

const CHANNEL_BADGES: Record<string, { label: string; cls: string }> = {
  whatsapp: { label: 'WhatsApp', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
  teams:    { label: 'MS Teams', cls: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30' },
  slack:    { label: 'Slack', cls: 'bg-purple-500/15 text-purple-300 border-purple-500/30' },
  generic:  { label: 'Webhook JSON', cls: 'bg-gray-700/60 text-gray-300 border-gray-600' },
};

export default function WebhooksPanel() {
  const [hooks, setHooks] = useState<HookItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const [form, setForm] = useState({
    name: '',
    channel: 'whatsapp' as 'whatsapp' | 'teams' | 'slack' | 'generic',
    webhook_url: '',
    secret_header: '',
    whatsapp_target: '',
    events: ['machine_offline', 'self_healing', 'hardware_change'] as string[],
  });

  const load = async () => {
    setLoading(true);
    try {
      const r = await authFetch(`${API}/api/webhooks`);
      const d = await r.json();
      setHooks(Array.isArray(d) ? d : []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const toggleEvent = (ev: string) => {
    setForm(f => ({
      ...f,
      events: f.events.includes(ev) ? f.events.filter(x => x !== ev) : [...f.events, ev],
    }));
  };

  const createHook = async () => {
    if (!form.name.trim() || !form.webhook_url.trim() || !form.events.length) return;
    setSaving(true);
    setMsg(null);
    try {
      const r = await authFetch(`${API}/api/webhooks`, {
        method: 'POST',
        body: JSON.stringify({
          name: form.name.trim(),
          channel: form.channel,
          webhook_url: form.webhook_url.trim(),
          secret_header: form.secret_header.trim() || undefined,
          whatsapp_target: form.whatsapp_target.trim() || undefined,
          events: form.events,
        }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        setMsg({ ok: false, text: d.error || 'Erro ao salvar webhook' });
        return;
      }
      setForm({
        name: '',
        channel: 'whatsapp',
        webhook_url: '',
        secret_header: '',
        whatsapp_target: '',
        events: ['machine_offline', 'self_healing', 'hardware_change'],
      });
      setMsg({ ok: true, text: 'Canal de alerta cadastrado! Clique em "Testar" para validar a entrega.' });
      await load();
    } finally {
      setSaving(false);
    }
  };

  const testHook = async (id: string) => {
    setTestingId(id);
    setMsg(null);
    try {
      const r = await authFetch(`${API}/api/webhooks/${id}/test`, { method: 'POST', body: '{}' });
      const d = await r.json().catch(() => ({}));
      if (d.ok) {
        setMsg({ ok: true, text: `Webhook entregue com sucesso! (HTTP ${d.status})` });
      } else {
        setMsg({ ok: false, text: `Falha no disparo de teste: ${d.error || `HTTP ${d.status}`}` });
      }
      await load();
    } finally {
      setTestingId(null);
    }
  };

  const toggleHook = async (id: string) => {
    await authFetch(`${API}/api/webhooks/${id}/toggle`, { method: 'PATCH', body: '{}' });
    await load();
  };

  const deleteHook = async (id: string) => {
    await authFetch(`${API}/api/webhooks/${id}`, { method: 'DELETE' });
    setHooks(h => h.filter(x => x.id !== id));
  };

  const inputCls = 'w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-gray-200 focus:outline-none focus:border-amber-500';

  return (
    <div className="bg-gray-900 border border-gray-800 rounded-xl p-5 space-y-4">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div className="flex items-center gap-2 text-amber-400 font-semibold text-sm">
          <Webhook size={15} />
          <span>Webhooks & Alertas em Tempo Real (WhatsApp, Teams, Slack, GLPI/n8n)</span>
        </div>
        <span className="text-[11px] text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 px-2 py-0.5 rounded-full">
          Proteção Anti-SSRF + Timeout 6s
        </span>
      </div>

      {msg && (
        <div className={`text-xs px-3 py-2 rounded-lg border flex items-center gap-2 ${
          msg.ok
            ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
            : 'bg-red-500/10 border-red-500/30 text-red-300'
        }`}>
          {msg.ok ? <CheckCircle size={13} /> : <XCircle size={13} />}
          <span>{msg.text}</span>
        </div>
      )}

      {/* Formulário de Novo Webhook */}
      <div className="bg-gray-950/60 border border-gray-800 rounded-xl p-4 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="text-xs text-gray-400 block mb-1">Nome do canal</label>
            <input value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
              placeholder="Ex: Grupo TI WhatsApp" className={inputCls} />
          </div>
          <div>
            <label className="text-xs text-gray-400 block mb-1">Tipo de integração</label>
            <select value={form.channel} onChange={e => setForm(f => ({ ...f, channel: e.target.value as any }))}
              className={inputCls}>
              <option value="whatsapp">WhatsApp (Evolution / Z-API / n8n)</option>
              <option value="teams">Microsoft Teams (Incoming Webhook)</option>
              <option value="slack">Slack (Incoming Webhook)</option>
              <option value="generic">Webhook JSON Genérico (GLPI / Jira / API)</option>
            </select>
          </div>
          <div>
            <label className="text-xs text-gray-400 block mb-1">
              {form.channel === 'whatsapp' ? 'Destino WhatsApp (opcional)' : 'Header / Token Secreto (opcional)'}
            </label>
            {form.channel === 'whatsapp' ? (
              <input value={form.whatsapp_target} onChange={e => setForm(f => ({ ...f, whatsapp_target: e.target.value }))}
                placeholder="Ex: 5565999999999" className={inputCls} />
            ) : (
              <input type="password" value={form.secret_header} onChange={e => setForm(f => ({ ...f, secret_header: e.target.value }))}
                placeholder="Bearer token ou X-Api-Key: valor" className={inputCls} />
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className={form.channel === 'whatsapp' ? 'sm:col-span-2' : 'sm:col-span-3'}>
            <label className="text-xs text-gray-400 block mb-1">URL do Webhook (HTTPS)</label>
            <input value={form.webhook_url} onChange={e => setForm(f => ({ ...f, webhook_url: e.target.value }))}
              placeholder={
                form.channel === 'teams' ? 'https://empresa.webhook.office.com/webhookb2/...'
                : form.channel === 'slack' ? 'https://hooks.slack.com/services/...'
                : 'https://seu-gateway.com/webhook/spektr'
              }
              className={inputCls} />
          </div>
          {form.channel === 'whatsapp' && (
            <div>
              <label className="text-xs text-gray-400 block mb-1">API Key / Header (opcional)</label>
              <input type="password" value={form.secret_header} onChange={e => setForm(f => ({ ...f, secret_header: e.target.value }))}
                placeholder="apikey da Evolution/Z-API" className={inputCls} />
            </div>
          )}
        </div>

        <div className="flex items-center justify-between flex-wrap gap-3 pt-1">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs text-gray-500">Eventos:</span>
            {EVENT_OPTIONS.map(ev => {
              const active = form.events.includes(ev.id);
              return (
                <button key={ev.id} type="button" onClick={() => toggleEvent(ev.id)}
                  className={`px-2.5 py-1 rounded-lg text-xs border transition-colors ${
                    active
                      ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                      : 'bg-gray-800 text-gray-400 border-gray-700 hover:text-gray-200'
                  }`}>
                  {ev.label}
                </button>
              );
            })}
          </div>
          <button type="button" onClick={createHook}
            disabled={saving || !form.name.trim() || !form.webhook_url.trim() || !form.events.length}
            className="flex items-center gap-1.5 px-4 py-2 bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-gray-950 font-semibold text-xs rounded-lg transition-colors">
            {saving ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />}
            Adicionar canal
          </button>
        </div>
      </div>

      {/* Lista de Webhooks Configurados */}
      <div className="space-y-2">
        {loading && <div className="text-xs text-gray-500 py-3">Carregando canais...</div>}
        {!loading && hooks.length === 0 && (
          <div className="text-xs text-gray-500 py-4 text-center border border-dashed border-gray-800 rounded-lg">
            <MessageSquare size={16} className="mx-auto mb-1 text-gray-600" />
            Nenhum webhook configurado ainda. Conecte WhatsApp, Microsoft Teams ou Slack para receber alertas críticos na hora.
          </div>
        )}
        {hooks.map(h => {
          const badge = CHANNEL_BADGES[h.channel] ?? CHANNEL_BADGES.generic;
          return (
            <div key={h.id} className="bg-gray-950/60 border border-gray-800 rounded-xl p-3.5 flex items-center justify-between gap-3 flex-wrap">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className={`text-sm font-medium ${h.enabled ? 'text-white' : 'text-gray-500 line-through'}`}>{h.name}</span>
                  <span className={`text-[10px] px-2 py-0.5 rounded-full border font-medium ${badge.cls}`}>{badge.label}</span>
                  {h.last_status_code !== null && (
                    <span className={`text-[10px] font-mono px-1.5 py-0.5 rounded ${
                      h.last_status_code >= 200 && h.last_status_code < 300
                        ? 'bg-emerald-500/15 text-emerald-400'
                        : 'bg-red-500/15 text-red-400'
                    }`}>
                      {h.last_status_code > 0 ? `HTTP ${h.last_status_code}` : (h.last_error || 'Erro')}
                    </span>
                  )}
                </div>
                <div className="text-xs text-gray-500 truncate mt-0.5 font-mono">{h.webhook_url}</div>
                <div className="flex gap-1.5 flex-wrap mt-1.5">
                  {(h.events ?? []).map(ev => (
                    <span key={ev} className="text-[10px] bg-gray-800 text-gray-400 px-1.5 py-0.5 rounded">{ev}</span>
                  ))}
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <button type="button" onClick={() => testHook(h.id)} disabled={testingId === h.id}
                  className="flex items-center gap-1 px-2.5 py-1.5 text-xs bg-blue-500/15 hover:bg-blue-500/25 border border-blue-500/30 text-blue-300 rounded-lg transition-colors">
                  {testingId === h.id ? <Loader2 size={12} className="animate-spin" /> : <Send size={12} />}
                  Testar
                </button>
                <button type="button" onClick={() => toggleHook(h.id)}
                  title={h.enabled ? 'Desativar' : 'Ativar'}
                  className={`p-1.5 rounded-lg border transition-colors ${
                    h.enabled
                      ? 'text-emerald-400 border-emerald-500/30 bg-emerald-500/10 hover:bg-emerald-500/20'
                      : 'text-gray-500 border-gray-700 bg-gray-800 hover:text-gray-300'
                  }`}>
                  <Power size={13} />
                </button>
                <button type="button" onClick={() => deleteHook(h.id)}
                  title="Remover"
                  className="p-1.5 text-red-400 hover:bg-red-500/10 rounded-lg transition-colors">
                  <Trash2 size={13} />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
