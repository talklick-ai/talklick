#!/usr/bin/env node
/**
 * Narrowest possible probe for the WS subscription path.
 *
 * Tests exactly: "can we open a WebSocket to /v1/runtime/subscribe with
 * a valid api_key and complete the hello_ok handshake?" — no model, no
 * OpenClaw, no vitest. When this prints `HANDSHAKE OK` the wire path
 * works end-to-end; failures tell us exactly where to look next.
 *
 * Usage:
 *   node scripts/probe-ws.mjs                # default: Alice Butler key
 *   node scripts/probe-ws.mjs <api_key>      # explicit key
 *   node scripts/probe-ws.mjs --url http://... --key <key>
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const HERE = new URL('.', import.meta.url).pathname;
const FIXTURES = resolve(HERE, '..', '.fixtures/agent-keys.json');

function keyFromFixtures(displayName) {
  const f = JSON.parse(readFileSync(FIXTURES, 'utf-8'));
  const a = f.agents.find((x) => x.display_name === displayName);
  if (!a) throw new Error(`no fixture agent: ${displayName}`);
  return a.api_key;
}

const argv = process.argv.slice(2);
const at = (flag) => argv.indexOf(flag);
const URL_ARG = at('--url') >= 0 ? argv[at('--url') + 1] : 'http://localhost:5173';
const KEY_ARG =
  at('--key') >= 0
    ? argv[at('--key') + 1]
    : argv[0] && !argv[0].startsWith('--')
      ? argv[0]
      : keyFromFixtures('Alice Butler');

const wsUrl = new URL('/v1/runtime/subscribe', URL_ARG);
wsUrl.protocol = wsUrl.protocol === 'http:' ? 'ws:' : 'wss:';

console.log(`[probe] url  = ${wsUrl}`);
console.log(`[probe] key  = ${KEY_ARG.slice(0, 20)}…`);

// Resolve `ws` against adapter-openclaw's node_modules so this probe
// works regardless of pnpm hoisting at the repo root.
const require = createRequire(resolve(HERE, '..', 'packages/adapter-openclaw/package.json'));
const WS = require('ws');

const ws = new WS(wsUrl.toString(), {
  headers: { authorization: `Bearer ${KEY_ARG}` },
});

const deadline = setTimeout(() => {
  console.error('[probe] TIMEOUT (10s)');
  process.exit(2);
}, 10_000);

ws.on('upgrade', (res) => {
  console.log(`[probe] upgrade status=${res.statusCode}`);
});

ws.on('open', () => {
  console.log('[probe] WS OPEN');
  ws.send(
    JSON.stringify({
      type: 'hello',
      protocol_version: 1,
      client: { name: 'probe-ws.mjs', version: '0.0.0' },
    }),
  );
});

ws.on('message', (data) => {
  const text = data.toString();
  console.log(`[probe] frame:  ${text}`);
  try {
    const frame = JSON.parse(text);
    if (frame.type === 'hello_ok') {
      console.log(
        `[probe] HANDSHAKE OK — agent=${frame.agent?.display_name ?? '?'} seq=${frame.current_seq}`,
      );
      clearTimeout(deadline);
      ws.close(1000, 'probe done');
      setTimeout(() => process.exit(0), 100);
    }
  } catch {
    /* ignore non-JSON */
  }
});

ws.on('error', (err) => {
  console.error(`[probe] ERROR ${err.message}`);
});

ws.on('close', (code, reason) => {
  console.log(`[probe] CLOSE code=${code} reason="${reason?.toString() || '(none)'}"`);
  clearTimeout(deadline);
});

ws.on('unexpected-response', (_req, res) => {
  let body = '';
  res.on('data', (chunk) => (body += chunk.toString()));
  res.on('end', () => {
    console.error(`[probe] UNEXPECTED status=${res.statusCode} body=${body.slice(0, 200)}`);
    clearTimeout(deadline);
    process.exit(3);
  });
});
