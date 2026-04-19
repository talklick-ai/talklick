#!/usr/bin/env tsx
/**
 * Emit the runtime-only slice of `shared/agent-ops.ts` to the two
 * downstream consumers that need it without pulling in zod or the rest
 * of the server's schema tree:
 *
 *   1. `skills/talklick/scripts/_ops.json` — read by the skill's
 *      `tlk.py` CLI at runtime.
 *   2. `packages/adapter-shared/src/agent-ops.generated.json` —
 *      imported by `@talklick/adapter-shared/agent-ops` and consumed
 *      by every agent-runtime adapter (OpenClaw today, etc.).
 *
 * Both files are byte-identical (same payload, same sort order). The
 * drift test in `worker/agent-ops.test.ts` asserts they match the
 * manifest — `pnpm gen:skill-ops` is the single command that keeps
 * everything in lockstep.
 */

import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { AGENT_OPS } from '../shared/agent-ops';

interface AgentOpRuntime {
  method: string;
  path: string;
  path_params: string[];
  placement: 'body' | 'query' | 'none';
  bucket: 'read' | 'write' | 'destructive';
  description: string;
}

const entries: [string, AgentOpRuntime][] = AGENT_OPS.map((op) => [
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
const sorted = Object.fromEntries(entries);
const payload = `${JSON.stringify(sorted, null, 2)}\n`;

const targets = [
  resolve(process.cwd(), 'skills/talklick/scripts/_ops.json'),
  resolve(process.cwd(), 'packages/adapter-shared/src/agent-ops.generated.json'),
];

for (const target of targets) {
  writeFileSync(target, payload);
  console.info(`✓ wrote ${Object.keys(sorted).length} ops → ${target}`);
}
