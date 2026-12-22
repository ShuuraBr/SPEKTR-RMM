// backend/src/lib/metrics.ts
// Spektr RMM — Zero-Dependency Prometheus Metrics & HTTP Telemetry Registry

const DURATION_BUCKETS_MS = [10, 25, 50, 100, 250, 500, 1000, 2500, 5000] as const;

export type WebhookMetricOutcome =
  | 'success'
  | 'retried_success'
  | 'failed'
  | 'dead_letter'
  | 'blocked';

export type AuthMetricEvent =
  | 'login'
  | 'refresh'
  | 'logout'
  | 'logout_all'
  | 'revoked_rejected'
  | 'refresh_reuse_detected';

export interface RuntimeGauges {
  wsAgentsConnected: number;
  rdpSessionsActive: number;
  agentRequestsInflight: number;
  offlineTimersPending: number;
  cacheAvailable: boolean;
}

interface HistogramState {
  buckets: number[]; // parallel to DURATION_BUCKETS_MS
  count: number;
  sumMs: number;
}

const httpRequests = new Map<string, number>();
const httpDuration: HistogramState = {
  buckets: DURATION_BUCKETS_MS.map(() => 0),
  count: 0,
  sumMs: 0,
};
const webhookDeliveries = new Map<string, number>();
const authEvents = new Map<string, number>();
const offlineAlerts = new Map<string, number>();

function escapeLabel(val: string): string {
  return val.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n');
}

export function normalizeRouteLabel(rawRoute: string | undefined): string {
  if (!rawRoute) return 'unmatched';
  // Collapse any raw UUIDs or numeric IDs if routeOptions.url wasn't populated
  return rawRoute
    .split('?')[0]
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, ':id')
    .replace(/\/\d+(?=\/|$)/g, '/:id')
    .slice(0, 80);
}

export function recordHttpRequest(
  method: string,
  route: string | undefined,
  statusCode: number,
  durationMs: number
): void {
  const m = (method || 'GET').toUpperCase();
  const r = normalizeRouteLabel(route);
  const statusClass = `${Math.floor(statusCode / 100)}xx`;
  const key = `${m}|${r}|${statusClass}`;
  httpRequests.set(key, (httpRequests.get(key) ?? 0) + 1);

  const safeMs = Number.isFinite(durationMs) && durationMs >= 0 ? durationMs : 0;
  httpDuration.count += 1;
  httpDuration.sumMs += safeMs;
  for (let i = 0; i < DURATION_BUCKETS_MS.length; i++) {
    if (safeMs <= DURATION_BUCKETS_MS[i]) {
      httpDuration.buckets[i] += 1;
    }
  }
}

export function recordWebhookDelivery(channel: string, outcome: WebhookMetricOutcome): void {
  const key = `${channel || 'generic'}|${outcome}`;
  webhookDeliveries.set(key, (webhookDeliveries.get(key) ?? 0) + 1);
}

export function recordAuthEvent(event: AuthMetricEvent): void {
  authEvents.set(event, (authEvents.get(event) ?? 0) + 1);
}

export function recordOfflineAlert(mode: 'individual' | 'correlated'): void {
  offlineAlerts.set(mode, (offlineAlerts.get(mode) ?? 0) + 1);
}

export function resetMetrics(): void {
  httpRequests.clear();
  httpDuration.buckets = DURATION_BUCKETS_MS.map(() => 0);
  httpDuration.count = 0;
  httpDuration.sumMs = 0;
  webhookDeliveries.clear();
  authEvents.clear();
  offlineAlerts.clear();
}

