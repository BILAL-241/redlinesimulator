#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "$0")"
umask 077
if [[ ! -s .redline-host-key ]]; then
  node -e 'process.stdout.write(require("node:crypto").randomBytes(24).toString("hex")+"\n")' > .redline-host-key
fi
export REDLINE_HOST_KEY="$(cat .redline-host-key)"
export PORT="${PORT:-8080}"
printf 'Host panel: http://localhost:%s/admin\nHost key (keep private): %s\n' "$PORT" "$REDLINE_HOST_KEY"
exec node server/server.js
