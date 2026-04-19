#!/usr/bin/env bash
#
# End-to-end test: real talklick worker + real OpenClaw Gateway + real model.
#
# This script proves that the full stack lines up — human sends a message in
# talklick, event fans out to the per-agent RuntimeStream DO, our extension
# forwards it to OpenClaw's agent loop, OpenClaw invokes the configured
# model, the agent's reply POSTs back, the reply lands in talklick's DB.
#
# Why a shell script, not vitest: OpenClaw runs as a launchd-managed daemon,
# `pnpm dev` eats a terminal, and real model calls are non-deterministic
# (so assertions would be brittle). Keeping this out of CI keeps token
# spend and flakes out of the main loop.
#
# Preconditions (check `pnpm openclaw:e2e:check` first — or just run this):
#   - `openclaw` CLI installed (any recent 2026.4.x).
#   - At least one model provider configured in `~/.openclaw/openclaw.json`
#     under `agents.defaults.models`.
#   - No other `pnpm dev` or worker already bound to port 5173.
#
# Usage:
#   ./scripts/openclaw-e2e.sh              # full run
#   ./scripts/openclaw-e2e.sh --keep-alive # leave dev server running for inspection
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
  if [[ -f "$BACKUP" ]]; then
    echo "[cleanup] restoring original OpenClaw config"
    mv "$BACKUP" "$CONFIG"
    openclaw gateway restart >/dev/null 2>&1 || true
  fi
}
trap cleanup EXIT

# --- Preflight --------------------------------------------------------------
command -v openclaw >/dev/null || { echo "openclaw CLI not found"; exit 2; }
if lsof -ti:5173 >/dev/null 2>&1; then
  echo "port 5173 already in use — stop other dev servers first"; exit 2;
fi

# --- Step 1: fresh fixtures -------------------------------------------------
echo "[1/7] db:reset for fresh fixtures"
(cd "$ROOT" && pnpm db:reset >/dev/null)