export function renderPrometheusMetrics(gauges: RuntimeGauges): string {
  const lines: string[] = [];
  const mem = process.memoryUsage();

  lines.push('# HELP spektr_process_uptime_seconds Process uptime in seconds.');
  lines.push('# TYPE spektr_process_uptime_seconds gauge');
  lines.push(`spektr_process_uptime_seconds ${process.uptime().toFixed(2)}`);

  lines.push('# HELP spektr_process_memory_rss_bytes Resident set size in bytes.');
  lines.push('# TYPE spektr_process_memory_rss_bytes gauge');
  lines.push(`spektr_process_memory_rss_bytes ${mem.rss}`);

  lines.push('# HELP spektr_process_heap_used_bytes V8 heap used in bytes.');
  lines.push('# TYPE spektr_process_heap_used_bytes gauge');
  lines.push(`spektr_process_heap_used_bytes ${mem.heapUsed}`);

  lines.push('# HELP spektr_ws_agents_connected Currently connected endpoint agents via WebSocket.');
  lines.push('# TYPE spektr_ws_agents_connected gauge');
  lines.push(`spektr_ws_agents_connected ${gauges.wsAgentsConnected}`);

  lines.push('# HELP spektr_rdp_sessions_active Active binary RDP sessions.');
  lines.push('# TYPE spektr_rdp_sessions_active gauge');
  lines.push(`spektr_rdp_sessions_active ${gauges.rdpSessionsActive}`);

  lines.push('# HELP spektr_agent_requests_inflight Pending synchronous RPC requests to agents.');
  lines.push('# TYPE spektr_agent_requests_inflight gauge');
  lines.push(`spektr_agent_requests_inflight ${gauges.agentRequestsInflight}`);

  lines.push('# HELP spektr_offline_timers_pending Pending offline alert debounce timers.');
  lines.push('# TYPE spektr_offline_timers_pending gauge');
  lines.push(`spektr_offline_timers_pending ${gauges.offlineTimersPending}`);

  lines.push('# HELP spektr_cache_available Whether Redis/cache adapter reports ready (1=yes, 0=no).');
  lines.push('# TYPE spektr_cache_available gauge');
  lines.push(`spektr_cache_available ${gauges.cacheAvailable ? 1 : 0}`);

  lines.push('# HELP spektr_http_requests_total Total HTTP requests handled by method, route, and status class.');
  lines.push('# TYPE spektr_http_requests_total counter');
  for (const [key, count] of httpRequests.entries()) {
    const [method, route, statusClass] = key.split('|');
    lines.push(
      `spektr_http_requests_total{method="${escapeLabel(method)}",route="${escapeLabel(route)}",status_class="${escapeLabel(statusClass)}"} ${count}`
    );
  }

  lines.push('# HELP spektr_http_request_duration_ms HTTP request duration histogram in milliseconds.');
  lines.push('# TYPE spektr_http_request_duration_ms histogram');
  for (let i = 0; i < DURATION_BUCKETS_MS.length; i++) {
    lines.push(`spektr_http_request_duration_ms_bucket{le="${DURATION_BUCKETS_MS[i]}"} ${httpDuration.buckets[i]}`);
  }
  lines.push(`spektr_http_request_duration_ms_bucket{le="+Inf"} ${httpDuration.count}`);
  lines.push(`spektr_http_request_duration_ms_sum ${httpDuration.sumMs.toFixed(2)}`);
  lines.push(`spektr_http_request_duration_ms_count ${httpDuration.count}`);

  lines.push('# HELP spektr_webhook_deliveries_total Total webhook deliveries by channel and outcome.');
  lines.push('# TYPE spektr_webhook_deliveries_total counter');
  for (const [key, count] of webhookDeliveries.entries()) {
    const [channel, outcome] = key.split('|');
    lines.push(
      `spektr_webhook_deliveries_total{channel="${escapeLabel(channel)}",outcome="${escapeLabel(outcome)}"} ${count}`
    );
  }

  lines.push('# HELP spektr_auth_events_total Authentication and session lifecycle events.');
  lines.push('# TYPE spektr_auth_events_total counter');
  for (const [event, count] of authEvents.entries()) {
    lines.push(`spektr_auth_events_total{event="${escapeLabel(event)}"} ${count}`);
  }

  lines.push('# HELP spektr_offline_alerts_total Offline alerts dispatched (individual vs correlated mass outage).');
  lines.push('# TYPE spektr_offline_alerts_total counter');
  for (const [mode, count] of offlineAlerts.entries()) {
    lines.push(`spektr_offline_alerts_total{mode="${escapeLabel(mode)}"} ${count}`);
  }

  return lines.join('\n') + '\n';
}
