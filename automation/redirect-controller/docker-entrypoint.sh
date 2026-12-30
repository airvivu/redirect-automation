#!/bin/sh
set -eu
cd /app/automation/redirect-controller

echo "[entrypoint] user=$(id -u) cwd=$(pwd) PORT=${PORT:-unset}"
if ! node -e "require('express'); console.log('[entrypoint] express ok')"; then
  echo "[entrypoint] express missing — run npm ci in image" >&2
  exit 1
fi
if [ -d /data ]; then
  mkdir -p /data/.ssh 2>/dev/null || true
  chmod 700 /data/.ssh 2>/dev/null || true
fi
exec "$@"