/**
 * Web Push delivery over Cloudflare Workers' Web Crypto API.
 *
 * Implements:
 *   - VAPID (RFC 8292) JWT signing with an ES256 private key
 *   - `aes128gcm` message encryption (RFC 8291)
 *   - `POST <endpoint>` with the correct Web Push headers (RFC 8030)
 *
 * No npm dependencies — the `web-push` library relies on Node crypto and
 * doesn't run in Workers. Everything below uses `crypto.subtle`, which is
 * available in every Worker runtime.
 *
 * Exports:
 *   buildVapidAuthHeader(endpoint, vapid)  → `vapid t=<jwt>, k=<pubkey>`
 *   encryptPushPayload(subscription, payload) → ArrayBuffer
 *   deliverPush(subscription, payload, vapid, ttl?) → Response
 */

import type { DbPushSubscription } from '../db';
import type { VapidKeys } from './vapid';

// ─── base64url (RFC 4648 §5) — this runtime's local copy ────────────────────
// There are sibling copies in `src/lib/push.ts` (browser) and
// `scripts/gen-vapid.ts` (node). Keep the function names consistent across
// all three so they read as one idiom; don't consolidate across runtimes
// because each has its own type-library quirks (ArrayBuffer vs Uint8Array
// vs Buffer) and a shared helper ends up wider than the three direct ones.

function b64uDecode(s: string): Uint8Array {
  const b64 = s
    .replaceAll('-', '+')
    .replaceAll('_', '/')
    .padEnd(s.length + ((4 - (s.length % 4)) % 4), '=');
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function b64uEncode(bytes: Uint8Array | ArrayBuffer): string {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let bin = '';
  for (let i = 0; i < arr.length; i++) bin += String.fromCharCode(arr[i] as number);
  return btoa(bin).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

function concat(...parts: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const p of parts) total += p.length;
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

// ─── VAPID JWT (ES256 over P-256) ───────────────────────────────────────────

async function importVapidSigningKey(privB64u: string, pubB64u: string): Promise<CryptoKey> {
  const d = b64uDecode(privB64u);
  const pub = b64uDecode(pubB64u);
  if (pub.length !== 65 || pub[0] !== 0x04) {
    throw new Error('VAPID public key must be a 65-byte uncompressed EC point');
  }
  const x = pub.slice(1, 33);
  const y = pub.slice(33, 65);
  const jwk: JsonWebKey = {
    kty: 'EC',
    crv: 'P-256',
    d: b64uEncode(d),
    x: b64uEncode(x),
    y: b64uEncode(y),
    ext: true,
  };
  return crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, [
    'sign',
  ]);
}

async function signVapidJwt(aud: string, vapid: VapidKeys, ttlSec: number): Promise<string> {
  const header = { alg: 'ES256', typ: 'JWT' };
  const payload = {
    aud,
    exp: Math.floor(Date.now() / 1000) + ttlSec,
    sub: vapid.subject,
  };
  const headerB64 = b64uEncode(new TextEncoder().encode(JSON.stringify(header)));
  const payloadB64 = b64uEncode(new TextEncoder().encode(JSON.stringify(payload)));
  const data = new TextEncoder().encode(`${headerB64}.${payloadB64}`);

  const key = await importVapidSigningKey(vapid.privateKey, vapid.publicKey);
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, data);
  return `${headerB64}.${payloadB64}.${b64uEncode(sig)}`;
}

/** Build the `Authorization: vapid t=<jwt>, k=<pub>` header for an endpoint. */
export async function buildVapidAuthHeader(
  endpoint: string,
  vapid: VapidKeys,
  ttlSec = 12 * 60 * 60,
): Promise<string> {
  const url = new URL(endpoint);
  const aud = `${url.protocol}//${url.host}`;
  const jwt = await signVapidJwt(aud, vapid, ttlSec);
  return `vapid t=${jwt}, k=${vapid.publicKey}`;
}

// ─── aes128gcm content encoding (RFC 8291) ──────────────────────────────────

async function hkdf(
  ikm: Uint8Array,
  salt: Uint8Array,
  info: Uint8Array,
  length: number,
): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', ikm as BufferSource, 'HKDF', false, [
    'deriveBits',
  ]);
  const bits = await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt: salt as BufferSource, info: info as BufferSource },
    key,
    length * 8,
  );
  return new Uint8Array(bits);
}

async function importEcdhPublicKey(rawB64u: string): Promise<CryptoKey> {
  const raw = b64uDecode(rawB64u);
  return crypto.subtle.importKey(
    'raw',
    raw as BufferSource,
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    [],
  );
}

