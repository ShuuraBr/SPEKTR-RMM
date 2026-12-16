'use client';
import { useEffect, useState } from 'react';
import {
  Printer, Router, Server, Shield, HardDrive, RefreshCw, Plus, Trash2,
  Radar, CheckCircle, AlertTriangle, XCircle, Wifi, Loader, Pencil, Check, X,
  BarChart2, ArrowDown, ArrowUp, User, Monitor,
} from 'lucide-react';
import { authFetch } from '@/lib/auth';
import { useI18n, Language } from '@/lib/i18n';
import MachineSelect from '@/components/MachineSelect';

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';

interface TonerSupply {
  name: string;
  pct: number;
  level: number;
  max: number;
}

interface NetworkDevice {
  id: string;
  name: string;
  device_type: 'printer' | 'switch' | 'router' | 'firewall' | 'nas' | 'other';
  ip_address: string;
  mac_address?: string | null;
  snmp_community: string;
  check_port: number;
  proxy_machine_id?: string | null;
  status: 'online' | 'offline' | 'warning' | 'unknown';
  latency_ms?: number | null;
  sys_descr?: string | null;
  page_count?: number | null;
  toners: TonerSupply[];
  rx_mbps?: number | null;
  tx_mbps?: number | null;
  active_ports?: number | null;
  last_checked_at?: string | null;
}

interface PrinterDetailsData {
  device: NetworkDevice;
  summary: { total_pages_30d: number; total_jobs_30d: number };
  top_users: Array<{ user_name: string; total_pages: number; job_count: number }>;
  top_machines: Array<{ source_machine: string; total_pages: number; job_count: number }>;
  recent_jobs: Array<{ user_name: string; source_machine: string; document_name: string; pages: number; printed_at: string }>;
}

function translateSupplyName(raw: string, locale: Language): string {
  const low = (raw || '').toLowerCase();
  const dict: Record<Language, Record<string, string>> = {
    pt: {
      black: 'Toner Preto',
      cyan: 'Toner Ciano',
      magenta: 'Toner Magenta',
      yellow: 'Toner Amarelo',
      drum: 'Cilindro (Drum)',
      fuser: 'Unidade Fusora',
      belt: 'Unidade de Correia',
      waste: 'Reservatório de Resíduos',
      toner: 'Cartucho de Toner',
    },
    en: {
      black: 'Black Toner',
      cyan: 'Cyan Toner',
      magenta: 'Magenta Toner',
      yellow: 'Yellow Toner',
      drum: 'Drum Unit',
      fuser: 'Fuser Unit',
      belt: 'Belt Unit',
      waste: 'Waste Toner Box',
      toner: 'Toner Cartridge',
    },
    es: {
      black: 'Tóner Negro',
      cyan: 'Tóner Cian',
      magenta: 'Tóner Magenta',
      yellow: 'Tóner Amarillo',
      drum: 'Unidad de Tambor (Cilindro)',
      fuser: 'Unidad Fusora',
      belt: 'Unidad de Correa',
      waste: 'Depósito de Residuos',
      toner: 'Cartucho de Tóner',
    },
  };
  const d = dict[locale] || dict.pt;
  if (low.includes('drum') || low.includes('cilindro')) return d.drum;
  if (low.includes('fuser') || low.includes('fusor')) return d.fuser;
  if (low.includes('belt') || low.includes('correia')) return d.belt;
  if (low.includes('waste') || low.includes('resíd')) return d.waste;
  if (low.includes('cyan') || low.includes('ciano')) return d.cyan;
  if (low.includes('magenta')) return d.magenta;
  if (low.includes('yellow') || low.includes('amarel')) return d.yellow;
  if (low.includes('black') || low.includes('preto') || low.includes('negro')) return d.black;
  if (low.includes('toner')) return d.toner;
  return raw;
}

interface DiscoveredItem {
  ip_address: string;
  device_type: 'printer' | 'switch' | 'router' | 'firewall' | 'nas' | 'other';
  check_port: number;
  name: string;
  sys_descr: string;
  latency_ms: number;
}

const TYPE_META: Record<string, { label: string; icon: any; color: string }> = {
  printer:  { label: 'Impressora', icon: Printer,   color: 'text-amber-400' },
  switch:   { label: 'Switch',     icon: Router,    color: 'text-blue-400' },
  router:   { label: 'Roteador',   icon: Wifi,      color: 'text-sky-400' },
  firewall: { label: 'Firewall',   icon: Shield,    color: 'text-emerald-400' },
  nas:      { label: 'NAS / Storage', icon: HardDrive, color: 'text-purple-400' },
  other:    { label: 'Rede / Host', icon: Server,   color: 'text-gray-400' },
};

