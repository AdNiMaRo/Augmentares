#!/usr/bin/env bash
# Augmentares — Desktop-App (Neutralino, Fenster statt Browser).
#
#   ./augmentares-app.sh            Fenster öffnen (neu run)
#   ./augmentares-app.sh --build    Binary bauen (neu build)
#
# Der dsh-Web-Server wird hier aus der Shell gestartet (nicht aus der
# App heraus — der Spawn aus dem Window-Modus stirbt auf manchen
# Systemen lautlos), das Fenster öffnet sofort und liest den
# Login-Token aus der Logdatei. Beim Beenden wird der Server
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

# Neutralino-Binary sicherstellen: `neu run` lädt es normalerweise selbst
# herunter — auf manchen Systemen bleibt das aus (chmod ENOENT auf
# bin/neutralino-linux_x64). Dann hier explizit ziehen: Release-Zip der
# CLI-Version, nur das Linux-Binary extrahieren.
case "$(uname -m)" in
  x86_64) NL_BIN_NAME="neutralino-linux_x64" ;;
  aarch64|arm64) NL_BIN_NAME="neutralino-linux_arm64" ;;
  *) echo "Plattform $(uname -m) nicht unterstützt — Binary manuell nach desktop/bin/ legen." >&2; exit 1 ;;
esac
if [[ ! -x "bin/$NL_BIN_NAME" ]]; then
  # || true: pipefail + grep ohne Treffer darf hier nicht per set -e
  # das ganze Skript lautlos beenden (Fallback 6.11.0).
  NL_VERSION="$( "$NEU_BIN" --version 2>/dev/null | grep -oE '[0-9]+\.[0-9]+\.[0-9]+' | head -1 || true )"
  NL_VERSION="${NL_VERSION:-6.11.0}"
  echo "Lade Neutralino-Binary v$NL_VERSION ($NL_BIN_NAME) …"
  mkdir -p bin
  NL_ZIP="bin/neutralinojs-v$NL_VERSION.zip"
  curl -fsSL "https://github.com/neutralinojs/neutralinojs/releases/download/v$NL_VERSION/neutralinojs-v$NL_VERSION.zip" -o "$NL_ZIP" \
    || { echo "Download fehlgeschlagen — Internet/GitHub erreichbar? Dann: neu update" >&2; exit 1; }
  if command -v python3 >/dev/null 2>&1; then
    python3 -c 'import sys, zipfile; zipfile.ZipFile(sys.argv[1]).extract(sys.argv[2], "bin")' "$NL_ZIP" "$NL_BIN_NAME" \
      || { echo "Entpacken fehlgeschlagen." >&2; exit 1; }
  elif command -v unzip >/dev/null 2>&1; then
    unzip -o -j "$NL_ZIP" "$NL_BIN_NAME" -d bin >/dev/null \
      || { echo "Entpacken fehlgeschlagen." >&2; exit 1; }
  else
    echo "Weder python3 noch unzip gefunden — $NL_ZIP manuell entpacken nach bin/." >&2
    exit 1
  fi
  chmod +x "bin/$NL_BIN_NAME"
  rm -f "$NL_ZIP"
fi

# dsh-Web-Server im Hintergrund starten (Port 3080, bei sofortigem Exit
# bis 3084 hochzählen). WICHTIG: cwd = Repo-Root, sonst findet
# loadLayeredEnv die .env nicht und der Chat hat kein Credential.
# Das Fenster öffnet parallel und pollt die Logdatei.
export DSH_HOME="${DSH_HOME:-$HOME/.dsh}"
mkdir -p "$DSH_HOME"
LOG="$DSH_HOME/augmentares-desktop.log"
PID_FILE="$DSH_HOME/.augmentares-desktop.pid"

(
  cd "$REPO_DIR"
  for PORT in 3080 3081 3082 3083 3084; do
    : > "$LOG"
    node "$REPO_DIR/node_modules/@deepseek-ai/dsh/lib/bin.js" \
      --profile augmentares-web --host 127.0.0.1 --port "$PORT" --no-open \
      > "$LOG" 2>&1 &
    SERVER_PID=$!
    echo "$SERVER_PID" > "$PID_FILE"
    for _ in $(seq 1 25); do
      if ! kill -0 "$SERVER_PID" 2>/dev/null; then break; fi
      if grep -q '/?token=' "$LOG" 2>/dev/null; then break; fi
      sleep 1
    done
    if kill -0 "$SERVER_PID" 2>/dev/null && grep -q '/?token=' "$LOG" 2>/dev/null; then
      wait "$SERVER_PID"
      exit 0
    fi
    kill "$SERVER_PID" 2>/dev/null || true
  done
  exit 1
) &
WRAPPER_PID=$!

cleanup() {
  if [[ -f "$PID_FILE" ]]; then kill "$(cat "$PID_FILE")" 2>/dev/null || true; fi
  kill "$WRAPPER_PID" 2>/dev/null || true
}
trap cleanup EXIT INT TERM

echo "Starte Fenster — Server bootet parallel (Log: $LOG)"
# Release-Binary statt Dev-Mode: `neu run` (Auto-Reload + Dev-Extension)
# ist deutlich langsamer. Bauen, wenn das Binary fehlt oder Ressourcen
# neuer sind, dann das Binary direkt starten. `neu build` erzeugt das
# Paket-Verzeichnis dist/augmentares/ mit dem Binary darin.
APP_BIN="dist/augmentares/augmentares"
if [[ ! -x "$APP_BIN" ]] || find resources neutralino.config.json -type f -newer "$APP_BIN" -print -quit 2>/dev/null | grep -q .; then
  echo "Baue Release-Binary …"
  "$NEU_BIN" build
fi
if [[ ! -x "$APP_BIN" ]]; then
  APP_BIN="$(find dist -maxdepth 2 -type f -executable -print -quit 2>/dev/null || true)"
fi
[[ -x "$APP_BIN" ]] || { echo "Kein Ausführbares Binary unter dist/ gefunden — Build-Output prüfen." >&2; exit 1; }
"./$APP_BIN"
