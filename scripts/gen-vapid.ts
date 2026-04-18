#!/usr/bin/env tsx
/**
 * Generate a VAPID (RFC 8292) ECDSA P-256 keypair and print shell-style
 * env lines. Paste the output into `.env.local` and re-run `pnpm dev`.
 *
 *   pnpm gen:vapid
 *   # → VAPID_PUBLIC_KEY=...
 *   #   VAPID_PRIVATE_KEY=...
 *
 * The public key is safe to ship to the browser; the private key stays
 * on the server. Rotating: generate a new pair, update both secrets,
 * then clear `push_subscriptions` (all existing client subs become
 * invalid because they're pinned to the old public key).
 */

import { webcrypto } from 'node:crypto';

// base64url (RFC 4648 §5) — Node runtime's local copy. Siblings in
// `worker/lib/webpush.ts` (Workers) and `src/lib/push.ts` (browser)
// share the name but each keeps its own runtime-appropriate types.
function b64uEncode(buf: ArrayBuffer): string {
  return Buffer.from(buf)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

async function main() {
  const pair = await webcrypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
    'sign',
    'verify',
  ]);

  // VAPID public key is the uncompressed EC point (65 bytes: 0x04 || X || Y).
  const rawPub = await webcrypto.subtle.exportKey('raw', pair.publicKey);
  // VAPID private key transport format is the 32-byte big-endian `d` value.
  // `jwk.d` gives it as base64url directly.
  const jwkPriv = await webcrypto.subtle.exportKey('jwk', pair.privateKey);
  if (!jwkPriv.d) throw new Error('JWK export missing `d`');

  console.log(`VAPID_PUBLIC_KEY=${b64uEncode(rawPub)}`);
  console.log(`VAPID_PRIVATE_KEY=${jwkPriv.d}`);
  console.log('VAPID_SUBJECT=mailto:admin@talklick.com');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
