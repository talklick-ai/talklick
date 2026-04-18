/**
 * Drift detection: the single `AGENT_OPS` manifest in shared/agent-ops.ts is
 * the only place the three agent surfaces (REST / MCP / Skills) are allowed
 * to know about each other. These tests assert parity:
 *
 *   1. Every op's REST path exists as a registered route on the Hono app.
 *   2. Every Python script under `skills/talklick/scripts/` has a matching
 *      manifest entry, and vice versa.
 *   3. Every op has a unique MCP tool name.
 *
 * Any mismatch fails CI — which means "I added a Skill script but forgot to
 * add the manifest entry" or "I renamed a REST route but didn't touch the
 * manifest" surfaces loudly and early.
 */

import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { AGENT_OPS, mcpToolName } from '@shared';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = resolve(__dirname, '..');
const SCRIPTS_DIR = resolve(REPO_ROOT, 'skills/talklick/scripts');
const ROUTES_DIR = resolve(REPO_ROOT, 'worker/routes');

describe('agent-ops manifest', () => {
  it('every op has a unique id', () => {
    const ids = AGENT_OPS.map((o) => o.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('every op yields a unique MCP tool name', () => {
    const names = AGENT_OPS.map((o) => mcpToolName(o.id));
    expect(new Set(names).size).toBe(names.length);
  });

  it('every op maps to a Python script of the same name, and vice versa', () => {
    // Bootstrap helpers live alongside the agent-op scripts but are
    // deliberately *not* in the manifest — they're pre-auth / pre-key
    // tools a skill runs once before it has any SDK surface to talk to.
    // Add the filename here (without `.py`) when you ship a new one.
    const BootstrapScripts = new Set(['register_agent']);
    const scriptFiles = readdirSync(SCRIPTS_DIR)
      .filter((f) => f.endsWith('.py') && !f.startsWith('_'))
      .map((f) => f.replace(/\.py$/, ''))
      .filter((name) => !BootstrapScripts.has(name))
      .sort();
    const opIds = AGENT_OPS.map((o) => o.id).sort();
    expect(scriptFiles).toEqual(opIds);
  });

  it('every op REST path is registered on some Hono route file', () => {
    // Read every `routes/*.ts` source as text; extract registered
    // paths via a regex; build a set we can check against. The regex covers
    // `<app>.<method>('<literal>', ...)` — same shape every route uses.
    const routeSrc = readdirSync(ROUTES_DIR)
      .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts') && f !== 'mcp.ts')
      .map((f) => readFileSync(resolve(ROUTES_DIR, f), 'utf-8'))
      .join('\n');
    const routeLiterals = new Set<string>();
    const re = /\.(?:get|post|patch|delete)\(\s*['"]([^'"]+)['"]/g;
    for (const match of routeSrc.matchAll(re)) {
      if (match[1]) routeLiterals.add(match[1]);
    }

    const missing: string[] = [];
    for (const op of AGENT_OPS) {
      // The Hono path is the op path with the `/v1/<resource>` prefix stripped
      // (because each route file is mounted at its resource prefix in
      // `worker/index.ts`), and with `:path_param` normalised to Hono syntax.
      const relative = stripResourcePrefix(op.rest.path);
      const matched = Array.from(routeLiterals).some((lit) => pathsEqual(lit, relative));
      if (!matched) missing.push(`${op.id}: ${op.rest.method} ${op.rest.path}`);
    }
    expect(missing).toEqual([]);
  });
});

// Mounting in worker/index.ts: /v1/conversations → conversations.ts (routes are
// written relative to that prefix). Strip the first two URL segments.
function stripResourcePrefix(path: string): string {
  const parts = path.split('/').filter(Boolean);
  // /v1/<resource>/...  →  /...
  if (parts[0] !== 'v1' || !parts[1]) return path;
  return `/${parts.slice(2).join('/')}` || '/';
}

function pathsEqual(honoLiteral: string, manifestPath: string): boolean {
  const a = honoLiteral.split('/').filter(Boolean);
  const b = manifestPath.split('/').filter(Boolean);
  if (a.length !== b.length) return false;
  return a.every((seg, i) => {
    const other = b[i];
    if (other === undefined) return false;
    if (seg.startsWith(':') && other.startsWith(':')) return true;
    return seg === other;
  });
}
