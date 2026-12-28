#!/bin/sh
# SPDX-License-Identifier: LicenseRef-Augmentares-MIT-Resale-1.0
# Augmentares Container-Entry-Point.
#
# Reihenfolge: Modell-Auflösung → .env-Gerüst (setup-profile-Validierung)
# → Profil-Seed (idempotent) → Pod-IP ermitteln → dsh-web exec.
#
# Env (vom Chart gesetzt):
#   AUGMENTARES_LLM_BASE_URL      PFLICHT, z. B. https://router.<zone>/v1
#   AUGMENTARES_LLM_API_KEY       Default 'augmentares' (Router toleriert Platzhalter)
#   AUGMENTARES_LLM_MODEL         leer → Auto-Resolve vom Gateway
#   AUGMENTARES_OLARES_APP_ID     x-caller-appid (Default 'augmentares')
#   AUGMENTARES_BFL_USER          x-bfl-user (Olares-Username)
#   DSH_TRUSTED_HOST              öffentlicher Entrance-Host (PFLICHT)
#   DSH_TRUSTED_HOST_LOCAL        LAN-Variante <prefix>.<user>.olares.local (optional)
#   PORT                          Default 8080
#   DSH_HOME                      Default /data/dsh-home
set -eu

APP_DIR="${APP_DIR:-/opt/augmentares}"
PORT="${PORT:-8080}"
export DSH_HOME="${DSH_HOME:-/data/dsh-home}"

log() { printf '[augmentares] %s\n' "$*"; }

# --- 1) Modell auto-auflösen (Override gewinnt) ----------------------------
# Retry-Loop: beim Pod-Start ist DNS/Egress zum Router oft noch nicht
# bereit (observed 2026-12-21: erster Versuch schlägt fehl, Sekunden
# später klappt resolve-model). Max. 10 Versuche à 3 s = 30 s Budget;
# danach bewusst Fallback 'default-chat' (Boot darf nicht scheitern).
if [ -z "${AUGMENTARES_LLM_MODEL:-}" ]; then
  attempt=0
  while [ "$attempt" -lt 10 ]; do
    resolved="$(node "$APP_DIR/scripts/resolve-model.mjs" 2>/dev/null || true)"
    if [ -n "$resolved" ]; then
      AUGMENTARES_LLM_MODEL="$resolved"
      export AUGMENTARES_LLM_MODEL
      log "Modell auto-aufgelöst: $AUGMENTARES_LLM_MODEL"
      break
    fi
    attempt=$((attempt + 1))
    if [ "$attempt" -lt 10 ]; then sleep 3; fi
  done
  if [ -z "${AUGMENTARES_LLM_MODEL:-}" ]; then
    log "Warnung: Modell-Auflösung fehlgeschlagen — Fallback 'default-chat'"
  fi
fi

# --- 2) .env-Gerüst ----------------------------------------------------------
# setup-profile.mjs validiert .env am Repo-Root (BASE_URL/API_KEY nicht leer);
# der Patch-Layer liest process.env zur Laufzeit. Frisch auf dem Image-
# Dateisystem (uid 1000, --chown beim COPY) geschrieben.
ENV_FILE="$APP_DIR/.env"
if [ ! -s "$ENV_FILE" ]; then
  : "${AUGMENTARES_LLM_BASE_URL:?AUGMENTARES_LLM_BASE_URL ist nicht gesetzt}"
  {
    printf 'AUGMENTARES_LLM_BASE_URL=%s\n' "$AUGMENTARES_LLM_BASE_URL"
    printf 'AUGMENTARES_LLM_API_KEY=%s\n' "${AUGMENTARES_LLM_API_KEY:-augmentares}"
    printf 'AUGMENTARES_LLM_MODEL=%s\n' "${AUGMENTARES_LLM_MODEL:-}"
  } > "$ENV_FILE"
fi

# --- 3) Profil seeden ---------------------------------------------------------
# Idempotent: existiert das Profil, wird nur der Patch-Layer neu kopiert und
# der @augmentares/dsh-memory-Symlink gesetzt (Self-Healing bei Upgrades).
node "$APP_DIR/scripts/setup-profile.mjs"

