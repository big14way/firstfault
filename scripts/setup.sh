#!/usr/bin/env bash
# Download the TrajectDB release Firstfault is tested with, check it against the
# published checksum, and unpack it into .tools/. Nothing is installed system-wide.
set -euo pipefail

VERSION="1.14.2"
cd "$(dirname "$0")/.."

case "$(uname -s)-$(uname -m)" in
  Darwin-arm64)  PLATFORM="darwin-arm64"; SUM="bcc61a0d48968c453e04da749c277ce28851f89f5a06a8065221a71896f13fd4" ;;
  Linux-x86_64)  PLATFORM="linux-amd64";  SUM="7aecf2514d7baa70dc6c62ff74f809b97d307e553cef23c9cc2362a211731d22" ;;
  Linux-aarch64) PLATFORM="linux-arm64";  SUM="2a7c415547f4881281718c5455d6501e973d96055fb13e2def93a30ce450c7d4" ;;
  *) echo "No TrajectDB $VERSION build for $(uname -s) $(uname -m). Run it with Docker (ghcr.io/future-agi/trajectdb:v$VERSION) and pass --db."; exit 1 ;;
esac

FILE="trajectdb-v$VERSION-$PLATFORM.tar.gz"
mkdir -p .tools/tdb
if [ -x .tools/tdb/trajectdb ] && [ "$(.tools/tdb/trajectdb --version)" = "trajectdb $VERSION" ]; then
  echo "TrajectDB $VERSION is already in .tools/tdb"
  exit 0
fi

echo "Downloading $FILE"
curl -fSL --retry 5 -C - -o ".tools/$FILE" "https://github.com/future-agi/trajectdb/releases/download/v$VERSION/$FILE"
if command -v sha256sum >/dev/null 2>&1; then GOT="$(sha256sum ".tools/$FILE" | cut -d' ' -f1)"; else GOT="$(shasum -a 256 ".tools/$FILE" | cut -d' ' -f1)"; fi
if [ "$GOT" != "$SUM" ]; then
  echo "Checksum mismatch for $FILE: got $GOT, expected $SUM"
  exit 1
fi
tar -xzf ".tools/$FILE" -C .tools/tdb
.tools/tdb/trajectdb --version
