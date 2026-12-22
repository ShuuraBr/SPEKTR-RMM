// frontend/lib/inventory-formatters.ts
// Pure formatters and WMI/Hardware parsers for machine inventory pages

export function safeNum(val: any, decimals = 0): string {
  if (val == null || val === '') return '—';
  const n = Number(val);
  if (isNaN(n)) return String(val);
  return n.toFixed(decimals);
}

export function parseWmiDate(rawDate?: string | null): string {
  if (!rawDate) return 'N/D';
  const str = String(rawDate).trim();
  if (!str || /invalid|null|undefined/i.test(str)) return 'N/D';

  // CIM format: 20210816000000.000000+000
  const cimMatch = str.match(/^(\d{4})(\d{2})(\d{2})/);
  if (cimMatch) {
    const [, year, month, day] = cimMatch;
    return `${day}/${month}/${year}`;
  }

  // DD/MM/YYYY or MM/DD/YYYY
  const brMatch = str.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/);
  if (brMatch) {
    const [, p1, p2, year] = brMatch;
    return `${p1.padStart(2, '0')}/${p2.padStart(2, '0')}/${year}`;
  }

  const d = new Date(str);
  if (!isNaN(d.getTime())) {
    return d.toLocaleDateString('pt-BR');
  }
  return str.length > 25 ? str.slice(0, 25) : str;
}

export function getCleanBiosSerial(biosSerial?: string | null, boardSerial?: string | null): string {
  const bSerial = (biosSerial || '').trim();
  const mbSerial = (boardSerial || '').trim();
  const isGeneric = (val: string) => !val || /system serial|default string|o\.e\.m|to be filled/i.test(val);

  if (!isGeneric(bSerial)) return bSerial;
  if (!isGeneric(mbSerial)) return `${mbSerial} (Placa-Mãe)`;
  return bSerial || mbSerial || 'N/D';
}

export function formatRamSlot(slotItem: any, index: number, t?: (k: string, fb?: string) => string): string {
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

export interface ClassifiedNic {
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

export function classifyNetworkInterfaces(nics: any[] = [], t?: (k: string, fb?: string) => string): ClassifiedNic[] {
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

export function formatUptimeDetails(hours?: number | null, t?: (k: string, fb?: string) => string, locale = 'pt-BR') {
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
