#!/usr/bin/env bash
# Read every control run of one sample agent: each good run copied with reworded instructions
# and checked by itself, in its own throwaway TrajectDB (see bench/seeded/controls.ts).
#
#   ./scripts/controls.sh trip                               # the rules alone
#   ./scripts/controls.sh trip google:gemini-3.5-flash-lite  # with the reader (needs that model's key)
#
# Safe to run again: controls already read are skipped.
set -euo pipefail
cd "$(dirname "$0")/.."

PACK="${1:?Which sample agent: refund or trip}"
MODEL="${2:-}"
PORT="${FIRSTFAULT_CONTROLS_PORT:-47412}"
[ -x .tools/tdb/trajectdb ] || ./scripts/setup.sh

SERVER=""
DATA=""
stop() { [ -n "$SERVER" ] && { kill "$SERVER" 2>/dev/null || true; wait "$SERVER" 2>/dev/null || true; }; [ -n "$DATA" ] && rm -rf "$DATA"; SERVER=""; DATA=""; }
trap stop EXIT

index=0
while :; do
  DATA="$(mktemp -d)"
  .tools/tdb/trajectdb serve --data "$DATA" --bind "127.0.0.1:$PORT" >"$DATA/server.log" 2>&1 &
  SERVER=$!
  for _ in $(seq 1 100); do
    curl -fs "http://127.0.0.1:$PORT/healthz" >/dev/null 2>&1 && break
    sleep 0.1
  done
  STATUS=0
  TRAJECTDB_URL="http://127.0.0.1:$PORT" node bench/seeded/controls.ts --pack "$PACK" --index "$index" ${MODEL:+--model "$MODEL"} || STATUS=$?
  stop
  [ "$STATUS" -eq 3 ] && break
  [ "$STATUS" -eq 0 ] || exit "$STATUS"
  index=$((index + 1))
done
echo
node bench/seeded/controls.ts --pack "$PACK" --summary ${MODEL:+--model "$MODEL"}
