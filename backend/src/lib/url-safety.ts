// backend/src/lib/url-safety.ts
// Spektr RMM — Anti-SSRF URL Validator (IPv4, IPv6, Link-Local, ULA & IPv4-mapped)

function stripBrackets(host: string): string {
  return host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host;
}

function isPrivateIpv4(ip: string): boolean {
  if (ip.startsWith('127.') || ip.startsWith('0.') || ip.startsWith('10.') || ip.startsWith('169.254.') || ip.startsWith('192.168.')) {
    return true;
  }
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(ip)) return true;
  // Carrier-grade NAT (100.64.0.0/10)
  if (/^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(ip)) return true;
  return false;
}

function isPrivateIpv6(rawHost: string): boolean {
  const h = rawHost.toLowerCase();
  if (h === '::1' || h === '::' || h === '0:0:0:0:0:0:0:1' || h === '0:0:0:0:0:0:0:0') return true;
  // Link-local (fe80::/10) and Unique Local Addresses (fc00::/7)
  if (/^fe[89ab][0-9a-f]:/i.test(h) || /^f[cd][0-9a-f]{2}:/i.test(h)) return true;
  // IPv4-mapped IPv6 (e.g. ::ffff:7f00:1 or ::ffff:127.0.0.1)
  if (h.startsWith('::ffff:')) {
    const tail = h.slice(7);
    if (tail.includes('.')) return isPrivateIpv4(tail);
    const hexMatch = tail.match(/^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i);
    if (hexMatch) {
      const hi = parseInt(hexMatch[1], 16);
      const lo = parseInt(hexMatch[2], 16);
      const ipv4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
      return isPrivateIpv4(ipv4);
    }
    return true;
  }
  return false;
}

/**
 * Proteção Anti-SSRF: bloqueia hosts locais, loopback, IPv6 privados/mapeados e IPs privados/metadata cloud.
 */
export function isSafeWebhookUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = stripBrackets(parsed.hostname.toLowerCase());
    if (
      !host ||
      host === 'localhost' ||
      host.endsWith('.localhost') ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      isPrivateIpv4(host) ||
      (host.includes(':') && isPrivateIpv6(host))
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}
