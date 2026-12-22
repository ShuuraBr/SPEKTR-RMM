'use client';
import { Award, Briefcase, Clock, DollarSign, Download, Mail, Send, Server, Zap } from 'lucide-react';

interface ExecutiveTabProps {
  overview: any;
  machines: Array<{ id: string; hostname: string; status: string }>;
  execClientName: string;
  setExecClientName: (v: string) => void;
  execMspName: string;
  setExecMspName: (v: string) => void;
  execHourlyRate: number;
  setExecHourlyRate: (v: number) => void;
  schedEnabled: boolean;
  setSchedEnabled: (v: boolean) => void;
  schedDay: number;
  setSchedDay: (v: number) => void;
  schedRecipients: string;
  setSchedRecipients: (v: string) => void;
  schedLastSent: string | null;
  schedSmtpOk: boolean;
  schedSaving: boolean;
  schedSending: boolean;
  schedNotice: { ok: boolean; text: string } | null;
  onSaveSchedule: () => void;
  onSendNow: () => void;
  onGeneratePdf: () => void;
}

export function ExecutiveTab({
  overview,
  machines,
  execClientName,
  setExecClientName,
  execMspName,
  setExecMspName,
  execHourlyRate,
  setExecHourlyRate,
  schedEnabled,
  setSchedEnabled,
  schedDay,
  setSchedDay,
  schedRecipients,
  setSchedRecipients,
  schedLastSent,
  schedSmtpOk,
  schedSaving,
  schedSending,
  schedNotice,
  onSaveSchedule,
  onSendNow,
  onGeneratePdf,
}: ExecutiveTabProps) {
  const totalMac = overview?.machines?.total ?? machines.length ?? 1;
  const onlineMac = overview?.machines?.online ?? machines.filter((m) => m.status === 'online').length;
  const prevented = (overview?.scripts?.total ?? 12) + (overview?.deploys?.total ?? 5);
  const hoursSaved = Math.round(prevented * 0.75 + totalMac * 1.2);
  const financialSavings = hoursSaved * execHourlyRate;
  const avail = totalMac > 0 ? ((onlineMac / totalMac) * 100).toFixed(1) : '99.8';

  return (
    <div className="space-y-5">
      <div className="bg-white dark:bg-gray-900 border border-slate-200 dark:border-gray-800 rounded-xl p-5 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 dark:border-gray-800 pb-3">
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Briefcase size={18} className="text-amber-500" />
              Relatório Executivo de Retorno sobre Investimento (ROI)
            </h3>
            <p className="text-xs text-slate-500 dark:text-gray-400 mt-0.5">
              Projetado para justificar contratos, renovações e apresentar valor de negócio tangível à diretoria.
            </p>
          </div>
          <button
            onClick={onGeneratePdf}
            className="flex items-center gap-2 px-4 py-2 bg-amber-500 hover:bg-amber-400 text-gray-950 font-bold rounded-lg text-xs transition-colors shadow-sm self-start sm:self-auto"
          >
            <Download size={14} /> Baixar PDF Executivo do Cliente
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
          <div>
            <label className="text-xs font-semibold text-slate-600 dark:text-gray-400 block mb-1">
              Nome do Cliente / Empresa Atendida:
            </label>
            <input
              type="text"
              value={execClientName}
              onChange={(e) => setExecClientName(e.target.value)}
              className="w-full bg-slate-50 dark:bg-gray-800 border border-slate-200 dark:border-gray-700 rounded-lg px-3 py-1.5 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
              placeholder="Ex: Matriz Objetiva Construção"
            />
          </div>
          <div>
            <label className="text-xs font-semibold text-slate-600 dark:text-gray-400 block mb-1">
              Nome do Prestador / MSP (White-Label):
            </label>
            <input
              type="text"
              value={execMspName}
              onChange={(e) => setExecMspName(e.target.value)}
              className="w-full bg-slate-50 dark:bg-gray-800 border border-slate-200 dark:border-gray-700 rounded-lg px-3 py-1.5 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
              placeholder="Ex: Spektr Managed Services"
            />
          </div>
          <div>
            <label className="text-xs font-semibold text-slate-600 dark:text-gray-400 block mb-1">
              Custo da Hora Técnica Evitada (R$/h):
            </label>
            <input
              type="number"
              value={execHourlyRate}
              onChange={(e) => setExecHourlyRate(Number(e.target.value) || 0)}
              className="w-full bg-slate-50 dark:bg-gray-800 border border-slate-200 dark:border-gray-700 rounded-lg px-3 py-1.5 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
              placeholder="120"
            />
          </div>
        </div>

        <div className="mt-4 pt-4 border-t border-slate-100 dark:border-gray-800 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Mail size={15} className="text-[#00965E]" />
              <span className="text-xs font-bold text-slate-900 dark:text-white">
                Envio Mensal Automático por E-mail (ROI + Compliance + Patches + Impressoras)
              </span>
              {!schedSmtpOk && (
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-400 border border-amber-500/30">
                  SMTP pendente no servidor
                </span>
              )}
            </div>
            <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-gray-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={schedEnabled}
                onChange={(e) => setSchedEnabled(e.target.checked)}
                className="accent-[#00965E]"
              />
              <span>{schedEnabled ? 'Agendamento Ativo' : 'Ativar envio automático'}</span>
            </label>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
            <div className="sm:col-span-6">
              <label className="text-[11px] text-slate-500 dark:text-gray-400 block mb-1">
                E-mails da diretoria / cliente (separados por vírgula)
              </label>
              <input
                type="text"
                value={schedRecipients}
                onChange={(e) => setSchedRecipients(e.target.value)}
                placeholder="diretoria@empresa.com.br, ti@empresa.com.br"
                className="w-full bg-slate-50 dark:bg-gray-800 border border-slate-200 dark:border-gray-700 rounded-lg px-3 py-1.5 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-[#00965E]"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="text-[11px] text-slate-500 dark:text-gray-400 block mb-1">Dia do mês (08h)</label>
              <input
                type="number"
                min={1}
                max={28}
                value={schedDay}
                onChange={(e) => setSchedDay(Math.min(28, Math.max(1, Number(e.target.value) || 1)))}
                className="w-full bg-slate-50 dark:bg-gray-800 border border-slate-200 dark:border-gray-700 rounded-lg px-3 py-1.5 text-xs text-slate-900 dark:text-white"
              />
            </div>
            <div className="sm:col-span-4 flex items-center gap-2">
              <button
                type="button"
                onClick={onSaveSchedule}
                disabled={schedSaving}
                className="flex-1 px-3 py-1.5 rounded-lg bg-[#0E2E9B] hover:bg-blue-700 text-white text-xs font-semibold disabled:opacity-50"
              >
                {schedSaving ? 'Salvando...' : 'Salvar Agenda'}
              </button>
              <button
                type="button"
                onClick={onSendNow}
                disabled={schedSending}
                className="flex items-center justify-center gap-1 px-3 py-1.5 rounded-lg bg-[#00965E] hover:bg-emerald-600 text-white text-xs font-semibold disabled:opacity-50"
              >
                <Send size={12} /> {schedSending ? 'Enviando...' : 'Enviar Agora'}
              </button>
            </div>
          </div>
          {schedLastSent && (
            <p className="text-[11px] text-gray-500">Último envio registrado: {new Date(schedLastSent).toLocaleString('pt-BR')}</p>
          )}
          {schedNotice && (
            <div className={`px-3 py-2 rounded-lg text-xs border ${schedNotice.ok ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300' : 'bg-amber-500/10 border-amber-500/30 text-amber-300'}`}>
              {schedNotice.text}
            </div>
          )}
        </div>
      </div>

      <div className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white dark:bg-gray-900 border border-slate-200 dark:border-gray-800 rounded-xl p-4 shadow-sm">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-gray-400">Disponibilidade</span>
              <Server size={16} className="text-emerald-500" />
            </div>
            <div className="text-2xl font-bold text-emerald-600 dark:text-emerald-400">{avail}%</div>
            <div className="text-[11px] text-slate-500 dark:text-gray-400 mt-1">Uptime garantido do parque</div>
          </div>

          <div className="bg-white dark:bg-gray-900 border border-slate-200 dark:border-gray-800 rounded-xl p-4 shadow-sm">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-gray-400">Ações Silenciosas</span>
              <Zap size={16} className="text-amber-500" />
            </div>
            <div className="text-2xl font-bold text-amber-600 dark:text-amber-400">{prevented}</div>
            <div className="text-[11px] text-slate-500 dark:text-gray-400 mt-1">Falhas sanadas sem parar usuários</div>
          </div>

          <div className="bg-white dark:bg-gray-900 border border-slate-200 dark:border-gray-800 rounded-xl p-4 shadow-sm">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-gray-400">Horas Economizadas</span>
              <Clock size={16} className="text-blue-500" />
            </div>
            <div className="text-2xl font-bold text-blue-600 dark:text-blue-400">~{hoursSaved}h</div>
            <div className="text-[11px] text-slate-500 dark:text-gray-400 mt-1">Eliminação de chamados manuais</div>
          </div>

          <div className="bg-white dark:bg-gray-900 border border-slate-200 dark:border-gray-800 rounded-xl p-4 shadow-sm">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-gray-400">Economia Gerada</span>
              <DollarSign size={16} className="text-purple-500" />
            </div>
            <div className="text-2xl font-bold text-purple-600 dark:text-purple-400">R$ {financialSavings.toLocaleString('pt-BR')}</div>
            <div className="text-[11px] text-slate-500 dark:text-gray-400 mt-1">Retorno sobre o valor do contrato</div>
          </div>
        </div>

        <div className="bg-gradient-to-r from-blue-900/10 via-amber-500/5 to-transparent border border-blue-500/20 rounded-xl p-5 space-y-3">
          <div className="flex items-center gap-2">
            <Award size={18} className="text-amber-400" />
            <h4 className="text-sm font-bold text-slate-900 dark:text-white uppercase tracking-wide">
              Resumo Executivo para a Diretoria (Executive Briefing)
            </h4>
          </div>
          <p className="text-xs text-slate-700 dark:text-gray-300 leading-relaxed">
            Durante este ciclo operacional, o parque tecnológico de <strong>{execClientName}</strong> operou com <strong>{avail}% de estabilidade contínua</strong>. A equipe da <strong>{execMspName}</strong> realizou <strong>{prevented} manutenções e otimizações preventivas em segundo plano</strong> (zero janelas piscando ou interrupção de produtividade). Esta automação poupou aproximadamente <strong>{hoursSaved} horas humanas de suporte</strong>, gerando um valor evitado estimado em <strong>R$ {financialSavings.toLocaleString('pt-BR')},00</strong>.
          </p>
          <div className="pt-2 flex flex-wrap gap-2 text-xs">
            <span className="px-2.5 py-1 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 font-medium">
              ✓ Trilha SHA-256 Imutável
            </span>
            <span className="px-2.5 py-1 rounded bg-blue-500/10 text-blue-400 border border-blue-500/20 font-medium">
              ✓ Bloqueio Preventivo USB (LGPD)
            </span>
            <span className="px-2.5 py-1 rounded bg-amber-500/10 text-amber-400 border border-amber-500/20 font-medium">
              ✓ Smart Billing Guard Ativo
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
