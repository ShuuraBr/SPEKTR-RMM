import test from 'node:test';
import assert from 'node:assert/strict';
import { buildOpenApiSpec, renderApiDocsHtml } from '../src/lib/openapi';

test('buildOpenApiSpec produces a valid OpenAPI 3.1 document with Zod-derived schemas', () => {
  const spec = buildOpenApiSpec('2.50.66', 'https://api.example.com');
  assert.equal(spec.openapi, '3.1.0');
  assert.equal(spec.info.version, '2.50.66');
  assert.equal(spec.servers[0].url, 'https://api.example.com');

  // Verify key paths exist
  assert.ok(spec.paths['/health/ready']);
  assert.ok(spec.paths['/metrics']);
  assert.ok(spec.paths['/api/auth/refresh']);
  assert.ok(spec.paths['/api/webhooks/{id}/deliveries']);
  assert.ok(spec.paths['/api/webhooks/deliveries/{deliveryId}/replay']);

  // Verify Zod v4 JSON Schema generation populated properties
  assert.equal(spec.components.schemas.LoginRequest.type, 'object');
  assert.ok(spec.components.schemas.LoginRequest.properties.email);
  assert.ok(spec.components.schemas.RefreshTokenRequest.properties.refresh_token);
  assert.ok(spec.components.schemas.WebhookCreateRequest.properties.webhook_url);
});

test('renderApiDocsHtml returns self-contained HTML referencing /openapi.json', () => {
  const html = renderApiDocsHtml('/openapi.json', '2.50.66');
  assert.match(html, /<!doctype html>/i);
  assert.match(html, /\/openapi\.json/);
  assert.match(html, /v2\.50\.66/);
});
