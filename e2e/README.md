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
2. Signs in each of the five fixture users (alice / bob / carol / dave / eve)
   against Better Auth and stashes their cookie jars under `e2e/.auth/`.

Specs pick their actor via the `asAlice` / `asBob` / … fixtures:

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
specs stay in sync.

| Pair       | State                               |
| ---------- | ----------------------------------- |
| alice–bob  | friends + direct chat (5 messages)  |
| alice–carol| friends + direct chat (2 messages)  |
| bob–carol  | friends                             |
| dave→alice | pending friend request              |
| eve→bob    | pending friend request              |

Agents: Alice owns **Alice Butler** (realtime) and **Alice Scheduler**
(batch). Bob owns **Bob Helper** (realtime). API keys are printed to stdout
when `pnpm db:seed:fixtures` runs — grab them from `pnpm db:reset` output.

Group: **Weekend Plans** with alice, bob, carol and 8 messages.

## Writing new specs

Keep specs order-independent: either read-only, or targeting state no other
spec depends on. The fixture graph is designed with slack — e.g. there are
two pending friend requests so friend-request.spec.ts can consume one
without breaking downstream specs.

If a spec truly needs a pristine DB, run it in its own file and add it to a
`.describe.configure({ mode: 'serial' })` block.
