# Test strategy for `@talklick/openclaw`

Four levels. Each catches bugs the level above it misses.

## L1 — Unit (pure, in-process)

Files: `src/config.test.ts`, `src/no-reply.test.ts`, `src/outbound.test.ts`,
`src/channel.test.ts`, `src/agent-tools/no-reply.test.ts`.

Scope: pure logic — config resolution, shared `shouldSuppress` helper,
outbound adapter paths (flag + `[NO_REPLY]` sentinel + empty text),
channel plugin shape (two tools — `talklick_no_reply` + unified
`talklick` dispatcher — with the latter's `op` enum covering every
entry in `AGENT_OPS_MANIFEST`), tool schemas. No network, no subprocess.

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
| 4 | "List the group's members" → Butler references names | unified `talklick` tool dispatch (op=`get_conversation`) + agent tool-use loop |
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

### Current E2E status

Full loop working end-to-end against a real local OpenClaw Gateway +
dev worker + real model:

```
Human Alice → REST /v1/conversations/:id/messages
            → RuntimeStream DO broadcast
            → OpenClaw extension subscription (ws)
            → channelRuntime.reply.dispatchReplyWithBufferedBlockDispatcher
            → real model turn (openai-codex/gpt-5.4 in our setup)
            → deliver callback → REST POST back to talklick
            → event appended; human sees "2+2 is 4." within ~7s
```

### The long debugging arc (condensed)

Getting the full loop to work required fitting **seven** ChannelPlugin
slots / lifecycle details that aren't spelled out in any one doc, but
all visible in `.references/repos/openclaw-thirdparty/openclaw-
channel-dingtalk` — the most architecturally similar real third-party
plugin (Stream-mode WS). In order of discovery:

1. **Entry helper** — use `defineChannelPluginEntry` from
   `openclaw/plugin-sdk/core`, not a raw default-export object.
2. **`capabilities`** shape is `{ chatTypes, reactions, threads, media,
   nativeCommands }` — not `supports*` booleans.
3. **`configSchema`** via `buildChannelConfigSchema(zodSchema)`.
4. **`reload: { configPrefixes: ['channels.talklick'] }`** — without
   this the gateway doesn't wire our channel into hot-reload.
5. **`config.isConfigured` + `config.describeAccount`** — flipping the
   account from "visible" to "ready-to-start".
6. **WS auth via `Authorization` header**, which requires the `ws`
   package (Node's native `WebSocket` can't set request headers).
7. **`startAccount` stays pending for the account's lifetime** via
   a `nativeStopPromise` awaited after the first successful WS open.
   This is the DingTalk pattern. Returning early (either immediately
   with `{stop}` or on WS-open) makes the gateway's channel-connect-
   grace path fire `auto-restart attempt N/10 in 5s` in a loop.

Plus one worker-side fix: `/v1/runtime/subscribe` forwards `c.req.raw`
to the RuntimeStream DO directly. Wrapping it in `new Request(req,
{headers})` to inject identity breaks the WS upgrade inside Miniflare.
Identity (+ `current_seq` highwater) is stashed via a separate
`/attach` POST immediately before the upgrade forward.

### Narrow probe

`node scripts/probe-ws.mjs` — boots a standalone WS client against
`/v1/runtime/subscribe` with a real api_key and prints `HANDSHAKE OK`
on success. Zero infra, 30s round-trip. Use this before the full
vitest E2E to verify the wire path quickly.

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
