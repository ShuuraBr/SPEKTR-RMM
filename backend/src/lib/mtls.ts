// backend/src/lib/mtls.ts
// Spektr RMM — Opt-in Dual-Mode mTLS Verification for Agent WebSocket Connections
// Supports direct Node TLS client certs AND trusted reverse-proxy / Cloudflare mTLS headers.

export type MtlsMode = 'off' | 'optional' | 'required';

export interface MtlsVerifyResult {
  mode: MtlsMode;
  verified: boolean;
  allowed: boolean;
  source: 'none' | 'direct_tls' | 'proxy_header';
  subjectCN?: string;
  fingerprint?: string;
  reason?: string;
}

export interface MtlsOptions {
  mode?: MtlsMode;
  trustProxyHeaders?: boolean;
  bindMachineId?: boolean;
  revokedFingerprints?: Set<string>;
}

export function resolveMtlsMode(raw = process.env.MTLS_MODE): MtlsMode {
  const v = String(raw ?? 'off').trim().toLowerCase();
  if (v === 'required' || v === 'enforce') return 'required';
  if (v === 'optional' || v === 'audit') return 'optional';
  return 'off';
}

export function parseRevokedFingerprints(raw = process.env.MTLS_REVOKED_FINGERPRINTS): Set<string> {
  const set = new Set<string>();
  for (const part of String(raw ?? '').split(',')) {
    const clean = part.trim().toLowerCase().replace(/:/g, '');
    if (clean) set.add(clean);
  }
  return set;
}

function normalizeFp(fp?: string | null): string {
  return String(fp ?? '').trim().toLowerCase().replace(/:/g, '');
}

function extractCnFromSubject(dn: string): string {
  const m = dn.match(/(?:^|[,/]\s*)CN=([^,/]+)/i);
  return m ? m[1].trim() : dn.trim();
}

export function verifyAgentMtls(
  req: { headers: Record<string, string | string[] | undefined>; raw?: { socket?: any } },
  machineId: string,
  opts?: MtlsOptions
): MtlsVerifyResult {
  const mode = opts?.mode ?? resolveMtlsMode();
  if (mode === 'off') {
    return { mode, verified: false, allowed: true, source: 'none' };
  }

  const trustProxy = opts?.trustProxyHeaders ?? process.env.MTLS_TRUST_PROXY_HEADERS === 'true';
  const bindMachineId = opts?.bindMachineId ?? process.env.MTLS_BIND_MACHINE_ID === 'true';
  const revoked = opts?.revokedFingerprints ?? parseRevokedFingerprints();

  let verified = false;
  let source: MtlsVerifyResult['source'] = 'none';
  let subjectCN: string | undefined;
  let fingerprint: string | undefined;

  // 1. Direct Node TLS socket (when TLS terminates directly on Fastify)
  const sock = req.raw?.socket;
  if (sock && typeof sock.getPeerCertificate === 'function' && sock.authorized === true) {
    const cert = sock.getPeerCertificate();
    if (cert && Object.keys(cert).length > 0) {
      verified = true;
      source = 'direct_tls';
      subjectCN = typeof cert.subject?.CN === 'string' ? cert.subject.CN.trim() : undefined;
      fingerprint = normalizeFp(cert.fingerprint256 || cert.fingerprint);
    }
  }

  // 2. Trusted reverse-proxy / Cloudflare mTLS headers
  if (!verified && trustProxy) {
    const cfVerify = String(req.headers['cf-client-cert-verified'] ?? '').toUpperCase();
    const nginxVerify = String(req.headers['x-ssl-client-verify'] ?? '').toUpperCase();
    if (cfVerify === 'SUCCESS' || nginxVerify === 'SUCCESS') {
      verified = true;
      source = 'proxy_header';
      const rawSubject = String(
        req.headers['cf-client-cert-subject-dn'] ??
        req.headers['x-ssl-client-s-dn'] ??
        req.headers['x-ssl-client-cn'] ??
        ''
      );
      if (rawSubject) subjectCN = extractCnFromSubject(rawSubject);
      const rawFp = String(
        req.headers['cf-client-cert-sha256'] ??
        req.headers['x-ssl-client-fingerprint'] ??
        ''
      );
      if (rawFp) fingerprint = normalizeFp(rawFp);
    }
  }

  if (!verified) {
    return {
      mode,
      verified: false,
      allowed: mode === 'optional',
      source: 'none',
      reason: 'missing_or_unverified_client_cert',
    };
  }

  if (fingerprint && revoked.has(fingerprint)) {
    return {
      mode,
      verified: false,
      allowed: false,
      source,
      subjectCN,
      fingerprint,
      reason: 'revoked_certificate',
    };
  }

  if (bindMachineId && subjectCN && subjectCN.toLowerCase() !== machineId.trim().toLowerCase()) {
    return {
      mode,
      verified: false,
      allowed: mode === 'optional',
      source,
      subjectCN,
      fingerprint,
      reason: 'cn_machine_id_mismatch',
    };
  }

  return {
    mode,
    verified: true,
    allowed: true,
    source,
    subjectCN,
    fingerprint,
  };
}
