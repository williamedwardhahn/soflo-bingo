#!/usr/bin/env bash
# Start SoFlo Bingo. Phones on the same Wi-Fi open the printed LAN address.
#   ./run.sh           plain HTTP (camera works via the photo picker)
#   ./run.sh --https   self-signed HTTPS (needed for "Add to Home Screen" as an app on some phones)
set -euo pipefail
cd "$(dirname "$0")"
[ -f .env ] && set -a && . ./.env && set +a
if [ ! -x .venv/bin/python ]; then
  uv venv -q .venv && uv pip install -q --python .venv/bin/python -r requirements.txt
fi
PORT="${PORT:-8000}"
IP=$(hostname -I 2>/dev/null | awk '{print $1}')
ARGS=()
SCHEME=http
if [ "${1:-}" = "--https" ]; then
  mkdir -p certs
  [ -f certs/key.pem ] || openssl req -x509 -newkey rsa:2048 -nodes -days 365 -subj "/CN=soflo-bingo" \
      -keyout certs/key.pem -out certs/cert.pem 2>/dev/null
  ARGS=(--ssl-keyfile certs/key.pem --ssl-certfile certs/cert.pem)
  SCHEME=https
fi
echo "🐊 SoFlo Bingo → $SCHEME://localhost:$PORT   phones: $SCHEME://${IP:-<this-machine-ip>}:$PORT"
exec .venv/bin/uvicorn app.main:app --host 0.0.0.0 --port "$PORT" "${ARGS[@]}"