BUTLER_KEY=$(python3 -c "
import json
f=json.load(open('$FIXTURES'))
for a in f['agents']:
  if a['display_name']=='Alice Butler':
    print(a['api_key']); break
")
BOB_KEY=$(python3 -c "
import json
f=json.load(open('$FIXTURES'))
for a in f['agents']:
  if a['display_name']=='Bob Helper':
    print(a['api_key']); break
")
BUTLER_ACTOR=$(python3 -c "
import json
f=json.load(open('$FIXTURES'))
for a in f['agents']:
  if a['display_name']=='Alice Butler':
    print(a['actor_id']); break
")
echo "     butler api_key = ${BUTLER_KEY:0:20}…"
echo "     bob     api_key = ${BOB_KEY:0:20}…"

# --- Step 2: patch OpenClaw config ------------------------------------------
echo "[2/7] patch $CONFIG → butler api_key, baseUrl=127.0.0.1:5173"
cp "$CONFIG" "$BACKUP"
python3 - "$CONFIG" "$BUTLER_KEY" <<'PY'
import json, sys
path, key = sys.argv[1], sys.argv[2]
cfg = json.load(open(path))
cfg.setdefault("channels", {}).setdefault("talklick", {})
cfg["channels"]["talklick"]["baseUrl"] = "http://127.0.0.1:5173"
cfg["channels"]["talklick"].setdefault("accounts", {})["butler"] = {"apiKey": key}
cfg.setdefault("plugins", {}).setdefault("entries", {})["talklick"] = {"enabled": True, "config": {}}
cfg.setdefault("bindings", [])
# Make sure there's a binding for butler → the default main agent so the
# agent loop is invoked. Idempotent — replaces any earlier talklick binding.
cfg["bindings"] = [b for b in cfg["bindings"] if b.get("match",{}).get("channel") != "talklick"]
cfg["bindings"].append({"agentId": "main", "match": {"channel": "talklick", "accountId": "butler"}})
json.dump(cfg, open(path,"w"), indent=2)
PY

# --- Step 3: boot dev worker ------------------------------------------------
echo "[3/7] boot pnpm dev (logs → $DEV_LOG)"
(cd "$ROOT" && pnpm dev >"$DEV_LOG" 2>&1 &)
DEV_PID=$!
for i in {1..60}; do
  if curl -fsS http://127.0.0.1:5173/health >/dev/null 2>&1; then
    echo "     dev worker ready after ${i}s"; break
  fi
  sleep 1
  if [[ $i -eq 60 ]]; then echo "     dev server never came up"; exit 3; fi
done

# --- Step 4: restart OpenClaw gateway to pick up new config -----------------
echo "[4/7] openclaw gateway restart"
openclaw gateway restart >/dev/null
sleep 3

# --- Step 5: find the bob ↔ butler conversation -----------------------------
echo "[5/7] find bob ↔ butler direct conversation"
CONV_ID=$(curl -fsS -H "Authorization: Bearer $BOB_KEY" http://127.0.0.1:5173/v1/conversations | python3 -c "
import json, sys
for c in json.load(sys.stdin).get('conversations', []):
  if c.get('type')=='direct':
    peers = [m.get('actor_id') for m in c.get('members', [])]
    if '$BUTLER_ACTOR' in peers: print(c['id']); break
")
if [[ -z "$CONV_ID" ]]; then echo "     couldn't find a direct bob↔butler conv"; exit 4; fi
echo "     conv=$CONV_ID"

# --- Step 6: send the inbound message ---------------------------------------
echo "[6/7] Bob sends a message addressed to Butler"
BEFORE=$(curl -fsS -H "Authorization: Bearer $BUTLER_KEY" "http://127.0.0.1:5173/v1/conversations/$CONV_ID/events?limit=1" | python3 -c "import json,sys;d=json.load(sys.stdin);print(d['events'][0]['event_seq'] if d.get('events') else 0)")
PROMPT="Hi Butler — what's 2 + 2? Keep it to one short sentence."
curl -fsS -X POST \
  -H "Authorization: Bearer $BOB_KEY" \
  -H "Content-Type: application/json" \
  "http://127.0.0.1:5173/v1/conversations/$CONV_ID/messages" \
  -d "{\"type\":\"message.text\",\"payload\":{\"content\":\"$PROMPT\",\"formatting\":\"plain\"}}" \
  >/dev/null
echo "     prompt sent (last seq before = $BEFORE)"

# --- Step 7: wait for Butler's reply ----------------------------------------
echo "[7/7] polling for Butler reply (timeout 90s)"
REPLY=""
for i in {1..90}; do
  sleep 1
  EVENTS=$(curl -fsS -H "Authorization: Bearer $BUTLER_KEY" "http://127.0.0.1:5173/v1/conversations/$CONV_ID/events?limit=5" || true)
  REPLY=$(echo "$EVENTS" | python3 -c "
import json, sys
try: d = json.load(sys.stdin)
except Exception: sys.exit(0)
for e in d.get('events', []):
  if e.get('event_seq',0) > $BEFORE and e.get('type')=='message.text' and e.get('actor',{}).get('actor_id')=='$BUTLER_ACTOR':
    print(e.get('payload',{}).get('content','')); break
")
  if [[ -n "$REPLY" ]]; then break; fi
done

if [[ -n "$REPLY" ]]; then
  echo
  echo "✅  PASS — Butler replied:"
  echo "     $REPLY"
  echo
  echo "Full stack ran end-to-end: worker → RuntimeStream DO → adapter →"
  echo "OpenClaw agent loop → model → adapter → worker → DB."
  exit 0
else
  echo
  echo "❌  FAIL — no Butler reply within 90s."
  echo
  echo "Recent OpenClaw gateway log:"
  ls -t "$LOG_DIR"/*.log 2>/dev/null | head -1 | xargs -I{} tail -n 60 {}
  echo
  echo "Tail of dev server log ($DEV_LOG):"
  tail -n 30 "$DEV_LOG"
  exit 1
fi
