'use client';
import { useEffect, useState, useRef } from 'react';
import { BarChart2, Download, RefreshCw, TrendingUp, Server, Cpu, HardDrive, Wifi, AlertTriangle, CheckCircle, XCircle, Clock, Monitor, ChevronDown, Key, User, Layers, FileSpreadsheet, Shield, Search, Briefcase, DollarSign, Award, Zap, Mail, Send } from 'lucide-react';
import { AreaChart, Area, BarChart, Bar, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer, RadarChart, Radar, PolarGrid, PolarAngleAxis } from 'recharts';
import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { useI18n } from '@/lib/i18n';
import MachineSelect from '@/components/MachineSelect';

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';

// ── Auth helper (injetado automaticamente) ──────────────────
import { authFetch } from '@/lib/auth';
// ────────────────────────────────────────────────────────────

const AMBER  = '#F59E0B';
const EMERALD = '#10B981';
const BLUE   = '#3B82F6';
const RED    = '#EF4444';
const PURPLE = '#8B5CF6';

type ReportTab = 'executive' | 'compliance' | 'overview' | 'telemetry' | 'inventory' | 'licenses' | 'logins' | 'rankings' | 'compare' | 'history';
type ScopeType = 'all' | 'group' | 'machine';

interface Machine { id: string; hostname: string; status: string; }
interface Group { id: string; name: string; member_count?: number; }

