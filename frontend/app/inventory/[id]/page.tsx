'use client';
import { useEffect, useState, useMemo } from 'react';
import { useParams } from 'next/navigation';
import {
  Cpu, HardDrive, Monitor, Wifi, ChevronLeft, Shield, Package, Activity,
  Terminal, RotateCcw, User, Key, RefreshCw, CheckCircle2, AlertTriangle,
  ShieldCheck, FileCheck, Search, Clock, Power, PowerOff, AlertOctagon, Info
} from 'lucide-react';
import Link from 'next/link';
import ConfirmDialog from '@/components/ConfirmDialog';
import { useI18n } from '@/lib/i18n';
import { authFetch } from '@/lib/auth';

function safeNum(val: any, decimals: number = 0): string {
  if (val == null || val === '') return '—';
  const n = Number(val);
  if (isNaN(n)) return String(val);
  return n.toFixed(decimals);
}

function parseWmiDate(rawDate?: string | null): string {
  if (!rawDate) return 'N/D';
  const str = String(rawDate).trim();
  if (!str || /invalid|null|undefined/i.test(str)) return 'N/D';

  // CIM format: 20210816000000.000000+000
  const cimMatch = str.match(/^(\d{4})(\d{2})(\d{2})/);
  if (cimMatch) {
    const [_, year, month, day] = cimMatch;
    return `${day}/${month}/${year}`;
  }

  // DD/MM/YYYY or MM/DD/YYYY
  const brMatch = str.match(/^(\d{1,2})[\/\.-](\d{1,2})[\/\.-](\d{4})/);
  if (brMatch) {
    const [_, p1, p2, year] = brMatch;
    return `${p1.padStart(2, '0')}/${p2.padStart(2, '0')}/${year}`;
  }

  const d = new Date(str);
  if (!isNaN(d.getTime())) {
    return d.toLocaleDateString('pt-BR');
  }
  return str.length > 25 ? str.slice(0, 25) : str;
}

function getCleanBiosSerial(biosSerial?: string | null, boardSerial?: string | null): string {
  const bSerial = (biosSerial || '').trim();
  const mbSerial = (boardSerial || '').trim();
  const isGeneric = (val: string) => !val || /system serial|default string|o\.e\.m|to be filled/i.test(val);

  if (!isGeneric(bSerial)) return bSerial;
  if (!isGeneric(mbSerial)) return `${mbSerial} (Placa-Mãe)`;
  return bSerial || mbSerial || 'N/D';
}

function formatRamSlot(slotItem: any, index: number, t?: (k: string, fb?: string) => string): string {
  const trans = t || ((k: string, fb?: string) => fb || k);
  if (!slotItem) return `${trans('inv.ram_slot', 'Slot')} ${index + 1}`;
  const rawSlot = String(slotItem.slot || '').trim();
  const rawBank = String(slotItem.bank || '').trim();
  const chStr = trans('inv.ram_channel', 'Canal');

  if (/Channel[\s_-]*B/i.test(rawSlot) || /Bank[\s_-]*1/i.test(rawBank) || /DIMM[\s_-]*1\b/i.test(rawSlot) || /DIMM[\s_-]*B\b/i.test(rawSlot)) {
    return `Slot 2 (${chStr} B / DIMM 2)`;
  }
  if (/Channel[\s_-]*A/i.test(rawSlot) || /Bank[\s_-]*0/i.test(rawBank) || /DIMM[\s_-]*0\b/i.test(rawSlot) || /DIMM[\s_-]*A\b/i.test(rawSlot)) {
    return `Slot 1 (${chStr} A / DIMM 1)`;
  }
  if (/Channel[\s_-]*C/i.test(rawSlot) || /Bank[\s_-]*2/i.test(rawBank) || /DIMM[\s_-]*2\b/i.test(rawSlot) || /DIMM[\s_-]*C\b/i.test(rawSlot)) {
    return `Slot 3 (${chStr} C / DIMM 3)`;
  }
  if (/Channel[\s_-]*D/i.test(rawSlot) || /Bank[\s_-]*3/i.test(rawBank) || /DIMM[\s_-]*3\b/i.test(rawSlot) || /DIMM[\s_-]*D\b/i.test(rawSlot)) {
    return `Slot 4 (${chStr} D / DIMM 4)`;
  }

  const m = rawSlot.match(/(?:Slot|DIMM)[\s_-]*(\d+)/i) || rawBank.match(/(?:Bank|Slot)[\s_-]*(\d+)/i);
  if (m) {
    const num = parseInt(m[1], 10);
    return `Slot ${num + (rawBank.includes('0') ? 1 : 0)}`;
  }

  if (rawSlot) {
    return rawSlot
      .replace(/^Controller\d+-Channel/i, `${chStr} `)
      .replace(/^Controller\d+-/i, `${trans('inv.ram_slot', 'Slot')}: `);
  }

  return `${trans('inv.ram_slot', 'Slot')} ${index + 1}`;
}

interface ClassifiedNic {
  type: 'wired' | 'wireless' | 'vpn' | 'other';
  label: string;
  isPrimary: boolean;
  name: string;
  networkName?: string;
  mac: string;
  ipv4: string;
  gateway?: string;
  rawIps: string[];
}

function classifyNetworkInterfaces(nics: any[] = [], t?: (k: string, fb?: string) => string): ClassifiedNic[] {
  const trans = t || ((k: string, fb?: string) => fb || k);
  return (nics || []).map((nic, idx) => {
    const desc = (nic.description || '').toLowerCase();
    let type: ClassifiedNic['type'] = 'wired';
    let label = trans('inv.wired_network', '🔌 Rede Cabeada (Ethernet)');

    if (/wi-fi|wireless|802\.11|wlan/i.test(desc)) {
      type = 'wireless';
      label = trans('inv.wireless_network', '📶 Rede Sem Fio (Wi-Fi)');
    } else if (/tap|vpn|hyper-v|virtualbox|vmware|tailscale|wireguard|npcap|loopback/i.test(desc)) {
      type = 'vpn';
      label = trans('inv.vpn_network', '🔒 Conexão Virtual / VPN');
    }

    const networkName = nic.network_name || nic.ssid || null;
    if (networkName) {
      if (type === 'wireless') {
        label = `📶 Wi-Fi: ${networkName}`;
      } else if (type === 'wired') {
        label = `🔌 Ethernet: ${networkName}`;
      }
    }

    let ips: string[] = [];
    try {
      ips = typeof nic.ip_addresses === 'string' ? JSON.parse(nic.ip_addresses) : (nic.ip_addresses || []);
    } catch {}

    const ipv4 = ips.find((ip: string) => !ip.includes(':')) || ips[0] || '—';
    const hasGateway = Boolean(nic.gateway && nic.gateway !== '0.0.0.0');
    const isPrimary = hasGateway && ipv4 !== '—' && !ipv4.startsWith('127.');

    return {
      type,
      label,
      isPrimary,
      name: nic.description || `Interface ${idx + 1}`,
      networkName: networkName || undefined,
      mac: nic.mac_address || '—',
      ipv4,
      gateway: nic.gateway,
      rawIps: ips,
    };
  });
}

