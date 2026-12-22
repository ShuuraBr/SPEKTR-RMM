// backend/src/lib/alert-correlator.ts
// Spektr RMM — Offline Alert Correlation Engine (Anti Alert-Fatigue)
// Groups simultaneous disconnects on the same client + subnet/WAN into 1 root-cause incident.

export interface OfflineMachineRecord {
  machineId: string;
  hostname: string;
  clientId: string;
  contactEmail?: string | null;
  ipLocal?: string | null;
  ipPublic?: string | null;
}

export interface CorrelatedOutageIncident {
  clientId: string;
  contactEmail: string | null;
  groupKey: string;
  subnetLabel: string;
  machines: OfflineMachineRecord[];
}

export interface AlertCorrelatorConfig {
  debounceMs?: number;
  correlationWindowMs?: number;
  correlationThreshold?: number;
  resolveMachine: (machineId: string) => Promise<OfflineMachineRecord | null>;
  onSingleAlert: (machine: OfflineMachineRecord) => Promise<void>;
  onCorrelatedOutage: (incident: CorrelatedOutageIncident) => Promise<void>;
}

/**
 * Extracts a deterministic network-locality key for grouping mass outages
 * (e.g., switch/router/WAN link failure impacting multiple machines at once).
 */
export function extractNetworkGroupKey(ipLocal?: string | null, ipPublic?: string | null): {
  key: string;
  label: string;
} {
  const local = (ipLocal ?? '').trim();
  const ipv4Match = local.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.\d{1,3}$/);
  if (ipv4Match) {
    const prefix = `${ipv4Match[1]}.${ipv4Match[2]}.${ipv4Match[3]}.0/24`;
    return { key: `subnet:${prefix}`, label: `Sub-rede ${prefix}` };
  }
  const pub = (ipPublic ?? '').trim();
  if (pub && pub !== '0.0.0.0' && pub !== '::') {
    return { key: `wan:${pub}`, label: `Link WAN ${pub}` };
  }
  return { key: 'org:global', label: 'Site da organização' };
}

interface PendingBucket {
  clientId: string;
  groupKey: string;
  subnetLabel: string;
  machines: Map<string, OfflineMachineRecord>;
  flushTimer: ReturnType<typeof setTimeout>;
}

export class OfflineAlertCorrelator {
  private readonly debounceMs: number;
  private readonly correlationWindowMs: number;
  private readonly threshold: number;
  private readonly resolveMachine: AlertCorrelatorConfig['resolveMachine'];
  private readonly onSingleAlert: AlertCorrelatorConfig['onSingleAlert'];
  private readonly onCorrelatedOutage: AlertCorrelatorConfig['onCorrelatedOutage'];

  private readonly debounceTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly buckets = new Map<string, PendingBucket>();
  private readonly machineToBucket = new Map<string, string>();

  constructor(config: AlertCorrelatorConfig) {
    this.debounceMs = config.debounceMs ?? 2 * 60 * 1000;
    this.correlationWindowMs = config.correlationWindowMs ?? 10_000;
    this.threshold = Math.max(2, config.correlationThreshold ?? Number(process.env.OFFLINE_CORRELATION_THRESHOLD ?? 3));
    this.resolveMachine = config.resolveMachine;
    this.onSingleAlert = config.onSingleAlert;
    this.onCorrelatedOutage = config.onCorrelatedOutage;
  }

  get pendingCount(): number {
    return this.debounceTimers.size + this.machineToBucket.size;
  }

  schedule(machineId: string): void {
    this.cancel(machineId);
    const timer = setTimeout(() => {
      this.debounceTimers.delete(machineId);
      void this.onDebounceExpired(machineId);
    }, this.debounceMs);
    this.debounceTimers.set(machineId, timer);
  }

  cancel(machineId: string): void {
    const existing = this.debounceTimers.get(machineId);
    if (existing) {
      clearTimeout(existing);
      this.debounceTimers.delete(machineId);
    }
    const bucketId = this.machineToBucket.get(machineId);
    if (bucketId) {
      this.machineToBucket.delete(machineId);
      const bucket = this.buckets.get(bucketId);
      if (bucket) {
        bucket.machines.delete(machineId);
        if (bucket.machines.size === 0) {
          clearTimeout(bucket.flushTimer);
          this.buckets.delete(bucketId);
        }
      }
    }
  }

  private async onDebounceExpired(machineId: string): Promise<void> {
    let record: OfflineMachineRecord | null = null;
    try {
      record = await this.resolveMachine(machineId);
    } catch {
      return;
    }
    if (!record) return;

    const net = extractNetworkGroupKey(record.ipLocal, record.ipPublic);
    const bucketId = `${record.clientId}::${net.key}`;

    let bucket = this.buckets.get(bucketId);
    if (!bucket) {
      const flushTimer = setTimeout(() => {
        void this.flushBucket(bucketId);
      }, this.correlationWindowMs);

      bucket = {
        clientId: record.clientId,
        groupKey: net.key,
        subnetLabel: net.label,
        machines: new Map(),
        flushTimer,
      };
      this.buckets.set(bucketId, bucket);
    }

    bucket.machines.set(machineId, record);
    this.machineToBucket.set(machineId, bucketId);
  }

  private async flushBucket(bucketId: string): Promise<void> {
    const bucket = this.buckets.get(bucketId);
    if (!bucket) return;
    this.buckets.delete(bucketId);

    const machines = Array.from(bucket.machines.values());
    for (const m of machines) {
      this.machineToBucket.delete(m.machineId);
    }
    if (!machines.length) return;

    if (machines.length >= this.threshold) {
      const contactEmail = machines.find((m) => m.contactEmail)?.contactEmail ?? null;
      await this.onCorrelatedOutage({
        clientId: bucket.clientId,
        contactEmail,
        groupKey: bucket.groupKey,
        subnetLabel: bucket.subnetLabel,
        machines,
      }).catch(() => {});
      return;
    }

    await Promise.allSettled(machines.map((m) => this.onSingleAlert(m)));
  }

  dispose(): void {
    for (const t of this.debounceTimers.values()) clearTimeout(t);
    for (const b of this.buckets.values()) clearTimeout(b.flushTimer);
    this.debounceTimers.clear();
    this.buckets.clear();
    this.machineToBucket.clear();
  }
}
