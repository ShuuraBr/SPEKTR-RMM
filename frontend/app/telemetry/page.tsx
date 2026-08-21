'use client';
import { useEffect, useState } from 'react';
import { Activity, Cpu, HardDrive, Wifi, RefreshCw, ArrowUp, ArrowDown } from 'lucide-react';
import Link from 'next/link';
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid,
  Tooltip, ResponsiveContainer, AreaChart, Area
} from 'recharts';

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://192.168.2.16:3001';

// ── Auth helper (injetado automaticamente) ──────────────────
function authFetch(url: string, opts: RequestInit = {}) {
  const token = typeof window !== 'undefined' ? localStorage.getItem('spektr_token') : null;
  return fetch(url, {
    ...opts,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(opts.headers ?? {}),
    },
  });
}
// ────────────────────────────────────────────────────────────

const CHART_COLORS = {
  cpu:       '#f59e0b',
  ram:       '#3b82f6',
  netSent:   '#10b981',
  netRecv:   '#8b5cf6',
  diskRead:  '#f43f5e',
  diskWrite: '#fb923c',
};

export default function TelemetryPage() {
  const [machines, setMachines]   = useState<any[]>([]);
  const [selected, setSelected]   = useState<string>('');
  const [telemetry, setTelemetry] = useState<any[]>([]);
  const [loading, setLoading]     = useState(false);

  useEffect(() => {
    authFetch(`${API}/api/machines`)
      .then(r => r.json())
      .then(d => {
        const list = Array.isArray(d) ? d : [];
        setMachines(list);
        if (list.length > 0) setSelected(list[0].id);
      });
  }, []);

  const loadTelemetry = (id: string) => {
    if (!id) return;
    setLoading(true);
    authFetch(`${API}/api/machines/${id}/telemetry`)
      .then(r => r.json())
      .then(d => {
        const rows = Array.isArray(d) ? [...d].reverse() : [];
        setTelemetry(rows.map((r: any) => ({
          time:       new Date(r.recorded_at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
          cpu:        Number(Number(r.cpu_usage_pct ?? 0).toFixed(1)),
          ram:        Number(Number(r.ram_usage_pct ?? 0).toFixed(1)),
          ram_used:   Number((Number(r.ram_used_mb  ?? 0) / 1024).toFixed(1)),
          ram_total:  Number((Number(r.ram_total_mb ?? 0) / 1024).toFixed(0)),
          net_sent:   Number(Number(r.net_sent_kbps ?? 0).toFixed(1)),
          net_recv:   Number(Number(r.net_recv_kbps ?? 0).toFixed(1)),
          disk_read:  Number(Number(r.disk_read_mbps  ?? 0).toFixed(2)),
          disk_write: Number(Number(r.disk_write_mbps ?? 0).toFixed(2)),
        })));
        setLoading(false);
      })
      .catch(() => setLoading(false));
  };

  useEffect(() => { loadTelemetry(selected); }, [selected]);

  const latest   = telemetry[telemetry.length - 1];
  const machine  = machines.find(m => m.id === selected);

  const chartProps = {
    margin: { top: 5, right: 10, bottom: 5, left: 0 },
  };
  const gridStyle  = { stroke: '#1f2937' };
  const axisStyle  = { fill: '#6b7280', fontSize: 11 };
  const tooltipStyle = {
    contentStyle: { backgroundColor: '#111827', border: '1px solid #374151', borderRadius: '8px', fontSize: '12px' },
    labelStyle: { color: '#9ca3af' },
  };

  return (
    <div className="w-full space-y-5">

      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white">Telemetria</h1>
          <p className="text-gray-400 text-sm mt-1">Performance em tempo real</p>
        </div>
        <div className="flex items-center gap-3">
          <select value={selected} onChange={e => setSelected(e.target.value)}
            className="bg-gray-800 border border-gray-700 text-gray-200 text-sm rounded-lg px-3 py-2 focus:outline-none focus:border-amber-500">
            {machines.map(m => <option key={m.id} value={m.id}>{m.hostname}</option>)}
          </select>
          <button onClick={() => loadTelemetry(selected)}
            className="flex items-center gap-2 px-3 py-2 bg-gray-800 hover:bg-gray-700 rounded-lg text-sm text-gray-300 transition-colors">
            <RefreshCw size={13}/> Atualizar
          </button>
        </div>
      </div>

      {/* Quick stats */}
      {latest && (
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
          <StatCard label="CPU"       value={`${latest.cpu}%`}       color="text-amber-400"  icon={<Cpu size={14}/>}
            sub={latest.cpu > 80 ? 'Alta' : latest.cpu > 50 ? 'Moderada' : 'Normal'}/>
          <StatCard label="RAM"       value={`${latest.ram}%`}       color="text-blue-400"   icon={<HardDrive size={14}/>}
            sub={`${latest.ram_used}/${latest.ram_total} GB`}/>
          <StatCard label="Env. Rede" value={`${latest.net_sent >= 1024 ? (latest.net_sent/1024).toFixed(1)+' MB/s' : latest.net_sent.toFixed(0)+' KB/s'}`}
            color="text-emerald-400" icon={<ArrowUp size={14}/>} sub="Upload"/>
          <StatCard label="Rec. Rede" value={`${latest.net_recv >= 1024 ? (latest.net_recv/1024).toFixed(1)+' MB/s' : latest.net_recv.toFixed(0)+' KB/s'}`}
            color="text-violet-400" icon={<ArrowDown size={14}/>} sub="Download"/>
          <StatCard label="Disco Leit." value={`${latest.disk_read} MB/s`}  color="text-rose-400"   icon={<Activity size={14}/>} sub="Read"/>
          <StatCard label="Disco Escr." value={`${latest.disk_write} MB/s`} color="text-orange-400" icon={<Activity size={14}/>} sub="Write"/>
        </div>
      )}

      {loading && (
        <div className="flex items-center justify-center h-48 text-gray-500 text-sm">
          <div className="text-center space-y-2">
            <div className="w-6 h-6 border-2 border-amber-400 border-t-transparent rounded-full animate-spin mx-auto"/>
            <p>Carregando...</p>
          </div>
        </div>
      )}

      {!loading && telemetry.length === 0 && (
        <div className="flex flex-col items-center justify-center h-48 text-gray-500 space-y-2">
          <Activity size={32} className="text-gray-700"/>
          <p className="text-sm">Nenhum dado ainda. O agente envia a cada 60 segundos.</p>
          {machine && <Link href={`/inventory/${machine.id}`} className="text-xs text-amber-400 hover:underline">Ver inventário de {machine.hostname}</Link>}
        </div>
      )}

      {!loading && telemetry.length > 0 && (
        <div className="space-y-4">

          {/* CPU + RAM lado a lado */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <ChartCard title="CPU %" color={CHART_COLORS.cpu} icon={<Cpu size={13}/>}>
              <ResponsiveContainer width="100%" height={180}>
                <AreaChart data={telemetry} {...chartProps}>
                  <defs><linearGradient id="gcpu" x1="0" y1="0" x2="0" y2="1"><stop offset="5%" stopColor={CHART_COLORS.cpu} stopOpacity={0.3}/><stop offset="95%" stopColor={CHART_COLORS.cpu} stopOpacity={0}/></linearGradient></defs>
                  <CartesianGrid strokeDasharray="3 3" {...gridStyle}/>
                  <XAxis dataKey="time" tick={axisStyle} tickLine={false}/>
                  <YAxis domain={[0,100]} tick={axisStyle} tickLine={false} axisLine={false}/>
                  <Tooltip {...tooltipStyle}/>
                  <Area type="monotone" dataKey="cpu" stroke={CHART_COLORS.cpu} fill="url(#gcpu)" strokeWidth={2} dot={false} name="CPU %"/>
                </AreaChart>
              </ResponsiveContainer>
            </ChartCard>

            <ChartCard title="RAM %" color={CHART_COLORS.ram} icon={<HardDrive size={13}/>}>
              <ResponsiveContainer width="100%" height={180}>
                <AreaChart data={telemetry} {...chartProps}>
                  <defs><linearGradient id="gram" x1="0" y1="0" x2="0" y2="1"><stop offset="5%" stopColor={CHART_COLORS.ram} stopOpacity={0.3}/><stop offset="95%" stopColor={CHART_COLORS.ram} stopOpacity={0}/></linearGradient></defs>
                  <CartesianGrid strokeDasharray="3 3" {...gridStyle}/>
                  <XAxis dataKey="time" tick={axisStyle} tickLine={false}/>
                  <YAxis domain={[0,100]} tick={axisStyle} tickLine={false} axisLine={false}/>
                  <Tooltip {...tooltipStyle}/>
                  <Area type="monotone" dataKey="ram" stroke={CHART_COLORS.ram} fill="url(#gram)" strokeWidth={2} dot={false} name="RAM %"/>
                </AreaChart>
              </ResponsiveContainer>
            </ChartCard>
          </div>

          {/* Rede + Disco I/O lado a lado */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <ChartCard title="Rede KB/s" color={CHART_COLORS.netSent} icon={<Wifi size={13}/>}>
              <ResponsiveContainer width="100%" height={180}>
                <LineChart data={telemetry} {...chartProps}>
                  <CartesianGrid strokeDasharray="3 3" {...gridStyle}/>
                  <XAxis dataKey="time" tick={axisStyle} tickLine={false}/>
                  <YAxis tick={axisStyle} tickLine={false} axisLine={false}/>
                  <Tooltip {...tooltipStyle}/>
                  <Line type="monotone" dataKey="net_sent" stroke={CHART_COLORS.netSent}  strokeWidth={2} dot={false} name="Envio KB/s"/>
                  <Line type="monotone" dataKey="net_recv" stroke={CHART_COLORS.netRecv}  strokeWidth={2} dot={false} name="Recebido KB/s"/>
                </LineChart>
              </ResponsiveContainer>
              <div className="flex gap-4 px-2 pb-1 text-xs">
                <span className="flex items-center gap-1"><span className="w-3 h-0.5 bg-emerald-400 inline-block"/>Envio</span>
                <span className="flex items-center gap-1"><span className="w-3 h-0.5 bg-violet-400 inline-block"/>Recebido</span>
              </div>
            </ChartCard>

            <ChartCard title="Disco I/O MB/s" color={CHART_COLORS.diskRead} icon={<HardDrive size={13}/>}>
              <ResponsiveContainer width="100%" height={180}>
                <LineChart data={telemetry} {...chartProps}>
                  <CartesianGrid strokeDasharray="3 3" {...gridStyle}/>
                  <XAxis dataKey="time" tick={axisStyle} tickLine={false}/>
                  <YAxis tick={axisStyle} tickLine={false} axisLine={false}/>
                  <Tooltip {...tooltipStyle}/>
                  <Line type="monotone" dataKey="disk_read"  stroke={CHART_COLORS.diskRead}  strokeWidth={2} dot={false} name="Leitura MB/s"/>
                  <Line type="monotone" dataKey="disk_write" stroke={CHART_COLORS.diskWrite} strokeWidth={2} dot={false} name="Escrita MB/s"/>
                </LineChart>
              </ResponsiveContainer>
              <div className="flex gap-4 px-2 pb-1 text-xs">
                <span className="flex items-center gap-1"><span className="w-3 h-0.5 bg-rose-400 inline-block"/>Leitura</span>
                <span className="flex items-center gap-1"><span className="w-3 h-0.5 bg-orange-400 inline-block"/>Escrita</span>
              </div>
            </ChartCard>
          </div>

          {/* Tabela */}
          <div className="bg-gray-900 border border-gray-800 rounded-xl p-4">
            <p className="text-sm font-medium text-gray-300 mb-3">Histórico — últimas {telemetry.length} leituras</p>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-gray-500 border-b border-gray-800">
                    <th className="text-left py-2 pr-3">Hora</th>
                    <th className="text-right py-2 pr-3">CPU</th>
                    <th className="text-right py-2 pr-3">RAM</th>
                    <th className="text-right py-2 pr-3">RAM usada</th>
                    <th className="text-right py-2 pr-3">↑ Rede</th>
                    <th className="text-right py-2 pr-3">↓ Rede</th>
                    <th className="text-right py-2 pr-3">Disco R</th>
                    <th className="text-right py-2">Disco W</th>
                  </tr>
                </thead>
                <tbody>
                  {[...telemetry].reverse().map((r, i) => (
                    <tr key={i} className="border-b border-gray-800/30 hover:bg-white/5">
                      <td className="py-1.5 pr-3 text-gray-400">{r.time}</td>
                      <td className={`py-1.5 pr-3 text-right font-mono ${r.cpu>80?'text-red-400':r.cpu>60?'text-amber-400':'text-gray-300'}`}>{r.cpu}%</td>
                      <td className={`py-1.5 pr-3 text-right font-mono ${r.ram>85?'text-red-400':r.ram>70?'text-amber-400':'text-blue-400'}`}>{r.ram}%</td>
                      <td className="py-1.5 pr-3 text-right font-mono text-gray-400">{r.ram_used} GB</td>
                      <td className="py-1.5 pr-3 text-right font-mono text-emerald-400">{r.net_sent>=1024?(r.net_sent/1024).toFixed(1)+'M':r.net_sent+'K'}</td>
                      <td className="py-1.5 pr-3 text-right font-mono text-violet-400">{r.net_recv>=1024?(r.net_recv/1024).toFixed(1)+'M':r.net_recv+'K'}</td>
                      <td className="py-1.5 pr-3 text-right font-mono text-rose-400">{r.disk_read}</td>
                      <td className="py-1.5 text-right font-mono text-orange-400">{r.disk_write}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

        </div>
      )}
    </div>
  );
}

function StatCard({ label, value, color, icon, sub }: any) {
  return (
    <div className="bg-gray-900 border border-gray-800 rounded-xl p-3">
      <div className={`flex items-center gap-1.5 text-xs mb-1.5 ${color}`}>{icon}{label}</div>
      <p className={`text-xl font-bold ${color}`}>{value}</p>
      {sub && <p className="text-gray-600 text-xs mt-0.5">{sub}</p>}
    </div>
  );
}

function ChartCard({ title, color, icon, children }: any) {
  return (
    <div className="bg-gray-900 border border-gray-800 rounded-xl p-4">
      <div className="flex items-center gap-2 mb-3">
        <span style={{ color }}>{icon}</span>
        <span className="text-sm font-medium text-gray-300">{title}</span>
      </div>
      {children}
    </div>
  );
}


