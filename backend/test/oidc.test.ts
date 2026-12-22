import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'crypto';
import {
  generatePkcePair,
  normalizeIssuerUrl,
  buildDiscoveryUrl,
  buildOidcAuthorizeUrl,
  validateOidcIdentity,
  fetchOidcDiscovery,
} from '../src/lib/oidc';

test('generatePkcePair computes valid RFC 7636 S256 challenge', () => {
  const { verifier, challenge } = generatePkcePair();
  const expected = createHash('sha256').update(verifier).digest('base64url');
  assert.equal(challenge, expected);
  assert.ok(verifier.length >= 32);
});

test('normalizeIssuerUrl handles Entra ID tenant IDs, Google Workspace and custom issuers', () => {
  assert.equal(
    normalizeIssuerUrl('entra', '11111111-2222-3333-4444-555555555555'),
    'https://login.microsoftonline.com/11111111-2222-3333-4444-555555555555/v2.0'
  );
  assert.equal(normalizeIssuerUrl('google', ''), 'https://accounts.google.com');
  assert.equal(
    buildDiscoveryUrl('https://accounts.google.com/'),
    'https://accounts.google.com/.well-known/openid-configuration'
  );
});

test('buildOidcAuthorizeUrl includes PKCE S256, state, nonce and openid scopes', () => {
  const url = new URL(
    buildOidcAuthorizeUrl({
      authorizationEndpoint: 'https://accounts.google.com/o/oauth2/v2/auth',
      oauthClientId: 'cid-123',
      redirectUri: 'https://api.spektr.local/api/auth/sso/p1/callback',
      state: 'st-1',
      nonce: 'nc-1',
      codeChallenge: 'ch-1',
      loginHint: 'breno@objetivaatacadista.com.br',
    })
  );
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(url.searchParams.get('code_challenge'), 'ch-1');
  assert.equal(url.searchParams.get('state'), 'st-1');
  assert.equal(url.searchParams.get('nonce'), 'nc-1');
  assert.equal(url.searchParams.get('login_hint'), 'breno@objetivaatacadista.com.br');
});

test('validateOidcIdentity enforces nonce, audience, verified email, and allowed corporate domains', () => {
  const basePolicy = {
    expectedNonce: 'n-ok',
    expectedClientId: 'client-abc',
    allowedDomains: ['objetivaatacadista.com.br'],
    requireVerifiedEmail: true,
  };

  const ok = validateOidcIdentity(
    {
      sub: 'sub-1',
      email: 'Breno@ObjetivaAtacadista.com.br',
      email_verified: true,
      name: 'Breno Vilela',
      nonce: 'n-ok',
      aud: 'client-abc',
    },
    basePolicy
  );
  assert.equal(ok.ok, true);
  if (ok.ok) assert.equal(ok.email, 'breno@objetivaatacadista.com.br');

  // Wrong domain
  const badDomain = validateOidcIdentity(
    { sub: 's2', email: 'intruder@gmail.com', email_verified: true, nonce: 'n-ok', aud: 'client-abc' },
    basePolicy
  );
  assert.equal(badDomain.ok, false);

  // Wrong nonce
  const badNonce = validateOidcIdentity(
    { sub: 's3', email: 'ops@objetivaatacadista.com.br', email_verified: true, nonce: 'replay', aud: 'client-abc' },
    basePolicy
  );
  assert.equal(badNonce.ok, false);

  // Unverified email
  const unverified = validateOidcIdentity(
    { sub: 's4', email: 'ops@objetivaatacadista.com.br', email_verified: false, nonce: 'n-ok', aud: 'client-abc' },
    basePolicy
  );
  assert.equal(unverified.ok, false);
});

test('fetchOidcDiscovery blocks SSRF private URLs', async () => {
  await assert.rejects(
    () => fetchOidcDiscovery('http://127.0.0.1:8080/realms/internal'),
    /SSRF/
  );
});
