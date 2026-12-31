#!/usr/bin/env bash
# Check the sample runs end to end with no key: start a throwaway TrajectDB, load the runs,
# print the findings, write the report page, stop the database again.
set -euo pipefail
cd "$(dirname "$0")/.."

# The first argument is the runs file or folder; anything after it is passed on to the check
# (npm run demo -- samples/trip-rich.json --show-uncertain --json findings.json).
RUNS="${1:-samples/refund-rich.json}"
[ $# -gt 0 ] && shift
PORT="${FIRSTFAULT_DEMO_PORT:-47411}"
[ -x .tools/tdb/trajectdb ] || ./scripts/setup.sh

DATA="$(mktemp -d)"
.tools/tdb/trajectdb serve --data "$DATA" --bind "127.0.0.1:$PORT" >"$DATA/server.log" 2>&1 &
SERVER=$!
trap 'kill "$SERVER" 2>/dev/null || true; wait "$SERVER" 2>/dev/null || true; rm -rf "$DATA"' EXIT

for _ in $(seq 1 100); do
  curl -fs "http://127.0.0.1:$PORT/healthz" >/dev/null 2>&1 && break
  sleep 0.1
done
curl -fs "http://127.0.0.1:$PORT/healthz" >/dev/null || { echo "TrajectDB did not start; see $DATA/server.log"; trap - EXIT; exit 1; }

# The checker exits 1 when it finds failed runs, which is what the sample runs are for.
# Anything above 1 is a real error.
STATUS=0
node src/cli.ts check "$RUNS" --db "http://127.0.0.1:$PORT" --no-memory --html report.html ${@+"$@"} || STATUS=$?
[ "$STATUS" -le 1 ] || exit "$STATUS"
echo
echo "Report page: $(pwd)/report.html"
