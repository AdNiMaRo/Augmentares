#!/usr/bin/env bash
# Augmentares — lokale Web-GUI (Browser).
#
#   ./augmentares-web.sh            Port 3080 (AUGMENTARES_PORT überschreibt)
#
# Startet den dsh-Web-Server lokal auf 127.0.0.1, öffnet den Browser mit
# der Token-URL und wartet auf den Server-Prozess (Strg+C beendet alles).
# Voraussetzungen: Repo installiert (bash install.sh) und .env mit
# AUGMENTARES_LLM_BASE_URL + AUGMENTARES_LLM_API_KEY gefüllt.
set -euo pipefail

cd "$(dirname "$0")"
PORT="${AUGMENTARES_PORT:-3080}"
export DSH_HOME="${DSH_HOME:-$HOME/.dsh}"

command -v node >/dev/null 2>&1 || { echo "Node.js fehlt." >&2; exit 1; }
[[ -f node_modules/@deepseek-ai/dsh/lib/bin.js ]] || { echo "Repo nicht installiert — zuerst: bash install.sh" >&2; exit 1; }

node scripts/setup-profile.mjs

# Server im Hintergrund, Stdout mitlesen (Token-URL ausgeben).
node node_modules/@deepseek-ai/dsh/lib/bin.js \
  --profile augmentares-web --host 127.0.0.1 --port "$PORT" --no-open \
  > /tmp/augmentares-web.log 2>&1 &
SERVER_PID=$!
trap 'kill "$SERVER_PID" 2>/dev/null || true' EXIT INT TERM

echo "Augmentares Web-GUI startet auf http://127.0.0.1:$PORT … (Logs: /tmp/augmentares-web.log)"

URL=""
for _ in $(seq 1 30); do
  if ! kill -0 "$SERVER_PID" 2>/dev/null; then
    echo "Server ist abgestürzt — Log:" >&2
    cat /tmp/augmentares-web.log >&2
    exit 1
  fi
  URL="$(grep -oE "http://127\.0\.0\.1:$PORT/\?token=[A-Za-z0-9_-]+" /tmp/augmentares-web.log | tail -1 || true)"
  [[ -n "$URL" ]] && break
  sleep 1
done

if [[ -n "$URL" ]]; then
  echo "GUI: $URL"
  if command -v xdg-open >/dev/null 2>&1; then xdg-open "$URL" >/dev/null 2>&1 || true
  elif command -v open >/dev/null 2>&1; then open "$URL" >/dev/null 2>&1 || true
  fi
else
  echo "Token-URL noch nicht sichtbar — Log prüfen: tail -f /tmp/augmentares-web.log" >&2
fi

wait "$SERVER_PID"
