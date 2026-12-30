#!/bin/sh
set -eu
cd /app/automation/redirect-controller
echo "[entrypoint] user=$(id -u) cwd=$(pwd) PORT=${PORT:-unset}"
if [ -d /data ]; then
  mkdir -p /data/.ssh 2>/dev/null || true
fi
exec "$@"