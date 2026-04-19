#!/usr/bin/env bash
#
# End-to-end live test runner for @talklick/openclaw.
#
# Boots the full stack — fresh talklick dev worker, OpenClaw Gateway with
# our channel plugin configured for the Alice-Butler + Alice-Scheduler
# test agents — and hands off to a vitest suite
# (`packages/openclaw/src/e2e.real.test.ts`) that exercises six
# human ↔ agent scenarios end-to-end against the real model.
#
# Why bash + vitest (not pure bash): the shell is the right place for
# process lifecycle (start dev server, restart launchd Gateway, cleanup
# temp config); vitest is the right place for structured assertions,
# per-scenario timeouts, and readable failure reports.
#
# Why not CI: requires a live OpenClaw install, binds port 5173, restarts
# a launchd-managed Gateway, calls a real model (tokens + latency +
# non-deterministic text).
#
# Usage:
#   pnpm openclaw:e2e                 # full run
#   pnpm openclaw:e2e --keep-alive    # leave dev server + config running
#                                       for manual inspection after
#
set -euo pipefail

ROOT=$(cd "$(dirname "$0")/.." && pwd)
CONFIG=$HOME/.openclaw/openclaw.json
BACKUP=$CONFIG.e2e-backup
FIXTURES=$ROOT/.fixtures/agent-keys.json
LOG_DIR=/tmp/openclaw
DEV_LOG=/tmp/talklick-e2e-dev.log
KEEP_ALIVE=${1:-}
DEV_PID=""

cleanup() {
  set +e
  if [[ -n "$DEV_PID" ]] && [[ "$KEEP_ALIVE" != "--keep-alive" ]]; then
    echo "[cleanup] stopping dev server (pid=$DEV_PID)"
    kill "$DEV_PID" 2>/dev/null
    wait "$DEV_PID" 2>/dev/null
  fi
  if [[ "$KEEP_ALIVE" != "--keep-alive" ]] && [[ -f "$BACKUP" ]]; then
    echo "[cleanup] restoring original OpenClaw config"
    mv "$BACKUP" "$CONFIG"
    openclaw gateway restart >/dev/null 2>&1 || true
  fi
}
trap cleanup EXIT

# --- Step 0: preflight ------------------------------------------------------
command -v openclaw >/dev/null || { echo "openclaw CLI not found"; exit 2; }
if lsof -ti:5173 >/dev/null 2>&1; then
  echo "port 5173 already in use — stop other dev servers first"; exit 2;
fi
[[ -L ~/.openclaw/extensions/talklick ]] || [[ -d ~/.openclaw/extensions/talklick ]] \
  || { echo "talklick extension not installed at ~/.openclaw/extensions/talklick (run: openclaw plugins install -l ./packages/openclaw)"; exit 2; }

# --- Step 1: fresh fixtures -------------------------------------------------
echo "[1/5] db:reset for fresh fixtures"
(cd "$ROOT" && pnpm db:reset >/dev/null)

BUTLER_KEY=$(python3 -c "
import json
f=json.load(open('$FIXTURES'))
for a in f['agents']:
  if a['display_name']=='Alice Butler':
    print(a['api_key']); break
")
SCHEDULER_KEY=$(python3 -c "
import json
f=json.load(open('$FIXTURES'))
for a in f['agents']:
  if a['display_name']=='Alice Scheduler':
    print(a['api_key']); break
")
echo "     butler    api_key = ${BUTLER_KEY:0:20}…"
echo "     scheduler api_key = ${SCHEDULER_KEY:0:20}…"

# --- Step 2: patch OpenClaw config -----------------------------------------
echo "[2/5] patch $CONFIG with butler + scheduler accounts"
cp "$CONFIG" "$BACKUP"
python3 - "$CONFIG" "$BUTLER_KEY" "$SCHEDULER_KEY" <<'PY'
import json, sys
path, butler, scheduler = sys.argv[1], sys.argv[2], sys.argv[3]
cfg = json.load(open(path))
cfg.setdefault("channels", {})["talklick"] = {
  "baseUrl": "http://localhost:5173",
  "groups": {"*": {"requireMention": True}},
  "accounts": {
    "butler":    {"apiKey": butler},
    "scheduler": {"apiKey": scheduler},
  },
}
cfg.setdefault("plugins", {}).setdefault("entries", {})["talklick"] = {"enabled": True, "config": {}}
cfg.setdefault("bindings", [])
# Drop any prior talklick bindings, install the two fresh ones. Agent id
# uses the OpenClaw-side default agent `main` for both — their per-agent
# context is already scoped by channel+account+peer in the session key,
# so they never share memory despite sharing the `main` agent shell.
cfg["bindings"] = [b for b in cfg["bindings"] if b.get("match",{}).get("channel") != "talklick"]
cfg["bindings"] += [
  {"agentId": "main", "match": {"channel": "talklick", "accountId": "butler"}},
  {"agentId": "main", "match": {"channel": "talklick", "accountId": "scheduler"}},
]
json.dump(cfg, open(path,"w"), indent=2)
PY

# --- Step 3: boot dev worker ------------------------------------------------
echo "[3/5] boot pnpm dev (logs → $DEV_LOG)"
(cd "$ROOT" && pnpm dev >"$DEV_LOG" 2>&1 &)
DEV_PID=$!
for i in {1..60}; do
  if curl -fsS http://localhost:5173/health >/dev/null 2>&1; then
    echo "     dev worker ready after ${i}s"; break
  fi
  sleep 1
  if [[ $i -eq 60 ]]; then
    echo "     dev server never came up — see $DEV_LOG"; tail -n 30 "$DEV_LOG"; exit 3
  fi
done

# --- Step 4: restart OpenClaw gateway to pick up new config -----------------
echo "[4/5] openclaw gateway restart"
openclaw gateway restart >/dev/null
# Wait for probe to acknowledge the talklick channel is live.
for i in {1..15}; do
  STATUS=$(openclaw channels status 2>/dev/null | grep -i 'Talklick' || true)
  if [[ -n "$STATUS" ]]; then
    echo "     gateway acknowledges talklick: $(echo "$STATUS" | head -n1 | tr -s ' ')"; break
  fi
  sleep 1
  if [[ $i -eq 15 ]]; then
    echo "     gateway never saw talklick channel — check $LOG_DIR/*.log"; exit 3
  fi
done

# --- Step 5: run the vitest E2E suite --------------------------------------
echo "[5/5] running E2E scenarios (see below)"
echo
cd "$ROOT"
TALKLICK_E2E=1 TALKLICK_E2E_BASE_URL=http://localhost:5173 \
  pnpm vitest run \
    --config packages/openclaw/vitest.e2e.config.ts \
    --reporter=verbose --no-file-parallelism
EXIT=$?

echo
if [[ "$EXIT" -eq 0 ]]; then
  echo "✅  E2E PASS — full human ↔ agent ↔ model loop proven across all scenarios."
else
  echo "❌  E2E FAIL. Tail of OpenClaw gateway log:"
  ls -t "$LOG_DIR"/*.log 2>/dev/null | head -1 | xargs -I{} tail -n 80 {}
  echo
  echo "Tail of dev server log ($DEV_LOG):"
  tail -n 30 "$DEV_LOG"
fi
exit $EXIT
