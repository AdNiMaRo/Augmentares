#!/usr/bin/env bash
# Augmentares Remote-Agent — Installations-Skript (Linux, Node >= 18).
#
# Von der Augmentares-UI generiert (Download-Dialog "Remote-Tool herunterladen").
# Die Agent-Quelle ist in dieses Skript eingebettet (Marker __AGENT_SOURCE__),
# es wird also nichts aus dem Internet geladen. Der Agent meldet sich aktiv
# per Long-Polling bei der Augmentares-Instanz an — auf dem Zielrechner ist
# kein offener Port nötig.
#
# Verwendung:
#   ./install-remote-agent.sh --host <url> --token <token> [--name <name>] [--cwd <dir>]
#
# Standard-Layout:
#   ~/.local/share/augmentares/agent.mjs        Agent-Quelle
#   ~/.config/augmentares/remote-agent.json     Konfiguration
#   ~/.local/share/augmentares/remote-agent.pid PID des laufenden Agents
#
# Start: nohup im Hintergrund. Mit systemd --user, falls vorhanden, wird
# zusätzlich eine User-Unit angelegt, die den Agent beim Login startet.

set -euo pipefail

HOST=""
TOKEN=""
NAME="$(hostname)"
CWD="$HOME"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --host) HOST="$2"; shift 2 ;;
    --token) TOKEN="$2"; shift 2 ;;
    --name) NAME="$2"; shift 2 ;;
    --cwd) CWD="$2"; shift 2 ;;
    -h|--help)
      echo "Verwendung: $0 --host <url> --token <token> [--name <name>] [--cwd <dir>]"
      exit 0 ;;
    *) echo "Unbekannte Option: $1" >&2; exit 2 ;;
  esac
done

if [[ -z "$HOST" || -z "$TOKEN" ]]; then
  echo "Fehler: --host und --token sind erforderlich." >&2
  exit 2
fi

if ! command -v node >/dev/null 2>&1; then
  echo "Fehler: Node.js (>= 18) ist nicht installiert." >&2
  exit 1
fi

DATA_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/augmentares"
CONFIG_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/augmentares"
mkdir -p "$DATA_DIR" "$CONFIG_DIR"

cat > "$DATA_DIR/agent.mjs" <<'__AGENT_SOURCE_EOF__'
__AGENT_SOURCE__
__AGENT_SOURCE_EOF__

cat > "$CONFIG_DIR/remote-agent.json" <<EOF
{
  "host": "$HOST",
  "token": "$TOKEN",
  "name": "$NAME",
  "cwd": "$CWD"
}
EOF
chmod 600 "$CONFIG_DIR/remote-agent.json"

# Laufenden Agent (falls vorhanden) stoppen.
if [[ -f "$DATA_DIR/remote-agent.pid" ]]; then
  OLD_PID="$(cat "$DATA_DIR/remote-agent.pid" || true)"
  if [[ -n "${OLD_PID:-}" ]] && kill -0 "$OLD_PID" 2>/dev/null; then
    kill "$OLD_PID" 2>/dev/null || true
  fi
fi

nohup node "$DATA_DIR/agent.mjs" --config "$CONFIG_DIR/remote-agent.json" \
  >> "$DATA_DIR/remote-agent.log" 2>&1 &
echo $! > "$DATA_DIR/remote-agent.pid"

if command -v systemctl >/dev/null 2>&1 && systemctl --user show-environment >/dev/null 2>&1; then
  UNIT_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
  mkdir -p "$UNIT_DIR"
  cat > "$UNIT_DIR/augmentares-remote-agent.service" <<EOF
[Unit]
Description=Augmentares Remote-Agent
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
ExecStart=/usr/bin/env node $DATA_DIR/agent.mjs --config $CONFIG_DIR/remote-agent.json
Restart=on-failure
RestartSec=5

[Install]
WantedBy=default.target
EOF
  systemctl --user daemon-reload 2>/dev/null || true
  systemctl --user enable augmentares-remote-agent.service 2>/dev/null || true
fi

echo "Augmentares Remote-Agent gestartet (PID $(cat "$DATA_DIR/remote-agent.pid"))."
echo "Arbeitsverzeichnis: $CWD — er meldet sich bei $HOST an."
echo "Log: $DATA_DIR/remote-agent.log"
