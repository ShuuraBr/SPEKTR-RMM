import test from 'node:test';
import assert from 'node:assert/strict';
import { isSafeWebhookUrl } from '../src/lib/url-safety';

test('isSafeWebhookUrl allows public http/https webhook URLs', () => {
  assert.equal(isSafeWebhookUrl('https://hooks.slack.com/services/T00/B00/XXX'), true);
  assert.equal(isSafeWebhookUrl('https://outlook.office.com/webhook/abc'), true);
  assert.equal(isSafeWebhookUrl('http://api.example.org/hook'), true);
});

test('isSafeWebhookUrl blocks non-http protocols, localhost, RFC1918 and cloud metadata', () => {
  for (const url of [
    'file:///etc/passwd',
    'ftp://example.com/file',
    'http://localhost:3001/internal',
    'http://api.localhost/hook',
    'http://127.0.0.1/admin',
    'http://127.0.0.2/admin',
    'http://0.0.0.0/',
    'http://169.254.169.254/latest/meta-data/',
    'http://10.0.0.1/internal',
    'http://192.168.1.1/router',
    'http://172.16.0.1/private',
    'http://172.31.255.254/private',
    'http://100.64.0.1/cgnat',
    'http://printer.local/hook',
    'http://service.internal/hook',
  ]) {
    assert.equal(isSafeWebhookUrl(url), false, `expected ${url} to be blocked`);
  }
});

test('isSafeWebhookUrl blocks IPv6 loopback, link-local, ULA and IPv4-mapped private addresses', () => {
  for (const url of [
    'http://[::1]/admin',
    'http://[::]/admin',
    'http://[fe80::1]/meta',
    'http://[fc00::1]/internal',
    'http://[fd12:3456::1]/internal',
    'http://[::ffff:127.0.0.1]/admin',
    'http://[::ffff:169.254.169.254]/latest/meta-data/',
    'http://[::ffff:10.0.0.5]/internal',
  ]) {
    assert.equal(isSafeWebhookUrl(url), false, `expected ${url} to be blocked`);
  }
});