/**
 * Encrypt a UTF-8 payload for a specific subscription per RFC 8291.
 * Returns the full body of the push request (salt + rs + idlen + server_pub + ciphertext).
 */
export async function encryptPushPayload(
  sub: Pick<DbPushSubscription, 'p256dh' | 'auth'>,
  payload: Uint8Array,
): Promise<Uint8Array> {
  if (payload.length > 4078) {
    // rs=4096, and 4078 + 16 (GCM tag) + 2 (pad delim) = 4096
    throw new Error('Push payload exceeds 4078 bytes after overhead');
  }

  // Ephemeral ECDH key pair (server-side). Cloudflare's types return the
  // union `CryptoKey | CryptoKeyPair` for `generateKey` — at runtime we
  // always get a pair for ECDH, so narrow via cast.
  const serverKey = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, [
    'deriveBits',
  ])) as CryptoKeyPair;
  const serverPubRaw = new Uint8Array(
    (await crypto.subtle.exportKey('raw', serverKey.publicKey)) as ArrayBuffer,
  );

  const clientPub = await importEcdhPublicKey(sub.p256dh);
  const clientPubRaw = b64uDecode(sub.p256dh);
  const authSecret = b64uDecode(sub.auth);

  // ECDH shared secret. The `public` field is defined by the Web Crypto
  // spec for ECDH; Workers' type definitions miss it, so we cast.
  const sharedBits = await crypto.subtle.deriveBits(
    { name: 'ECDH', public: clientPub } as unknown as SubtleCryptoDeriveKeyAlgorithm,
    serverKey.privateKey,
    256,
  );
  const shared = new Uint8Array(sharedBits);

  // PRK_key = HKDF(salt=auth_secret, ikm=shared, info="WebPush: info\0"||ua_public||as_public, L=32)
  const keyInfo = concat(new TextEncoder().encode('WebPush: info\0'), clientPubRaw, serverPubRaw);
  const ikm = await hkdf(shared, authSecret, keyInfo, 32);

  // Random 16-byte salt for the content encryption.
  const salt = crypto.getRandomValues(new Uint8Array(16));

  // CEK = HKDF(salt=salt, ikm=IKM, info="Content-Encoding: aes128gcm\0", L=16)
  const cek = await hkdf(ikm, salt, new TextEncoder().encode('Content-Encoding: aes128gcm\0'), 16);
  // NONCE = HKDF(salt=salt, ikm=IKM, info="Content-Encoding: nonce\0", L=12)
  const nonce = await hkdf(ikm, salt, new TextEncoder().encode('Content-Encoding: nonce\0'), 12);

  // Plaintext for AES-GCM = payload || 0x02 (single-record padding delimiter)
  const plaintext = concat(payload, new Uint8Array([0x02]));

  const cekKey = await crypto.subtle.importKey('raw', cek as BufferSource, 'AES-GCM', false, [
    'encrypt',
  ]);
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: nonce as BufferSource },
      cekKey,
      plaintext as BufferSource,
    ),
  );

  // Wire format: salt(16) | rs(4, BE) | idlen(1) | keyid(65) | ciphertext
  const header = new Uint8Array(16 + 4 + 1 + 65);
  header.set(salt, 0);
  // rs = 4096 as a big-endian uint32
  header[16] = 0x00;
  header[17] = 0x00;
  header[18] = 0x10;
  header[19] = 0x00;
  header[20] = 65; // idlen
  header.set(serverPubRaw, 21);

  return concat(header, ciphertext);
}

// ─── Delivery ──────────────────────────────────────────────────────────────

export interface PushDeliveryResult {
  ok: boolean;
  status: number;
  /** `gone` = 404/410: subscription revoked; caller should disable the row. */
  gone: boolean;
}

/**
 * Send one notification to one subscription. Caller decides what to do with
 * `gone=true` (usually: mark the row disabled so we stop retrying).
 */
export async function deliverPush(
  sub: Pick<DbPushSubscription, 'endpoint' | 'p256dh' | 'auth'>,
  payload: unknown,
  vapid: VapidKeys,
  ttlSec = 60 * 60 * 24,
): Promise<PushDeliveryResult> {
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  const body = await encryptPushPayload(sub, bytes);
  const auth = await buildVapidAuthHeader(sub.endpoint, vapid);

  const res = await fetch(sub.endpoint, {
    method: 'POST',
    headers: {
      Authorization: auth,
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: String(ttlSec),
      Urgency: 'normal',
    },
    body: body as BodyInit,
  });

  // Drain so the socket can be reused; we don't care about the body.
  await res.arrayBuffer().catch(() => undefined);

  return { ok: res.ok, status: res.status, gone: res.status === 404 || res.status === 410 };
}
