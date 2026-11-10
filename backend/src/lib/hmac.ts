// backend/src/lib/hmac.ts
// Spektr RMM — HMAC Command Signing & Verification (Zero Trust)
import { createHmac, timingSafeEqual } from 'crypto';

export const SYSTEM_HMAC_SECRET = process.env.AGENT_HMAC_SECRET ?? 'spektr-agent-hmac-master-key-2026';

export interface SignedCommand<T = unknown> {
  type: string;
  payload: T;
  timestamp: number;
  signature: string;
}

export function computeHmacMessage(type: string, payload: unknown, timestamp: number): string {
  const payloadStr = typeof payload === 'string' ? payload : (payload === undefined ? '{}' : JSON.stringify(payload));
  return `${type}:${timestamp}:${payloadStr}`;
}

export function signCommand<T>(type: string, payload: T, secret = SYSTEM_HMAC_SECRET): SignedCommand<T> {
  const timestamp = Date.now();
  const message = computeHmacMessage(type, payload, timestamp);
  const signature = createHmac('sha256', secret).update(message).digest('hex');
  return {
    type,
    payload,
    timestamp,
    signature,
  };
}

export function verifyCommand(msg: SignedCommand<unknown>, secret = SYSTEM_HMAC_SECRET, maxAgeMs = 300000): boolean {
  if (!msg || !msg.signature || !msg.timestamp) return false;
  // Replay protection: within 5 minutes
  if (Math.abs(Date.now() - msg.timestamp) > maxAgeMs) return false;

  const message = computeHmacMessage(msg.type, msg.payload, msg.timestamp);
  const expected = createHmac('sha256', secret).update(message).digest('hex');

  try {
    return timingSafeEqual(Buffer.from(msg.signature, 'hex'), Buffer.from(expected, 'hex'));
  } catch {
    return false;
  }
}
