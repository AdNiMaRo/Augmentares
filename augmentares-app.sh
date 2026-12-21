#!/usr/bin/env bash
# Augmentares — Desktop-App (Neutralino, Fenster statt Browser).
#
#   ./augmentares-app.sh            Fenster öffnen (neu run)
#   ./augmentares-app.sh --build    Binary bauen (neu build)
#
# Voraussetzungen: Repo installiert (bash install.sh) und .env gefüllt,
# Neutralino CLI: npm install -g @neutralinojs/neu
set -euo pipefail

cd "$(dirname "$0")/desktop"

command -v neu >/dev/null 2>&1 || {
  echo "Neutralino CLI 'neu' fehlt — installieren: npm install -g @neutralinojs/neu" >&2
  exit 1
}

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
  neu build
  echo "Binary: desktop/bin/augmentares (Linux) bzw. .exe/.app"
else
  exec neu run
fi
