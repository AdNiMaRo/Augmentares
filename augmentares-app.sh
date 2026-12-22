#!/usr/bin/env bash
# Augmentares — Desktop-App (Neutralino, Fenster statt Browser).
#
#   ./augmentares-app.sh            Fenster öffnen (neu run)
#   ./augmentares-app.sh --build    Binary bauen (neu build)
#
# Der dsh-Web-Server wird hier aus der Shell gestartet (nicht aus der
# App heraus — der Spawn aus dem Window-Modus stirbt auf manchen
# Systemen lautlos). Das Fenster liest nur den Login-Token aus der
# Logdatei und navigiert zur GUI. Beim Beenden wird der Server
# mitbeendet.
#
# Voraussetzungen: Repo installiert (bash install.sh) und .env gefüllt,
# Neutralino CLI: npm install -g @neutralinojs/neu
set -euo pipefail

REPO_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$REPO_DIR/desktop"

command -v neu >/dev/null 2>&1 || {
  echo "Neutralino CLI 'neu' fehlt — installieren: npm install -g @neutralinojs/neu" >&2
  exit 1
}
# Pfad VOR dem nvm-Wechsel sichern: `nvm use 22` ersetzt den PATH,
# und neu ist oft als global unter einer anderen Node-Version installiert.
NEU_BIN="$(command -v neu)"

# Node >= 22 zwingend: bin.js nutzt import.meta.main (Node 22.12+) —
# unter Node 20 beendet sich dsh lautlos mit Exit 0, ohne Ausgabe.
# Gleiche nvm-Logik wie install.sh.
if [[ "$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)" -lt 22 ]]; then
  export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
  if [[ -s "$NVM_DIR/nvm.sh" ]] && . "$NVM_DIR/nvm.sh" >/dev/null 2>&1 && nvm use 22 >/dev/null 2>&1; then
    :
  else
    echo "Node >= 22 erforderlich (aktuell: $(node --version 2>/dev/null || echo 'kein Node'))." >&2
    echo "Bitte: nvm use 22 — oder zuerst 'bash install.sh' ausführen." >&2
    exit 1
  fi
fi

[[ -f ../node_modules/@deepseek-ai/dsh/lib/bin.js ]] || {
  echo "Repo nicht installiert — zuerst aus dem Repo-Root: bash install.sh" >&2
  exit 1
}

# neutralino.js-Client aus @neutralinojs/lib (die CLI lädt ihn seit v6
# nicht mehr mit). Einmalig installieren + nach resources/js kopieren.
if [[ ! -f resources/js/neutralino.js ]]; then
  echo "Lade Neutralino-Client (@neutralinojs/lib) …"
  npm install --prefix . --no-audit --no-fund
  mkdir -p resources/js
  cp node_modules/@neutralinojs/lib/dist/neutralino.js resources/js/neutralino.js
fi

if [[ "${1:-}" == "--build" ]]; then
  "$NEU_BIN" build
  echo "Binary: desktop/bin/augmentares (Linux) bzw. .exe/.app"
  exit 0
fi

# dsh-Web-Server im Hintergrund starten. Port 3080, bei sofortigem Exit
# (z. B. belegt) bis 3084 hochzählen. Token-URL in die Logdatei —
# das Fenster pollt sie aus.
export DSH_HOME="${DSH_HOME:-$HOME/.dsh}"
mkdir -p "$DSH_HOME"
LOG="$DSH_HOME/augmentares-desktop.log"
SERVER_PID=""

cleanup() {
  if [[ -n "$SERVER_PID" ]]; then kill "$SERVER_PID" 2>/dev/null || true; fi
}
trap cleanup EXIT INT TERM

TOKEN_URL=""
for PORT in 3080 3081 3082 3083 3084; do
  : > "$LOG"
  node "$REPO_DIR/node_modules/@deepseek-ai/dsh/lib/bin.js" \
    --profile augmentares-web --host 127.0.0.1 --port "$PORT" --no-open \
    > "$LOG" 2>&1 &
  SERVER_PID=$!
  for _ in $(seq 1 25); do
    if ! kill -0 "$SERVER_PID" 2>/dev/null; then break; fi
    if grep -q '/?token=' "$LOG" 2>/dev/null; then
      TOKEN_URL="$(grep -oE 'http://127\.0\.0\.1:[0-9]+/\?token=[A-Za-z0-9_-]+' "$LOG" | tail -1)"
      break
    fi
    sleep 1
  done
  if [[ -n "$TOKEN_URL" ]]; then break; fi
  echo "Port $PORT ohne Token — Server-Ausgabe:" >&2
  tail -5 "$LOG" >&2 || true
done

if [[ -z "$TOKEN_URL" ]]; then
  echo "dsh-Server startet nicht (Ports 3080–3084). Letzte Logdatei: $LOG" >&2
  exit 1
fi

echo "dsh-Server läuft: $TOKEN_URL (Log: $LOG)"
"$NEU_BIN" run