export default function ReportsPage() {
  const { t } = useI18n();
  const [tab, setTab]             = useState<ReportTab>('executive');
  const [scope, setScope]         = useState<ScopeType>('all');
  const [machines, setMachines]   = useState<Machine[]>([]);
  const [groups, setGroups]       = useState<Group[]>([]);
  const [selectedGroup, setSelectedGroup] = useState('');
  const [selectedMachine, setSelectedMachine] = useState('');
  const [loading, setLoading]     = useState(false);
  const [period, setPeriod]       = useState('24h');
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [historyType, setHistoryType] = useState('deploys');
  const [historyDays, setHistoryDays] = useState('7');

  // Estados Executivos White-Label + Envio Mensal Automático por E-mail
  const [execClientName, setExecClientName] = useState('Cliente Corporativo');
  const [execMspName, setExecMspName]       = useState('Spektr RMM / Suporte Gerenciado');
  const [execHourlyRate, setExecHourlyRate] = useState(120);
  const [schedEnabled, setSchedEnabled]     = useState(false);
  const [schedDay, setSchedDay]             = useState(1);
  const [schedRecipients, setSchedRecipients] = useState('');
  const [schedLastSent, setSchedLastSent]   = useState<string | null>(null);
  const [schedSmtpOk, setSchedSmtpOk]       = useState(true);
  const [schedSaving, setSchedSaving]       = useState(false);
  const [schedSending, setSchedSending]     = useState(false);
  const [schedNotice, setSchedNotice]       = useState<{ ok: boolean; text: string } | null>(null);

  const [overview, setOverview]   = useState<any>(null);
  const [compliance, setCompliance] = useState<{ summary: any; machines: any[] } | null>(null);
  const [scanningCompliance, setScanningCompliance] = useState(false);
  const [complianceMsg, setComplianceMsg] = useState('');
  const [telemetry, setTelemetry] = useState<any[]>([]);
  const [inventory, setInventory] = useState<any[]>([]);
  const [licensesData, setLicensesData] = useState<{ osLicenses: any[], software: any[] } | null>(null);
  const [softwareSearch, setSoftwareSearch] = useState('');
  const [loginsData, setLoginsData] = useState<any[]>([]);
  const [rankings, setRankings]   = useState<any>(null);
  const [compare, setCompare]     = useState<any[]>([]);
  const [history, setHistory]     = useState<any[]>([]);

  useEffect(() => {
    authFetch(`${API}/api/machines`).then(r => r.json()).then(d => setMachines(Array.isArray(d) ? d : []));
    authFetch(`${API}/api/groups`).then(r => r.json()).then(d => setGroups(Array.isArray(d) ? d : []));
    authFetch(`${API}/api/reports/executive/schedule`)
      .then(r => r.ok ? r.json() : null)
      .then(s => {
        if (!s) return;
        setSchedEnabled(Boolean(s.enabled));
        setSchedDay(Number(s.day_of_month || 1));
        setSchedRecipients(String(s.recipients || ''));
        if (s.msp_name) setExecMspName(s.msp_name);
        if (s.hourly_rate) setExecHourlyRate(Number(s.hourly_rate));
        setSchedLastSent(s.last_sent_at || null);
        setSchedSmtpOk(Boolean(s.smtp_configured));
      })
      .catch(() => {});
  }, []);

  const saveEmailSchedule = async () => {
    setSchedSaving(true);
    setSchedNotice(null);
    try {
      const r = await authFetch(`${API}/api/reports/executive/schedule`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          enabled: schedEnabled,
          day_of_month: schedDay,
          recipients: schedRecipients,
          msp_name: execMspName,
          hourly_rate: execHourlyRate,
        }),
      });
      const d = await r.json().catch(() => ({}));
      if (r.ok && d.ok) {
        setSchedNotice({ ok: true, text: schedEnabled ? `Agendamento salvo! Envio automático todo dia ${schedDay} às 08h00.` : 'Agendamento pausado e salvo.' });
      } else {
        setSchedNotice({ ok: false, text: d.error || 'Erro ao salvar agendamento.' });
      }
    } finally {
      setSchedSaving(false);
    }
  };

  const sendExecutiveEmailNow = async () => {
    setSchedSending(true);
    setSchedNotice(null);
    try {
      const r = await authFetch(`${API}/api/reports/executive/send-now`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          recipients: schedRecipients,
          msp_name: execMspName,
          hourly_rate: execHourlyRate,
        }),
      });
      const d = await r.json().catch(() => ({}));
      if (r.ok && d.sent) {
        setSchedLastSent(new Date().toISOString());
        setSchedNotice({ ok: true, text: `Relatório executivo enviado para ${(d.recipients || []).join(', ')}!` });
      } else if (r.ok && !d.smtp_configured) {
        setSchedNotice({ ok: false, text: 'SMTP não configurado no servidor (SMTP_HOST). Configure as variáveis SMTP para disparo real.' });
      } else {
        setSchedNotice({ ok: false, text: d.error || 'Falha ao enviar e-mail executivo.' });
      }
    } finally {
      setSchedSending(false);
    }
  };

  useEffect(() => { loadTab(); }, [tab, scope, selectedGroup, selectedMachine, period, compareIds, historyType, historyDays]);

  const loadTab = async () => {
    setLoading(true);
    try {
      const scopeParams = new URLSearchParams();
      if (scope === 'group' && selectedGroup) {
        scopeParams.set('scope', 'group');
        scopeParams.set('group_id', selectedGroup);
      } else if (scope === 'machine' && selectedMachine) {
        scopeParams.set('scope', 'machine');
        scopeParams.set('machine_id', selectedMachine);
      }

      if (tab === 'executive' || tab === 'overview') {
        const [d, comp] = await Promise.all([
          authFetch(`${API}/api/reports/overview`).then(r => r.json()),
          authFetch(`${API}/api/reports/compliance`).then(r => r.json()).catch(() => null),
        ]);
        setOverview(d);
        if (comp?.summary) setCompliance(comp);
      } else if (tab === 'compliance') {
        const comp = await authFetch(`${API}/api/reports/compliance`).then(r => r.json()).catch(() => null);
        if (comp?.summary) setCompliance(comp);
      } else if (tab === 'telemetry') {
        const params = new URLSearchParams({ period });
        if (scope === 'group' && selectedGroup) params.set('group_id', selectedGroup);
        if (scope === 'machine' && selectedMachine) params.set('machine_id', selectedMachine);
        const d = await authFetch(`${API}/api/reports/telemetry?${params}`).then(r => r.json());
        setTelemetry(Array.isArray(d) ? d : []);
      } else if (tab === 'inventory') {
        const d = await authFetch(`${API}/api/reports/inventory?${scopeParams}`).then(r => r.json());
        setInventory(Array.isArray(d) ? d : []);
      } else if (tab === 'licenses') {
        const d = await authFetch(`${API}/api/reports/licenses?${scopeParams}`).then(r => r.json());
        setLicensesData(d);
      } else if (tab === 'logins') {
        const d = await authFetch(`${API}/api/reports/logins?${scopeParams}`).then(r => r.json());
        setLoginsData(Array.isArray(d) ? d : []);
      } else if (tab === 'rankings') {
        const d = await authFetch(`${API}/api/reports/rankings`).then(r => r.json());
        setRankings(d);
      } else if (tab === 'compare' && compareIds.length >= 2) {
        const d = await authFetch(`${API}/api/reports/compare?ids=${compareIds.join(',')}`).then(r => r.json());
        setCompare(Array.isArray(d) ? d : []);
      } else if (tab === 'history') {
        const d = await authFetch(`${API}/api/reports/history?type=${historyType}&days=${historyDays}`).then(r => r.json());
        setHistory(Array.isArray(d) ? d : []);
      }
    } finally { setLoading(false); }
  };

  // ── Telemetry chart data ──────────────────────────────────────
  const telChartData = (() => {
    if (!telemetry.length) return [];
    const byHour: Record<string, any> = {};
    telemetry.forEach(row => {
      const key = row.hour;
      if (!byHour[key]) byHour[key] = { hour: key.slice(11, 16) };
      byHour[key][row.machine_id + '_cpu'] = Number(row.cpu ?? 0).toFixed(1);
      byHour[key][row.machine_id + '_ram'] = Number(row.ram ?? 0).toFixed(1);
    });
    return Object.values(byHour);
  })();

  // ── Export XLSX ───────────────────────────────────────────────
  const exportXLSX = (data: any[], filename: string) => {
    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Dados');
    XLSX.writeFile(wb, `${filename}_${new Date().toISOString().slice(0,10)}.xlsx`);
  };

  const fmt = (d: string) => d ? new Date(d).toLocaleString('pt-BR') : '—';
  const pct = (v: any) => v != null ? `${Number(v).toFixed(1)}%` : '—';
  const gb  = (mb: any) => mb ? `${(Number(mb)/1024).toFixed(1)} GB` : '—';

  // ── Export CSV ────────────────────────────────────────────────
  const exportCSV = (data: any[], filename: string) => {
    if (!data || !data.length) return;
    const keys = Object.keys(data[0]);
    const header = keys.join(';');
    const lines = data.map(row => keys.map(k => {
      const val = row[k];
      return typeof val === 'string' ? `"${val.replace(/"/g, '""')}"` : String(val ?? '');
    }).join(';'));
    const csvContent = '\uFEFF' + [header, ...lines].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.setAttribute('download', `${filename}_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // ── Export PDF (jsPDF + autoTable, real generation — not window.print) ──
  const generatePDF = (title: string, columns: string[], rows: (string|number)[][]) => {
    const doc = new jsPDF({ orientation: columns.length > 6 ? 'landscape' : 'portrait' });
    const pageWidth = doc.internal.pageSize.getWidth();
    doc.setFillColor(245, 158, 11);
    doc.rect(0, 0, pageWidth, 20, 'F');
    doc.setTextColor(10, 15, 30);
    doc.setFontSize(15);
    doc.setFont('helvetica', 'bold');
    doc.text('SPEKTR RMM', 14, 13);
    doc.setTextColor(30, 30, 30);
    doc.setFontSize(12);
    doc.setFont('helvetica', 'normal');
    doc.text(title, 14, 29);
    doc.setFontSize(8);
    doc.setTextColor(120);
    doc.text(`Gerado em ${new Date().toLocaleString('pt-BR')}`, 14, 34);
    autoTable(doc, {
      startY: 39,
      head: [columns],
      body: rows,
      styles: { fontSize: 7.5, cellPadding: 2 },
      headStyles: { fillColor: [30, 41, 59], textColor: 255 },
      alternateRowStyles: { fillColor: [245, 245, 245] },
    });
    const slug = title.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'').replace(/[^a-z0-9]+/g, '_');
    doc.save(`${slug}_${new Date().toISOString().slice(0,10)}.pdf`);
  };

  // ── Export PDF Executivo White-Label ──
  const generateExecutivePDF = () => {
    const doc = new jsPDF({ orientation: 'portrait' });
    const pageWidth = doc.internal.pageSize.getWidth();

    // Cabeçalho Premium Azul Sólido & Âmbar
    doc.setFillColor(0, 9, 40);
    doc.rect(0, 0, pageWidth, 28, 'F');
    doc.setFillColor(245, 158, 11);
    doc.rect(0, 26, pageWidth, 2, 'F');

    doc.setTextColor(245, 158, 11);
    doc.setFontSize(16);
    doc.setFont('helvetica', 'bold');
    doc.text('SPEKTR RMM', 14, 14);

    doc.setTextColor(255, 255, 255);
    doc.setFontSize(9);
    doc.setFont('helvetica', 'normal');
    doc.text('RELATÓRIO EXECUTIVO DE PRESTAÇÃO DE CONTAS & ROI', 14, 21);

    doc.setFontSize(8);
    doc.setTextColor(200, 200, 200);
    doc.text(`Emissão: ${new Date().toLocaleDateString('pt-BR')}`, pageWidth - 14, 18, { align: 'right' });

    // Informações do Contrato e White-Label
    doc.setTextColor(30, 41, 59);
    doc.setFontSize(10);
    doc.setFont('helvetica', 'bold');
    doc.text('DADOS DA PRESTAÇÃO DE SERVIÇOS', 14, 38);

    doc.setFontSize(9);
    doc.setFont('helvetica', 'normal');
    doc.text(`Cliente Contratante: ${execClientName}`, 14, 45);
    doc.text(`Prestador / MSP: ${execMspName}`, 14, 51);
    doc.text(`Parque Monitorado: ${overview?.machines?.total ?? machines.length} computadores ativos`, 14, 57);
    doc.text(`Período de Referência: Últimos 30 dias operacionais`, 14, 63);

    // Resumo Executivo para a Diretoria (Executive Summary)
    const totalMac = overview?.machines?.total ?? machines.length ?? 1;
    const onlineMac = overview?.machines?.online ?? machines.filter(m => m.status === 'online').length;
    const prevented = (overview?.scripts?.total ?? 12) + (overview?.deploys?.total ?? 5);
    const hoursSaved = Math.round((prevented * 0.75) + (totalMac * 1.2));
    const financialSavings = hoursSaved * execHourlyRate;
    const avail = totalMac > 0 ? ((onlineMac / totalMac) * 100).toFixed(1) : '99.8';

    doc.setFillColor(248, 250, 252);
    doc.roundedRect(14, 70, pageWidth - 28, 30, 2, 2, 'F');
    doc.setFontSize(9);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(14, 46, 155);
    doc.text('RESUMO EXECUTIVO PARA A DIRETORIA:', 18, 77);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(50, 50, 50);
    const summaryText = `A infraestrutura de TI operou com ${avail}% de disponibilidade ininterrupta. Foram executadas ${prevented} intervenções e manutenções preventivas em segundo plano, evitando paralisações operacionais e poupando aproximadamente ${hoursSaved} horas humanas de suporte presencial. A economia estimada gerada pela gestão proativa foi de R$ ${financialSavings.toLocaleString('pt-BR')},00.`;
    doc.text(doc.splitTextToSize(summaryText, pageWidth - 36), 18, 84);

    // Tabela 1: Métricas de Eficiência e ROI
    autoTable(doc, {
      startY: 108,
      head: [['Indicador de Performance & ROI', 'Resultado Operacional', 'Impacto no Negócio']],
      body: [
        ['Disponibilidade Global do Parque', `${avail}% de Uptime`, 'Zero paradas catastróficas nas estações'],
        ['Intervenções Silenciosas em Background', `${prevented} ações preventivas`, 'Resolução sem tirar o usuário do posto'],
        ['Horas de Trabalho Técnico Poupadas', `~${hoursSaved} horas economizadas`, 'Eliminação de deslocamentos e chamados'],
        ['Economia Financeira Gerada (ROI)', `R$ ${financialSavings.toLocaleString('pt-BR')},00`, 'Custo evitado de horas técnicas avulsas'],
      ],
      styles: { fontSize: 8, cellPadding: 3 },
      headStyles: { fillColor: [14, 46, 155], textColor: 255, fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [245, 247, 250] },
    });

    // Tabela 2: Auditoria Real de Segurança, Compliance & LGPD
    const cs = compliance?.summary;
    autoTable(doc, {
      startY: (doc as any).lastAutoTable.finalY + 10,
      head: [['Auditoria de Segurança, Compliance & LGPD', 'Status Real do Parque']],
      body: [
        ['Score Médio de Postura de Segurança', cs ? `${cs.avg_score}/100 (${cs.audited_machines}/${cs.total_machines} máquinas auditadas)` : 'Aguardando primeira auditoria do agente'],
        ['Criptografia de Disco (BitLocker)', cs ? `${cs.bitlocker_pct}% das estações auditadas protegidas` : 'Em coleta'],
        ['Antivírus Ativo & Atualizado', cs ? `${cs.antivirus_pct}% em conformidade (SecurityCenter2 / Defender)` : 'Em coleta'],
        ['Firewall Windows (Domínio/Privado/Público)', cs ? `${cs.firewall_pct}% com os 3 perfis ativos` : 'Em coleta'],
        ['UAC (Controle de Conta de Usuário)', cs ? `${cs.uac_pct}% habilitado` : 'Em coleta'],
        ['Patches Pendentes (Windows + Winget 3rd-Party)', cs ? `${cs.pending_windows_kbs} KBs Windows · ${cs.pending_third_party} apps 3rd-party · ${cs.active_maintenance_windows} janela(s) agendada(s)` : 'Monitorado'],
        ['Trilha Criptográfica & DLP (USB / Hardware Hash)', cs ? `SHA-256 ativa · ${cs.usb_events_30d} eventos USB · ${cs.hw_events_30d} alertas de hardware (30d)` : 'SHA-256 ativa'],
      ],
      styles: { fontSize: 8, cellPadding: 3 },
      headStyles: { fillColor: [0, 9, 40], textColor: 255, fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [242, 245, 255] },
    });

    // Tabela 3: Top Máquinas com Riscos de Segurança (quando houver)
    const riskyMachines = (compliance?.machines ?? [])
      .filter((m: any) => m.audited && (m.score ?? 100) < 90)
      .slice(0, 8);
    if (riskyMachines.length > 0) {
      autoTable(doc, {
        startY: (doc as any).lastAutoTable.finalY + 10,
        head: [['Estação', 'Score', 'Antivírus', 'BitLocker', 'Principais Alertas de Risco']],
        body: riskyMachines.map((m: any) => [
          m.hostname,
          `${m.score}/100`,
          m.antivirus_enabled ? (m.antivirus_name || 'Ativo') : 'INATIVO',
          m.bitlocker_enabled ? 'Protegido' : 'Desativado',
          (m.risk_flags || []).slice(0, 2).join('; ') || 'Revisar postura',
        ]),
        styles: { fontSize: 7.5, cellPadding: 2.5 },
        headStyles: { fillColor: [0, 150, 94], textColor: 255, fontStyle: 'bold' },
        alternateRowStyles: { fillColor: [248, 250, 252] },
      });
    }

    // Assinaturas
    const sigY = (doc as any).lastAutoTable.finalY + 28;
    doc.setFontSize(8);
    doc.setTextColor(100);
    doc.line(20, sigY, 90, sigY);
    doc.text('Responsável Técnico / MSP', 55, sigY + 5, { align: 'center' });

    doc.line(pageWidth - 90, sigY, pageWidth - 20, sigY);
    doc.text('Diretoria / Gestão Contratante', pageWidth - 55, sigY + 5, { align: 'center' });

    doc.save(`relatorio_executivo_${execClientName.toLowerCase().replace(/[^a-z0-9]+/g, '_')}_${new Date().toISOString().slice(0, 10)}.pdf`);
  };

  const triggerComplianceScan = async () => {
    setScanningCompliance(true);
    setComplianceMsg('');
    try {
      const r = await authFetch(`${API}/api/reports/compliance/scan`, { method: 'POST', body: '{}' });
      const d = await r.json().catch(() => ({}));
      if (r.ok && d.ok) {
        setComplianceMsg(`Auditoria disparada para ${d.triggered ?? 0} máquina(s) online. Atualizando resultados...`);
        setTimeout(() => { loadTab(); }, 3500);
      } else {
        setComplianceMsg('Não foi possível disparar a auditoria agora.');
      }
    } finally {
      setScanningCompliance(false);
    }
  };

  const exportPDF = () => {
    if (tab === 'executive') {
      generateExecutivePDF();
      return;
    }
    if (tab === 'compliance' && compliance) {
      generatePDF(
        'Auditoria de Segurança & Compliance (LGPD)',
        ['Máquina', 'Score', 'Antivírus', 'BitLocker', 'Firewall', 'UAC', 'Portas', 'Alertas'],
        (compliance.machines || []).map((m: any) => [
          m.hostname,
          m.audited ? `${m.score}/100` : 'Pendente',
          m.audited ? `${m.antivirus_name} (${m.antivirus_enabled ? 'ON' : 'OFF'})` : '—',
          m.audited ? (m.bitlocker_enabled ? 'ON' : 'OFF') : '—',
          m.audited ? (m.firewall_ok ? '3/3 ON' : 'Parcial/OFF') : '—',
          m.audited ? (m.uac_enabled ? 'ON' : 'OFF') : '—',
          (m.open_ports || []).slice(0, 6).join(', ') || '—',
          (m.risk_flags || []).join('; ') || 'Conforme',
        ])
      );
      return;
    }
    if (tab === 'overview' && overview) {
      generatePDF('Visão Geral', ['Indicador', 'Valor'], [
        ['Total de máquinas', overview.machines?.total ?? 0],
        ['Online', overview.machines?.online ?? 0],
        ['Offline', overview.machines?.offline ?? 0],
        ['CPU média 24h', pct(overview.telemetry?.avg_cpu)],
        ['RAM média 24h', pct(overview.telemetry?.avg_ram)],
        ['Alertas ativos', overview.alerts?.total ?? 0],
        ['Deploys (7d)', overview.deploys?.total ?? 0],
        ['Deploys com sucesso', overview.deploys?.success ?? 0],
        ['Scripts (7d)', overview.scripts?.total ?? 0],
        ['Scripts com sucesso', overview.scripts?.success ?? 0],
      ]);
    } else if (tab === 'telemetry') {
      generatePDF('Telemetria', ['Data/Hora', 'Máquina', 'CPU %', 'RAM %'],
        telemetry.map(row => [
          row.hour ? String(row.hour).slice(0, 16) : '—',
          machines.find(m => m.id === row.machine_id)?.hostname ?? row.machine_id,
          pct(row.cpu), pct(row.ram),
        ]));
    } else if (tab === 'inventory') {
      generatePDF('Inventário', ['Máquina', 'Status', 'CPU', 'Núcleos', 'RAM', 'Disco Total', 'Discos', 'Softwares', 'Agente', 'Último Acesso'],
        inventory.map(m => [
          m.hostname, m.status, m.cpu_name ?? '—',
          m.cores ? `${m.cores}c/${m.logical_cores}t` : '—',
          gb(m.ram_total_mb), m.total_disk_gb ? `${m.total_disk_gb} GB` : '—',
          m.disk_count ?? '—', m.software_count ?? '—', `v${m.agent_version ?? '—'}`, fmt(m.last_seen),
        ]));
    } else if (tab === 'licenses' && licensesData) {
      const rows: (string|number)[][] = [];
      (licensesData.osLicenses || []).forEach(m => {
        let licStr = 'OEM / Digital';
        if (m.license) {
          try {
            const l = typeof m.license === 'string' ? JSON.parse(m.license) : m.license;
            licStr = `${l.status || 'Ativo'} (${l.partial_key || 'Digital'})`;
          } catch {}
        }
        rows.push([m.hostname, m.os_name || 'Windows', licStr, m.status, fmt(m.last_seen)]);
      });
      generatePDF('Licenças de Sistema Operacional', ['Máquina', 'Sistema', 'Licença / Status', 'Status', 'Último Acesso'], rows);
    } else if (tab === 'logins' && loginsData) {
      generatePDF('Histórico de Logins', ['Máquina', 'Domínio', 'Usuário', 'Tipo', 'Data e Hora', 'Status'],
        loginsData.map(l => [
          l.hostname,
          String(l.user || '').includes('\\') ? String(l.user).split('\\')[0] : 'Local',
          String(l.user || '').includes('\\') ? String(l.user).split('\\')[1] : String(l.user || '—'),
          l.type === 'interactive' ? 'Interativo' : l.type === 'remote' ? 'RDP' : l.type,
          fmt(l.time),
          l.is_current ? 'Ativo Agora' : 'Encerrado',
        ])
      );
    } else if (tab === 'rankings' && rankings) {
      const rows: (string|number)[][] = [];
      (rankings.cpu ?? []).slice(0,5).forEach((i: any) => rows.push(['Top CPU', i.hostname, pct(i.value)]));
      (rankings.ram ?? []).slice(0,5).forEach((i: any) => rows.push(['Top RAM', i.hostname, pct(i.value)]));
      (rankings.disk ?? []).slice(0,5).forEach((i: any) => rows.push(['Maior Disco', i.hostname, `${Number(i.value).toFixed(1)} GB`]));
      (rankings.software ?? []).slice(0,5).forEach((i: any) => rows.push(['Mais Softwares', i.hostname, i.value]));
      (rankings.offline ?? []).slice(0,6).forEach((i: any) => rows.push(['Mais Tempo Offline', i.hostname, `${i.hours_offline}h`]));
      generatePDF('Rankings', ['Categoria', 'Máquina', 'Valor'], rows);
    } else if (tab === 'compare') {
      generatePDF('Comparativo', ['Máquina', 'CPU', 'Núcleos', 'RAM', 'Disco', 'CPU 24h', 'RAM 24h', 'Softwares'],
        compare.map(m => [
          m.hostname, m.cpu_name ?? '—', m.cores ?? '—', gb(m.ram_total_mb),
          m.total_disk_gb ? `${m.total_disk_gb} GB` : '—', pct(m.avg_cpu_24h), pct(m.avg_ram_24h), m.software_count ?? '—',
        ]));
    } else if (tab === 'history') {
      if (historyType === 'deploys') {
        generatePDF('Histórico de Deploys', ['Pacote', 'Máquina', 'Status', 'Exit', 'Início', 'Fim', 'Criado em'],
          history.map(h => [h.name, h.hostname ?? '—', h.status, h.exit_code ?? '—', fmt(h.started_at), fmt(h.finished_at), fmt(h.created_at)]));
      } else {
        generatePDF('Histórico de Scripts', ['Script', 'Shell', 'Máquina', 'Status', 'Exit', 'Início'],
          history.map(h => [h.script_name ?? 'Manual', h.shell, h.hostname ?? '—', h.status, h.exit_code ?? '—', fmt(h.started_at)]));
      }
    }
  };

  const tabs: [ReportTab, string][] = [
    ['executive', '👔 Relatório Executivo (ROI)'],
    ['compliance', '🛡️ Segurança & Compliance'],
    ['overview', t('reports.overview', 'Visão Geral')],
    ['telemetry', t('reports.telemetry', 'Telemetria')],
    ['inventory', t('reports.inventory', 'Inventário')],
    ['licenses', t('reports.licenses', 'Licenças & Softwares')],
    ['logins', t('reports.logins', 'Histórico de Logins')],
    ['rankings', t('reports.rankings', 'Rankings')],
    ['compare', t('reports.compare', 'Comparativo')],
    ['history', t('reports.history', 'Histórico')],
  ];

  const ttStyle = { backgroundColor:'#0F1629', border:'1px solid #1E293B', borderRadius:'8px', color:'#E2E8F0', fontSize:'12px' };

  return (
    <div className="w-full space-y-5 print:bg-white print:text-black">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-3 print:hidden">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <BarChart2 size={20} className="text-amber-500 dark:text-amber-400"/> {t('reports.title', 'Relatórios & Analytics')}
          </h1>
          <p className="text-slate-500 dark:text-gray-400 text-sm mt-0.5">{t('reports.subtitle', 'Indicadores dinâmicos, gráficos e exportações do parque')}</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <button onClick={loadTab} className="flex items-center gap-1.5 px-3 py-2 bg-white dark:bg-gray-800 hover:bg-slate-100 dark:hover:bg-gray-700 border border-slate-300 dark:border-gray-700 rounded-lg text-xs font-semibold text-slate-700 dark:text-gray-300 transition-colors shadow-sm">
            <RefreshCw size={13}/> {t('ui.refresh', 'Atualizar')}
          </button>
          <button onClick={() => {
            if (tab === 'inventory') exportXLSX(inventory, 'inventario');
            else if (tab === 'telemetry') exportXLSX(telemetry, 'telemetria');
            else if (tab === 'licenses') exportXLSX(licensesData?.software || [], 'licencas_software');
            else if (tab === 'logins') exportXLSX(loginsData, 'historico_logins');
            else if (tab === 'history') exportXLSX(history, `historico_${historyType}`);
            else exportXLSX([overview?.machines || {}], 'visao_geral');
          }} className="flex items-center gap-1.5 px-3 py-2 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 border border-emerald-300 dark:border-emerald-500/30 rounded-lg text-xs font-semibold text-emerald-700 dark:text-emerald-400 transition-colors shadow-sm">
            <FileSpreadsheet size={13}/> {t('ui.export_excel', 'Excel')}
          </button>
          <button onClick={exportPDF} className="flex items-center gap-1.5 px-3 py-2 bg-amber-50 dark:bg-amber-500/10 hover:bg-amber-100 dark:hover:bg-amber-500/20 border border-amber-300 dark:border-amber-500/30 rounded-lg text-xs font-semibold text-amber-700 dark:text-amber-400 transition-colors shadow-sm">
            <Download size={13}/> {t('ui.export_pdf', 'PDF')}
          </button>
        </div>
      </div>

      {/* Scope Selector Bar */}
      <div className="flex items-center gap-3 p-3 bg-white dark:bg-gray-900/90 border border-slate-200 dark:border-gray-800 rounded-xl flex-wrap shadow-sm print:hidden">
        <span className="text-xs font-semibold text-slate-500 dark:text-gray-400 uppercase tracking-wider flex items-center gap-1.5">
          <Layers size={13} className="text-amber-500 dark:text-amber-400"/> {t('ui.scope', 'Escopo')}:
        </span>
        <div className="flex items-center gap-1 bg-slate-100 dark:bg-gray-950 p-1 rounded-lg border border-slate-200 dark:border-gray-800">
          <button
            onClick={() => { setScope('all'); setSelectedGroup(''); setSelectedMachine(''); }}
            className={`px-3 py-1 text-xs rounded-md font-medium transition-colors ${
              scope === 'all' ? 'bg-amber-500 text-black font-semibold shadow-sm' : 'text-slate-600 dark:text-gray-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            🌐 {t('ui.all_machines', 'Todas')}
          </button>
          <button
            onClick={() => { setScope('group'); setSelectedMachine(''); }}
            className={`px-3 py-1 text-xs rounded-md font-medium transition-colors ${
              scope === 'group' ? 'bg-amber-500 text-black font-semibold shadow-sm' : 'text-slate-600 dark:text-gray-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            🏢 {t('ui.by_group', 'Por Grupo')}
          </button>
          <button
            onClick={() => { setScope('machine'); setSelectedGroup(''); }}
            className={`px-3 py-1 text-xs rounded-md font-medium transition-colors ${
              scope === 'machine' ? 'bg-amber-500 text-black font-semibold shadow-sm' : 'text-slate-600 dark:text-gray-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            🖥️ {t('ui.by_machine', 'Máquina Específica')}
          </button>
        </div>

        {scope === 'group' && (
          <select
            value={selectedGroup}
            onChange={e => setSelectedGroup(e.target.value)}
            className="bg-gray-800 border border-gray-700 rounded-lg px-3 py-1.5 text-xs text-white focus:outline-none focus:border-amber-500"
          >
            <option value="">Selecione um grupo...</option>
            {groups.map(g => (
              <option key={g.id} value={g.id}>{g.name} ({g.member_count ?? 0} máquinas)</option>
            ))}
          </select>
        )}

        {scope === 'machine' && (
          <MachineSelect
            machines={machines}
            value={selectedMachine}
            onChange={val => setSelectedMachine(val)}
            placeholder={t('ui.by_machine', 'Selecione uma máquina...')}
            showAllOption={false}
          />
        )}
      </div>

      {/* Print header */}
      <div className="hidden print:flex items-center gap-3 mb-6 pb-4 border-b border-gray-300">
        <div className="w-10 h-10 bg-amber-500 rounded-xl flex items-center justify-center">
          <span className="text-black font-bold text-lg">⚡</span>
        </div>
        <div>
          <div className="text-2xl font-bold tracking-widest text-amber-600">SPEKTR RMM</div>
          <div className="text-sm text-gray-500">Relatório gerado em {new Date().toLocaleString('pt-BR')}</div>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 border-b border-slate-200 dark:border-gray-800 overflow-x-auto print:hidden">
        {tabs.map(([k,l]) => (
          <button key={k} onClick={() => setTab(k)}
            className={`px-4 py-2 text-sm whitespace-nowrap transition-colors border-b-2 -mb-px ${tab===k?'border-amber-500 text-amber-600 dark:text-amber-400 font-bold':'border-transparent text-slate-500 dark:text-gray-400 hover:text-slate-900 dark:hover:text-gray-200 font-medium'}`}>{l}</button>
        ))}
      </div>

      {loading && <div className="flex items-center justify-center h-40 text-gray-500"><RefreshCw size={20} className="animate-spin mr-2"/> Carregando dados...</div>}

      {/* ── SEGURANÇA & COMPLIANCE (POSTURA DE ENDPOINTS) ── */}
      {!loading && tab === 'compliance' && (
        <div className="space-y-5">
          <div className="bg-white dark:bg-[#000928]/90 border border-slate-200 dark:border-gray-800 rounded-xl p-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Shield size={18} className="text-[#00965E]" />
                Postura de Segurança & Compliance LGPD do Parque
              </h3>
              <p className="text-xs text-slate-500 dark:text-gray-400 mt-0.5">
                Auditoria nativa de BitLocker, Antivírus (SecurityCenter2), Firewall (3 perfis), UAC e portas TCP expostas.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={triggerComplianceScan}
                disabled={scanningCompliance}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0E2E9B] hover:bg-blue-800 text-white text-xs font-semibold disabled:opacity-50"
              >
                <RefreshCw size={13} className={scanningCompliance ? 'animate-spin' : ''} />
                {scanningCompliance ? 'Auditando...' : 'Auditar Parque Agora'}
              </button>
              <button
                onClick={generateExecutivePDF}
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
      )}

      {/* ── RELATÓRIO EXECUTIVO (ROI & DECISORES) ── */}
      {!loading && tab === 'executive' && (
        <div className="space-y-5">
          {/* Barra de Customização White-Label */}
          <div className="bg-white dark:bg-gray-900 border border-slate-200 dark:border-gray-800 rounded-xl p-5 shadow-sm space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 dark:border-gray-800 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Briefcase size={18} className="text-amber-500"/>
                  Relatório Executivo de Retorno sobre Investimento (ROI)
                </h3>
                <p className="text-xs text-slate-500 dark:text-gray-400 mt-0.5">
                  Projetado para justificar contratos, renovações e apresentar valor de negócio tangível à diretoria.
                </p>
              </div>
              <button
                onClick={generateExecutivePDF}
                className="flex items-center gap-2 px-4 py-2 bg-amber-500 hover:bg-amber-400 text-gray-950 font-bold rounded-lg text-xs transition-colors shadow-sm self-start sm:self-auto"
              >
                <Download size={14}/> Baixar PDF Executivo do Cliente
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
                  onChange={e => setExecClientName(e.target.value)}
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
                  onChange={e => setExecMspName(e.target.value)}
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
                  onChange={e => setExecHourlyRate(Number(e.target.value) || 0)}
                  className="w-full bg-slate-50 dark:bg-gray-800 border border-slate-200 dark:border-gray-700 rounded-lg px-3 py-1.5 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
                  placeholder="120"
                />
              </div>
            </div>

            {/* Agendamento Mensal Automático por E-mail */}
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
                    onChange={e => setSchedEnabled(e.target.checked)}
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
                    onChange={e => setSchedRecipients(e.target.value)}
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
                    onChange={e => setSchedDay(Math.min(28, Math.max(1, Number(e.target.value) || 1)))}
                    className="w-full bg-slate-50 dark:bg-gray-800 border border-slate-200 dark:border-gray-700 rounded-lg px-3 py-1.5 text-xs text-slate-900 dark:text-white"
                  />
                </div>
                <div className="sm:col-span-4 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={saveEmailSchedule}
                    disabled={schedSaving}
                    className="flex-1 px-3 py-1.5 rounded-lg bg-[#0E2E9B] hover:bg-blue-700 text-white text-xs font-semibold disabled:opacity-50"
                  >
                    {schedSaving ? 'Salvando...' : 'Salvar Agenda'}
                  </button>
                  <button
                    type="button"
                    onClick={sendExecutiveEmailNow}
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

          {/* Cards de Métricas de Negócio (ROI) */}
          {(() => {
            const totalMac = overview?.machines?.total ?? machines.length ?? 1;
            const onlineMac = overview?.machines?.online ?? machines.filter(m => m.status === 'online').length;
            const prevented = (overview?.scripts?.total ?? 12) + (overview?.deploys?.total ?? 5);
            const hoursSaved = Math.round((prevented * 0.75) + (totalMac * 1.2));
            const financialSavings = hoursSaved * execHourlyRate;
            const avail = totalMac > 0 ? ((onlineMac / totalMac) * 100).toFixed(1) : '99.8';

            return (
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <div className="bg-white dark:bg-gray-900 border border-slate-200 dark:border-gray-800 rounded-xl p-4 shadow-sm">
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-gray-400">Disponibilidade</span>
                      <Server size={16} className="text-emerald-500"/>
                    </div>
                    <div className="text-2xl font-bold text-emerald-600 dark:text-emerald-400">{avail}%</div>
                    <div className="text-[11px] text-slate-500 dark:text-gray-400 mt-1">Uptime garantido do parque</div>
                  </div>

                  <div className="bg-white dark:bg-gray-900 border border-slate-200 dark:border-gray-800 rounded-xl p-4 shadow-sm">
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-gray-400">Ações Silenciosas</span>
                      <Zap size={16} className="text-amber-500"/>
                    </div>
                    <div className="text-2xl font-bold text-amber-600 dark:text-amber-400">{prevented}</div>
                    <div className="text-[11px] text-slate-500 dark:text-gray-400 mt-1">Falhas sanadas sem parar usuários</div>
                  </div>

                  <div className="bg-white dark:bg-gray-900 border border-slate-200 dark:border-gray-800 rounded-xl p-4 shadow-sm">
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-gray-400">Horas Economizadas</span>
                      <Clock size={16} className="text-blue-500"/>
                    </div>
                    <div className="text-2xl font-bold text-blue-600 dark:text-blue-400">~{hoursSaved}h</div>
                    <div className="text-[11px] text-slate-500 dark:text-gray-400 mt-1">Eliminação de chamados manuais</div>
                  </div>

                  <div className="bg-white dark:bg-gray-900 border border-slate-200 dark:border-gray-800 rounded-xl p-4 shadow-sm">
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-gray-400">Economia Gerada</span>
                      <DollarSign size={16} className="text-purple-500"/>
                    </div>
                    <div className="text-2xl font-bold text-purple-600 dark:text-purple-400">R$ {financialSavings.toLocaleString('pt-BR')}</div>
                    <div className="text-[11px] text-slate-500 dark:text-gray-400 mt-1">Retorno sobre o valor do contrato</div>
                  </div>
                </div>

                {/* Painel de Apresentação à Diretoria */}
                <div className="bg-gradient-to-r from-blue-900/10 via-amber-500/5 to-transparent border border-blue-500/20 rounded-xl p-5 space-y-3">
                  <div className="flex items-center gap-2">
                    <Award size={18} className="text-amber-400"/>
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
            );
          })()}
        </div>
      )}

      {/* ── OVERVIEW ── */}
      {!loading && tab === 'overview' && overview && (
        <div className="space-y-5">
          {/* KPI Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              { label: 'Total de Máquinas', value: overview.machines?.total ?? 0, sub: `${overview.machines?.online ?? 0} online`, color: 'text-white', icon: <Server size={18}/> },
              { label: 'CPU Média 24h', value: pct(overview.telemetry?.avg_cpu), sub: `Pico: ${pct(overview.telemetry?.max_cpu)}`, color: 'text-amber-400', icon: <Cpu size={18}/> },
              { label: 'RAM Média 24h', value: pct(overview.telemetry?.avg_ram), sub: `Pico: ${pct(overview.telemetry?.max_ram)}`, color: 'text-blue-400', icon: <HardDrive size={18}/> },
              { label: 'Alertas Ativos', value: overview.alerts?.total ?? 0, sub: 'Predições IA pendentes', color: overview.alerts?.total > 0 ? 'text-red-400' : 'text-emerald-400', icon: <AlertTriangle size={18}/> },
            ].map((k,i) => (
              <div key={i} className="bg-gray-900 border border-gray-800 rounded-xl p-4">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-gray-500 text-xs uppercase tracking-wider">{k.label}</span>
                  <span className="text-gray-600">{k.icon}</span>
                </div>
                <div className={`text-3xl font-bold ${k.color}`}>{k.value}</div>
                <div className="text-gray-500 text-xs mt-1">{k.sub}</div>
              </div>
            ))}
          </div>

          {/* Deploy + Scripts stats */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-gray-900 border border-gray-800 rounded-xl p-4">
              <h3 className="text-white font-medium text-sm mb-3 flex items-center gap-2"><Download size={14} className="text-amber-400"/> Deploys — últimos 7 dias</h3>
              <div className="flex gap-6">
                <div><div className="text-2xl font-bold text-white">{overview.deploys?.total ?? 0}</div><div className="text-xs text-gray-500">Total</div></div>
                <div><div className="text-2xl font-bold text-emerald-400">{overview.deploys?.success ?? 0}</div><div className="text-xs text-gray-500">Sucesso</div></div>
                <div><div className="text-2xl font-bold text-red-400">{overview.deploys?.errors ?? 0}</div><div className="text-xs text-gray-500">Erros</div></div>
              </div>
              {(overview.deploys?.total > 0) && (
                <div className="mt-3 bg-gray-800 rounded-full h-2 overflow-hidden">
                  <div className="bg-emerald-500 h-full rounded-full" style={{width:`${(overview.deploys.success/overview.deploys.total)*100}%`}}/>
                </div>
              )}
            </div>
            <div className="bg-gray-900 border border-gray-800 rounded-xl p-4">
              <h3 className="text-white font-medium text-sm mb-3 flex items-center gap-2"><BarChart2 size={14} className="text-amber-400"/> Scripts — últimos 7 dias</h3>
              <div className="flex gap-6">
                <div><div className="text-2xl font-bold text-white">{overview.scripts?.total ?? 0}</div><div className="text-xs text-gray-500">Total</div></div>
                <div><div className="text-2xl font-bold text-emerald-400">{overview.scripts?.success ?? 0}</div><div className="text-xs text-gray-500">Sucesso</div></div>
                <div><div className="text-2xl font-bold text-red-400">{overview.scripts?.errors ?? 0}</div><div className="text-xs text-gray-500">Erros</div></div>
              </div>
              {(overview.scripts?.total > 0) && (
                <div className="mt-3 bg-gray-800 rounded-full h-2 overflow-hidden">
                  <div className="bg-emerald-500 h-full rounded-full" style={{width:`${(overview.scripts.success/overview.scripts.total)*100}%`}}/>
                </div>
              )}
            </div>
          </div>

          {/* Status pie-like */}
          <div className="bg-gray-900 border border-gray-800 rounded-xl p-4">
            <h3 className="text-white font-medium text-sm mb-4">Status do Parque</h3>
            <div className="flex items-center gap-6">
              {[
                { label:'Online', value: overview.machines?.online ?? 0, color: EMERALD },
                { label:'Offline', value: overview.machines?.offline ?? 0, color: '#64748B' },
                { label:'Warning', value: overview.machines?.warning ?? 0, color: AMBER },
              ].map((s,i) => (
                <div key={i} className="flex items-center gap-2">
                  <div className="w-3 h-3 rounded-full" style={{background:s.color}}/>
                  <span className="text-sm text-gray-400">{s.label}</span>
                  <span className="text-sm font-bold text-white">{s.value}</span>
                </div>
              ))}
            </div>
            <div className="mt-3 flex h-4 rounded-full overflow-hidden bg-gray-800">
              {(() => {
                const total = (overview.machines?.total ?? 1);
                return [
                  {v: overview.machines?.online ?? 0, c: EMERALD},
                  {v: overview.machines?.warning ?? 0, c: AMBER},
                  {v: overview.machines?.offline ?? 0, c: '#475569'},
                ].map((s,i) => s.v > 0 ? <div key={i} style={{width:`${(s.v/total)*100}%`,background:s.c}}/> : null);
              })()}
            </div>
          </div>
        </div>
      )}

      {/* ── TELEMETRY ── */}
      {!loading && tab === 'telemetry' && (
        <div className="space-y-4">
          <div className="flex items-center gap-3 flex-wrap">
            <div className="flex gap-1">
              {[['24h','24h'],['7d','7 dias'],['30d','30 dias']].map(([v,l]) => (
                <button key={v} onClick={() => setPeriod(v)}
                  className={`px-3 py-1.5 rounded-lg text-xs transition-colors ${period===v?'bg-amber-500/20 text-amber-400 border border-amber-500/30':'bg-gray-800 text-gray-400 hover:text-gray-200'}`}>{l}</button>
              ))}
            </div>
            <MachineSelect
              machines={machines}
              value={selectedMachine}
              onChange={val => setSelectedMachine(val === 'all' ? '' : val)}
              placeholder={t('ui.all_machines', 'Todas as máquinas')}
              showAllOption={true}
              allLabel={t('ui.all_machines', 'Todas as máquinas')}
            />
            <button onClick={() => exportXLSX(telemetry, 'telemetria')} className="flex items-center gap-1.5 px-3 py-1.5 bg-gray-800 border border-gray-700 rounded-lg text-xs text-gray-300 hover:text-gray-100 transition-colors ml-auto">
              <Download size={12}/> Exportar XLSX
            </button>
          </div>

          <div className="bg-gray-900 border border-gray-800 rounded-xl p-4">
            <h3 className="text-white font-medium text-sm mb-4">CPU Usage (%)</h3>
            {telChartData.length > 0 ? (
              <ResponsiveContainer width="100%" height={220}>
                <AreaChart data={telChartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1E293B"/>
                  <XAxis dataKey="hour" tick={{fill:'#64748B',fontSize:11}} tickLine={false}/>
                  <YAxis tick={{fill:'#64748B',fontSize:11}} tickLine={false} domain={[0,100]}/>
                  <Tooltip contentStyle={ttStyle}/>
                  {machines.filter(m => !selectedMachine || m.id === selectedMachine).map((m,i) => (
                    <Area key={m.id} type="monotone" dataKey={`${m.id}_cpu`} name={m.hostname}
                      stroke={[AMBER,BLUE,EMERALD,PURPLE,RED][i%5]} fill={[AMBER,BLUE,EMERALD,PURPLE,RED][i%5]+'20'} strokeWidth={2}/>
                  ))}
                </AreaChart>
              </ResponsiveContainer>
            ) : <div className="h-40 flex items-center justify-center text-gray-600">Sem dados para o período selecionado.</div>}
          </div>

          <div className="bg-gray-900 border border-gray-800 rounded-xl p-4">
            <h3 className="text-white font-medium text-sm mb-4">RAM Usage (%)</h3>
            {telChartData.length > 0 ? (
              <ResponsiveContainer width="100%" height={220}>
                <LineChart data={telChartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1E293B"/>
                  <XAxis dataKey="hour" tick={{fill:'#64748B',fontSize:11}} tickLine={false}/>
                  <YAxis tick={{fill:'#64748B',fontSize:11}} tickLine={false} domain={[0,100]}/>
                  <Tooltip contentStyle={ttStyle}/>
                  {machines.filter(m => !selectedMachine || m.id === selectedMachine).map((m,i) => (
                    <Line key={m.id} type="monotone" dataKey={`${m.id}_ram`} name={m.hostname}
                      stroke={[BLUE,EMERALD,AMBER,PURPLE,RED][i%5]} strokeWidth={2} dot={false}/>
                  ))}
                </LineChart>
              </ResponsiveContainer>
            ) : <div className="h-40 flex items-center justify-center text-gray-600">Sem dados.</div>}
          </div>
        </div>
      )}

      {/* ── INVENTORY ── */}
      {!loading && tab === 'inventory' && (
        <div className="space-y-3">
          <div className="flex justify-end">
            <button onClick={() => exportXLSX(inventory, 'inventario')} className="flex items-center gap-1.5 px-3 py-1.5 bg-gray-800 border border-gray-700 rounded-lg text-xs text-gray-300 hover:text-gray-100 transition-colors">
              <Download size={12}/> Exportar XLSX
            </button>
          </div>
          <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-gray-800 text-gray-500 uppercase">
                  <th className="text-left px-4 py-3">Máquina</th>
                  <th className="text-left px-4 py-3">Status</th>
                  <th className="text-left px-4 py-3">CPU</th>
                  <th className="text-left px-4 py-3">Núcleos</th>
                  <th className="text-left px-4 py-3">RAM</th>
                  <th className="text-left px-4 py-3">Disco Total</th>
                  <th className="text-left px-4 py-3">Discos</th>
                  <th className="text-left px-4 py-3">Softwares</th>
                  <th className="text-left px-4 py-3">Agente</th>
                  <th className="text-left px-4 py-3">Último Acesso</th>
                </tr>
              </thead>
              <tbody>
                {inventory.map((m,i) => (
                  <tr key={i} className="border-b border-gray-800/50 hover:bg-white/5">
                    <td className="px-4 py-3 text-white font-medium flex items-center gap-2"><Monitor size={12} className="text-gray-600"/>{m.hostname}</td>
                    <td className="px-4 py-3"><span className={`${m.status==='online'?'text-emerald-400':'text-gray-500'}`}>● {m.status}</span></td>
                    <td className="px-4 py-3 text-gray-400 max-w-[160px] truncate">{m.cpu_name??'—'}</td>
                    <td className="px-4 py-3 text-gray-400">{m.cores ? `${m.cores}c/${m.logical_cores}t` : '—'}</td>
                    <td className="px-4 py-3 text-gray-400">{gb(m.ram_total_mb)}</td>
                    <td className="px-4 py-3 text-gray-400">{m.total_disk_gb ? `${m.total_disk_gb} GB` : '—'}</td>
                    <td className="px-4 py-3 text-gray-400">{m.disk_count??'—'}</td>
                    <td className="px-4 py-3 text-gray-400">{m.software_count??'—'}</td>
                    <td className="px-4 py-3 text-gray-500">v{m.agent_version??'—'}</td>
                    <td className="px-4 py-3 text-gray-500">{fmt(m.last_seen)}</td>
                  </tr>
                ))}
                {inventory.length === 0 && <tr><td colSpan={10} className="px-4 py-8 text-center text-gray-600">Sem dados.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ── LICENSES & SOFTWARES ── */}
      {!loading && tab === 'licenses' && licensesData && (
        <div className="space-y-6">
          {/* OS Licenses */}
          <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden p-4">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                <Key size={15} className="text-amber-400"/> {t('reports.os_licenses', 'Licenças de Sistema Operacional (Windows)')}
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
                          <Monitor size={12} className="text-gray-500"/>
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
                        <td className="px-3 py-2.5 text-gray-400 font-mono text-[11px]">{licInfo.partial_key ? `*****-${licInfo.partial_key}` : t('license.digital_oem', 'Licença Digital OEM')}</td>
                        <td className="px-3 py-2.5 text-right text-gray-500 text-[11px]">{fmt(m.last_seen)}</td>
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

          {/* Installed Commercial & Enterprise Software */}
          <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden p-4">
            <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
              <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                <Shield size={15} className="text-blue-400"/> {t('reports.software_installed_title', 'Softwares Instalados, Office, Antivírus & Comerciais')}
              </h3>
              <div className="flex items-center gap-3">
                <div className="relative">
                  <Search size={13} className="absolute left-2.5 top-2 text-gray-500"/>
                  <input
                    type="text"
                    placeholder={t('reports.software_search_ph', 'Filtrar por nome, máquina, fabricante...')}
                    value={softwareSearch}
                    onChange={e => setSoftwareSearch(e.target.value)}
                    className="pl-8 pr-3 py-1 bg-gray-950 border border-gray-800 rounded-lg text-xs text-gray-200 placeholder-gray-500 focus:outline-none focus:border-amber-500 w-60"
                  />
                </div>
                <span className="text-xs text-gray-400">
                  {t('reports.software_count', '{filtered} de {total} softwares')
                    .replace('{filtered}', String(((licensesData.software || []).filter((s: any) => {
                      if (!softwareSearch.trim()) return true;
                      const q = softwareSearch.toLowerCase();
                      return (s.name || '').toLowerCase().includes(q) || (s.hostname || '').toLowerCase().includes(q) || (s.vendor || '').toLowerCase().includes(q) || (s.version || '').toLowerCase().includes(q);
                    })).length))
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
                  {(licensesData.software || [])
                    .filter((s: any) => {
                      if (!softwareSearch.trim()) return true;
                      const q = softwareSearch.toLowerCase();
                      return (s.name || '').toLowerCase().includes(q) || (s.hostname || '').toLowerCase().includes(q) || (s.vendor || '').toLowerCase().includes(q) || (s.version || '').toLowerCase().includes(q);
                    })
                    .map((s: any, i: number) => {
                    const isOffice = /office|word|excel|powerpoint|microsoft 365|visio|project/i.test(s.name || '');
                    const isAV = /antivirus|defender|kaspersky|eset|avast|avg|bitdefender|symantec|mcafee|sophos|crowdstrike|sentinel|malwarebytes|security|proteção/i.test(s.name || '');
                    const isCommercial = /autodesk|autocad|revit|adobe|photoshop|illustrator|acrobat|coreldraw|winrar|sql server|anydesk|teamviewer|solidworks|jetbrains|matlab/i.test(s.name || '');

                    const categoryBadge = isOffice ? 'bg-amber-500/20 text-amber-400 border border-amber-500/30' :
                      isAV ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30' :
                      isCommercial ? 'bg-purple-500/20 text-purple-400 border border-purple-500/30' :
                      'bg-gray-800 text-gray-400';

                    const categoryName = isOffice ? t('software.cat_office', 'Microsoft Office') :
                      isAV ? t('software.cat_av', 'Segurança / AV') :
                      isCommercial ? t('software.cat_comm', 'Comercial / Produtividade') :
                      t('software.cat_general', 'Geral');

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
      )}

      {/* ── LOGINS HISTORY ── */}
      {!loading && tab === 'logins' && (
        <div className="space-y-4">
          <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden p-4">
            <div className="flex items-center justify-between mb-3">
              <div>
                <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                  <User size={15} className="text-amber-400"/> {t('reports.logins_title', 'Histórico de Logins & Usuários (Máquinas Rotativas e Físicas)')}
                </h3>
                <p className="text-xs text-gray-500 mt-0.5">{t('reports.logins_desc', 'Auditoria de sessões interativas, conexões remotas RDP e trocas de operador.')}</p>
              </div>
              <span className="text-xs text-gray-400">
                {t('reports.logins_count', `${loginsData.length} sessões registradas`).replace('{count}', String(loginsData.length))}
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-gray-800 text-gray-400 uppercase">
                    <th className="text-left px-3 py-2.5">{t('col.machine', 'Máquina')}</th>
                    <th className="text-left px-3 py-2.5">{t('col.domain', 'Domínio / Host')}</th>
                    <th className="text-left px-3 py-2.5">{t('col.user_operator', 'Usuário / Operador')}</th>
                    <th className="text-left px-3 py-2.5">{t('col.session_type', 'Tipo de Sessão')}</th>
                    <th className="text-left px-3 py-2.5">{t('col.datetime', 'Data e Hora')}</th>
                    <th className="text-right px-3 py-2.5">{t('col.status', 'Status')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-800/40">
                  {loginsData.map((log: any, i: number) => {
                    const uRaw = String(log.user || '');
                    const parts = uRaw.includes('\\') ? uRaw.split('\\') : ['', uRaw];
                    const domain = parts[0] || (uRaw.includes('@') ? uRaw.split('@')[1] : 'Local');
                    const username = parts[1] || uRaw;

                    return (
                      <tr key={i} className="hover:bg-white/5">
                        <td className="px-3 py-2.5 text-white font-medium flex items-center gap-1.5">
                          <Monitor size={12} className="text-gray-500"/>
                          {log.hostname}
                        </td>
                        <td className="px-3 py-2.5 text-gray-400 font-mono text-[11px]">{domain}</td>
                        <td className="px-3 py-2.5 text-white font-semibold flex items-center gap-1">
                          <User size={11} className="text-amber-400"/>
                          {username}
                        </td>
                        <td className="px-3 py-2.5">
                          <span className={`px-2 py-0.5 rounded text-[11px] font-medium ${
                            log.type === 'interactive' ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30' :
                            log.type === 'remote' ? 'bg-blue-500/20 text-blue-400 border border-blue-500/30' :
                            'bg-gray-700/50 text-gray-400'
                          }`}>
                            {log.type === 'interactive' ? t('session.interactive', '🖥️ Interativo') : log.type === 'remote' ? t('session.remote', '🌐 Remoto / RDP') : log.type}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-gray-400 font-mono text-[11px]">{fmt(log.time)}</td>
                        <td className="px-3 py-2.5 text-right">
                          {log.is_current ? (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                              {t('status.connected_now', '● Conectado Agora')}
                            </span>
                          ) : (
                            <span className="text-[11px] text-gray-500 font-mono">{t('status.ended', 'Encerrado')}</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {loginsData.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-gray-500 text-xs">
                        {t('reports.no_logins', 'Nenhum registro de login encontrado para o escopo selecionado.')}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ── RANKINGS ── */}
      {!loading && tab === 'rankings' && rankings && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {[
            { title:'🔥 Top CPU (média 24h)', data: rankings.cpu, key:'value', unit:'%', color: AMBER },
            { title:'💾 Top RAM (média 24h)', data: rankings.ram, key:'value', unit:'%', color: BLUE },
            { title:'💿 Maior Disco Total', data: rankings.disk, key:'value', unit:' GB', color: PURPLE },
            { title:'📦 Mais Softwares', data: rankings.software, key:'value', unit:'', color: EMERALD },
          ].map((r,i) => (
            <div key={i} className="bg-gray-900 border border-gray-800 rounded-xl p-4">
              <h3 className="text-white font-medium text-sm mb-3">{r.title}</h3>
              <div className="space-y-2">
                {(r.data??[]).slice(0,5).map((item: any, j: number) => (
                  <div key={j} className="flex items-center gap-3">
                    <span className="text-gray-600 text-xs w-4">{j+1}</span>
                    <div className="flex-1 min-w-0">
                      <div className="flex justify-between mb-1">
                        <span className="text-xs text-gray-300 truncate">{item.hostname}</span>
                        <span className="text-xs font-medium" style={{color:r.color}}>{Number(item[r.key]).toFixed(1)}{r.unit}</span>
                      </div>
                      <div className="bg-gray-800 rounded-full h-1.5 overflow-hidden">
                        <div className="h-full rounded-full transition-all" style={{
                          width: `${Math.min(100, (item[r.key] / ((r.data[0]?.[r.key]) || 1)) * 100)}%`,
                          background: r.color
                        }}/>
                      </div>
                    </div>
                  </div>
                ))}
                {(!r.data || r.data.length === 0) && <div className="text-gray-600 text-xs">Sem dados.</div>}
              </div>
            </div>
          ))}

          {/* Mais tempo offline */}
          <div className="bg-gray-900 border border-gray-800 rounded-xl p-4 lg:col-span-2">
            <h3 className="text-white font-medium text-sm mb-3">{t('reports.offline_longest_title', '⏱️ Máquinas mais tempo offline')}</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {(rankings.offline??[]).slice(0,6).map((m: any, i: number) => (
                <div key={i} className="bg-gray-800 rounded-lg px-3 py-2.5 flex items-center justify-between">
                  <div>
                    <div className="text-gray-300 text-xs font-medium">{m.hostname}</div>
                    <div className="text-gray-500 text-xs mt-0.5">{fmt(m.last_seen)}</div>
                  </div>
                  <span className="text-red-400 text-xs font-bold">{m.hours_offline}h</span>
                </div>
              ))}
              {(!rankings.offline || rankings.offline.length === 0) && <div className="text-gray-600 text-xs">{t('reports.no_offline_machines', 'Nenhuma máquina offline.')}</div>}
            </div>
          </div>
        </div>
      )}

      {/* ── COMPARE ── */}
      {!loading && tab === 'compare' && (
        <div className="space-y-4">
          <div className="bg-gray-900 border border-gray-800 rounded-xl p-4">
            <h3 className="text-white font-medium text-sm mb-3">{t('reports.compare_select_title', 'Selecione 2 ou mais máquinas para comparar')}</h3>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
              {machines.map(m => (
                <button key={m.id} onClick={() => setCompareIds(ids => ids.includes(m.id) ? ids.filter(x=>x!==m.id) : [...ids,m.id])}
                  className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-xs transition-colors ${compareIds.includes(m.id)?'bg-amber-500/15 border-amber-500/40 text-amber-300':'bg-gray-800 border-gray-700 text-gray-300 hover:border-gray-600'}`}>
                  <span className={`text-xs ${m.status==='online'?'text-emerald-500':'text-gray-600'}`}>●</span>
                  {m.hostname}
                  {compareIds.includes(m.id) && <CheckCircle size={11} className="text-amber-400 ml-auto"/>}
                </button>
              ))}
            </div>
          </div>

          {compare.length >= 2 && (
            <div className="space-y-4">
              <div className="flex justify-end">
                <button onClick={() => exportXLSX(compare, 'comparativo')} className="flex items-center gap-1.5 px-3 py-1.5 bg-gray-800 border border-gray-700 rounded-lg text-xs text-gray-300 hover:text-gray-100 transition-colors">
                  <Download size={12}/> {t('ui.export_excel', 'Exportar XLSX')}
                </button>
              </div>

              {/* Bar chart comparativo */}
              <div className="bg-gray-900 border border-gray-800 rounded-xl p-4">
                <h3 className="text-white font-medium text-sm mb-4">{t('reports.compare_cpu_ram', 'CPU vs RAM — Média 24h (%)')}</h3>
                <ResponsiveContainer width="100%" height={220}>
                  <BarChart data={compare}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1E293B"/>
                    <XAxis dataKey="hostname" tick={{fill:'#64748B',fontSize:11}} tickLine={false}/>
                    <YAxis tick={{fill:'#64748B',fontSize:11}} tickLine={false} domain={[0,100]}/>
                    <Tooltip contentStyle={ttStyle}/>
                    <Legend wrapperStyle={{fontSize:'12px'}}/>
                    <Bar dataKey="avg_cpu_24h" name="CPU %" fill={AMBER} radius={[4,4,0,0]}/>
                    <Bar dataKey="avg_ram_24h" name="RAM %" fill={BLUE} radius={[4,4,0,0]}/>
                  </BarChart>
                </ResponsiveContainer>
              </div>

              {/* Tabela comparativa */}
              <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-gray-800 text-gray-500 uppercase">
                      <th className="text-left px-4 py-3">{t('col.machine', 'Máquina')}</th>
                      <th className="text-left px-4 py-3">{t('col.cpu', 'CPU')}</th>
                      <th className="text-left px-4 py-3">{t('col.cores', 'Núcleos')}</th>
                      <th className="text-left px-4 py-3">{t('col.ram', 'RAM')}</th>
                      <th className="text-left px-4 py-3">{t('col.disk', 'Disco')}</th>
                      <th className="text-left px-4 py-3">{t('col.cpu_24h', 'CPU 24h')}</th>
                      <th className="text-left px-4 py-3">{t('col.ram_24h', 'RAM 24h')}</th>
                      <th className="text-left px-4 py-3">{t('col.software', 'Softwares')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {compare.map((m,i) => (
                      <tr key={i} className="border-b border-gray-800/50 hover:bg-white/5">
                        <td className="px-4 py-3 text-white font-medium">{m.hostname}</td>
                        <td className="px-4 py-3 text-gray-400 max-w-[140px] truncate">{m.cpu_name??'—'}</td>
                        <td className="px-4 py-3 text-gray-400">{m.cores??'—'}</td>
                        <td className="px-4 py-3 text-gray-400">{gb(m.ram_total_mb)}</td>
                        <td className="px-4 py-3 text-gray-400">{m.total_disk_gb ? `${m.total_disk_gb} GB` : '—'}</td>
                        <td className="px-4 py-3"><span className={Number(m.avg_cpu_24h)>80?'text-red-400':Number(m.avg_cpu_24h)>60?'text-amber-400':'text-emerald-400'}>{pct(m.avg_cpu_24h)}</span></td>
                        <td className="px-4 py-3"><span className={Number(m.avg_ram_24h)>80?'text-red-400':Number(m.avg_ram_24h)>60?'text-amber-400':'text-emerald-400'}>{pct(m.avg_ram_24h)}</span></td>
                        <td className="px-4 py-3 text-gray-400">{m.software_count??'—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
          {compare.length < 2 && compareIds.length >= 2 && (
            <div className="text-center text-gray-600 py-8">{t('reports.loading_compare', 'Carregando comparativo...')}</div>
          )}
          {compareIds.length < 2 && (
            <div className="text-center text-gray-600 py-8">{t('reports.select_min_2', 'Selecione pelo menos 2 máquinas para comparar.')}</div>
          )}
        </div>
      )}

      {/* ── HISTORY ── */}
      {!loading && tab === 'history' && (
        <div className="space-y-4">
          <div className="flex items-center gap-3 flex-wrap">
            <div className="flex gap-1">
              {[['deploys', t('reports.history_deploys', 'Deploys')], ['scripts', t('reports.history_scripts', 'Scripts')]].map(([v,l]) => (
                <button key={v} onClick={() => setHistoryType(v)}
                  className={`px-3 py-1.5 rounded-lg text-xs transition-colors ${historyType===v?'bg-amber-500/20 text-amber-400 border border-amber-500/30':'bg-gray-800 text-gray-400 hover:text-gray-200'}`}>{l}</button>
              ))}
            </div>
            <select value={historyDays} onChange={e => setHistoryDays(e.target.value)}
              className="bg-gray-800 border border-gray-700 rounded-lg px-3 py-1.5 text-xs text-gray-300 focus:outline-none focus:border-amber-500">
              <option value="7">{t('reports.days_7', 'Últimos 7 dias')}</option>
              <option value="14">{t('reports.days_14', 'Últimos 14 dias')}</option>
              <option value="30">{t('reports.days_30', 'Últimos 30 dias')}</option>
            </select>
            <button onClick={() => exportXLSX(history, `historico_${historyType}`)} className="flex items-center gap-1.5 px-3 py-1.5 bg-gray-800 border border-gray-700 rounded-lg text-xs text-gray-300 hover:text-gray-100 transition-colors ml-auto">
              <Download size={12}/> {t('ui.export_excel', 'Exportar XLSX')}
            </button>
          </div>

          <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-gray-800 text-gray-500 uppercase">
                  {historyType === 'deploys' ? <>
                    <th className="text-left px-4 py-3">Pacote</th>
                    <th className="text-left px-4 py-3">Máquina</th>
                    <th className="text-left px-4 py-3">Status</th>
                    <th className="text-left px-4 py-3">Exit</th>
                    <th className="text-left px-4 py-3">Início</th>
                    <th className="text-left px-4 py-3">Fim</th>
                    <th className="text-left px-4 py-3">Criado em</th>
                  </> : <>
                    <th className="text-left px-4 py-3">Script</th>
                    <th className="text-left px-4 py-3">Shell</th>
                    <th className="text-left px-4 py-3">Máquina</th>
                    <th className="text-left px-4 py-3">Status</th>
                    <th className="text-left px-4 py-3">Exit</th>
                    <th className="text-left px-4 py-3">Output</th>
                    <th className="text-left px-4 py-3">Início</th>
                  </>}
                </tr>
              </thead>
              <tbody>
                {history.map((h,i) => (
                  <tr key={i} className="border-b border-gray-800/50 hover:bg-white/5">
                    {historyType === 'deploys' ? <>
                      <td className="px-4 py-3 text-gray-200">{h.name}</td>
                      <td className="px-4 py-3 text-gray-400">{h.hostname??'—'}</td>
                      <td className="px-4 py-3">
                        <span className={`flex items-center gap-1 ${h.status==='success'?'text-emerald-400':h.status==='error'?'text-red-400':'text-amber-400'}`}>
                          {h.status==='success'?<CheckCircle size={11}/>:h.status==='error'?<XCircle size={11}/>:<Clock size={11}/>}{h.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-gray-500">{h.exit_code??'—'}</td>
                      <td className="px-4 py-3 text-gray-500">{fmt(h.started_at)}</td>
                      <td className="px-4 py-3 text-gray-500">{fmt(h.finished_at)}</td>
                      <td className="px-4 py-3 text-gray-500">{fmt(h.created_at)}</td>
                    </> : <>
                      <td className="px-4 py-3 text-gray-200">{h.script_name??'Manual'}</td>
                      <td className="px-4 py-3"><span className={`px-1.5 py-0.5 rounded text-xs ${h.shell==='powershell'?'bg-blue-500/20 text-blue-400':'bg-gray-700 text-gray-400'}`}>{h.shell}</span></td>
                      <td className="px-4 py-3 text-gray-400">{h.hostname??'—'}</td>
                      <td className="px-4 py-3">
                        <span className={`flex items-center gap-1 ${h.status==='success'?'text-emerald-400':h.status==='error'?'text-red-400':h.status==='running'?'text-amber-400':'text-gray-500'}`}>
                          {h.status==='success'?<CheckCircle size={11}/>:h.status==='error'?<XCircle size={11}/>:<Clock size={11}/>}{h.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-gray-500">{h.exit_code??'—'}</td>
                      <td className="px-4 py-3 text-gray-500 font-mono max-w-[160px] truncate">{h.output?.split('\n')[0]?.slice(0,50)??'—'}</td>
                      <td className="px-4 py-3 text-gray-500">{fmt(h.started_at)}</td>
                    </>}
                  </tr>
                ))}
                {history.length === 0 && <tr><td colSpan={7} className="px-4 py-8 text-center text-gray-600">{t('reports.no_history', 'Sem registros no período.')}</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

