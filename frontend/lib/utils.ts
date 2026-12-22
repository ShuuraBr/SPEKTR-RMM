import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

// ── Input masks (BR) ────────────────────────────────────────────
export function maskPhone(value: string): string {
  const d = value.replace(/\D/g, '').slice(0, 11);
  if (d.length === 0) return '';
  if (d.length <= 2) return `(${d}`;
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
}

export function maskCPF(value: string): string {
  const d = value.replace(/\D/g, '').slice(0, 11);
  if (d.length <= 3) return d;
  if (d.length <= 6) return `${d.slice(0, 3)}.${d.slice(3)}`;
  if (d.length <= 9) return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6)}`;
  return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
}

export function maskCNPJ(value: string): string {
  const d = value.replace(/\D/g, '').slice(0, 14);
  if (d.length <= 2) return d;
  if (d.length <= 5) return `${d.slice(0, 2)}.${d.slice(2)}`;
  if (d.length <= 8) return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5)}`;
  if (d.length <= 12) return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8)}`;
  return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`;
}

export function maskCpfCnpj(value: string): string {
  const d = value.replace(/\D/g, '').slice(0, 14);
  if (d.length <= 11) return maskCPF(d);
  return maskCNPJ(d);
}

// Field-keyed dispatcher so a single generic form loop can mask by key name
export function maskField(key: string, value: string): string {
  if (key === 'cnpj' || key === 'cpf_cnpj') return maskCpfCnpj(value);
  if (key === 'contact_phone' || key === 'responsible_phone' || key === 'phone') return maskPhone(value);
  return value;
}

export function maskYearMonth(value: string): string {
  const d = value.replace(/\D/g, '').slice(0, 6);
  if (d.length <= 4) return d;
  const year = d.slice(0, 4);
  let month = d.slice(4, 6);
  if (month.length === 2) {
    const mNum = parseInt(month, 10);
    if (mNum === 0) month = '01';
    else if (mNum > 12) month = '12';
  }
  return `${year}-${month}`;
}

// Currency (BRL) — typed digits fill from the right, like a calculator (Nubank/PagSeguro style)
export function formatBRLNumber(value: number | string | null | undefined): string {
  const n = typeof value === 'string' ? parseFloat(value) : (value ?? 0);
  if (!n || !isFinite(n as number)) return '0,00';
  return (n as number).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function unmaskCurrencyToNumber(value: string): number {
  const digits = value.replace(/\D/g, '');
  return digits === '' ? 0 : parseInt(digits, 10) / 100;
}

export function maskCurrencyBRL(value: string): string {
  const digits = value.replace(/\D/g, '');
  if (!digits) return '';
  return formatBRLNumber(parseInt(digits, 10) / 100);
}

export function maskPercentBR(value: string, max = 100): string {
  const clean = value.replace(/[^\d,]/g, '');
  const parts = clean.split(',');
  const intPart = (parts[0] ?? '').slice(0, 3);
  const decPart = parts.length > 1 ? parts.slice(1).join('').slice(0, 2) : null;
  const composed = decPart !== null ? `${intPart},${decPart}` : intPart;
  const num = parseFloat(composed.replace(',', '.'));
  if (!Number.isNaN(num) && num > max) {
    return max.toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  }
  return composed;
}

export function parsePercentBR(value: string): number {
  const num = parseFloat(String(value ?? '').replace(',', '.'));
  return Number.isFinite(num) ? num : 0;
}

export function maskServiceCode(value: string): string {
  return value.replace(/[^\d.]/g, '').slice(0, 12);
}

export function formatIntBR(value: number | string | null | undefined): string {
  const n = typeof value === 'string' ? Number(value) : (value ?? 0);
  if (!Number.isFinite(n)) return '0';
  return Math.round(n).toLocaleString('pt-BR');
}

export function formatPercentBR(value: number | string | null | undefined, decimals = 1): string {
  const n = typeof value === 'string' ? Number(value) : (value ?? 0);
  if (!Number.isFinite(n)) return '0%';
  return `${n.toLocaleString('pt-BR', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}%`;
}

export function formatDateBR(value: string | null | undefined): string {
  if (!value) return '—';
  const isoDate = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoDate) return `${isoDate[3]}/${isoDate[2]}/${isoDate[1]}`;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString('pt-BR');
}
