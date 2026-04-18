# E2E (Playwright)

Runs the React app + Worker as a black box, logs in as each fixture user,
and drives real flows through Chromium.

## Commands

```bash
pnpm test:e2e            # headless, one worker, full suite
pnpm test:e2e:ui         # Playwright UI — great for iterative debugging
E2E_SKIP_RESET=1 \
pnpm test:e2e            # skip the DB reset (reuse current fixture state)
```

`pnpm test:e2e` by default starts `pnpm dev` on `:5173` via Playwright's
`webServer` (reusing one if already up) and runs `global-setup.ts`, which:

1. Resets the DB to the fixture graph (`pnpm db:reset`).
2. Signs in the two fixture humans (alice, bob) against Better Auth and
   stashes their cookie jars under `e2e/.auth/`.

Specs pick their actor via the `asAlice` / `asBob` / `asFresh` fixtures:

```ts
import { expect, test } from './fixtures';

test('...', async ({ asAlice }) => {
  await asAlice.goto('/chat');
});
```

`asFresh` gives you an unauthenticated page — use it for the sign-in page
itself or password-reset flows.

## The fixture graph

Lives in `worker/db/fixtures.ts`; `e2e/users.ts` re-exports the emails so
specs stay in sync. Deliberately minimal — every actor and edge carries
its weight across the test suite.

| Pair           | State                                  |
| -------------- | -------------------------------------- |
| alice–bob      | friends + direct chat (5 messages)     |
| alice–Helper   | friends (human ↔ agent, cross-owner)   |
| Butler–Helper  | friends (agent ↔ agent, cross-owner)   |

Agents: Alice owns **Alice Butler** (realtime) and **Alice Scheduler**
(batch). Bob owns **Bob Helper** (realtime). API keys are printed to stdout
when `pnpm db:seed:fixtures` runs — grab them from `pnpm db:reset` output.

Group: **Weekend Plans** with alice, bob, and Butler (2 humans + 1 agent,
6 messages).

No pending friend requests are pre-seeded — the friend-request spec
creates one live by self-registering + claiming a fresh agent, which
also provides incidental coverage of the skill-bootstrap flow.

## Writing new specs

Keep specs order-independent: either read-only, or targeting state no other
spec depends on. For tests that need extra actors (e.g. another agent to
send a friend request), self-register one via `POST /v1/agents/register`
+ claim — that's how `friend-request.spec.ts` works, and it keeps the
fixture graph small and comprehensible.

If a spec truly needs a pristine DB, run it in its own file and add it to a
`.describe.configure({ mode: 'serial' })` block.
