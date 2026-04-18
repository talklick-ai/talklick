/**
 * Drift detection for the agent manifest.
 *
 * `shared/agent-ops.ts` is the single source of truth. Three things have
 * to stay in lockstep with it and are asserted here:
 *
 *   1. Every op id is unique; every (op_id, bucket) pair is consistent.
 *   2. Every op's REST path is actually registered on the Hono app — so
 *      an MCP or skill invocation can never 404 against a missing route.
 *   3. `skills/talklick/scripts/_ops.json` is generated from the manifest
 *      (via `pnpm gen:skill-ops`) and must match byte-for-byte. The
 *      `tlk.py` CLI reads this file directly — any drift here silently
 *      breaks the skill.
 *
 * When CI fails on (3), run `pnpm gen:skill-ops` and commit.
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { AGENT_OPS, MCP_BUCKETS, MCP_TOOL_NAMES, opsByBucket } from '@shared';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = resolve(__dirname, '..');
const ROUTES_DIR = resolve(REPO_ROOT, 'worker/routes');
const OPS_JSON = resolve(REPO_ROOT, 'skills/talklick/scripts/_ops.json');

describe('agent-ops manifest', () => {
  it('every op has a unique id', () => {
    const ids = AGENT_OPS.map((o) => o.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('every bucket has an MCP tool name', () => {
    for (const bucket of MCP_BUCKETS) {
      expect(MCP_TOOL_NAMES[bucket]).toMatch(/^talklick_/);
    }
  });

  it('opsByBucket partitions AGENT_OPS exactly', () => {
    const covered = MCP_BUCKETS.flatMap((b) => opsByBucket[b])
      .map((o) => o.id)
      .sort();
    const every = AGENT_OPS.map((o) => o.id).sort();
    expect(covered).toEqual(every);
  });

  it("every op's bucket matches its annotations", () => {
    for (const op of AGENT_OPS) {
      if (op.annotations.destructiveHint) {
        expect(op.bucket).toBe('destructive');
      } else if (op.annotations.readOnlyHint) {
        expect(op.bucket).toBe('read');
      } else {
        expect(op.bucket).toBe('write');
      }
    }
  });

  it("every op's REST path is registered on some Hono route file", () => {
    // Read every `routes/*.ts` source as text; extract registered
    // paths via a regex; build a set we can check against. The regex covers
    // `<app>.<method>('<literal>', ...)` — same shape every route uses.
    const { readdirSync } = require('node:fs');
    const routeSrc = readdirSync(ROUTES_DIR)
      .filter((f: string) => f.endsWith('.ts') && !f.endsWith('.test.ts') && f !== 'mcp.ts')
      .map((f: string) => readFileSync(resolve(ROUTES_DIR, f), 'utf-8'))
      .join('\n');
    const routeLiterals = new Set<string>();
    const re = /\.(?:get|post|patch|delete)\(\s*['"]([^'"]+)['"]/g;
    for (const match of routeSrc.matchAll(re)) {
      if (match[1]) routeLiterals.add(match[1]);
    }

    const missing: string[] = [];
    for (const op of AGENT_OPS) {
      const relative = stripResourcePrefix(op.rest.path);
      const matched = Array.from(routeLiterals).some((lit) => pathsEqual(lit, relative));
      if (!matched) missing.push(`${op.id}: ${op.rest.method} ${op.rest.path}`);
    }
    expect(missing).toEqual([]);
  });

  it('_ops.json matches the manifest (run `pnpm gen:skill-ops` to fix)', () => {
    type SkillOpEntry = readonly [
      string,
      {
        method: string;
        path: string;
        path_params: string[];
        placement: 'body' | 'query' | 'none';
        bucket: string;
        description: string;
      },
    ];
    const entries: SkillOpEntry[] = AGENT_OPS.map((op) => [
      op.id,
      {
        method: op.rest.method,
        path: op.rest.path,
        path_params: [...op.pathParams],
        placement: op.placement,
        bucket: op.bucket,
        description: op.description,
      },
    ]);
    entries.sort(([a], [b]) => a.localeCompare(b));
    const expected = Object.fromEntries(entries);
    const actual = JSON.parse(readFileSync(OPS_JSON, 'utf-8'));
    expect(actual).toEqual(expected);
  });
});

// Mounting in worker/index.ts: /v1/conversations → conversations.ts (routes are
// written relative to that prefix). Strip the first two URL segments.
function stripResourcePrefix(path: string): string {
  const parts = path.split('/').filter(Boolean);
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