# --- 3b) olares-*-Skills --------------------------------------------------------
# Bevorzugt: `olares-cli skills install` — schreibt die mit dem CLI
# versionssynchron gelieferten Skills nach ~/.agents/skills und verlinkt sie
# in die existierenden Agent-Verzeichnisse (~/.dsh/skills). Fallback, falls
# das CLI im Image fehlt: gebündelte skills/ nach $DSH_HOME/skills kopieren.
# Idempotent (skills install ersetzt jede Skill-Generation komplett).
if command -v olares-cli >/dev/null 2>&1; then
  # Diagnose: Das plattformverwaltete Credential (Secret
  # olares-cli-credential) wird nur in den lares-Namespace
  # provisioniert — in augmentares ist die Mount leer, `profile
  # list` antwortet []. Dann sind die CLI-Verben (dashboard/market/
  # settings/router) nicht nutzbar (auth_no_profile) und
  # `profile login`/`import` sind für Plattform-Profile verboten.
  # Skills sind davon unberührt (lokal, kein Profil nötig).
  # Siehe docs/gpu-and-cli-access.md.
  if [ -n "${OLARES_CLI_CREDENTIALS_DIR:-}" ] && [ -f "$OLARES_CLI_CREDENTIALS_DIR/credential.json" ]; then
    echo "[entrypoint] olares-cli: Credential vorhanden — Verben verfügbar"
  else
    echo "[entrypoint] INFO: kein olares-cli-Credential im Mount — CLI-Verben deaktiviert (Plattform-Limitierung, Skills lokal OK)" >&2
  fi
  mkdir -p "$HOME/.dsh/skills" "$HOME/.agents/skills"
  if ! olares-cli skills install >/dev/null 2>&1; then
    echo "[entrypoint] WARN: 'olares-cli skills install' fehlgeschlagen — Fallback auf gebündelte Skills" >&2
    if [ -d "$APP_DIR/skills" ]; then
      mkdir -p "$DSH_HOME/skills"
      for skill_dir in "$APP_DIR"/skills/olares-*; do
        [ -d "$skill_dir" ] && cp -r "$skill_dir" "$DSH_HOME/skills/"
      done
    fi
  fi
elif [ -d "$APP_DIR/skills" ]; then
  mkdir -p "$DSH_HOME/skills"
  for skill_dir in "$APP_DIR"/skills/olares-*; do
    [ -d "$skill_dir" ] && cp -r "$skill_dir" "$DSH_HOME/skills/"
  done
fi

# Guardrail-Skill immer zuletzt kopieren: `skills install` ersetzt die
# Skill-Generation komplett, ein gebündelter Skill würde sonst gelöscht.
# Verhindert Blind-Installs ohne Credential und HF-Fehldeutungen.
if [ -d "$APP_DIR/skills/augmentares-guardrails" ]; then
  mkdir -p "$DSH_HOME/skills"
  cp -r "$APP_DIR/skills/augmentares-guardrails" "$DSH_HOME/skills/"
fi

# --- 4) Bind-Adresse -----------------------------------------------------------
# dsh-web lehnt Wildcard-Hosts ab; die konkrete Pod-IP genügt (Service routet
# darauf, der Trust-Fence akzeptiert Loopback + Trusted-Hosts).
HOST_IP="$(hostname -i 2>/dev/null | awk '{print $1}' || true)"
if [ -z "$HOST_IP" ]; then
  HOST_IP="$(node -e '
    const os = require("node:os");
    for (const ifaces of Object.values(os.networkInterfaces()))
      for (const a of ifaces ?? [])
        if (a.family === "IPv4" && !a.internal) { console.log(a.address); process.exit(0); }
    process.exit(1);
  ' 2>/dev/null || true)"
fi
if [ -z "$HOST_IP" ]; then
  log "Fehler: keine IPv4-Adresse ermittelbar"
  exit 1
fi

: "${DSH_TRUSTED_HOST:?DSH_TRUSTED_HOST ist nicht gesetzt}"
TRUSTED_LOCAL="${DSH_TRUSTED_HOST_LOCAL:-$DSH_TRUSTED_HOST}"

# --- 5) Start -------------------------------------------------------------------
log "dsh-web auf ${HOST_IP}:${PORT} (trusted: ${DSH_TRUSTED_HOST}, ${TRUSTED_LOCAL})"
exec node "$APP_DIR/node_modules/@deepseek-ai/dsh/lib/bin.js" \
  --profile augmentares-web \
  --no-open \
  --host "$HOST_IP" \
  --port "$PORT" \
  --trusted-host "$DSH_TRUSTED_HOST" \
  --trusted-host "$TRUSTED_LOCAL"