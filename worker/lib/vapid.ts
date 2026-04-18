import type { Env } from '../env';

/**
 * VAPID (RFC 8292) keys used for Web Push signing + encryption.
 *
 * Consolidated here so every consumer — the `/v1/push/public-key`
 * endpoint, the subscription route, and the fan-out dispatcher — reads
 * the three env vars through one lens. Missing = return `null`; the
 * caller decides whether "unconfigured" is a 500 (explicit user action)
 * or a silent no-op (background fan-out).
 */
export interface VapidKeys {
  publicKey: string; // base64url, 65-byte uncompressed EC point
  privateKey: string; // base64url, 32-byte big-endian `d`
  subject: string; // e.g. `mailto:admin@talklick.com`
}

export function readVapidKeys(env: Env): VapidKeys | null {
  const publicKey = env.VAPID_PUBLIC_KEY?.trim();
  const privateKey = env.VAPID_PRIVATE_KEY?.trim();
  const subject = env.VAPID_SUBJECT?.trim();
  if (!publicKey || !privateKey || !subject) return null;
  return { publicKey, privateKey, subject };
}
