# Test strategy for `@talklick/openclaw`

Four levels, each with a different scope / fidelity / runtime cost. Each
catches bugs the level above it would miss.

## Level 1 — Unit (pure, in-process)

Files: `src/config.test.ts`, `src/outbound.test.ts`, `src/channel.test.ts`,
`src/agent-tools/no-reply.test.ts`.

Scope: pure logic — config resolution, outbound suppression paths (flag +
`[NO_REPLY]` sentinel + empty text), channel plugin shape, tool schemas.
No network, no subprocess. 18 tests, <200ms total.

These catch: schema regressions, wrong sync-branch logic, missing tools.

## Level 2 — Live protocol (real WebSocket, no OpenClaw)

File: `src/gateway.live.test.ts`.

Scope: the adapter's gateway client talks to a real `ws` server that
speaks our runtime-subscribe protocol. Exercises handshake, event
parsing, filtering of non-message events, `since_seq` reconnect, clean
stop. 5 tests, ~2 s total.

These catch: wire-format regressions, reconnect bugs, filter-rule drift,
and any future protocol bump (bump `RUNTIME_PROTOCOL_VERSION` and every
test that hard-codes `1` will fail).

## Level 3 — Talklick integration (real worker, simulated runtime)

File: `worker/agent-api.test.ts` — the `runtime subscribe` describe
block. Uses the in-process worker + mocked DO to assert the
`/v1/runtime/subscribe` REST path auth + upgrade gates. Broader fan-out
behavior (append event → DO broadcast → agent delivery) is validated by
the live-protocol tests above since Node's vitest host can't boot a
Cloudflare Durable Object.

## Level 4 — End-to-end with real OpenClaw + real model

This is the level that proves humans-talking-to-agents-via-OpenClaw
works with a real LLM call. It is _intentionally not automated_ in the
vitest suite because:

- OpenClaw runs as a long-lived LaunchAgent with its own lifecycle.
- The local dev worker (`pnpm dev`) binds port 5173 and eats the
  terminal.
- Real model calls are non-deterministic — content can't be asserted
  without brittleness.
- Each run burns tokens.

Instead, run `pnpm openclaw:e2e` to execute the procedure described in
`scripts/openclaw-e2e.sh`. The script:

1. `pnpm db:reset` — fresh fixtures, fresh api_keys.
2. Patches `~/.openclaw/openclaw.json` with the new `alice-butler` key.
3. Boots `pnpm dev` in the background, waits for `/health` to 200.
4. Restarts the OpenClaw Gateway (`openclaw gateway restart`) so our
   channel picks up the new config.
5. Authenticates as Bob via Better Auth, sends a message to the
   `bob ↔ alice-butler` direct conversation.
6. Polls `/v1/conversations/:id/events` for up to 60 s waiting for a
   reply event from Butler.
7. Reports PASS (Butler replied with text), SOFT-PASS (Butler called
   `talklick_no_reply`), or FAIL (no reply within timeout).
8. Tears down: kills `pnpm dev`, restores the pre-test config, prints a
   diagnostic tail from `/tmp/openclaw/*.log`.

Run it whenever you touch the adapter's channel shape, the worker's
runtime-subscribe endpoint, or the RuntimeStream DO. One successful run
is strong evidence the whole stack lines up; failures usually localize
to one of the three places above.

### Scenarios worth adding as follow-up

The E2E script covers the single most important flow (human DM →
agent reply). If you want more coverage as the adapter matures,
layer these on:

- **Mention gating** — send an un-mentioned group message, assert
  the agent stays silent (group default `requireMention: true`).
- **No-reply discipline** — Bob sends something clearly not warranting
  a reply; assert the agent emits `talklick_no_reply` (tool call
  visible in the gateway log) and talklick DB has no new event.
- **Cross-agent collaboration** — put Alice Butler + Alice Scheduler
  in the same group; send a message; assert exactly one of them
  replies (the other uses `talklick_no_reply`).
- **Platform introspection** — send a message that _should_ make the
  agent consult history first ("what did we discuss last time?");
  assert `talklick_read_conversation` was invoked via the gateway
  tool-use log.
- **Skill passthrough** — once any skill is wired into the fixture,
  send a message that triggers it; assert the skill's REST
  `/v1/skills/invoke` endpoint receives the call.
- **Multi-account** — configure two accounts (Butler + Scheduler);
  send messages to each in parallel; assert each runs in isolation.

Each scenario is ~30 lines of additional orchestration in the E2E
script. Keep them as separate runnable scripts (e.g.
`scripts/openclaw-e2e-mention-gating.sh`) so one slow scenario doesn't
block the others.
