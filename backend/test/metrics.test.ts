import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeRouteLabel,
  recordHttpRequest,
  recordWebhookDelivery,
  recordAuthEvent,
  renderPrometheusMetrics,
  resetMetrics,
} from '../src/lib/metrics';

test('normalizeRouteLabel collapses UUIDs, numeric IDs, and query strings', () => {
  assert.equal(normalizeRouteLabel(undefined), 'unmatched');
  assert.equal(
    normalizeRouteLabel('/api/machines/123e4567-e89b-12d3-a456-426614174000/telemetry?limit=50'),
    '/api/machines/:id/telemetry'
  );
  assert.equal(normalizeRouteLabel('/api/tickets/42/comments'), '/api/tickets/:id/comments');
});

test('renderPrometheusMetrics outputs valid exposition format with gauges, counters, and histogram', () => {
  resetMetrics();
  recordHttpRequest('get', '/api/machines', 200, 18.5);
  recordHttpRequest('POST', '/api/auth/login', 401, 120);
  recordWebhookDelivery('slack', 'success');
  recordWebhookDelivery('generic', 'dead_letter');
  recordAuthEvent('refresh');

  const out = renderPrometheusMetrics({
    wsAgentsConnected: 42,
    rdpSessionsActive: 3,
    agentRequestsInflight: 1,
    offlineTimersPending: 2,
    cacheAvailable: true,
  });

  assert.match(out, /spektr_ws_agents_connected 42/);
  assert.match(out, /spektr_rdp_sessions_active 3/);
  assert.match(out, /spektr_cache_available 1/);
  assert.match(out, /spektr_http_requests_total\{method="GET",route="\/api\/machines",status_class="2xx"\} 1/);
  assert.match(out, /spektr_http_requests_total\{method="POST",route="\/api\/auth\/login",status_class="4xx"\} 1/);
  assert.match(out, /spektr_http_request_duration_ms_bucket\{le="10"\} 0/);
  assert.match(out, /spektr_http_request_duration_ms_bucket\{le="25"\} 1/);
  assert.match(out, /spektr_http_request_duration_ms_bucket\{le="250"\} 2/);
  assert.match(out, /spektr_http_request_duration_ms_bucket\{le="\+Inf"\} 2/);
  assert.match(out, /spektr_http_request_duration_ms_count 2/);
  assert.match(out, /spektr_webhook_deliveries_total\{channel="slack",outcome="success"\} 1/);
  assert.match(out, /spektr_webhook_deliveries_total\{channel="generic",outcome="dead_letter"\} 1/);
  assert.match(out, /spektr_auth_events_total\{event="refresh"\} 1/);
});