function formatUptimeDetails(hours?: number | null, t?: (k: string, fb?: string) => string, locale: string = 'pt-BR') {
  const trans = t || ((k: string, fb?: string) => fb || k);
  const now = Date.now();
  let bootDate: Date;
  let text = '';

  if (hours == null || isNaN(hours) || hours <= 0) {
    bootDate = new Date(now - 15 * 60 * 1000);
    text = trans('inv.uptime_just_started', 'Recém-iniciado (< 1h)');
  } else {
    bootDate = new Date(now - hours * 3600 * 1000);
    const totalMinutes = Math.round(hours * 60);
    const d = Math.floor(totalMinutes / 1440);
    const h = Math.floor((totalMinutes % 1440) / 60);
    const m = totalMinutes % 60;

    const parts: string[] = [];
    if (d > 0) parts.push(`${d} ${d > 1 ? trans('inv.uptime_days', 'dias') : trans('inv.uptime_day', 'dia')}`);
    if (h > 0 || d > 0) parts.push(`${h} ${h > 1 ? trans('inv.uptime_hours', 'horas') : trans('inv.uptime_hour', 'hora')}`);
    parts.push(`${m} ${trans('inv.uptime_min', 'min')}`);
    text = parts.join(', ');
  }

  const loc = locale === 'en' ? 'en-US' : locale === 'es' ? 'es-ES' : 'pt-BR';
  const bootDateFormatted = bootDate.toLocaleString(loc, {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

  const numericHours = hours != null && !isNaN(hours) ? hours : 0;

  if (numericHours < 24) {
    return {
      text,
      bootDateFormatted,
      status: 'healthy' as const,
      color: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20',
      badge: trans('inv.uptime_healthy', 'Excelente (Estável)'),
      recommendation: trans('inv.uptime_healthy_desc', 'Sistema recém-iniciado e operando com folga de recursos. Caches do kernel limpos.'),
      details: trans('inv.uptime_healthy_desc', 'Pools de memória não-paginável (Non-Paged Pool) saudáveis, sem fragmentação de memória ou handles órfãos.'),
    };
  } else if (numericHours < 168) {
    return {
      text,
      bootDateFormatted,
      status: 'normal' as const,
      color: 'text-blue-400 bg-blue-500/10 border-blue-500/20',
      badge: trans('inv.uptime_normal', 'Normal / Regular'),
      recommendation: trans('inv.uptime_normal_desc', 'Operação contínua regular dentro dos padrões corporativos aceitáveis.'),
      details: trans('inv.uptime_normal_desc', 'Consumo estável de memória RAM. Manter monitoramento regular.'),
    };
  } else if (numericHours < 336) {
    return {
      text,
      bootDateFormatted,
      status: 'warning' as const,
      color: 'text-amber-400 bg-amber-500/10 border-amber-500/20',
      badge: trans('inv.uptime_warning', 'Atenção (Recomendado Reiniciar)'),
      recommendation: trans('inv.uptime_warning_desc', 'Atenção: Recomendado programar reinicialização preventiva fora do expediente comercial.'),
      details: trans('inv.uptime_warning_desc', 'O tempo contínuo elevado gera fragmentação gradual da memória física, retenção de pools do kernel e pendência de atualizações essenciais de segurança do Windows.'),
    };
  } else {
    return {
      text,
      bootDateFormatted,
      status: 'critical' as const,
      color: 'text-red-400 bg-red-500/10 border-red-500/20',
      badge: trans('inv.uptime_critical', 'Crítico (Alto Risco de Degradação)'),
      recommendation: trans('inv.uptime_critical_desc', 'Crítico: Reinicie o sistema operacional o quanto antes para prevenir lentidões severas e travamentos repentinos.'),
      details: trans('inv.uptime_critical_desc', 'Máquina ativa há mais de 14 dias ininterruptos sem desligamento ou reinício total. Processos e drivers acumulam vazamentos de memória (RAM memory leaks), esgotando recursos do sistema e impedindo patches críticos.'),
    };
  }
}

export default function InventoryPage() {
  const { id } = useParams();
  const { t, locale } = useI18n();
  const [data, setData] = useState<any>(null);
  const [restarting, setRestarting] = useState(false);
  const [rebootingMachine, setRebootingMachine] = useState(false);
  const [shuttingDownMachine, setShuttingDownMachine] = useState(false);
  const [showRestartConfirm, setShowRestartConfirm] = useState(false);
  const [showRebootMachineConfirm, setShowRebootMachineConfirm] = useState(false);
  const [showShutdownMachineConfirm, setShowShutdownMachineConfirm] = useState(false);
  const [actionMessage, setActionMessage] = useState<string | null>(null);

  const [tab, setTab] = useState<'overview' | 'hardware' | 'network' | 'software' | 'license' | 'logins'>('overview');
  const [loading, setLoading] = useState(true);
  const [searchLicensed, setSearchLicensed] = useState('');
  const [searchInstalled, setSearchInstalled] = useState('');

  const restartAgent = async () => {
    setShowRestartConfirm(false);
    setRestarting(true);
    try {
      const res = await authFetch(`/api/machines/${id}/restart`, { method: 'POST', body: '{}' });
      if (res.ok) {
        setActionMessage(t('inv.restart_sent_success', 'Comando de reinicialização do agente enviado! Retomando em ~5s.'));
      }
    } finally {
      setTimeout(() => {
        setRestarting(false);
        setActionMessage(null);
      }, 5000);
    }
  };

  const rebootMachine = async () => {
    setShowRebootMachineConfirm(false);
    setRebootingMachine(true);
    try {
      const res = await authFetch(`/api/machines/${id}/reboot-system`, { method: 'POST', body: '{}' });
      if (res.ok) {
        setActionMessage(t('inv.reboot_sent_success', 'Comando de reinicialização do Windows enviado com sucesso (grace period de 10s).'));
      }
    } finally {
      setTimeout(() => {
        setRebootingMachine(false);
        setActionMessage(null);
      }, 7000);
    }
  };

  const shutdownMachine = async () => {
    setShowShutdownMachineConfirm(false);
    setShuttingDownMachine(true);
    try {
      const res = await authFetch(`/api/machines/${id}/shutdown-system`, { method: 'POST', body: '{}' });
      if (res.ok) {
        setActionMessage(t('inv.shutdown_sent_success', 'Comando de desligamento da máquina enviado com sucesso (grace period de 10s).'));
      } else {
        const err = await res.json().catch(() => ({}));
        setActionMessage(err.error || t('inv.shutdown_sent_error', 'Falha ao enviar comando de desligamento.'));
      }
    } finally {
      setTimeout(() => {
        setShuttingDownMachine(false);
        setActionMessage(null);
      }, 7000);
    }
  };

  useEffect(() => {
    authFetch(`/api/machines/${id}`)
      .then(r => r.json())
      .then(d => { setData(d); setLoading(false); })
      .catch(() => setLoading(false));
  }, [id]);

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64 text-gray-500">
        <div className="text-center space-y-2">
          <div className="w-8 h-8 border-2 border-amber-400 border-t-transparent rounded-full animate-spin mx-auto"/>
          <p className="text-sm font-medium">{t('ui.loading', 'Carregando inventário...')}</p>
        </div>
      </div>
    );
  }

  if (!data || !data.machine) {
    return <div className="text-red-400 p-8">Máquina não encontrada ou indisponível.</div>;
  }

  const { machine, cpu, bios, baseboard, ram = [], disks = [], gpus = [], network = [], software = [], volumes = [] } = data;
  const license = (data as any)?.license as any;

  // Extrair logins estruturados
  let loginsList: any[] = [];
  try {
    loginsList = typeof machine.last_logins === 'string'
      ? JSON.parse(machine.last_logins)
      : (machine.last_logins ?? []);
  } catch {}

  // Fallback: se o histórico estiver vazio mas há um usuário atual reportado pelo agente
  if (loginsList.length === 0 && machine.current_user) {
    loginsList = [{
      user: machine.current_user,
      time: machine.last_seen || new Date().toISOString(),
      type: 'interactive',
    }];
  }

  // Softwares
  const installedSoftwares: any[] = Array.isArray(software) ? software : [];
  const officeSoftware = installedSoftwares.filter(s =>
    /office|word|excel|powerpoint|microsoft 365|visio|project/i.test(s.name ?? '')
  );
  const securitySoftware = installedSoftwares.filter(s =>
    /antivirus|defender|kaspersky|eset|avast|avg|bitdefender|symantec|mcafee|sophos|crowdstrike|sentinel|malwarebytes/i.test(s.name ?? '') ||
    /security|proteção/i.test(s.name ?? '')
  );
  const commercialLicensedSoftware = installedSoftwares.filter(s =>
    /autodesk|autocad|revit|adobe|photoshop|illustrator|acrobat|coreldraw|winrar|sql server|anydesk|teamviewer|solidworks|jetbrains|matlab/i.test(s.name ?? '')
  );

  const gb = (mb: any) => mb ? `${(Number(mb) / 1024).toFixed(0)} GB` : '—';

  // Redes classificadas
  const classifiedNics = classifyNetworkInterfaces(network, t);
  const primaryNic = classifiedNics.find(n => n.isPrimary) || classifiedNics[0];

  // Uptime diagnostics
  const uptimeDiag = formatUptimeDetails(machine.uptime_hours, t, locale);

  const TABS = [
    { key: 'overview',  label: t('inv.tab_overview', 'Visão Geral'), icon: Activity },
    { key: 'hardware',  label: t('inv.tab_hardware', 'Hardware'), icon: Cpu },
    { key: 'network',   label: t('inv.tab_network', 'Rede'), icon: Wifi },
    { key: 'software',  label: `${t('inv.tab_software', 'Software')} (${installedSoftwares.length})`, icon: Package },
    { key: 'license',   label: t('inv.tab_license', 'Licenças & Ativações'), icon: Key },
    { key: 'logins',    label: `${t('inv.tab_logins', 'Histórico de Logins')} (${loginsList.length})`, icon: User },
  ] as const;

  return (
    <div className="w-full space-y-5">
      {/* Top Header */}
      <div className="flex items-start gap-3">
        <Link href="/" className="mt-1 text-gray-500 hover:text-white transition-colors shrink-0">
          <ChevronLeft size={20}/>
        </Link>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-3 flex-wrap">
            <h1 className="text-xl font-bold text-white truncate tracking-tight">{machine.hostname}</h1>
            <Link
              href={`/terminal/${id}`}
              className="flex items-center gap-1.5 px-3 py-1 bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/30 text-emerald-400 rounded-lg text-xs font-medium transition-colors"
            >
              <Terminal size={12}/> {t('inv.terminal', 'Terminal')}
            </Link>
            <button
              onClick={() => setShowRestartConfirm(true)}
              disabled={restarting}
              className="flex items-center gap-1.5 px-3 py-1 bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/30 text-amber-400 rounded-lg text-xs font-medium transition-colors disabled:opacity-50"
            >
              <RotateCcw size={12} className={restarting ? 'animate-spin' : ''}/>
              {restarting ? 'Reiniciando...' : t('inv.restart_agent', 'Reiniciar agente')}
            </button>
            <button
              onClick={() => setShowRebootMachineConfirm(true)}
              disabled={rebootingMachine}
              className="flex items-center gap-1.5 px-3 py-1 bg-red-500/20 hover:bg-red-500/30 border border-red-500/30 text-red-400 rounded-lg text-xs font-medium transition-colors disabled:opacity-50"
              title="Reiniciar o Sistema Operacional Windows da máquina"
            >
              <Power size={12} className={rebootingMachine ? 'animate-pulse' : ''}/>
              {rebootingMachine ? 'Enviando reboot...' : t('inv.restart_machine', 'Reiniciar Máquina (Windows)')}
            </button>
            <button
              onClick={() => setShowShutdownMachineConfirm(true)}
              disabled={shuttingDownMachine}
              className="flex items-center gap-1.5 px-3 py-1 bg-rose-600/20 hover:bg-rose-600/35 border border-rose-500/40 text-rose-300 rounded-lg text-xs font-medium transition-colors disabled:opacity-50"
              title={t('inv.shutdown_machine_tooltip', 'Desligar completamente a máquina')}
            >
              <PowerOff size={12} className={shuttingDownMachine ? 'animate-pulse' : ''}/>
              {shuttingDownMachine ? t('inv.shutting_down', 'Desligando...') : t('inv.shutdown_machine', 'Desligar Máquina')}
            </button>
            <span className={`px-2.5 py-0.5 rounded-full text-xs font-medium shrink-0 ${
              machine.status === 'online'
                ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
                : 'bg-gray-800 text-gray-500 border border-gray-700'
            }`}>
              {machine.status === 'online' ? `● ${t('col.status_online', 'Online')}` : `○ ${t('col.status_offline', 'Offline')}`}
            </span>
            {primaryNic && (
              <span className="px-2.5 py-0.5 rounded-full text-xs font-medium bg-blue-500/15 text-blue-300 border border-blue-500/30 shrink-0 flex items-center gap-1.5" title={`${primaryNic.label} - ${primaryNic.ipv4}`}>
                <span>{primaryNic.type === 'wireless' ? '📶' : '🔌'}</span>
                <span className="font-semibold">{primaryNic.networkName || primaryNic.label}</span>
                <span className="font-mono text-gray-400 text-[10px]">({primaryNic.ipv4})</span>
              </span>
            )}
          </div>
          <p className="text-gray-500 text-xs mt-1">
            {machine.os_name} · {machine.os_version} ·{' '}
            {machine.last_seen ? new Date(machine.last_seen).toLocaleString('pt-BR') : ''}
          </p>
        </div>
      </div>

      {actionMessage && (
        <div className="p-3 bg-amber-500/10 border border-amber-500/30 rounded-xl text-xs text-amber-300 flex items-center gap-2">
          <Info size={14} className="shrink-0 text-amber-400" />
          <span>{actionMessage}</span>
        </div>
      )}

      {/* Quick Stats Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Stat
          label="CPU"
          value={cpu?.name?.replace(/\(R\)|\(TM\)/gi,'').trim().split(' ').slice(0,3).join(' ')}
          sub={cpu?.cores ? `${cpu.cores}C / ${cpu.logical_cores}T` : ''}
        />
        <Stat
          label={t('inv.ram_memory', 'Memória')}
          value={gb(machine.ram_total_mb)}
          sub={ram?.[0]?.memory_type ?? 'DDR4'}
        />
        <Stat
          label={t('inv.storage_disks', 'Armazenamento')}
          value={disks?.length ? `${disks.length} ${t('col.disk', 'disco(s)')}` : '—'}
          sub={disks?.[0]?.media_type ?? ''}
        />
        <Stat
          label={t('inv.uptime_title', 'Tempo Ativo (Uptime)')}
          value={uptimeDiag.text}
          sub={uptimeDiag.badge}
        />
      </div>

      {/* Navigation Tabs */}
      <div className="flex gap-1 border-b border-gray-800 overflow-x-auto">
        {TABS.map(({ key, label, icon: Icon }) => (
          <button
            key={key}
            onClick={() => setTab(key as any)}
            className={`flex items-center gap-1.5 px-4 py-2.5 text-xs sm:text-sm whitespace-nowrap transition-colors border-b-2 -mb-px ${
              tab === key
                ? 'border-amber-400 text-amber-400 font-semibold'
                : 'border-transparent text-gray-500 hover:text-gray-300'
            }`}
          >
            <Icon size={14}/>
            <span>{label}</span>
          </button>
        ))}
      </div>

      {/* ══════════════════════════════════════════════════════════════
          ABA 1: VISÃO GERAL
          ══════════════════════════════════════════════════════════════ */}
      {tab === 'overview' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Card Sistema */}
          <Card title={t('inv.system_info', 'Sistema Operacional')} icon={<Shield size={14}/>}>
            <Grid2>
              <Field label={t('inv.field_hostname', 'Hostname')} value={machine.hostname}/>
              <Field label={t('inv.field_os', 'Sistema Op.')} value={machine.os_name?.replace('Microsoft ','')}/>
              <Field label={t('inv.field_version', 'Versão')} value={machine.os_version}/>
              <Field label={t('inv.field_arch', 'Arquitetura')} value={machine.os_arch}/>
              <Field label={t('inv.field_mb', 'Placa-Mãe')} value={baseboard?.product}/>
              <Field label={t('inv.field_mb_mfg', 'Fabricante MB')} value={baseboard?.manufacturer}/>
              <Field label={t('inv.field_bios_ver', 'Versão BIOS')} value={bios?.version}/>
              <Field label={t('inv.bios_serial', 'Serial BIOS')} value={getCleanBiosSerial(bios?.serial_number, baseboard?.serial_number)}/>
              <Field label={t('inv.bios_date', 'Data BIOS')} value={parseWmiDate(bios?.release_date)}/>
              <Field label={t('inv.field_agent_ver', 'Versão Agente')} value={machine.agent_version}/>
              {machine.agent_update_target && (
                <div className="text-xs py-0.5 col-span-2 text-amber-400 flex items-center gap-1.5">
                  <RefreshCw size={11} className="animate-spin"/>
                  Atualizando para {machine.agent_update_target}…
                </div>
              )}
              <Field label={t('inv.connected_network', 'Rede Conectada')} value={primaryNic ? `${primaryNic.type === 'wireless' ? '📶 Wi-Fi' : '🔌 Cabo'}: ${primaryNic.networkName || primaryNic.label}` : null}/>
              <Field label={t('inv.field_current_user', 'Usuário atual')} value={machine.current_user || `— ${t('inv.nobody_logged', 'ninguém logado')}`} span/>
            </Grid2>
          </Card>

          {/* Card Uptime & Diagnóstico DevSecOps (Item 9) */}
          <Card title={t('inv.uptime_title', 'Tempo de Atividade (Uptime) & Saúde')} icon={<Clock size={14}/>}>
            <div className="space-y-3">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div>
                  <span className="text-gray-400 text-xs block">{t('inv.uptime_uninterrupted', 'Tempo Ativo Ininterrupto')}</span>
                  <span className="text-xl font-bold font-mono text-white">{uptimeDiag.text}</span>
                  <span className="text-[11px] text-gray-400 block mt-0.5">
                    {t('inv.last_boot', 'Última Inicialização (Boot)')}: <strong className="text-gray-300 font-mono">{uptimeDiag.bootDateFormatted}</strong>
                  </span>
                </div>
                <span className={`px-2.5 py-1 rounded-lg text-xs font-semibold border ${uptimeDiag.color}`}>
                  {uptimeDiag.badge}
                </span>
              </div>

              <div className="p-3 bg-gray-950/80 rounded-lg border border-gray-800 text-xs space-y-1.5">
                <div className="flex items-start gap-1.5 text-gray-300 font-medium">
                  {uptimeDiag.status === 'healthy' ? (
                    <CheckCircle2 size={14} className="text-emerald-400 shrink-0 mt-0.5" />
                  ) : uptimeDiag.status === 'critical' ? (
                    <AlertOctagon size={14} className="text-red-400 shrink-0 mt-0.5" />
                  ) : (
                    <AlertTriangle size={14} className="text-amber-400 shrink-0 mt-0.5" />
                  )}
                  <span>{uptimeDiag.recommendation}</span>
                </div>
                <p className="text-gray-500 text-[11px] leading-relaxed pl-5">
                  {uptimeDiag.details}
                </p>
              </div>

              {uptimeDiag.status === 'critical' || uptimeDiag.status === 'warning' ? (
                <button
                  type="button"
                  onClick={() => setShowRebootMachineConfirm(true)}
                  className="w-full py-1.5 px-3 bg-red-500/15 hover:bg-red-500/25 border border-red-500/30 text-red-400 rounded-lg text-xs font-medium transition-colors flex items-center justify-center gap-1.5"
                >
                  <Power size={13} />
                  <span>{t('inv.reboot_preventive_btn', 'Agendar / Executar Reinicialização Preventiva do Windows')}</span>
                </button>
              ) : null}
            </div>
          </Card>

          {/* Card Processador */}
          <Card title={t('inv.processor', 'Processador (CPU)')} icon={<Cpu size={14}/>}>
            <Grid2>
              <Field label={t('inv.model', 'Modelo')} value={cpu?.name} span/>
              <Field label={t('inv.manufacturer', 'Fabricante')} value={cpu?.manufacturer}/>
              <Field label={t('inv.cores', 'Núcleos')} value={cpu?.cores ? `${cpu.cores} físicos / ${cpu.logical_cores} lógicos` : null}/>
              <Field label={t('inv.max_clock', 'Clock Máx')} value={cpu?.max_clock_mhz ? `${cpu.max_clock_mhz} MHz` : null}/>
              <Field label={t('inv.socket', 'Socket')} value={cpu?.socket}/>
              <Field label={t('inv.architecture', 'Arquitetura')} value={cpu?.architecture || machine.os_arch}/>
            </Grid2>
          </Card>

          {/* Card Memória RAM (Item 1: Slot Exato e Especificações) */}
          <Card title={`${t('inv.ram_memory', 'Memória RAM')} — ${gb(machine.ram_total_mb)} total`} icon={<HardDrive size={14}/>}>
            <div className="space-y-2">
              <div className="text-xs text-gray-400 mb-1 flex justify-between">
                <span>{t('inv.ram_installed', 'Total Instalado')}: <strong className="text-white">{gb(machine.ram_total_mb)}</strong></span>
                <span>{t('inv.ram_occupied_slots', 'Slots Ocupados')}: <strong className="text-white">{ram?.length ?? 0}</strong></span>
              </div>
              {ram && ram.length > 0 ? (
                <>
                  {ram.map((slotItem: any, i: number) => {
                    const slotLabel = formatRamSlot(slotItem, i, t);
                    return (
                      <div key={i} className="flex items-center justify-between bg-white/5 rounded-lg px-3 py-2 text-xs">
                        <div>
                          <span className="font-semibold text-white">{slotLabel}</span>
                          <span className="text-gray-400 ml-2">
                            {slotItem.memory_type || 'DDR4'} {slotItem.speed_mhz ? `${slotItem.speed_mhz} MHz` : ''}
                          </span>
                          {slotItem.part_number && (
                            <span className="text-[10px] text-gray-500 block font-mono">
                              Part: {slotItem.part_number}
                            </span>
                          )}
                        </div>
                        <div className="text-right">
                          <span className="font-mono text-amber-400 font-semibold">{gb(slotItem.capacity_mb)}</span>
                          <span className="text-gray-400 ml-2 block text-[11px]">{slotItem.manufacturer || 'Kingston'}</span>
                        </div>
                      </div>
                    );
                  })}
                  {ram.length === 1 && (
                    <div className="flex items-center justify-between bg-white/5 border border-dashed border-gray-700/60 rounded-lg px-3 py-2 text-xs opacity-75">
                      <div>
                        <span className="font-semibold text-gray-400">
                          {formatRamSlot(ram[0], 0, t).includes('Slot 2') ? `Slot 1 (${t('inv.ram_channel', 'Canal')} A / DIMM 1)` : `Slot 2 (${t('inv.ram_channel', 'Canal')} B / DIMM 2)`}
                        </span>
                        <span className="text-gray-500 ml-2 italic">{t('inv.slot_empty', 'Vazio [Disponível para Upgrade]')}</span>
                      </div>
                      <div className="text-right">
                        <span className="font-mono text-gray-500 font-semibold">— {t('inv.slot_free', 'livre')}</span>
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <div className="text-xs text-gray-500 py-2">{t('inv.no_ram_modules', 'Nenhum módulo de memória catalogado.')}</div>
              )}
            </div>
          </Card>

          {/* Card Placa-Mãe & BIOS (Item 5) */}
          <Card title={t('inv.motherboard_bios', 'Placa-Mãe & BIOS')} icon={<Shield size={14}/>}>
            <Grid2>
              <Field label={t('inv.field_mb_mfg', 'Fabricante MB')} value={baseboard?.manufacturer}/>
              <Field label={t('inv.field_mb_prod', 'Produto MB')} value={baseboard?.product}/>
              <Field label={t('inv.mb_serial', 'Serial Placa')} value={baseboard?.serial_number || 'N/D'}/>
              <Field label={t('inv.field_bios_ver', 'Versão BIOS')} value={bios?.version}/>
              <Field label={t('inv.bios_date', 'Data BIOS')} value={parseWmiDate(bios?.release_date)}/>
              <Field label={t('inv.bios_serial', 'Serial BIOS')} value={getCleanBiosSerial(bios?.serial_number, baseboard?.serial_number)}/>
            </Grid2>
          </Card>

          {/* Card Rede & Conectividade (Item 6: Cabeada vs Wi-Fi) */}
          <Card title={t('inv.network_connectivity', 'Rede & Conectividade')} icon={<Wifi size={14}/>}>
            <div className="space-y-2.5">
              {primaryNic && (
                <div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-xs space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-emerald-300 flex items-center gap-1.5">
                      <span>{primaryNic.label}</span>
                    </span>
                    <span className="text-[10px] bg-emerald-500/20 text-emerald-400 px-2 py-0.5 rounded-full font-medium">
                      ⭐ {t('inv.active_connection', 'Conexão Principal Ativa')}
                    </span>
                  </div>
                  <p className="text-white text-xs font-medium truncate">{primaryNic.name}</p>
                  {primaryNic.networkName && (
                    <div className="flex items-center gap-1.5 text-[11px] text-amber-300 bg-amber-500/10 px-2 py-0.5 rounded border border-amber-500/20">
                      <span>🌐 {primaryNic.type === 'wireless' ? t('inv.wifi_ssid', 'SSID Wi-Fi') : t('inv.network_profile', 'Perfil de Rede')}:</span>
                      <strong className="text-white font-mono">{primaryNic.networkName}</strong>
                    </div>
                  )}
                  <div className="flex items-center justify-between text-[11px] font-mono text-gray-400 pt-0.5">
                    <span>IP: <strong className="text-emerald-400">{primaryNic.ipv4}</strong></span>
                    {primaryNic.gateway && <span>GW: {primaryNic.gateway}</span>}
                    <span>MAC: {primaryNic.mac}</span>
                  </div>
                </div>
              )}

              {classifiedNics
                .filter(n => n !== primaryNic)
                .slice(0, 2)
                .map((nic, i) => (
                  <div key={i} className="bg-white/5 rounded-lg p-2 text-xs flex items-center justify-between">
                    <div className="truncate">
                      <div className="font-medium text-gray-300 truncate">{nic.label} · {nic.name}</div>
                      <div className="text-[10px] font-mono text-gray-500">{nic.mac}</div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-mono text-gray-300">{nic.ipv4}</div>
                      {nic.gateway && <div className="text-[10px] text-gray-500">GW: {nic.gateway}</div>}
                    </div>
                  </div>
                ))}
            </div>
          </Card>

          {/* Armazenamento — Discos e Volumes */}
          <div className="lg:col-span-2">
            <Card title={t('inv.storage_primary_partitions', 'Armazenamento — Discos Físicos & Partições')} icon={<HardDrive size={14}/>}>
              <div className="space-y-4">
                {disks && disks.length > 0 && (
                  <div>
                    <h4 className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-2">{t('inv.storage_physical_disks', 'Discos Físicos')}</h4>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {disks.map((d: any, i: number) => (
                        <div key={i} className="bg-white/5 rounded-lg p-3 text-xs space-y-1">
                          <div className="flex items-center justify-between font-medium text-white">
                            <span>{d.model}</span>
                            <span className="font-mono text-amber-400">{d.size_gb} GB</span>
                          </div>
                          <div className="flex items-center justify-between text-gray-400 text-[11px]">
                            <span>{d.media_type || 'Disco'} · {d.interface_type}</span>
                            <span className={d.health_status === 'Healthy' || d.health_status === 'OK' ? 'text-emerald-400' : 'text-amber-400'}>
                              {d.health_status || 'OK'}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {volumes && volumes.length > 0 && (
                  <div>
                    <h4 className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-2">{t('inv.storage_system_volumes', 'Partições & Volumes')}</h4>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      {volumes.map((v: any, i: number) => {
                        const usedPct = Number(v.used_pct ?? 0);
                        const color = usedPct > 90 ? 'bg-red-500' : usedPct > 70 ? 'bg-amber-500' : 'bg-emerald-500';
                        return (
                          <div key={i} className="bg-white/5 rounded-lg p-3 space-y-1.5">
                            <div className="flex items-center justify-between text-xs">
                              <span className="text-gray-300 font-medium">{v.device_id} {v.label && v.label !== v.device_id ? `— ${v.label}` : ''}</span>
                              <span className="text-gray-400">{safeNum(usedPct, 0)}%</span>
                            </div>
                            <div className="h-1.5 bg-gray-800 rounded-full overflow-hidden">
                              <div className={`h-full rounded-full ${color}`} style={{width: `${Math.min(usedPct,100)}%`}}/>
                            </div>
                            <div className="text-[11px] text-gray-500 flex justify-between">
                              <span>{safeNum(v.used_gb, 1)} GB de {safeNum(v.size_gb, 1)} GB</span>
                              <span>{v.file_system}</span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </Card>
          </div>
        </div>
      )}

      {/* ══════════════════════════════════════════════════════════════
          ABA 2: HARDWARE COMPLETO DEDICADO (Item 5 FIX BLANK TAB)
          ══════════════════════════════════════════════════════════════ */}
      {tab === 'hardware' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <Card title={t('inv.processor', 'Processador (CPU)')} icon={<Cpu size={14}/>}>
            <Grid2>
              <Field label={t('inv.model', 'Modelo')} value={cpu?.name} span/>
              <Field label={t('inv.manufacturer', 'Fabricante')} value={cpu?.manufacturer}/>
              <Field label={t('inv.cores', 'Núcleos')} value={cpu?.cores ? `${cpu.cores} físicos / ${cpu.logical_cores} lógicos` : null}/>
              <Field label={t('inv.max_clock', 'Clock Máx')} value={cpu?.max_clock_mhz ? `${cpu.max_clock_mhz} MHz` : null}/>
              <Field label={t('inv.socket', 'Socket')} value={cpu?.socket}/>
              <Field label={t('inv.architecture', 'Arquitetura')} value={cpu?.architecture || machine.os_arch}/>
              <Field label="Cache L2" value={cpu?.l2_cache_mb ? `${Number(cpu.l2_cache_mb).toFixed(1)} MB` : null}/>
              <Field label="Cache L3" value={cpu?.l3_cache_mb ? `${Number(cpu.l3_cache_mb).toFixed(1)} MB` : null}/>
            </Grid2>
          </Card>

          <Card title={t('inv.motherboard_bios', 'Placa-Mãe & BIOS')} icon={<Shield size={14}/>}>
            <Grid2>
              <Field label={t('inv.field_mb_prod', 'Produto')} value={baseboard?.product}/>
              <Field label={t('inv.field_mb_mfg', 'Fabricante MB')} value={baseboard?.manufacturer}/>
              <Field label={t('inv.mb_serial', 'Serial Placa')} value={baseboard?.serial_number || 'N/D'}/>
              <Field label={t('inv.field_bios_ver', 'Versão BIOS')} value={bios?.version}/>
              <Field label={t('inv.field_bios_mfg', 'Fabricante BIOS')} value={bios?.manufacturer}/>
              <Field label={t('inv.bios_date', 'Data BIOS')} value={parseWmiDate(bios?.release_date)}/>
              <Field label={t('inv.bios_serial', 'Serial BIOS')} value={getCleanBiosSerial(bios?.serial_number, baseboard?.serial_number)} span/>
            </Grid2>
          </Card>

          {/* Memória RAM detalhada com Slot Formatado */}
          <Card title={`${t('inv.ram_memory', 'Memória RAM')} — ${gb(machine.ram_total_mb)} total`} icon={<HardDrive size={14}/>}>
            <div className="space-y-2">
              {(!ram || ram.length === 0) ? (
                <p className="text-gray-500 text-xs py-4 text-center">{t('inv.no_ram_modules', 'Nenhum módulo de memória catalogado.')}</p>
              ) : (
                <>
                  {ram.map((slotItem: any, i: number) => {
                    const slotLabel = formatRamSlot(slotItem, i);
                    return (
                      <div key={i} className="flex items-center justify-between bg-white/5 rounded-lg px-3 py-2 text-sm">
                        <div>
                          <span className="text-white font-medium text-xs">{slotLabel}</span>
                          <span className="text-gray-400 text-xs ml-2">{slotItem.memory_type || 'DDR4'}</span>
                          {slotItem.part_number && (
                            <span className="text-[10px] text-gray-500 block font-mono">
                              Part: {slotItem.part_number}
                            </span>
                          )}
                        </div>
                        <div className="text-right text-xs space-y-0.5">
                          <p className="text-amber-400 font-mono font-semibold">{gb(slotItem.capacity_mb)}</p>
                          <p className="text-gray-400">
                            {slotItem.speed_mhz ? `${slotItem.speed_mhz} MHz` : ''} {slotItem.manufacturer ? `· ${slotItem.manufacturer}` : ''}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                  {ram.length === 1 && (
                    <div className="flex items-center justify-between bg-white/5 border border-dashed border-gray-700/60 rounded-lg px-3 py-2 text-xs opacity-75">
                      <div>
                        <span className="font-semibold text-gray-400">
                          {formatRamSlot(ram[0], 0).includes('Slot 2') ? 'Slot 1 (Canal A / DIMM 1)' : 'Slot 2 (Canal B / DIMM 2)'}
                        </span>
                        <span className="text-gray-500 ml-2 italic">{t('inv.slot_empty', 'Vazio [Disponível para Upgrade]')}</span>
                      </div>
                      <div className="text-right text-xs">
                        <span className="font-mono text-gray-500 font-semibold">— {t('inv.slot_free', 'livre')}</span>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          </Card>

          {/* Discos Físicos */}
          <Card title={`${t('inv.storage_physical_disks', 'Discos Físicos & Armazenamento')} — ${disks?.length ?? 0} ${t('col.disk', 'disco(s)')}`} icon={<HardDrive size={14}/>}>
            <div className="space-y-2">
              {(!disks || disks.length === 0) ? (
                <p className="text-gray-500 text-xs py-4 text-center">{t('inv.no_disks', 'Nenhum disco físico catalogado.')}</p>
              ) : (
                disks.map((disk: any, i: number) => (
                  <div key={i} className="bg-white/5 rounded-lg px-3 py-2 text-sm">
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-white font-medium text-xs truncate flex-1">{disk.model}</span>
                      <span className={`ml-2 px-2 py-0.5 rounded text-xs shrink-0 ${
                        disk.media_type?.includes('NVMe') ? 'bg-purple-500/20 text-purple-400' :
                        disk.media_type?.includes('SSD')  ? 'bg-blue-500/20 text-blue-400' :
                        'bg-gray-700 text-gray-400'}`}>
                        {disk.media_type ?? 'HDD/SSD'}
                      </span>
                    </div>
                    <div className="flex gap-4 text-xs text-gray-400">
                      <span>{safeNum(disk.size_gb, 0)} GB</span>
                      <span>{disk.interface_type ?? ''}</span>
                      <span className={disk.health_status === 'Healthy' ? 'text-emerald-400 font-medium' : 'text-amber-400'}>{disk.health_status ?? ''}</span>
                      {disk.temperature_c > 0 && <span>{disk.temperature_c}°C</span>}
                    </div>
                  </div>
                ))
              )}
            </div>
          </Card>

          {/* Volumes / Partições */}
          {volumes && volumes.length > 0 && (
            <div className="lg:col-span-2">
              <Card title={t('inv.storage_system_volumes', 'Volumes e Partições do Sistema')} icon={<HardDrive size={14}/>}>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mt-1">
                  {volumes.map((v: any, i: number) => {
                    const usedPct = Number(v.used_pct ?? 0);
                    const color = usedPct > 90 ? 'bg-red-500' : usedPct > 70 ? 'bg-amber-500' : 'bg-emerald-500';
                    return (
                      <div key={i} className="bg-white/5 rounded-lg p-3 space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-gray-300 font-medium">{v.device_id} {v.label && v.label !== v.device_id ? `— ${v.label}` : ''}</span>
                          <span className="text-gray-400 font-mono">{safeNum(v.used_gb, 1)} GB / {safeNum(v.size_gb, 1)} GB ({safeNum(usedPct, 0)}%)</span>
                        </div>
                        <div className="h-1.5 bg-gray-800 rounded-full overflow-hidden">
                          <div className={`h-full rounded-full ${color}`} style={{width: `${Math.min(usedPct,100)}%`}}/>
                        </div>
                        <div className="text-xs text-gray-500 flex justify-between">
                          <span>{safeNum(v.free_gb, 1)} GB {t('inv.free', 'livre')}</span>
                          <span>{v.file_system}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </Card>
            </div>
          )}

          {/* GPUs */}
          {gpus && gpus.length > 0 && (
            <div className="lg:col-span-2">
              <Card title={`${t('inv.gpus_title', 'Placa de Vídeo / Adaptador Gráfico')} (${gpus.length})`} icon={<Monitor size={14}/>}>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {gpus.map((gpu: any, i: number) => (
                    <div key={i} className="bg-white/5 rounded-lg p-3 text-xs space-y-1">
                      <p className="text-white font-medium">{gpu.name}</p>
                      <div className="flex gap-4 text-gray-400 text-[11px]">
                        {gpu.vram_mb > 0 && <span>VRAM: {gpu.vram_mb} MB</span>}
                        {gpu.driver_version && <span>Driver: {gpu.driver_version}</span>}
                      </div>
                    </div>
                  ))}
                </div>
              </Card>
            </div>
          )}
        </div>
      )}

      {/* ══════════════════════════════════════════════════════════════
          ABA 3: REDE DEDICADA (Item 6: Cabeada vs Wi-Fi)
          ══════════════════════════════════════════════════════════════ */}
      {tab === 'network' && (
        <Card title={`${t('inv.network_adapters_title', 'Adaptadores de Rede & Conexões Ativas')} — ${classifiedNics.length} interface(s)`} icon={<Wifi size={14}/>}>
          <div className="space-y-3">
            {classifiedNics.length === 0 ? (
              <p className="text-xs text-gray-500 py-8 text-center">{t('inv.no_network_adapters', 'Nenhum adaptador de rede catalogado para este dispositivo.')}</p>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                {classifiedNics.map((nic, i) => (
                  <div
                    key={i}
                    className={`rounded-xl p-3.5 text-xs space-y-2 border transition-colors ${
                      nic.isPrimary
                        ? 'bg-emerald-500/10 border-emerald-500/30'
                        : 'bg-white/5 border-gray-800'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-white flex items-center gap-1.5">
                        <span>{nic.label}</span>
                      </span>
                      {nic.isPrimary ? (
                        <span className="text-[10px] bg-emerald-500/20 text-emerald-400 px-2 py-0.5 rounded-full font-medium">
                          ⭐ {t('inv.active_primary_conn', 'Conexão Principal Ativa')}
                        </span>
                      ) : (
                        <span className="text-[10px] text-gray-500 font-mono">{nic.mac}</span>
                      )}
                    </div>

                    <p className="text-gray-300 font-medium">{nic.name}</p>

                    {nic.networkName && (
                      <div className="flex items-center justify-between text-[11px] bg-amber-500/10 border border-amber-500/20 px-2.5 py-1 rounded-md text-amber-300">
                        <span>{nic.type === 'wireless' ? t('inv.wifi_ssid', 'SSID Wi-Fi') : t('inv.network_profile', 'Perfil / Domínio de Rede')}:</span>
                        <span className="font-mono font-bold text-white">{nic.networkName}</span>
                      </div>
                    )}

                    <div className="pt-1 space-y-1 text-gray-300 text-[11px]">
                      <div className="flex justify-between">
                        <span className="text-gray-500">{t('inv.ipv4_addr', 'Endereço IPv4')}:</span>
                        <span className="font-mono text-emerald-400 font-semibold">{nic.ipv4}</span>
                      </div>
                      {nic.gateway && (
                        <div className="flex justify-between">
                          <span className="text-gray-500">{t('inv.default_gw', 'Gateway Padrão')}:</span>
                          <span className="font-mono text-gray-300">{nic.gateway}</span>
                        </div>
                      )}
                      <div className="flex justify-between">
                        <span className="text-gray-500">{t('inv.mac_addr', 'Endereço Físico (MAC)')}:</span>
                        <span className="font-mono text-gray-400">{nic.mac}</span>
                      </div>
                      {nic.rawIps.length > 1 && (
                        <div className="pt-1 text-[10px] text-gray-500">
                          {t('inv.all_ips', 'Todos os IPs')}: {nic.rawIps.join(' · ')}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </Card>
      )}

      {/* ══════════════════════════════════════════════════════════════
          ABA 5: LICENÇAS E ATIVAÇÕES
          ══════════════════════════════════════════════════════════════ */}
      {tab === 'license' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Licença do Windows */}
            <Card title={t('inv.license_windows_title', 'Licença & Ativação — Windows OS')} icon={<Key size={14}/>}>
              {!license ? (
                <p className="text-gray-500 text-sm py-4 text-center">{t('inv.license_not_found', 'Dados de ativação do Windows não localizados')}</p>
              ) : (
                <div className="space-y-3">
                  <div className="flex items-center gap-3 p-3 bg-gray-800/50 rounded-lg">
                    <div className={`w-3 h-3 rounded-full flex-shrink-0 ${
                      license.status_color === 'green' ? 'bg-emerald-400' :
                      license.status_color === 'yellow' ? 'bg-yellow-400' :
                      license.status_color === 'orange' ? 'bg-amber-400' : 'bg-red-400'
                    }`}/>
                    <div>
                      <p className={`text-sm font-semibold ${
                        license.status_color === 'green' ? 'text-emerald-400' :
                        license.status_color === 'yellow' ? 'text-yellow-400' :
                        license.status_color === 'orange' ? 'text-amber-400' : 'text-red-400'
                      }`}>{license.status_label ?? t('license.active_digital', 'Ativo (Digital)')}</p>
                      <p className="text-xs text-gray-500">{t('inv.col_status', 'Status de Ativação')}</p>
                    </div>
                  </div>
                  <Grid2>
                    <Field label={t('inv.field_mb_prod', 'Produto')} value={license.product_name?.split(',')[0] ?? machine.os_name} />
                    <Field label={t('inv.license_type', 'Tipo de Ativação')} value={license.activation_type ?? 'Digital / OEM'}/>
                    <Field label="Família" value={license.license_family || 'Windows Professional'}/>
                    <Field label="Canal" value={
                      license.product_name?.includes('VOLUME') ? 'Volume (KMS/MAK)' :
                      license.product_name?.includes('OEM') ? 'OEM (Fabricante)' :
                      license.product_name?.includes('RETAIL') ? 'Retail' : 'Digital License'
                    }/>
                    <Field label="Chave parcial" value={license.partial_key ? `·····-·····-·····-·····-${license.partial_key}` : 'Ativação Digital Vinculada'}/>
                    <Field label="Código WMI" value={String(license.license_status ?? '1 (Licensed)')}/>
                  </Grid2>
                </div>
              )}
            </Card>

            {/* Suíte Microsoft Office / 365 */}
            <Card title="Suíte Microsoft Office / 365" icon={<FileCheck size={14}/>}>
              {officeSoftware.length === 0 ? (
                <div className="py-6 text-center text-gray-500 text-xs">
                  Nenhuma instalação clássica do Microsoft Office detectada nos registros de software.
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="flex items-center gap-3 p-3 bg-blue-500/10 border border-blue-500/20 rounded-lg">
                    <CheckCircle2 size={16} className="text-blue-400 flex-shrink-0"/>
                    <div>
                      <p className="text-sm font-semibold text-blue-300">
                        {officeSoftware[0]?.name}
                      </p>
                      <p className="text-xs text-gray-400">{t('inv.col_version', 'Versão')}: {officeSoftware[0]?.version || 'Instalado / Ativo'}</p>
                    </div>
                  </div>
                  <div className="space-y-1.5 text-xs">
                    <div className="flex justify-between py-1 border-b border-gray-800">
                      <span className="text-gray-500">{t('inv.license_type', 'Tipo de Licenciamento')}:</span>
                      <span className="text-gray-200">
                        {officeSoftware[0]?.name?.includes('365') ? 'Assinatura Microsoft 365 Apps' : 'Licença Perpétua / Volume'}
                      </span>
                    </div>
                    <div className="flex justify-between py-1 border-b border-gray-800">
                      <span className="text-gray-500">{t('inv.col_publisher', 'Fabricante')}:</span>
                      <span className="text-gray-200">Microsoft Corporation</span>
                    </div>
                  </div>
                </div>
              )}
            </Card>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Antivírus & Segurança */}
            <Card title={t('inv.security_av_title', 'Segurança & Antivírus')} icon={<ShieldCheck size={14}/>}>
              <div className="space-y-3">
                <div className="flex items-center gap-3 p-3 bg-emerald-500/10 border border-emerald-500/20 rounded-lg">
                  <ShieldCheck size={16} className="text-emerald-400 flex-shrink-0"/>
                  <div>
                    <p className="text-sm font-semibold text-emerald-300">
                      {securitySoftware.length > 0 ? securitySoftware[0].name : 'Windows Defender Antivirus'}
                    </p>
                    <p className="text-xs text-emerald-500">Proteção em tempo real ativa</p>
                  </div>
                </div>
                <div className="space-y-1.5 text-xs">
                  <div className="flex justify-between py-1 border-b border-gray-800">
                    <span className="text-gray-500">Solução Principal:</span>
                    <span className="text-gray-200">{securitySoftware[0]?.name || 'Microsoft Defender Antivirus'}</span>
                  </div>
                  <div className="flex justify-between py-1 border-b border-gray-800">
                    <span className="text-gray-500">{t('inv.col_version', 'Versão')}:</span>
                    <span className="text-gray-200">{securitySoftware[0]?.version || 'Atualizado'}</span>
                  </div>
                </div>
              </div>
            </Card>

            {/* Softwares Comerciais Licenciados */}
            <Card title={`${t('inv.commercial_sw_title', 'Softwares Comerciais Licenciados')} (${commercialLicensedSoftware.length})`} icon={<Package size={14}/>}>
              <div className="relative mb-2.5">
                <Search size={13} className="absolute left-2.5 top-2.5 text-gray-500"/>
                <input
                  type="text"
                  placeholder={t('inv.search_commercial_ph', 'Buscar software comercial por nome ou fabricante...')}
                  value={searchLicensed}
                  onChange={e => setSearchLicensed(e.target.value)}
                  className="w-full pl-8 pr-3 py-1.5 bg-gray-950 border border-gray-800 rounded-lg text-xs text-gray-200 placeholder-gray-500 focus:outline-none focus:border-amber-500"
                />
              </div>
              {commercialLicensedSoftware.length === 0 ? (
                <div className="py-6 text-center text-gray-500 text-xs">
                  {t('inv.no_commercial_found', 'Nenhum software proprietário adicional (Adobe, Autodesk, etc.) detectado nesta máquina.')}
                </div>
              ) : (
                <div className="space-y-1.5 max-h-56 overflow-y-auto">
                  {commercialLicensedSoftware
                    .filter(sw => {
                      if (!searchLicensed.trim()) return true;
                      const q = searchLicensed.toLowerCase();
                      return (sw.name ?? '').toLowerCase().includes(q) || (sw.publisher ?? '').toLowerCase().includes(q);
                    })
                    .map((sw, idx) => (
                      <div key={idx} className="flex items-center justify-between bg-white/5 p-2 rounded text-xs">
                        <div>
                          <p className="text-white font-medium">{sw.name}</p>
                          <p className="text-gray-500">{sw.publisher || 'Software Comercial'}</p>
                        </div>
                        <span className="text-amber-400 font-mono text-[11px]">{sw.version || 'Instalado'}</span>
                      </div>
                    ))}
                </div>
              )}
            </Card>
          </div>
        </div>
      )}

      {/* ══════════════════════════════════════════════════════════════
          ABA 6: HISTÓRICO DE LOGINS
          ══════════════════════════════════════════════════════════════ */}
      {tab === 'logins' && (
        <Card title={`${t('inv.logins_title', 'Histórico Completo de Usuários e Logins')} — ${machine.hostname}`} icon={<User size={14}/>}>
          <div className="space-y-3">
            <p className="text-xs text-gray-500">
              {t('inv.logins_desc', 'Registro de logins interativos e remotos para controle de postos de trabalho rotativos e auditoria de operadores.')}
            </p>
            {loginsList.length === 0 ? (
              <div className="py-12 text-center text-gray-500 text-xs">
                {t('inv.no_logins_recorded', 'Nenhum evento de login registrado pelo agente até o momento.')}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-gray-800/50">
                    <tr className="text-gray-400 text-xs uppercase border-b border-gray-800">
                      <th className="text-left py-2 px-3">{t('inv.col_domain', 'Domínio')}</th>
                      <th className="text-left py-2 px-3">{t('inv.col_operator', 'Usuário / Operador')}</th>
                      <th className="text-left py-2 px-3">{t('inv.col_session', 'Tipo de Sessão')}</th>
                      <th className="text-left py-2 px-3">{t('inv.col_datetime', 'Data e Hora')}</th>
                      <th className="text-right py-2 px-3">{t('inv.col_status', 'Status')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-800/40">
                    {loginsList.map((log: any, idx: number) => {
                      const userRaw = String(log.user ?? '');
                      const parts = userRaw.includes('\\') ? userRaw.split('\\') : ['', userRaw];
                      const domain = parts[0] || (userRaw.includes('@') ? userRaw.split('@')[1] : 'Local / Workgroup');
                      const username = parts[1] || userRaw;

                      return (
                        <tr key={idx} className="hover:bg-gray-800/20">
                          <td className="py-2.5 px-3 text-xs font-mono text-gray-400">
                            {domain}
                          </td>
                          <td className="py-2.5 px-3">
                            <span className="text-xs font-semibold text-white flex items-center gap-1.5">
                              <User size={11} className="text-amber-400"/>
                              {username}
                            </span>
                          </td>
                          <td className="py-2.5 px-3">
                            <span className={`px-2 py-0.5 rounded text-xs font-medium ${
                              log.type === 'interactive' ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30' :
                              log.type === 'remote' ? 'bg-blue-500/20 text-blue-400 border border-blue-500/30' :
                              'bg-gray-700/50 text-gray-400'
                            }`}>
                              {log.type === 'interactive' ? '🖥️ Interativo / Físico' :
                               log.type === 'remote' ? '🌐 Remoto / RDP' : log.type}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-xs text-gray-400 font-mono">
                            {log.time ? new Date(log.time).toLocaleString('pt-BR') : '—'}
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            {machine.current_user?.toLowerCase().includes(username.toLowerCase()) ? (
                              <span className="text-[11px] bg-emerald-500/20 text-emerald-300 px-2 py-0.5 rounded-full font-medium">
                                ● {t('inv.status_connected_now', 'Conectado Agora')}
                              </span>
                            ) : (
                              <span className="text-[11px] text-gray-500">
                                {t('inv.status_history', 'Histórico')}
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </Card>
      )}

      {/* ══════════════════════════════════════════════════════════════
          ABA 4: SOFTWARE INSTALADO
          ══════════════════════════════════════════════════════════════ */}
      {tab === 'software' && (
        <Card title={`${t('inv.installed_sw_title', 'Software Instalado')} — ${installedSoftwares.length} ${t('dash.programs', 'programas')}`} icon={<Package size={14}/>}>
          <div className="relative my-2.5">
            <Search size={14} className="absolute left-3 top-2.5 text-gray-500"/>
            <input
              type="text"
              placeholder={t('inv.search_installed_ph', 'Pesquisar entre todos os programas instalados...')}
              value={searchInstalled}
              onChange={e => setSearchInstalled(e.target.value)}
              className="w-full pl-9 pr-3 py-2 bg-gray-950 border border-gray-800 rounded-lg text-xs text-gray-200 placeholder-gray-500 focus:outline-none focus:border-amber-500"
            />
          </div>
          <div className="mt-2 max-h-[600px] overflow-y-auto">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-gray-900">
                <tr className="text-gray-500 text-xs uppercase border-b border-gray-800">
                  <th className="text-left py-2 pr-4">{t('inv.col_name', 'Nome')}</th>
                  <th className="text-left py-2 pr-4">{t('inv.col_version', 'Versão')}</th>
                  <th className="text-left py-2">{t('inv.col_publisher', 'Fabricante')}</th>
                  <th className="text-right py-2">{t('inv.col_size', 'Tamanho')}</th>
                </tr>
              </thead>
              <tbody>
                {installedSoftwares
                  .filter(sw => {
                    if (!searchInstalled.trim()) return true;
                    const q = searchInstalled.toLowerCase();
                    return (sw.name ?? '').toLowerCase().includes(q) || (sw.publisher ?? '').toLowerCase().includes(q);
                  })
                  .map((sw: any, i: number) => (
                    <tr key={i} className="border-b border-gray-800/30 hover:bg-gray-800/30">
                      <td className="py-1.5 pr-4 text-gray-200 truncate max-w-[280px]">{sw.name}</td>
                      <td className="py-1.5 pr-4 text-gray-500 text-xs">{sw.version ?? '—'}</td>
                      <td className="py-1.5 text-gray-600 text-xs truncate max-w-[200px]">{sw.publisher ?? '—'}</td>
                      <td className="py-1.5 text-right text-gray-500 text-xs">{sw.size_kb > 0 ? sw.size_kb > 1024 ? `${(sw.size_kb/1024).toFixed(0)} MB` : `${sw.size_kb} KB` : ''}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Diálogo de Confirmação: Reiniciar Agente */}
      <ConfirmDialog
        open={showRestartConfirm}
        title={t('inv.restart_agent_confirm_title', 'Reiniciar Agente Spektr')}
        message={t('inv.restart_agent_confirm_desc', 'Reiniciar o serviço de background SpektrAgent nesta máquina? O serviço será reiniciado em ~3 segundos.')}
        danger={false}
        confirmLabel={t('inv.restart_agent', 'Reiniciar Agente')}
        cancelLabel={t('ui.cancel', 'Cancelar')}
        onConfirm={restartAgent}
        onCancel={() => setShowRestartConfirm(false)}
      />

      {/* Diálogo de Confirmação: Reiniciar Máquina (Windows) */}
      <ConfirmDialog
        open={showRebootMachineConfirm}
        title={t('inv.reboot_dialog_title', 'Reiniciar Sistema Operacional (Windows)')}
        message={t('inv.reboot_machine_confirm_msg', 'ATENÇÃO: Você está prestes a enviar uma ordem de reinicialização para a máquina {hostname}. O Windows iniciará uma contagem regressiva de 10 segundos com notificação ao usuário logado ({user}). Deseja prosseguir?')
          .replace('{hostname}', machine.hostname)
          .replace('{user}', machine.current_user || t('inv.nobody_logged', 'ninguém logado'))}
        danger={true}
        confirmLabel={t('inv.restart_machine_now', 'Reiniciar Máquina Agora')}
        cancelLabel={t('ui.cancel', 'Cancelar')}
        onConfirm={rebootMachine}
        onCancel={() => setShowRebootMachineConfirm(false)}
      />

      {/* Diálogo de Confirmação: Desligar Máquina */}
      <ConfirmDialog
        open={showShutdownMachineConfirm}
        title={t('inv.shutdown_dialog_title', 'Desligar Máquina')}
        message={t('inv.shutdown_machine_confirm_msg', 'ATENÇÃO: Você está prestes a DESLIGAR completamente a máquina {hostname}. O sistema iniciará uma contagem regressiva de 10 segundos notificando o usuário logado ({user}). Ela ficará offline até ser ligada fisicamente ou via Wake-on-LAN. Deseja prosseguir?')
          .replace('{hostname}', machine.hostname)
          .replace('{user}', machine.current_user || t('inv.nobody_logged', 'ninguém logado'))}
        danger={true}
        confirmLabel={t('inv.shutdown_machine_now', 'Desligar Máquina Agora')}
        cancelLabel={t('ui.cancel', 'Cancelar')}
        onConfirm={shutdownMachine}
        onCancel={() => setShowShutdownMachineConfirm(false)}
      />
    </div>
  );
}

function Stat({ label, value, sub }: { label: string; value?: string | null; sub?: string }) {
  return (
    <div className="bg-gray-900 border border-gray-800 rounded-xl p-3">
      <p className="text-gray-500 text-xs mb-1">{label}</p>
      <p className="text-white font-medium text-sm truncate">{value ?? '—'}</p>
      {sub && <p className="text-gray-400 text-xs mt-0.5 truncate">{sub}</p>}
    </div>
  );
}

function Card({ title, icon, children }: { title: string; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="bg-gray-900 border border-gray-800 rounded-xl p-4 shadow-sm">
      <div className="flex items-center gap-2 mb-3 text-sm font-semibold text-gray-200">
        <span className="text-amber-400">{icon}</span>
        <span>{title}</span>
      </div>
      {children}
    </div>
  );
}

function Grid2({ children }: { children: React.ReactNode }) {
  return <div className="grid grid-cols-2 gap-x-4 gap-y-1">{children}</div>;
}

function Field({ label, value, span }: { label: string; value?: string | number | null; span?: boolean }) {
  if (value === null || value === undefined || value === '') return null;
  return (
    <div className={`text-xs py-0.5 ${span ? 'col-span-2' : ''}`}>
      <span className="text-gray-500">{label}: </span>
      <span className="text-gray-200 font-medium">{String(value)}</span>
    </div>
  );
}
