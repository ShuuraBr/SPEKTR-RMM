import test from 'node:test';
import assert from 'node:assert/strict';
import { parseRevokedFingerprints, resolveMtlsMode, verifyAgentMtls } from '../src/lib/mtls';

test('resolveMtlsMode defaults to off and supports optional/required aliases', () => {
  assert.equal(resolveMtlsMode(undefined), 'off');
  assert.equal(resolveMtlsMode('optional'), 'optional');
  assert.equal(resolveMtlsMode('audit'), 'optional');
  assert.equal(resolveMtlsMode('required'), 'required');
  assert.equal(resolveMtlsMode('enforce'), 'required');
});

test('verifyAgentMtls allows all connections when mode=off', () => {
  const res = verifyAgentMtls({ headers: {} }, 'PC-01', { mode: 'off' });
  assert.equal(res.allowed, true);
  assert.equal(res.verified, false);
});

test('verifyAgentMtls optional mode audits missing cert without blocking, required mode blocks', () => {
  const opt = verifyAgentMtls({ headers: {} }, 'PC-01', { mode: 'optional', trustProxyHeaders: true });
  assert.equal(opt.allowed, true);
  assert.equal(opt.verified, false);
  assert.equal(opt.reason, 'missing_or_unverified_client_cert');

  const reqd = verifyAgentMtls({ headers: {} }, 'PC-01', { mode: 'required', trustProxyHeaders: true });
  assert.equal(reqd.allowed, false);
  assert.equal(reqd.verified, false);
});

test('verifyAgentMtls accepts Cloudflare proxy mTLS headers, enforces revocation and CN binding', () => {
  const fp = 'AA:BB:CC:DD:EE:FF';
  const baseHeaders = {
    'cf-client-cert-verified': 'SUCCESS',
    'cf-client-cert-subject-dn': 'CN=PC-01,O=Objetiva',
    'cf-client-cert-sha256': fp,
  };

  // Ignored when trustProxyHeaders is false
  const untrusted = verifyAgentMtls({ headers: baseHeaders }, 'PC-01', {
    mode: 'required',
    trustProxyHeaders: false,
  });
  assert.equal(untrusted.allowed, false);

  // Accepted when trustProxyHeaders is true
  const ok = verifyAgentMtls({ headers: baseHeaders }, 'PC-01', {
    mode: 'required',
    trustProxyHeaders: true,
    bindMachineId: true,
  });
  assert.equal(ok.allowed, true);
  assert.equal(ok.verified, true);
  assert.equal(ok.source, 'proxy_header');
  assert.equal(ok.subjectCN, 'PC-01');

  // Rejected when CN mismatches machineId
  const mismatch = verifyAgentMtls({ headers: baseHeaders }, 'PC-OTHER', {
    mode: 'required',
    trustProxyHeaders: true,
    bindMachineId: true,
  });
  assert.equal(mismatch.allowed, false);
  assert.equal(mismatch.reason, 'cn_machine_id_mismatch');

  // Rejected even in optional mode when certificate fingerprint is revoked
  const revoked = verifyAgentMtls({ headers: baseHeaders }, 'PC-01', {
    mode: 'optional',
    trustProxyHeaders: true,
    revokedFingerprints: parseRevokedFingerprints('aabbccddeeff'),
  });
  assert.equal(revoked.allowed, false);
  assert.equal(revoked.reason, 'revoked_certificate');
});

test('verifyAgentMtls accepts direct Node TLS peer certificates', () => {
  const mockReq = {
    headers: {},
    raw: {
      socket: {
        authorized: true,
        getPeerCertificate: () => ({
          subject: { CN: 'SRV-WIN-01' },
          fingerprint256: '11:22:33',
        }),
      },
    },
  };
  const res = verifyAgentMtls(mockReq, 'SRV-WIN-01', { mode: 'required', bindMachineId: true });
  assert.equal(res.allowed, true);
  assert.equal(res.verified, true);
  assert.equal(res.source, 'direct_tls');
  assert.equal(res.subjectCN, 'SRV-WIN-01');
  assert.equal(res.fingerprint, '112233');
});
