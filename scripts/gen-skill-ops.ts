#!/usr/bin/env tsx
/**
 * Emit `skills/talklick/scripts/_ops.json` from `shared/agent-ops.ts`.
 *
 * The skill's `tlk.py` needs to know, for each op: which HTTP method,
 * which path (with `:param` placeholders), which keys are path params,
 * and where remaining args go (body / query / none). It doesn't need
 * zod — server-side validates. We keep the JSON small and grep-friendly.
 *
 * Run via `pnpm gen:skill-ops`. The drift test in
 * `worker/agent-ops.test.ts` asserts `_ops.json` matches the manifest,
 * so any merge that updates one side without the other fails CI.
 */

import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { AGENT_OPS } from '../shared/agent-ops';

interface SkillOp {
  method: string;
  path: string;
  path_params: string[];
  placement: 'body' | 'query' | 'none';
  bucket: 'read' | 'write' | 'destructive';
  description: string;
}

const payload: Record<string, SkillOp> = Object.fromEntries(
  AGENT_OPS.map((op) => [
    op.id,
    {
      method: op.rest.method,
      path: op.rest.path,
      path_params: [...op.pathParams],
      placement: op.placement,
      bucket: op.bucket,
      description: op.description,
    } satisfies SkillOp,
  ]),
);

const target = resolve(process.cwd(), 'skills/talklick/scripts/_ops.json');
// Keep keys sorted so diffs stay reviewable; trailing newline for POSIX hygiene.
const sorted = Object.fromEntries(Object.entries(payload).sort(([a], [b]) => a.localeCompare(b)));
writeFileSync(target, `${JSON.stringify(sorted, null, 2)}\n`);
console.info(`✓ wrote ${Object.keys(sorted).length} ops → ${target}`);
