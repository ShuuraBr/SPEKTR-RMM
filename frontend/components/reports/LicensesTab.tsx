'use client';
import { Key, Monitor, Search, Shield } from 'lucide-react';
import { fmtReportDate } from '@/lib/report-exports';

interface LicensesTabProps {
  licensesData: { osLicenses: any[]; software: any[] };
  softwareSearch: string;
  setSoftwareSearch: (v: string) => void;
  t: (key: string, fallback?: string) => string;
}

export function LicensesTab({ licensesData, softwareSearch, setSoftwareSearch, t }: LicensesTabProps) {
  const filteredSoftware = (licensesData.software || []).filter((s: any) => {
    if (!softwareSearch.trim()) return true;
    const q = softwareSearch.toLowerCase();
    return (
      (s.name || '').toLowerCase().includes(q) ||
      (s.hostname || '').toLowerCase().includes(q) ||
      (s.vendor || '').toLowerCase().includes(q) ||
      (s.version || '').toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6">
      <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden p-4">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-semibold text-white flex items-center gap-2">
            <Key size={15} className="text-amber-400" /> {t('reports.os_licenses', 'Licenças de Sistema Operacional (Windows)')}
          </h3>
          <span className="text-xs text-gray-400">
            {t('reports.total_machines', `Total: ${licensesData.osLicenses?.length ?? 0} máquinas`).replace('{count}', String(licensesData.osLicenses?.length ?? 0))}
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-gray-800 text-gray-400 uppercase">
                <th className="text-left px-3 py-2.5">{t('col.machine', 'Máquina')}</th>
                <th className="text-left px-3 py-2.5">{t('col.os_edition', 'Edição do Windows')}</th>
                <th className="text-left px-3 py-2.5">{t('col.license_status', 'Status de Licença')}</th>
                <th className="text-left px-3 py-2.5">{t('col.partial_key', 'Chave Parcial')}</th>
                <th className="text-right px-3 py-2.5">{t('col.last_seen', 'Último Acesso')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-800/40">
              {(licensesData.osLicenses || []).map((m: any, i: number) => {
                let licInfo: any = {};
                try {
                  licInfo = typeof m.license === 'string' ? JSON.parse(m.license) : (m.license || {});
                } catch {}
                const isLicensed = licInfo.status === 'Licensed' || licInfo.status === 'Ativo' || licInfo.status === 'Licenciado';

                return (
                  <tr key={i} className="hover:bg-white/5">
                    <td className="px-3 py-2.5 text-white font-medium flex items-center gap-1.5">
                      <Monitor size={12} className="text-gray-500" />
                      {m.hostname}
                    </td>
                    <td className="px-3 py-2.5 text-gray-300 font-mono text-[11px]">{m.os_name || 'Windows'}</td>
                    <td className="px-3 py-2.5">
                      <span className={`px-2 py-0.5 rounded text-[11px] font-medium ${
                        isLicensed ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30' : 'bg-amber-500/20 text-amber-400 border border-amber-500/30'
                      }`}>
                        {licInfo.status || t('license.digital_active', 'Ativo (Digital)')}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-gray-400 font-mono text-[11px]">
                      {licInfo.partial_key ? `*****-${licInfo.partial_key}` : t('license.digital_oem', 'Licença Digital OEM')}
                    </td>
                    <td className="px-3 py-2.5 text-right text-gray-500 text-[11px]">{fmtReportDate(m.last_seen)}</td>
                  </tr>
                );
              })}
              {(!licensesData.osLicenses || licensesData.osLicenses.length === 0) && (
                <tr><td colSpan={5} className="py-6 text-center text-gray-500">{t('reports.no_licenses', 'Nenhum dado de licença no escopo selecionado.')}</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden p-4">
        <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
          <h3 className="text-sm font-semibold text-white flex items-center gap-2">
            <Shield size={15} className="text-blue-400" /> {t('reports.software_installed_title', 'Softwares Instalados, Office, Antivírus & Comerciais')}
          </h3>
          <div className="flex items-center gap-3">
            <div className="relative">
              <Search size={13} className="absolute left-2.5 top-2 text-gray-500" />
              <input
                type="text"
                placeholder={t('reports.software_search_ph', 'Filtrar por nome, máquina, fabricante...')}
                value={softwareSearch}
                onChange={(e) => setSoftwareSearch(e.target.value)}
                className="pl-8 pr-3 py-1 bg-gray-950 border border-gray-800 rounded-lg text-xs text-gray-200 placeholder-gray-500 focus:outline-none focus:border-amber-500 w-60"
              />
            </div>
            <span className="text-xs text-gray-400">
              {t('reports.software_count', '{filtered} de {total} softwares')
                .replace('{filtered}', String(filteredSoftware.length))
                .replace('{total}', String(licensesData.software?.length ?? 0))}
            </span>
          </div>
        </div>
        <div className="overflow-x-auto max-h-96">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-gray-800 text-gray-400 uppercase sticky top-0 bg-gray-900 z-10">
                <th className="text-left px-3 py-2.5">{t('col.machine', 'Máquina')}</th>
                <th className="text-left px-3 py-2.5">{t('col.software', 'Software')}</th>
                <th className="text-left px-3 py-2.5">{t('col.version', 'Versão')}</th>
                <th className="text-left px-3 py-2.5">{t('col.publisher', 'Fabricante')}</th>
                <th className="text-left px-3 py-2.5">{t('col.category', 'Categoria')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-800/40">
              {filteredSoftware.map((s: any, i: number) => {
                const isOffice = /office|word|excel|powerpoint|microsoft 365|visio|project/i.test(s.name || '');
                const isAV = /antivirus|defender|kaspersky|eset|avast|avg|bitdefender|symantec|mcafee|sophos|crowdstrike|sentinel|malwarebytes|security|proteção/i.test(s.name || '');
                const isCommercial = /autodesk|autocad|revit|adobe|photoshop|illustrator|acrobat|coreldraw|winrar|sql server|anydesk|teamviewer|solidworks|jetbrains|matlab/i.test(s.name || '');

                const categoryBadge = isOffice
                  ? 'bg-amber-500/20 text-amber-400 border border-amber-500/30'
                  : isAV
                  ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
                  : isCommercial
                  ? 'bg-purple-500/20 text-purple-400 border border-purple-500/30'
                  : 'bg-gray-800 text-gray-400';

                const categoryName = isOffice
                  ? t('software.cat_office', 'Microsoft Office')
                  : isAV
                  ? t('software.cat_av', 'Segurança / AV')
                  : isCommercial
                  ? t('software.cat_comm', 'Comercial / Produtividade')
                  : t('software.cat_general', 'Geral');

                return (
                  <tr key={i} className="hover:bg-white/5">
                    <td className="px-3 py-2 text-white font-medium">{s.hostname}</td>
                    <td className="px-3 py-2 text-gray-200 font-medium max-w-[200px] truncate">{s.name}</td>
                    <td className="px-3 py-2 text-amber-400 font-mono text-[11px]">{s.version || '—'}</td>
                    <td className="px-3 py-2 text-gray-400 max-w-[150px] truncate">{s.vendor || '—'}</td>
                    <td className="px-3 py-2">
                      <span className={`px-2 py-0.5 rounded text-[10px] font-medium ${categoryBadge}`}>
                        {categoryName}
                      </span>
                    </td>
                  </tr>
                );
              })}
              {(!licensesData.software || licensesData.software.length === 0) && (
                <tr><td colSpan={5} className="py-6 text-center text-gray-500">{t('reports.no_software', 'Nenhum software catalogado para o escopo.')}</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
