'use client';
import { useMemo } from 'react';
import {
  FileBarChart2, Download, TrendingUp, Building2, Monitor, DollarSign, ShieldCheck,
} from 'lucide-react';
import { Badge, fmt, KpiCard } from './admin-shared';
import { formatIntBR, formatPercentBR } from '@/lib/utils';

interface AdminReportsTabProps {
  dash: any;
  clients: any[];
  onSelectClient: (clientId: string) => void;
}

export function AdminReportsTab({ dash, clients, onSelectClient }: AdminReportsTabProps) {
  const activeClients = useMemo(() => clients.filter((c) => c.is_active), [clients]);
  const mrr = Number(dash?.revenue?.mrr ?? activeClients.reduce((s, c) => s + Number(c.monthly_value ?? 0), 0));
  const arr = mrr * 12;
  const totalMachines = Number(dash?.machines?.total ?? clients.reduce((s, c) => s + Number(c.machines_count ?? 0), 0));
  const onlineMachines = Number(dash?.machines?.online ?? clients.reduce((s, c) => s + Number(c.machines_online ?? 0), 0));
  const arpu = activeClients.length > 0 ? mrr / activeClients.length : 0;
  const revPerDevice = totalMachines > 0 ? mrr / totalMachines : 0;

  const byPlan = useMemo(() => {
    const map = new Map<string, { plan: string; clients: number; machines: number; mrr: number }>();
    for (const c of activeClients) {
      const p = c.plan || 'basico';
      const cur = map.get(p) ?? { plan: p, clients: 0, machines: 0, mrr: 0 };
      cur.clients += 1;
      cur.machines += Number(c.machines_count ?? 0);
      cur.mrr += Number(c.monthly_value ?? 0);
      map.set(p, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.mrr - a.mrr);
  }, [activeClients]);

  const exportCsv = () => {
    const header = ['Cliente', 'CNPJ', 'Email', 'Plano', 'Status', 'MRR_BRL', 'Maquinas_Total', 'Maquinas_Online'];
    const rows = clients.map((c) => [
      `"${String(c.name ?? '').replace(/"/g, '""')}"`,
      `"${String(c.cnpj ?? '')}"`,
      `"${String(c.contact_email ?? '')}"`,
      `"${String(c.plan ?? '')}"`,
      c.is_active ? 'Ativo' : 'Inativo',
      Number(c.monthly_value ?? 0).toFixed(2),
      Number(c.machines_count ?? 0),
      Number(c.machines_online ?? 0),
    ].join(';'));
    const csv = '\uFEFF' + [header.join(';'), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `spektr-roi-executivo-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="p-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-white flex items-center gap-2">
            <FileBarChart2 size={20} className="text-amber-400" />
            Relatórios &amp; ROI Executivo (Global)
          </h1>
          <p className="text-xs text-gray-500 mt-0.5">
            Consolidado multi-tenant de receita, ticket médio, eficiência por endpoint e distribuição por plano.
          </p>
        </div>
        <button
          onClick={exportCsv}
          className="px-3.5 py-2 rounded-lg bg-[#0E2E9B] hover:bg-blue-700 text-white text-xs font-semibold flex items-center gap-1.5"
        >
          <Download size={13} /> Exportar CSV Executivo
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard icon={DollarSign} label="MRR / ARR" value={`R$ ${fmt(mrr)}`} sub={`ARR R$ ${fmt(arr)}`} color="emerald" />
        <KpiCard icon={TrendingUp} label="ARPU (Ticket Médio)" value={`R$ ${fmt(arpu)}`} sub={`${formatIntBR(activeClients.length)} clientes ativos`} color="amber" />
        <KpiCard icon={Monitor} label="Receita / Endpoint" value={`R$ ${fmt(revPerDevice)}`} sub={`${formatIntBR(onlineMachines)}/${formatIntBR(totalMachines)} online`} color="sky" />
        <KpiCard icon={ShieldCheck} label="Taxa de Disponibilidade" value={formatPercentBR(totalMachines > 0 ? (onlineMachines / totalMachines) * 100 : 100, 1)} sub="Frota ativa conectada" color="emerald" />
      </div>

      {/* Receita por plano */}
      <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-gray-800">
          <h2 className="text-sm font-semibold text-gray-200">Receita &amp; Frota por Plano</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-800 text-xs text-gray-500">
                <th className="text-left px-4 py-3">Plano</th>
                <th className="text-right px-4 py-3">Clientes Ativos</th>
                <th className="text-right px-4 py-3">Endpoints</th>
                <th className="text-right px-4 py-3">MRR</th>
                <th className="text-right px-4 py-3">% Receita</th>
              </tr>
            </thead>
            <tbody>
              {byPlan.map((row) => (
                <tr key={row.plan} className="border-b border-gray-800/50">
                  <td className="px-4 py-3"><Badge plan={row.plan} /></td>
                  <td className="px-4 py-3 text-right text-gray-200 font-mono tabular-nums">{formatIntBR(row.clients)}</td>
                  <td className="px-4 py-3 text-right text-gray-300 font-mono tabular-nums">{formatIntBR(row.machines)}</td>
                  <td className="px-4 py-3 text-right text-amber-400 font-semibold tabular-nums">R$ {fmt(row.mrr)}</td>
                  <td className="px-4 py-3 text-right text-[#5DCAA5] font-mono tabular-nums">
                    {formatPercentBR(mrr > 0 ? (row.mrr / mrr) * 100 : 0, 1)}
                  </td>
                </tr>
              ))}
              {byPlan.length === 0 && (
                <tr><td colSpan={5} className="px-4 py-6 text-center text-gray-600 text-xs">Sem dados de receita ativa.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Ranking de clientes por receita */}
      <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-gray-800 flex items-center gap-2">
          <Building2 size={14} className="text-amber-400" />
          <h2 className="text-sm font-semibold text-gray-200">Ranking de Contas por MRR</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-800 text-xs text-gray-500">
                <th className="text-left px-4 py-3">Empresa</th>
                <th className="text-left px-4 py-3">Plano</th>
                <th className="text-right px-4 py-3">Endpoints</th>
                <th className="text-right px-4 py-3">MRR</th>
                <th className="text-right px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody>
              {[...clients]
                .sort((a, b) => Number(b.monthly_value ?? 0) - Number(a.monthly_value ?? 0))
                .map((c) => (
                  <tr
                    key={c.id}
                    onClick={() => onSelectClient(c.id)}
                    className="border-b border-gray-800/50 hover:bg-gray-800/40 cursor-pointer"
                  >
                    <td className="px-4 py-3">
                      <p className="text-gray-200 font-medium">{c.name}</p>
                      <p className="text-xs text-gray-500">{c.contact_email}</p>
                    </td>
                    <td className="px-4 py-3"><Badge plan={c.plan} /></td>
                    <td className="px-4 py-3 text-right font-mono text-xs text-gray-300">
                      {c.machines_online ?? 0}/{c.machines_count ?? 0}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold text-amber-400">R$ {fmt(c.monthly_value ?? 0)}</td>
                    <td className="px-4 py-3 text-right">
                      <span className={`text-[11px] px-2 py-0.5 rounded-full ${c.is_active ? 'bg-[#00965E]/20 text-emerald-300' : 'bg-gray-800 text-gray-400'}`}>
                        {c.is_active ? 'Ativo' : 'Inativo'}
                      </span>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