function tonerBarColor(name: string, pct: number) {
  const low = name.toLowerCase();
  if (pct <= 15) return 'bg-red-500';
  if (low.includes('cyan') || low.includes('ciano')) return 'bg-cyan-400';
  if (low.includes('magenta')) return 'bg-pink-500';
  if (low.includes('yellow') || low.includes('amarel')) return 'bg-yellow-400';
  return 'bg-[#00965E]';
}

export default function NetworkPage() {
  const { locale } = useI18n();
  const [devices, setDevices] = useState<NetworkDevice[]>([]);
  const [detailModal, setDetailModal] = useState<PrinterDetailsData | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [collectingJobs, setCollectingJobs] = useState(false);
  const [machines, setMachines] = useState<Array<{ id: string; hostname: string; status: string }>>([]);
  const [proxyId, setProxyId] = useState('');
  const [loading, setLoading] = useState(true);
  const [probing, setProbing] = useState(false);
  const [discovering, setDiscovering] = useState(false);
  const [discovered, setDiscovered] = useState<DiscoveredItem[]>([]);
  const [discoveredSubnet, setDiscoveredSubnet] = useState('');
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  // Novo dispositivo
  const [showAdd, setShowAdd] = useState(false);
  const [name, setName] = useState('');
  const [deviceType, setDeviceType] = useState<NetworkDevice['device_type']>('printer');
  const [ipAddress, setIpAddress] = useState('');
  const [checkPort, setCheckPort] = useState(9100);
  const [community, setCommunity] = useState('public');
  const [saving, setSaving] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [renaming, setRenaming] = useState(false);
  const [editingSnmpId, setEditingSnmpId] = useState<string | null>(null);
  const [editingSnmpVal, setEditingSnmpVal] = useState('');
  const [savingSnmp, setSavingSnmp] = useState(false);

  const flash = (ok: boolean, text: string) => {
    setNotice({ ok, text });
    setTimeout(() => setNotice(prev => (prev?.text === text ? null : prev)), 5000);
  };

  const loadAll = async () => {
    setLoading(true);
    try {
      const [devs, macs] = await Promise.all([
        authFetch(`${API}/api/network/devices`).then(r => r.json()).catch(() => []),
        authFetch(`${API}/api/machines`).then(r => r.json()).catch(() => []),
      ]);
      setDevices(Array.isArray(devs) ? devs : []);
      const online = (Array.isArray(macs) ? macs.filter((m: any) => m.status === 'online') : [])
        .sort((a: any, b: any) => String(b.agent_version || '').localeCompare(String(a.agent_version || '')));
      setMachines(online);
      if (!proxyId && online.length > 0) setProxyId(online[0].id);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { loadAll(); }, []);

  const addDevice = async (payload?: Partial<NetworkDevice>) => {
    const body = payload ?? {
      name: name.trim(),
      device_type: deviceType,
      ip_address: ipAddress.trim(),
      check_port: checkPort,
      snmp_community: community.trim() || 'public',
      proxy_machine_id: proxyId || undefined,
    };
    if (!body.name || !body.ip_address) return;
    setSaving(true);
    try {
      const r = await authFetch(`${API}/api/network/devices`, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      const d = await r.json().catch(() => ({}));
      if (r.ok && d.ok) {
        if (d.probed) {
          flash(true, `Dispositivo "${body.name}" adicionado e consultado com sucesso!`);
        } else if (d.probe_error) {
          flash(false, `Dispositivo "${body.name}" salvo, mas a consulta inicial falhou: ${d.probe_error}`);
        } else {
          flash(true, `Dispositivo "${body.name}" adicionado!`);
        }
        setShowAdd(false);
        setName(''); setIpAddress('');
        await loadAll();
      } else {
        flash(false, d.error || 'Erro ao adicionar dispositivo');
      }
    } finally {
      setSaving(false);
    }
  };

  const deleteDevice = async (dev: NetworkDevice) => {
    if (!window.confirm(`Remover "${dev.name}" (${dev.ip_address}) do monitoramento?`)) return;
    const r = await authFetch(`${API}/api/network/devices/${dev.id}`, { method: 'DELETE' });
    if (r.ok) {
      setDevices(prev => prev.filter(x => x.id !== dev.id));
      flash(true, `"${dev.name}" removido.`);
    }
  };

  const startRename = (dev: NetworkDevice) => {
    setEditingId(dev.id);
    setEditingName(dev.name);
  };

  const saveRename = async (dev: NetworkDevice) => {
    const trimmed = editingName.trim();
    if (!trimmed || trimmed === dev.name) {
      setEditingId(null);
      return;
    }
    setRenaming(true);
    try {
      const r = await authFetch(`${API}/api/network/devices/${dev.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: trimmed }),
      });
      const d = await r.json().catch(() => ({}));
      if (r.ok && d.ok) {
        setDevices(prev => prev.map(x => (x.id === dev.id ? { ...x, name: trimmed } : x)));
        setEditingId(null);
        flash(true, `Dispositivo renomeado para "${trimmed}".`);
      } else {
        flash(false, d.error || 'Erro ao renomear dispositivo');
      }
    } finally {
      setRenaming(false);
    }
  };

  const startEditSnmp = (dev: NetworkDevice) => {
    setEditingSnmpId(dev.id);
    setEditingSnmpVal(dev.snmp_community || 'public');
  };

  const saveSnmp = async (dev: NetworkDevice) => {
    const trimmed = editingSnmpVal.trim();
    if (!trimmed) {
      setEditingSnmpId(null);
      return;
    }
    setSavingSnmp(true);
    try {
      const r = await authFetch(`${API}/api/network/devices/${dev.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          snmp_community: trimmed,
          reprobe: true,
          proxy_machine_id: proxyId || undefined,
        }),
      });
      const d = await r.json().catch(() => ({}));
      if (r.ok && d.ok) {
        setEditingSnmpId(null);
        await loadAll();
        if (d.probe_error) {
          flash(false, `Community "${trimmed}" salva, mas SNMP falhou: ${d.probe_error}`);
        } else {
          flash(true, `Community SNMP atualizada para "${trimmed}" e dispositivo reconsultado.`);
        }
      } else {
        flash(false, d.error || 'Erro ao atualizar community SNMP');
      }
    } finally {
      setSavingSnmp(false);
    }
  };

  const openDetails = async (dev: NetworkDevice) => {
    setLoadingDetail(true);
    try {
      const r = await authFetch(`${API}/api/network/devices/${dev.id}/details`);
      const d = await r.json().catch(() => null);
      if (r.ok && d?.device) {
        setDetailModal(d);
      } else {
        flash(false, d?.error || 'Falha ao carregar detalhes.');
      }
    } finally {
      setLoadingDetail(false);
    }
  };

  const triggerCollectPrintJobs = async () => {
    setCollectingJobs(true);
    try {
      const r = await authFetch(`${API}/api/network/collect-print-jobs`, { method: 'POST' });
      const d = await r.json().catch(() => ({}));
      if (r.ok) {
        flash(true, `Auditoria de impressão (Event ID 307) solicitada em ${d.triggered ?? 0} agente(s). Atualizando em 5s...`);
        if (detailModal?.device) {
          const target = detailModal.device;
          setTimeout(() => openDetails(target), 5000);
          setTimeout(() => openDetails(target), 11000);
        }
      }
    } finally {
      setCollectingJobs(false);
    }
  };

  const probeAllNow = async () => {
    setProbing(true);
    try {
      const r = await authFetch(`${API}/api/network/probe-all`, {
        method: 'POST',
        body: JSON.stringify({ proxy_machine_id: proxyId || undefined }),
      });
      const d = await r.json().catch(() => ({}));
      if (r.ok && d.ok) {
        flash(true, `Verificação concluída: ${d.updated ?? d.probed}/${d.probed} dispositivos atualizados.`);
        await loadAll();
      } else {
        flash(false, d.error || 'Falha ao consultar dispositivos');
      }
    } finally {
      setProbing(false);
    }
  };

  const runDiscovery = async () => {
    setDiscovering(true);
    setDiscovered([]);
    try {
      const r = await authFetch(`${API}/api/network/discover`, {
        method: 'POST',
        body: JSON.stringify({ proxy_machine_id: proxyId || undefined }),
      });
      const d = await r.json().catch(() => ({}));
      if (r.ok && d.ok) {
        const list = Array.isArray(d.devices) ? d.devices : [];
        setDiscovered(list);
        setDiscoveredSubnet(d.subnet || '');
        flash(true, `Descoberta na rede ${d.subnet || ''}: ${list.length} dispositivo(s) encontrado(s).`);
      } else {
        flash(false, d.error || 'Falha na descoberta de rede');
      }
    } finally {
      setDiscovering(false);
    }
  };

  const onlineCount = devices.filter(d => d.status === 'online').length;
  const offlineCount = devices.filter(d => d.status === 'offline').length;
  const lowTonerCount = devices.filter(d =>
    d.status === 'warning' || (d.toners || []).some(t => t.pct >= 0 && t.pct <= 20)
  ).length;
  const monitoredIPs = new Set(devices.map(d => d.ip_address));

  return (
    <div className="w-full space-y-5">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white flex items-center gap-2.5">
            <Printer size={22} className="text-[#00965E]" />
            Rede &amp; Impressoras (SNMP / Ping / Discovery)
          </h1>
          <p className="text-gray-400 text-sm mt-0.5">
            Monitore impressoras (toner e páginas RFC 3805), switches, roteadores, firewalls e NAS via agentes Spektr na LAN.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="w-56">
            <MachineSelect
              machines={machines}
              value={proxyId}
              onChange={setProxyId}
              placeholder="Agente Proxy na LAN..."
            />
          </div>
          <button
            onClick={runDiscovery}
            disabled={discovering || machines.length === 0}
            className="px-3.5 py-2 rounded-lg bg-[#0E2E9B] hover:bg-blue-800 text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-40"
          >
            {discovering ? <Loader size={13} className="animate-spin" /> : <Radar size={13} />}
            {discovering ? 'Escaneando LAN...' : 'Descobrir na Rede'}
          </button>
          <button
            onClick={probeAllNow}
            disabled={probing || devices.length === 0}
            className="px-3 py-2 rounded-lg bg-gray-800 hover:bg-gray-700 border border-gray-700 text-gray-200 text-xs font-medium flex items-center gap-1.5 disabled:opacity-40"
          >
            <RefreshCw size={13} className={probing ? 'animate-spin' : ''} /> Verificar Tudo
          </button>
          <button
            onClick={() => setShowAdd(v => !v)}
            className="px-3.5 py-2 rounded-lg bg-[#00965E] hover:bg-emerald-600 text-white text-xs font-semibold flex items-center gap-1.5"
          >
            <Plus size={13} /> Adicionar
          </button>
        </div>
      </div>

      {notice && (
        <div className={`px-4 py-2.5 rounded-xl border text-xs flex items-center gap-2 ${
          notice.ok ? 'bg-[#00965E]/15 border-[#00965E]/40 text-emerald-300' : 'bg-red-500/15 border-red-500/40 text-red-300'
        }`}>
          {notice.ok ? <CheckCircle size={14} /> : <AlertTriangle size={14} />}
          <span>{notice.text}</span>
        </div>
      )}

      {/* KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {[
          { label: 'Total Monitorado', val: devices.length, color: 'text-white' },
          { label: 'Online', val: onlineCount, color: 'text-[#00965E]' },
          { label: 'Offline', val: offlineCount, color: offlineCount > 0 ? 'text-red-400' : 'text-gray-400' },
          { label: 'Toner Baixo (<=20%)', val: lowTonerCount, color: lowTonerCount > 0 ? 'text-amber-400' : 'text-gray-400' },
        ].map((k, i) => (
          <div key={i} className="bg-[#000928]/80 border border-gray-800 rounded-xl p-4">
            <p className="text-[11px] uppercase text-gray-500 font-medium">{k.label}</p>
            <p className={`text-2xl font-bold mt-1 ${k.color}`}>{k.val}</p>
          </div>
        ))}
      </div>

      {/* Form Adicionar Manual */}
      {showAdd && (
        <form
          onSubmit={(e) => { e.preventDefault(); addDevice(); }}
          className="bg-[#000928]/90 border border-blue-500/30 rounded-xl p-4 grid grid-cols-1 md:grid-cols-6 gap-3 items-end"
        >
          <div className="md:col-span-2">
            <label className="block text-[10px] text-gray-400 mb-1">Nome do Equipamento</label>
            <input value={name} onChange={e => setName(e.target.value)} required placeholder="Ex: Brother Financeiro" className="w-full bg-gray-950 border border-gray-700 rounded-lg px-3 py-2 text-xs text-white" />
          </div>
          <div>
            <label className="block text-[10px] text-gray-400 mb-1">Tipo</label>
            <select
              value={deviceType}
              onChange={e => {
                const t = e.target.value as NetworkDevice['device_type'];
                setDeviceType(t);
                setCheckPort(t === 'printer' ? 9100 : t === 'switch' ? 22 : 80);
              }}
              className="w-full bg-gray-950 border border-gray-700 rounded-lg px-2.5 py-2 text-xs text-white"
            >
              <option value="printer">Impressora (SNMP)</option>
              <option value="switch">Switch</option>
              <option value="router">Roteador</option>
              <option value="firewall">Firewall</option>
              <option value="nas">NAS / Storage</option>
              <option value="other">Outro Host</option>
            </select>
          </div>
          <div>
            <label className="block text-[10px] text-gray-400 mb-1">IP Local (IPv4)</label>
            <input value={ipAddress} onChange={e => setIpAddress(e.target.value)} required placeholder="192.168.1.50" className="w-full bg-gray-950 border border-gray-700 rounded-lg px-3 py-2 text-xs font-mono text-white" />
          </div>
          <div>
            <label className="block text-[10px] text-gray-400 mb-1">Porta / SNMP</label>
            <div className="flex gap-1.5">
              <input type="number" value={checkPort} onChange={e => setCheckPort(Number(e.target.value))} className="w-20 bg-gray-950 border border-gray-700 rounded-lg px-2 py-2 text-xs font-mono text-white" />
              <input value={community} onChange={e => setCommunity(e.target.value)} placeholder="public" className="flex-1 bg-gray-950 border border-gray-700 rounded-lg px-2 py-2 text-xs font-mono text-white" />
            </div>
          </div>
          <button type="submit" disabled={saving} className="px-4 py-2 rounded-lg bg-[#00965E] hover:bg-emerald-600 text-xs font-semibold text-white">
            {saving ? 'Salvando...' : 'Monitorar'}
          </button>
        </form>
      )}

      {/* Resultados do Auto-Discovery */}
      {discovered.length > 0 && (
        <div className="bg-[#000928]/90 border border-blue-500/30 rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-white flex items-center gap-2">
              <Radar size={15} className="text-blue-400" />
              Dispositivos encontrados em {discoveredSubnet} ({discovered.length})
            </h3>
            <button onClick={() => setDiscovered([])} className="text-xs text-gray-400 hover:text-white">Fechar</button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
            {discovered.map(item => {
              const added = monitoredIPs.has(item.ip_address);
              const meta = TYPE_META[item.device_type] || TYPE_META.other;
              const Icon = meta.icon;
              return (
                <div key={item.ip_address} className="bg-gray-950/80 border border-gray-800 rounded-xl p-3 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                      <Icon size={13} className={meta.color} />
                      <span className="truncate">{item.name}</span>
                    </div>
                    <p className="text-[11px] font-mono text-blue-300">{item.ip_address}:{item.check_port} · {item.latency_ms}ms</p>
                    {item.sys_descr && <p className="text-[10px] text-gray-500 truncate">{item.sys_descr}</p>}
                  </div>
                  <button
                    disabled={added}
                    onClick={() => addDevice({
                      name: item.name,
                      device_type: item.device_type,
                      ip_address: item.ip_address,
                      check_port: item.check_port,
                      snmp_community: 'public',
                      proxy_machine_id: proxyId || undefined,
                    })}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold shrink-0 ${
                      added ? 'bg-gray-800 text-gray-500' : 'bg-[#00965E] hover:bg-emerald-600 text-white'
                    }`}
                  >
                    {added ? 'Monitorado' : '+ Adicionar'}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Lista de Dispositivos Monitorados */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map(i => <div key={i} className="h-44 bg-gray-900/70 rounded-2xl animate-pulse" />)}
        </div>
      ) : devices.length === 0 ? (
        <div className="bg-[#000928]/80 border border-gray-800 rounded-2xl p-12 text-center space-y-2">
          <Printer size={36} className="mx-auto text-[#0E2E9B]" />
          <p className="text-white font-medium">Nenhuma impressora ou equipamento de rede cadastrado</p>
          <p className="text-gray-500 text-xs">
            Clique em <strong>Descobrir na Rede</strong> para localizar impressoras, switches e roteadores automaticamente via agente online.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {devices.map(dev => {
            const meta = TYPE_META[dev.device_type] || TYPE_META.other;
            const Icon = meta.icon;
            return (
              <div key={dev.id} className="bg-[#000928]/90 border border-gray-800 hover:border-blue-500/40 rounded-2xl p-4 space-y-3 transition-colors">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-gray-900 border border-gray-800 flex items-center justify-center shrink-0">
                      <Icon size={17} className={meta.color} />
                    </div>
                    <div className="min-w-0 flex-1">
                      {editingId === dev.id ? (
                        <div className="flex items-center gap-1">
                          <input
                            autoFocus
                            value={editingName}
                            onChange={e => setEditingName(e.target.value)}
                            onKeyDown={e => {
                              if (e.key === 'Enter') saveRename(dev);
                              if (e.key === 'Escape') setEditingId(null);
                            }}
                            maxLength={120}
                            className="w-full bg-gray-950 border border-blue-500/60 rounded px-2 py-0.5 text-xs font-semibold text-white focus:outline-none"
                          />
                          <button
                            onClick={() => saveRename(dev)}
                            disabled={renaming}
                            className="p-1 text-emerald-400 hover:bg-emerald-500/15 rounded"
                            title="Salvar nome"
                          >
                            <Check size={13} />
                          </button>
                          <button
                            onClick={() => setEditingId(null)}
                            className="p-1 text-gray-400 hover:text-white rounded"
                            title="Cancelar"
                          >
                            <X size={13} />
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-1.5 group">
                          <h3 className="text-sm font-bold text-white truncate">{dev.name}</h3>
                          <button
                            onClick={() => startRename(dev)}
                            className="p-0.5 text-gray-500 hover:text-amber-400 transition-colors shrink-0"
                            title="Renomear equipamento"
                          >
                            <Pencil size={12} />
                          </button>
                        </div>
                      )}
                      <p className="text-xs font-mono text-gray-400">{dev.ip_address}:{dev.check_port}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold flex items-center gap-1 ${
                      dev.status === 'online' ? 'bg-[#00965E]/20 text-emerald-300' :
                      dev.status === 'warning' ? 'bg-amber-500/20 text-amber-300' :
                      dev.status === 'offline' ? 'bg-red-500/20 text-red-300' :
                      'bg-gray-800 text-gray-400'
                    }`}>
                      {dev.status === 'online' ? <CheckCircle size={10} /> :
                       dev.status === 'warning' ? <AlertTriangle size={10} /> :
                       <XCircle size={10} />}
                      {dev.status === 'online' ? `${dev.latency_ms ?? 1}ms` : dev.status}
                    </span>
                    <button onClick={() => deleteDevice(dev)} className="p-1 text-gray-500 hover:text-red-400" title="Remover">
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>

                {dev.sys_descr && (
                  <p className="text-[11px] text-gray-400 line-clamp-2" title={dev.sys_descr}>{dev.sys_descr}</p>
                )}

                {dev.page_count ? (
                  <div className="text-xs text-gray-300 flex items-center justify-between bg-gray-950/70 px-3 py-1.5 rounded-lg border border-gray-800/80">
                    <span className="text-gray-500">Total de Páginas Impressas</span>
                    <span className="font-mono font-bold text-white">{Number(dev.page_count).toLocaleString('pt-BR')}</span>
                  </div>
                ) : null}

                {(dev.device_type === 'switch' || dev.device_type === 'router' || dev.device_type === 'firewall') && (
                  <div className="space-y-2">
                    <div className="grid grid-cols-3 gap-2 text-[11px] bg-gray-950/70 p-2.5 rounded-lg border border-gray-800/80">
                      <div>
                        <div className="text-[10px] text-gray-500 flex items-center gap-0.5"><ArrowDown size={10} className="text-emerald-400" /> Download</div>
                        <div className="font-mono font-bold text-emerald-300 mt-0.5">{dev.rx_mbps != null ? `${Number(dev.rx_mbps).toFixed(2)} Mbps` : '—'}</div>
                      </div>
                      <div>
                        <div className="text-[10px] text-gray-500 flex items-center gap-0.5"><ArrowUp size={10} className="text-blue-400" /> Upload</div>
                        <div className="font-mono font-bold text-blue-300 mt-0.5">{dev.tx_mbps != null ? `${Number(dev.tx_mbps).toFixed(2)} Mbps` : '—'}</div>
                      </div>
                      <div>
                        <div className="text-[10px] text-gray-500">Portas UP</div>
                        <div className="font-mono font-bold text-white mt-0.5">{dev.active_ports != null ? dev.active_ports : '—'}</div>
                      </div>
                    </div>
                    {dev.rx_mbps == null && dev.tx_mbps == null && dev.active_ports == null && (
                      <div className="flex items-start justify-between gap-2 px-2.5 py-2 rounded-lg bg-amber-500/10 border border-amber-500/30 text-[10px] text-amber-200/90">
                        <div className="flex items-start gap-1.5 leading-snug">
                          <AlertTriangle size={12} className="text-amber-400 shrink-0 mt-0.5" />
                          <span>SNMP (UDP 161) sem resposta — ative SNMPv2c no equipamento ou ajuste a community.</span>
                        </div>
                        <button
                          onClick={() => startEditSnmp(dev)}
                          className="shrink-0 px-1.5 py-0.5 rounded bg-amber-500/20 hover:bg-amber-500/35 text-amber-200 font-semibold whitespace-nowrap transition-colors"
                        >
                          Community
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {dev.toners && dev.toners.length > 0 && (
                  <div className="space-y-1.5 pt-1">
                    {dev.toners.map((t, idx) => (
                      <div key={idx} className="space-y-0.5">
                        <div className="flex justify-between text-[11px]">
                          <span className="text-gray-300 truncate max-w-[75%]">{translateSupplyName(t.name, locale)}</span>
                          <span className={`font-mono font-bold ${t.pct >= 0 && t.pct <= 15 ? 'text-red-400' : 'text-gray-200'}`}>
                            {t.pct >= 0 ? `${t.pct}%` : 'OK'}
                          </span>
                        </div>
                        {t.pct >= 0 && (
                          <div className="h-1.5 rounded-full bg-gray-800 overflow-hidden">
                            <div className={`h-full rounded-full ${tonerBarColor(t.name, t.pct)}`} style={{ width: `${Math.max(4, t.pct)}%` }} />
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                <div className="pt-1.5 border-t border-gray-800/70 flex items-center justify-between text-[10px] text-gray-500 gap-2">
                  {editingSnmpId === dev.id ? (
                    <div className="flex items-center gap-1 min-w-0">
                      <span className="text-gray-400 shrink-0">SNMP:</span>
                      <input
                        autoFocus
                        value={editingSnmpVal}
                        onChange={e => setEditingSnmpVal(e.target.value)}
                        onKeyDown={e => {
                          if (e.key === 'Enter') saveSnmp(dev);
                          if (e.key === 'Escape') setEditingSnmpId(null);
                        }}
                        maxLength={64}
                        placeholder="community"
                        className="w-24 bg-gray-950 border border-blue-500/60 rounded px-1.5 py-0.5 text-[10px] font-mono text-white focus:outline-none"
                      />
                      <button
                        onClick={() => saveSnmp(dev)}
                        disabled={savingSnmp}
                        className="p-0.5 text-emerald-400 hover:bg-emerald-500/15 rounded disabled:opacity-50"
                        title="Salvar community e testar SNMP"
                      >
                        {savingSnmp ? <Loader size={11} className="animate-spin" /> : <Check size={11} />}
                      </button>
                      <button
                        onClick={() => setEditingSnmpId(null)}
                        className="p-0.5 text-gray-400 hover:text-white rounded"
                        title="Cancelar"
                      >
                        <X size={11} />
                      </button>
                    </div>
                  ) : (
                    <button
                      onClick={() => startEditSnmp(dev)}
                      className="inline-flex items-center gap-1 hover:text-blue-300 transition-colors text-left truncate"
                      title="Clique para editar a community SNMP e reconsultar"
                    >
                      <span className="truncate">{meta.label} · SNMP ({dev.snmp_community})</span>
                      <Pencil size={10} className="shrink-0 opacity-60" />
                    </button>
                  )}
                  <div className="flex items-center gap-2">
                    {dev.device_type === 'printer' && (
                      <button
                        onClick={() => openDetails(dev)}
                        disabled={loadingDetail}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#0E2E9B]/40 hover:bg-[#0E2E9B] border border-blue-500/40 text-blue-200 hover:text-white text-[10px] font-semibold transition-colors"
                      >
                        <BarChart2 size={11} /> Detalhar
                      </button>
                    )}
                    <span>{dev.last_checked_at ? new Date(dev.last_checked_at).toLocaleTimeString('pt-BR') : 'Aguardando'}</span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal Detalhes da Impressora + Ranking de Usuários & Máquinas (Event ID 307) */}
      {detailModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4" onClick={() => setDetailModal(null)}>
          <div className="bg-[#000928] border border-blue-500/40 rounded-2xl p-6 w-full max-w-3xl max-h-[88vh] overflow-y-auto space-y-5" onClick={e => e.stopPropagation()}>
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-gray-800 pb-3">
              <div>
                <h2 className="text-lg font-bold text-white flex items-center gap-2">
                  <Printer size={19} className="text-amber-400" />
                  {detailModal.device.name}
                  <span className="text-xs font-mono text-gray-400 font-normal">({detailModal.device.ip_address})</span>
                </h2>
                {detailModal.device.sys_descr && (
                  <p className="text-xs text-gray-400 mt-0.5">{detailModal.device.sys_descr}</p>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={triggerCollectPrintJobs}
                  disabled={collectingJobs}
                  className="px-3 py-1.5 rounded-lg bg-[#0E2E9B] hover:bg-blue-700 text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
                >
                  <RefreshCw size={12} className={collectingJobs ? 'animate-spin' : ''} />
                  {collectingJobs ? 'Coletando...' : 'Atualizar Auditoria'}
                </button>
                <button onClick={() => setDetailModal(null)} className="text-gray-400 hover:text-white p-1"><X size={18} /></button>
              </div>
            </div>

            {/* Resumo */}
            <div className="grid grid-cols-3 gap-3">
              <div className="bg-gray-950/80 border border-gray-800 rounded-xl p-3">
                <p className="text-[10px] text-gray-500 uppercase">Contador Total</p>
                <p className="text-xl font-bold text-white font-mono mt-0.5">
                  {detailModal.device.page_count ? Number(detailModal.device.page_count).toLocaleString('pt-BR') : '—'}
                </p>
              </div>
              <div className="bg-gray-950/80 border border-gray-800 rounded-xl p-3">
                <p className="text-[10px] text-gray-500 uppercase">Páginas Auditadas (30d)</p>
                <p className="text-xl font-bold text-[#00965E] font-mono mt-0.5">{detailModal.summary.total_pages_30d.toLocaleString('pt-BR')}</p>
              </div>
              <div className="bg-gray-950/80 border border-gray-800 rounded-xl p-3">
                <p className="text-[10px] text-gray-500 uppercase">Impressões (30d)</p>
                <p className="text-xl font-bold text-blue-400 font-mono mt-0.5">{detailModal.summary.total_jobs_30d}</p>
              </div>
            </div>

            {/* Rankings lado a lado */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="bg-gray-950/70 border border-gray-800 rounded-xl p-4 space-y-2.5">
                <h3 className="text-xs font-bold text-white flex items-center gap-1.5">
                  <User size={14} className="text-amber-400" /> Quem Mais Imprime (Usuários · 30d)
                </h3>
                {detailModal.top_users.length === 0 ? (
                  <p className="text-xs text-gray-500 py-4 text-center">
                    Nenhum job auditado ainda. Instale/atualize o agente v2.50.65 no Print Server ou estações e clique em &quot;Atualizar Auditoria&quot;.
                  </p>
                ) : (
                  detailModal.top_users.map((u, i) => {
                    const maxP = detailModal.top_users[0]?.total_pages || 1;
                    return (
                      <div key={i} className="space-y-1 text-xs">
                        <div className="flex justify-between">
                          <span className="text-gray-200 font-medium truncate max-w-[65%]">{i + 1}. {u.user_name}</span>
                          <span className="font-mono text-emerald-300 font-semibold">{u.total_pages} pág ({u.job_count})</span>
                        </div>
                        <div className="h-1.5 rounded-full bg-gray-800 overflow-hidden">
                          <div className="h-full bg-[#0E2E9B] rounded-full" style={{ width: `${Math.max(5, Math.round((u.total_pages / maxP) * 100))}%` }} />
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              <div className="bg-gray-950/70 border border-gray-800 rounded-xl p-4 space-y-2.5">
                <h3 className="text-xs font-bold text-white flex items-center gap-1.5">
                  <Monitor size={14} className="text-blue-400" /> Máquinas que Mais Imprimem (30d)
                </h3>
                {detailModal.top_machines.length === 0 ? (
                  <p className="text-xs text-gray-500 py-4 text-center">Aguardando coleta de eventos Event ID 307...</p>
                ) : (
                  detailModal.top_machines.map((m, i) => {
                    const maxP = detailModal.top_machines[0]?.total_pages || 1;
                    return (
                      <div key={i} className="space-y-1 text-xs">
                        <div className="flex justify-between">
                          <span className="text-gray-200 font-mono truncate max-w-[65%]">{i + 1}. {m.source_machine}</span>
                          <span className="font-mono text-amber-300 font-semibold">{m.total_pages} pág ({m.job_count})</span>
                        </div>
                        <div className="h-1.5 rounded-full bg-gray-800 overflow-hidden">
                          <div className="h-full bg-[#00965E] rounded-full" style={{ width: `${Math.max(5, Math.round((m.total_pages / maxP) * 100))}%` }} />
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {detailModal.recent_jobs.length > 0 && (
              <div className="space-y-2">
                <h3 className="text-xs font-bold text-gray-300">Últimas Impressões</h3>
                <div className="bg-gray-950/70 border border-gray-800 rounded-xl overflow-x-auto">
                  <table className="w-full text-[11px]">
                    <thead>
                      <tr className="border-b border-gray-800 text-gray-500 uppercase">
                        <th className="text-left px-3 py-2">Data/Hora</th>
                        <th className="text-left px-3 py-2">Usuário</th>
                        <th className="text-left px-3 py-2">Máquina</th>
                        <th className="text-left px-3 py-2">Documento</th>
                        <th className="text-right px-3 py-2">Páginas</th>
                      </tr>
                    </thead>
                    <tbody>
                      {detailModal.recent_jobs.map((j, idx) => (
                        <tr key={idx} className="border-b border-gray-800/40">
                          <td className="px-3 py-1.5 text-gray-400 whitespace-nowrap">{new Date(j.printed_at).toLocaleString('pt-BR')}</td>
                          <td className="px-3 py-1.5 text-white font-medium">{j.user_name}</td>
                          <td className="px-3 py-1.5 text-gray-300 font-mono">{j.source_machine}</td>
                          <td className="px-3 py-1.5 text-gray-400 truncate max-w-[200px]">{j.document_name || '—'}</td>
                          <td className="px-3 py-1.5 text-right font-mono font-bold text-emerald-300">{j.pages}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
