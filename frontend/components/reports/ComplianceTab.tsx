'use client';
import { AlertTriangle, CheckCircle, Download, RefreshCw, Shield } from 'lucide-react';

interface ComplianceTabProps {
  compliance: any;
  complianceMsg: string;
  scanningCompliance: boolean;
  onTriggerScan: () => void;
  onExportExecutivePdf: () => void;
}

export function ComplianceTab({
  compliance,
  complianceMsg,
  scanningCompliance,
  onTriggerScan,
  onExportExecutivePdf,
}: ComplianceTabProps) {
  return (
    <div className="space-y-5">
      <div className="bg-white dark:bg-[#000928]/90 border border-slate-200 dark:border-gray-800 rounded-xl p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Shield size={18} className="text-[#00965E]" />
            Postura de Segurança &amp; Compliance LGPD do Parque
          </h3>
          <p className="text-xs text-slate-500 dark:text-gray-400 mt-0.5">
            Auditoria nativa de BitLocker, Antivírus (SecurityCenter2), Firewall (3 perfis), UAC e portas TCP expostas.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={onTriggerScan}
            disabled={scanningCompliance}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0E2E9B] hover:bg-blue-800 text-white text-xs font-semibold disabled:opacity-50"
          >
            <RefreshCw size={13} className={scanningCompliance ? 'animate-spin' : ''} />
            {scanningCompliance ? 'Auditando...' : 'Auditar Parque Agora'}
          </button>
          <button
            onClick={onExportExecutivePdf}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#00965E] hover:bg-emerald-600 text-white text-xs font-semibold"
          >
            <Download size={13} /> PDF Executivo Completo
          </button>
        </div>
      </div>

      {complianceMsg && (
        <div className="px-4 py-2.5 rounded-xl bg-blue-500/10 border border-blue-500/30 text-xs text-blue-300">
          {complianceMsg}
        </div>
      )}

      {compliance?.summary && (
        <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
          {[
            { label: 'Score Médio', value: `${compliance.summary.avg_score}/100`, color: compliance.summary.avg_score >= 80 ? 'text-[#00965E]' : compliance.summary.avg_score >= 55 ? 'text-amber-400' : 'text-red-400' },
            { label: 'BitLocker', value: `${compliance.summary.bitlocker_pct}%`, color: compliance.summary.bitlocker_pct >= 80 ? 'text-[#00965E]' : 'text-amber-400' },
            { label: 'Antivírus OK', value: `${compliance.summary.antivirus_pct}%`, color: compliance.summary.antivirus_pct >= 90 ? 'text-[#00965E]' : 'text-red-400' },
            { label: 'Firewall 3/3', value: `${compliance.summary.firewall_pct}%`, color: compliance.summary.firewall_pct >= 90 ? 'text-[#00965E]' : 'text-amber-400' },
            { label: 'UAC Ativo', value: `${compliance.summary.uac_pct}%`, color: 'text-blue-400' },
            { label: 'Patches Pend.', value: `${compliance.summary.pending_windows_kbs + compliance.summary.pending_third_party}`, color: 'text-amber-400' },
          ].map((k, idx) => (
            <div key={idx} className="bg-white dark:bg-gray-900 border border-slate-200 dark:border-gray-800 rounded-xl p-3.5">
              <p className="text-[11px] text-gray-500 uppercase font-medium">{k.label}</p>
              <p className={`text-2xl font-bold mt-1 ${k.color}`}>{k.value}</p>
            </div>
          ))}
        </div>
      )}

      <div className="bg-white dark:bg-gray-900 border border-slate-200 dark:border-gray-800 rounded-xl overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b border-gray-800 text-gray-500 uppercase">
              <th className="text-left px-4 py-3">Máquina</th>
              <th className="text-center px-3 py-3">Score</th>
              <th className="text-left px-3 py-3">Antivírus</th>
              <th className="text-center px-3 py-3">BitLocker</th>
              <th className="text-center px-3 py-3">Firewall</th>
              <th className="text-center px-3 py-3">UAC</th>
              <th className="text-left px-3 py-3">Portas TCP</th>
              <th className="text-left px-4 py-3">Alertas de Risco</th>
            </tr>
          </thead>
          <tbody>
            {(compliance?.machines || []).map((m: any) => (
              <tr key={m.id} className="border-b border-gray-800/50 hover:bg-white/5">
                <td className="px-4 py-3 font-medium text-white">
                  <div className="flex items-center gap-2">
                    <span className={`w-2 h-2 rounded-full ${m.status === 'online' ? 'bg-[#00965E]' : 'bg-gray-600'}`} />
                    <span>{m.hostname}</span>
                  </div>
                  <span className="text-[10px] text-gray-500">{m.agent_version ? `v${m.agent_version}` : '—'}</span>
                </td>
                <td className="px-3 py-3 text-center">
                  {!m.audited ? (
                    <span className="px-2 py-0.5 rounded bg-gray-800 text-gray-400">Aguardando</span>
                  ) : (
                    <span className={`px-2 py-0.5 rounded-full font-bold ${
                      m.score >= 80 ? 'bg-[#00965E]/20 text-emerald-300' :
                      m.score >= 55 ? 'bg-amber-500/20 text-amber-300' : 'bg-red-500/20 text-red-300'
                    }`}>
                      {m.score}/100
                    </span>
                  )}
                </td>
                <td className="px-3 py-3">
                  {m.audited ? (
                    <span className={m.antivirus_enabled ? 'text-emerald-300' : 'text-red-400 font-semibold'}>
                      {m.antivirus_name} {!m.antivirus_enabled ? '(OFF)' : !m.antivirus_up_to_date ? '(Desat.)' : ''}
                    </span>
                  ) : <span className="text-gray-500">—</span>}
                </td>
                <td className="px-3 py-3 text-center">
                  {m.audited ? (
                    <span className={m.bitlocker_enabled ? 'text-emerald-400 font-semibold' : 'text-amber-400'}>
                      {m.bitlocker_enabled ? 'Protegido' : 'Desativado'}
                    </span>
                  ) : <span className="text-gray-500">—</span>}
                </td>
                <td className="px-3 py-3 text-center">
                  {m.audited ? (
                    <span className={m.firewall_ok ? 'text-emerald-400 font-semibold' : 'text-red-400'}>
                      {m.firewall_ok ? '3/3 ON' : `${[m.firewall_domain, m.firewall_private, m.firewall_public].filter(Boolean).length}/3`}
                    </span>
                  ) : <span className="text-gray-500">—</span>}
                </td>
                <td className="px-3 py-3 text-center">
                  {m.audited ? (
                    <span className={m.uac_enabled ? 'text-emerald-400' : 'text-red-400'}>
                      {m.uac_enabled ? 'ON' : 'OFF'}
                    </span>
                  ) : <span className="text-gray-500">—</span>}
                </td>
                <td className="px-3 py-3 font-mono text-[11px] text-gray-400">
                  {(m.open_ports || []).length > 0 ? (m.open_ports || []).slice(0, 6).join(', ') : '—'}
                </td>
                <td className="px-4 py-3 text-gray-300">
                  {!m.audited ? (
                    <span className="text-gray-500">Atualize agente para v2.50.58+</span>
                  ) : (m.risk_flags || []).length === 0 ? (
                    <span className="text-emerald-400 flex items-center gap-1"><CheckCircle size={12} /> 100% Conforme</span>
                  ) : (
                    <div className="space-y-0.5">
                      {(m.risk_flags || []).slice(0, 3).map((rf: string, i: number) => (
                        <div key={i} className="text-amber-300 flex items-center gap-1">
                          <AlertTriangle size={11} className="shrink-0" /> {rf}
                        </div>
                      ))}
                    </div>
                  )}
                </td>
              </tr>
            ))}
            {(!compliance?.machines || compliance.machines.length === 0) && (
              <tr><td colSpan={8} className="px-4 py-8 text-center text-gray-500">Nenhuma máquina ativa encontrada.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
