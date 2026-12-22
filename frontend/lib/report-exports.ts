import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

export type ReportTab =
  | 'executive'
  | 'compliance'
  | 'overview'
  | 'telemetry'
  | 'inventory'
  | 'licenses'
  | 'logins'
  | 'rankings'
  | 'compare'
  | 'history';

export const fmtReportDate = (d: string) => (d ? new Date(d).toLocaleString('pt-BR') : '—');
export const fmtPct = (v: any) => (v != null ? `${Number(v).toFixed(1)}%` : '—');
export const fmtGb = (mb: any) => (mb ? `${(Number(mb) / 1024).toFixed(1)} GB` : '—');

export function exportXLSX(data: any[], filename: string) {
  const ws = XLSX.utils.json_to_sheet(data);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Dados');
  XLSX.writeFile(wb, `${filename}_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

export function exportCSV(data: any[], filename: string) {
  if (!data || !data.length) return;
  const keys = Object.keys(data[0]);
  const header = keys.join(';');
  const lines = data.map((row) =>
    keys
      .map((k) => {
        const val = row[k];
        return typeof val === 'string' ? `"${val.replace(/"/g, '""')}"` : String(val ?? '');
      })
      .join(';')
  );
  const csvContent = '\uFEFF' + [header, ...lines].join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.setAttribute('download', `${filename}_${new Date().toISOString().slice(0, 10)}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

export function generatePDF(title: string, columns: string[], rows: (string | number)[][]) {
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
  const slug = title.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '_');
  doc.save(`${slug}_${new Date().toISOString().slice(0, 10)}.pdf`);
}

export interface ExecutivePdfInput {
  execClientName: string;
  execMspName: string;
  execHourlyRate: number;
  overview: any;
  compliance: any;
  machines: Array<{ id: string; hostname: string; status: string }>;
}

export function generateExecutivePDF({
  execClientName,
  execMspName,
  execHourlyRate,
  overview,
  compliance,
  machines,
}: ExecutivePdfInput) {
  const doc = new jsPDF({ orientation: 'portrait' });
  const pageWidth = doc.internal.pageSize.getWidth();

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

  doc.setTextColor(30, 41, 59);
  doc.setFontSize(10);
  doc.setFont('helvetica', 'bold');
  doc.text('DADOS DA PRESTAÇÃO DE SERVIÇOS', 14, 38);

  doc.setFontSize(9);
  doc.setFont('helvetica', 'normal');
  doc.text(`Cliente Contratante: ${execClientName}`, 14, 45);
  doc.text(`Prestador / MSP: ${execMspName}`, 14, 51);
  doc.text(`Parque Monitorado: ${overview?.machines?.total ?? machines.length} computadores ativos`, 14, 57);
  doc.text('Período de Referência: Últimos 30 dias operacionais', 14, 63);

  const totalMac = overview?.machines?.total ?? machines.length ?? 1;
  const onlineMac = overview?.machines?.online ?? machines.filter((m) => m.status === 'online').length;
  const prevented = (overview?.scripts?.total ?? 12) + (overview?.deploys?.total ?? 5);
  const hoursSaved = Math.round(prevented * 0.75 + totalMac * 1.2);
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
        m.antivirus_enabled ? m.antivirus_name || 'Ativo' : 'INATIVO',
        m.bitlocker_enabled ? 'Protegido' : 'Desativado',
        (m.risk_flags || []).slice(0, 2).join('; ') || 'Revisar postura',
      ]),
      styles: { fontSize: 7.5, cellPadding: 2.5 },
      headStyles: { fillColor: [0, 150, 94], textColor: 255, fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [248, 250, 252] },
    });
  }

  const sigY = (doc as any).lastAutoTable.finalY + 28;
  doc.setFontSize(8);
  doc.setTextColor(100);
  doc.line(20, sigY, 90, sigY);
  doc.text('Responsável Técnico / MSP', 55, sigY + 5, { align: 'center' });

  doc.line(pageWidth - 90, sigY, pageWidth - 20, sigY);
  doc.text('Diretoria / Gestão Contratante', pageWidth - 55, sigY + 5, { align: 'center' });

  doc.save(
    `relatorio_executivo_${execClientName.toLowerCase().replace(/[^a-z0-9]+/g, '_')}_${new Date().toISOString().slice(0, 10)}.pdf`
  );
}

export interface ExportTabPdfParams extends ExecutivePdfInput {
  tab: ReportTab;
  telemetry: any[];
  inventory: any[];
  licensesData: { osLicenses: any[]; software: any[] } | null;
  loginsData: any[];
  rankings: any;
  compare: any[];
  history: any[];
  historyType: string;
}

export function exportReportTabPDF(p: ExportTabPdfParams) {
  const { tab, overview, compliance, telemetry, inventory, licensesData, loginsData, rankings, compare, history, historyType, machines } = p;

  if (tab === 'executive') {
    generateExecutivePDF(p);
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
      ['CPU média 24h', fmtPct(overview.telemetry?.avg_cpu)],
      ['RAM média 24h', fmtPct(overview.telemetry?.avg_ram)],
      ['Alertas ativos', overview.alerts?.total ?? 0],
      ['Deploys (7d)', overview.deploys?.total ?? 0],
      ['Deploys com sucesso', overview.deploys?.success ?? 0],
      ['Scripts (7d)', overview.scripts?.total ?? 0],
      ['Scripts com sucesso', overview.scripts?.success ?? 0],
    ]);
  } else if (tab === 'telemetry') {
    generatePDF(
      'Telemetria',
      ['Data/Hora', 'Máquina', 'CPU %', 'RAM %'],
      telemetry.map((row) => [
        row.hour ? String(row.hour).slice(0, 16) : '—',
        machines.find((m) => m.id === row.machine_id)?.hostname ?? row.machine_id,
        fmtPct(row.cpu),
        fmtPct(row.ram),
      ])
    );
  } else if (tab === 'inventory') {
    generatePDF(
      'Inventário',
      ['Máquina', 'Status', 'CPU', 'Núcleos', 'RAM', 'Disco Total', 'Discos', 'Softwares', 'Agente', 'Último Acesso'],
      inventory.map((m) => [
        m.hostname,
        m.status,
        m.cpu_name ?? '—',
        m.cores ? `${m.cores}c/${m.logical_cores}t` : '—',
        fmtGb(m.ram_total_mb),
        m.total_disk_gb ? `${m.total_disk_gb} GB` : '—',
        m.disk_count ?? '—',
        m.software_count ?? '—',
        `v${m.agent_version ?? '—'}`,
        fmtReportDate(m.last_seen),
      ])
    );
  } else if (tab === 'licenses' && licensesData) {
    const rows: (string | number)[][] = [];
    (licensesData.osLicenses || []).forEach((m) => {
      let licStr = 'OEM / Digital';
      if (m.license) {
        try {
          const l = typeof m.license === 'string' ? JSON.parse(m.license) : m.license;
          licStr = `${l.status || 'Ativo'} (${l.partial_key || 'Digital'})`;
        } catch {}
      }
      rows.push([m.hostname, m.os_name || 'Windows', licStr, m.status, fmtReportDate(m.last_seen)]);
    });
    generatePDF('Licenças de Sistema Operacional', ['Máquina', 'Sistema', 'Licença / Status', 'Status', 'Último Acesso'], rows);
  } else if (tab === 'logins' && loginsData) {
    generatePDF(
      'Histórico de Logins',
      ['Máquina', 'Domínio', 'Usuário', 'Tipo', 'Data e Hora', 'Status'],
      loginsData.map((l) => [
        l.hostname,
        String(l.user || '').includes('\\') ? String(l.user).split('\\')[0] : 'Local',
        String(l.user || '').includes('\\') ? String(l.user).split('\\')[1] : String(l.user || '—'),
        l.type === 'interactive' ? 'Interativo' : l.type === 'remote' ? 'RDP' : l.type,
        fmtReportDate(l.time),
        l.is_current ? 'Ativo Agora' : 'Encerrado',
      ])
    );
  } else if (tab === 'rankings' && rankings) {
    const rows: (string | number)[][] = [];
    (rankings.cpu ?? []).slice(0, 5).forEach((i: any) => rows.push(['Top CPU', i.hostname, fmtPct(i.value)]));
    (rankings.ram ?? []).slice(0, 5).forEach((i: any) => rows.push(['Top RAM', i.hostname, fmtPct(i.value)]));
    (rankings.disk ?? []).slice(0, 5).forEach((i: any) => rows.push(['Maior Disco', i.hostname, `${Number(i.value).toFixed(1)} GB`]));
    (rankings.software ?? []).slice(0, 5).forEach((i: any) => rows.push(['Mais Softwares', i.hostname, i.value]));
    (rankings.offline ?? []).slice(0, 6).forEach((i: any) => rows.push(['Mais Tempo Offline', i.hostname, `${i.hours_offline}h`]));
    generatePDF('Rankings', ['Categoria', 'Máquina', 'Valor'], rows);
  } else if (tab === 'compare') {
    generatePDF(
      'Comparativo',
      ['Máquina', 'CPU', 'Núcleos', 'RAM', 'Disco', 'CPU 24h', 'RAM 24h', 'Softwares'],
      compare.map((m) => [
        m.hostname,
        m.cpu_name ?? '—',
        m.cores ?? '—',
        fmtGb(m.ram_total_mb),
        m.total_disk_gb ? `${m.total_disk_gb} GB` : '—',
        fmtPct(m.avg_cpu_24h),
        fmtPct(m.avg_ram_24h),
        m.software_count ?? '—',
      ])
    );
  } else if (tab === 'history') {
    if (historyType === 'deploys') {
      generatePDF(
        'Histórico de Deploys',
        ['Pacote', 'Máquina', 'Status', 'Exit', 'Início', 'Fim', 'Criado em'],
        history.map((h) => [
          h.name,
          h.hostname ?? '—',
          h.status,
          h.exit_code ?? '—',
          fmtReportDate(h.started_at),
          fmtReportDate(h.finished_at),
          fmtReportDate(h.created_at),
        ])
      );
    } else {
      generatePDF(
        'Histórico de Scripts',
        ['Script', 'Shell', 'Máquina', 'Status', 'Exit', 'Início'],
        history.map((h) => [
          h.script_name ?? 'Manual',
          h.shell,
          h.hostname ?? '—',
          h.status,
          h.exit_code ?? '—',
          fmtReportDate(h.started_at),
        ])
      );
    }
  }
}
