#!/usr/bin/env bash
# Check each file by itself, in an empty TrajectDB, with the rules alone, and add the verdicts up.
# This is how every "in ten batches of 12 good runs" figure in MEASURED.md was counted.
#
#   bash bench/batches.sh bench/outside/spoke/cuts/dozen-*.json.gz
#   KEY=bench/outside/spoke-key.json bash bench/batches.sh bench/outside/spoke/cuts/good+sp-*.json.gz
#   CHECK_OPTIONS="--changes take_fee" bash bench/batches.sh bench/outside/harbour/cuts/dozen-*.json.gz
#
# With KEY (a JSON list of {"id", "failed"}), only the runs the key does not mark as failed are
# counted, so the total is "good runs failed". A run the key does not list counts as good.
set -euo pipefail
cd "$(dirname "$0")/.."
[ $# -gt 0 ] || { echo "Usage: bash bench/batches.sh <file> [<file> ...]"; exit 2; }
PORT="${FIRSTFAULT_BENCH_PORT:-47413}"
[ -x .tools/tdb/trajectdb ] || ./scripts/setup.sh

WORK="$(mktemp -d)"
SERVER=""
trap '[ -z "$SERVER" ] || kill "$SERVER" 2>/dev/null || true; rm -rf "$WORK"' EXIT

: > "$WORK/lines"
for FILE in "$@"; do
  DATA="$(mktemp -d "$WORK/db.XXXXXX")"
  .tools/tdb/trajectdb serve --data "$DATA" --bind "127.0.0.1:$PORT" >"$DATA/server.log" 2>&1 &
  SERVER=$!
  for _ in $(seq 1 100); do
    curl -fs "http://127.0.0.1:$PORT/healthz" >/dev/null 2>&1 && break
    sleep 0.1
  done
  # The checker exits 1 when it finds failed runs. Anything above 1 is a real error.
  STATUS=0
  # shellcheck disable=SC2086
  node src/cli.ts check "$FILE" --db "http://127.0.0.1:$PORT" --no-memory --json "$WORK/findings.json" ${CHECK_OPTIONS:-} >"$WORK/check.txt" 2>&1 || STATUS=$?
  kill "$SERVER" 2>/dev/null || true
  wait "$SERVER" 2>/dev/null || true
  SERVER=""
  rm -rf "$DATA"
  if [ "$STATUS" -gt 1 ]; then
    echo "$FILE: the check stopped with an error:"
    cat "$WORK/check.txt"
    exit "$STATUS"
  fi
  node -e '
    const fs = require("node:fs");
    const [file, findings, key] = process.argv.slice(1);
    const runs = JSON.parse(fs.readFileSync(findings, "utf8")).runs;
    const bad = new Set(key ? JSON.parse(fs.readFileSync(key, "utf8")).filter((one) => one.failed).map((one) => one.id) : []);
    const counted = runs.filter((run) => !bad.has(run.runId) && !bad.has(run.sourceId));
    const of = (verdict) => counted.filter((run) => run.verdict === verdict);
    const failed = of("FAILED").map((run) => run.sourceId ?? run.runId);
    console.log(`${file}: ${counted.length} ${key ? "good runs" : "runs"}, ${failed.length} failed, ${of("UNSURE").length} unsure, ${of("CLEAN").length} clean` + (failed.length > 0 ? ` (failed: ${failed.join(", ")})` : ""));
    fs.appendFileSync(process.argv[4], `${counted.length} ${failed.length} ${of("UNSURE").length} ${of("CLEAN").length}\n`);
  ' "$FILE" "$WORK/findings.json" "${KEY:-}" "$WORK/lines"
done

awk -v files="$#" -v what="${KEY:+good runs}" '{ n += $1; f += $2; u += $3; c += $4 } END { printf "Total, %d files: %d %s, %d failed, %d unsure, %d clean\n", files, n, (what == "" ? "runs" : what), f, u, c }' "$WORK/lines"
