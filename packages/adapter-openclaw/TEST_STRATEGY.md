# Test strategy for `@talklick/openclaw`

Four levels. Each catches bugs the level above it misses.

## L1 — Unit (pure, in-process)

Files: `src/config.test.ts`, `src/outbound.test.ts`, `src/channel.test.ts`,
`src/agent-tools/no-reply.test.ts`.

Scope: pure logic — config resolution, outbound suppression paths (flag +
`[NO_REPLY]` sentinel + empty text), channel plugin shape, tool schemas.
No network, no subprocess. ~18 tests, <200ms total.

Catches: schema regressions, wrong sync-branch logic, missing tools.

## L2 — Live protocol (real WebSocket, no OpenClaw)

File: `src/gateway.live.test.ts`.

Scope: the adapter's gateway client talks to a real `ws` server that
speaks our runtime-subscribe protocol. Exercises handshake, event
parsing, filtering of non-message events, `since_seq` reconnect, clean
stop. 5 tests, ~2s total.

Catches: wire-format regressions, reconnect bugs, filter-rule drift,
protocol version bumps.

## L3 — Talklick worker integration

File: `worker/agent-api.test.ts` — the `runtime subscribe` describe
block. Asserts the `/v1/runtime/subscribe` REST path's auth + upgrade
gates. Broader fan-out behavior is validated by L2 above since Node's
vitest host can't boot a Cloudflare Durable Object.

## L4 — End-to-end: real human → real talklick → real OpenClaw → real model

File: `src/e2e.real.test.ts` (vitest, gated by `TALKLICK_E2E=1`).
Orchestrator: `scripts/openclaw-e2e.sh` / `pnpm openclaw:e2e`.

The runner:

1. `pnpm db:reset` for fresh fixtures and known api_keys.
2. Patches `~/.openclaw/openclaw.json` with two accounts (`butler` +
   `scheduler`), pointed at `http://127.0.0.1:5173`, mention-gating on.
   Backs up the prior config for full rollback.
3. Boots `pnpm dev` in the background; waits on `/health`.
4. Restarts the OpenClaw Gateway so our channel picks up the fresh
   config; waits until `openclaw channels status` acknowledges
   `Talklick`.
5. Runs the vitest suite with `TALKLICK_E2E=1`. Each scenario signs in
   as Alice (real Better-Auth session cookie), targets a fixture
   conversation, sends a message, polls for Butler's reply or asserts
   silence within a bounded window.
6. Cleans up: restores config, kills the dev server, tails the gateway
   log and `/tmp/talklick-e2e-dev.log` on failure for diagnostics.

### Scenarios covered

| # | Scenario | Mechanism exercised |
|---|---|---|
| 1 | Alice DMs Butler → Butler replies | direct-chat routing, WS inbound, tool-free reply, REST outbound |
| 2 | Group without @mention → Butler silent | `requireMention: true` default gating |
| 3 | Group with @mention → Butler replies | mention detection + group session key + outbound |
| 4 | "List the group's members" → Butler references names | platform-tool injection + agent tool-use loop + REST-API tool handlers |
| 5 | Explicit no-reply instruction → no message written | `talklick_no_reply` tool OR `[NO_REPLY]` sentinel strip |
| 6 | Multi-agent group with @Butler only → Scheduler silent | per-agent mention gating + multi-account routing |

Scenarios 1–4 are hard assertions — they fail red if the stack is
broken. Scenarios 5–6 depend on the model correctly obeying prompt
instructions; they remain hard assertions because our no-reply
infrastructure (tool + sentinel + mention gate) gives three
independent paths to the same outcome, so at least one should land.

### Why this shape vs. pure bash polling?

The previous iteration was a monolithic bash script. The vitest-driven
approach:

- Isolates each scenario in its own `it()` with per-test timeout, so a
  broken scenario 3 doesn't block scenario 4 from reporting.
- Gives structured assertions with real error messages instead of
  grep-hack output parsing.
- Reuses the project's existing vitest + node `fetch` stack — no extra
  dependency.
- Lets new scenarios be added with ~30 lines each, no bash plumbing.

### Current E2E status (as of this commit)

Against a real local OpenClaw Gateway + real dev worker + real model,
the suite reports **2/6 pass, 4/6 fail**.

**Passing (silence-based — confirm install + gating work)**
- Scenario 2 (group without @mention → Butler silent)
- Scenario 5 (explicit no-reply instruction → no message written)

**Failing (reply-expected — reveal the remaining integration gap)**
- Scenarios 1, 3, 4, 6 — all fail identically with "expected reply,
  got silence within 90s".

The failure has a single root cause: OpenClaw's gateway never calls
our `gateway.startAccount` lifecycle at all. All preceding surfaces
work — the plugin is discovered (`openclaw plugins list` →
`talklick | loaded`), the channel is registered (`openclaw channels
list` → `Talklick butler: url:…`), config resolves (`isConfigured` /
`describeAccount` return true), the health-monitor restart loop is
gone — but the account row in `openclaw channels status` is missing
the `running` / `configured` / `enabled` status tokens that bundled
channels (Telegram, Weixin) show. Until those flip true, the gateway
treats the account as dormant and skips invoking `startAccount` on
boot, so no WebSocket subscription opens and no model turns ever
fire.

The remaining work is fitting one more ChannelPlugin slot — most
likely a `status` / `ChannelStatusAdapter` or an additional `config`
helper — that drives the status-computation path to `running: true`.
When that lands, the four failing scenarios should flip green
immediately: the subscription runner, inbound envelope parse, full
`dispatchReplyWithBufferedBlockDispatcher` wiring with a
`deliver`-based REST POST, and all six agent tools are already in
place. The model turn is the only missing link.

Full implementation references in-tree:
- `src/gateway.ts` — `startAccount` / `stopAccount` + `runConnection`
  + `handleInbound` (matches OpenClaw's real `ChannelGatewayAdapter`).
- `src/config.ts` — `ChannelConfigAdapter` with `listAccountIds`,
  `resolveAccount`, `isConfigured`, `describeAccount`.
- `src/outbound.ts` — REST POST with `[NO_REPLY]` sentinel strip.
- `src/agent-tools/*` — 5 injected tools.

### Adding a new scenario

1. Pick a fixture conversation by title (direct: peer actor id; group:
   title).
2. Capture `headSeq` before sending.
3. Send a message as Alice via `sendText`.
4. Either `pollForReply(alice, convId, butlerActor, baseline, TIMEOUT)`
   (expect reply) or `assertSilence(alice, convId, butlerActor,
   baseline, WINDOW)` (expect none).
5. Optionally assert substring / length / tool-call side-effects.

All orchestration (boot, config, teardown) is shared — the new
scenario only contributes the 30-line `it()` block.
