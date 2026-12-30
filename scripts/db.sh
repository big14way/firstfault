#!/usr/bin/env bash
# Start the local TrajectDB that Firstfault reads. Data stays in ./tdb_data.
set -euo pipefail
cd "$(dirname "$0")/.."
[ -x .tools/tdb/trajectdb ] || ./scripts/setup.sh
BIND="${TRAJECTDB_BIND:-127.0.0.1:4318}"
mkdir -p tdb_data/local
echo "TrajectDB on http://$BIND (data in tdb_data/local). Stop with Ctrl-C."
exec .tools/tdb/trajectdb serve --data tdb_data/local --bind "$BIND"
