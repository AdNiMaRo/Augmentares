#!/usr/bin/env bash
# SPDX-License-Identifier: LicenseRef-Augmentares-MIT-Resale-1.0
#
# Augmentares — interaktiver Installer.
#
#   bash install.sh          interaktiv: fragt bei Problemen, sonst Defaults
#   bash install.sh --yes    ohne Rückfragen; bei Problemen Abbruch mit Hinweis
#   bash install.sh --rebuild  npm install + Build erzwingen (sonst werden
#                           beide übersprungen, wenn node_modules aktueller als
#                           der Lock ist und keine Quelle neuer als der letzte
#                           Build — Stempel: .augmentares-build-stamp)
#
# Aufruf aus dem Repo-Root ODER standalone (z. B. per curl geholt): im
# zweiten Fall wird ./Augmentares geklont und dort installiert.
#
# Nach erfolgreichem Lauf (Finisher):
#   - Startskripte $DSH_HOME/bin/augmentares-web und $DSH_HOME/bin/augmentares
#     werden angelegt (starten das passende dsh-Profil aus dem Repo).
#   - im Repo wird update.sh als Symlink auf install.sh angelegt (gitignored,
#     überlebt git pull). update.sh ist dieselbe Datei und erkennt sich am
#     Namen: UPDATE-Modus = git pull --ff-only + Installation/Build mit
#     derselben Logik. Aufruf: cd <Repo> && bash update.sh
#   - ein per curl geholtes install.sh außerhalb des Repos löscht sich am Ende
#     selbst (bash install.sh aus dem Repo wird nicht gelöscht — es ist die
#     getrackte Datei im Repo-Root, auf die update.sh verlinkt).
#
# Idempotent: beliebig oft erneut aufrufbar. Erkannte Zustände (Repo vorhanden,
# Node ok, .env gefüllt, Build vorhanden) werden übersprungen bzw. ersetzt.
# Ein Abbruch in einem Schritt schadet nichts — der nächste Aufruf setzt
# nahtlos fort.
#
# Node-Installation ohne root: nvm (nutzerlokal). Vorhandenes nvm mit passender
# Version wird probe-weise übernommen, ohne Nachfragen.
#
# Deinstallation: install.sh schreibt jedes von ihm angelegte Artefakt in ein
# Log ($DSH_HOME/augmentares-install.log) und legt aus dem Repo eine Kopie von
# uninstall.sh unter $DSH_HOME ab. uninstall.sh liest das Log, zeigt jeden
# Eintrag und fragt einzeln nach, bevor es etwas löscht.
#
# Überschreibbare Variablen:
#   AUGMENTARES_REPO_URL      (Default: https://github.com/AdNiMaRo/Augmentares.git)
#   AUGMENTARES_REPO_BRANCH   (Default: main)
#   AUGMENTARES_CLONE_DIR     (Default: ./Augmentares, nur im Standalone-Modus)

set -uo pipefail

REPO_URL="${AUGMENTARES_REPO_URL:-https://github.com/AdNiMaRo/Augmentares.git}"
BRANCH="${AUGMENTARES_REPO_BRANCH:-main}"
CLONE_DIR="${AUGMENTARES_CLONE_DIR:-./Augmentares}"
AUGMENTARES_VERSION="0.1.0" # halten mit package.json "version"
MIN_NODE_MAJOR=22
TARGET_NODE=22
NVM_INSTALL_SH="https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.3/install.sh"
DSH_HOME_DIR="${DSH_HOME:-$HOME/.dsh}"
INSTALL_LOG="$DSH_HOME_DIR/augmentares-install.log"

# update.sh = Symlink auf install.sh → UPDATE-Modus (git pull + Install/Build)
UPDATE=0
[[ "${0##*/}" == "update.sh" ]] && UPDATE=1

YES=0
REBUILD=0
for arg in "$@"; do
  case "$arg" in
    -y|--yes) YES=1 ;;
    -r|--rebuild) REBUILD=1 ;;
    -h|--help)
      awk 'NR >= 3 && !/^set -uo/ { sub(/^# ?/, ""); print } NR >= 3 && /^set -uo/ { exit }' "$0"
      exit 0
      ;;
    *)
      echo "Unbekanntes Argument: $arg  (erlaubt: --yes, --rebuild, --help)" >&2
      exit 2
      ;;
  esac
done

say()  { printf '%s\n' "$*"; }
warn() { printf '\033[33m!\033[0m %s\n' "$*"; }
die()  { say ""; warn "$*"; say ""; say "Abbruch. (Installer erneut aufrufen — der nächste Lauf setzt nahtlos fort.)"; exit 1; }

is_repo() { [[ -f "$1/package.json" && -d "$1/packages/dsh-memory" && -f "$1/scripts/setup-profile.mjs" ]]; }

node_major() { node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0; }

ask() { # ask <frage> <default> → Antwort in REPLY (Default sichtbar in Klammern)
  local answer
  if [[ "$YES" == 1 ]]; then REPLY="$2"; return 0; fi
  if [[ -n "$2" ]]; then
    printf '%s [%s] ' "$1" "$2"
  else
    printf '%s ' "$1"
  fi
  read -r answer
  REPLY="${answer:-$2}"
}

confirm_no() { # confirm_no <frage> → 0 wenn "ja" (Default nein; --yes → nein)
  local answer
  if [[ "$YES" == 1 ]]; then return 1; fi
  printf '%s [J/n] ' "$*"
  read -r answer
  case "${answer,,}" in n|nein) return 1 ;; *) return 0 ;; esac
}

log_install() { # log_install <typ> <pfad> <beschreibung> — idempotent (gleicher Pfad bleibt einmal)
  mkdir -p "$DSH_HOME_DIR" 2>/dev/null || return 0
  if [[ ! -f "$INSTALL_LOG" ]]; then
    printf '# augmentares-install-log  version=%s  date=%s\n' \
      "$AUGMENTARES_VERSION" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" > "$INSTALL_LOG" || return 0
  fi
  grep -qF "$(printf '\t%s\t' "$2")" "$INSTALL_LOG" && return 0
  printf '%s\t%s\t%s\n' "$1" "$2" "$3" >> "$INSTALL_LOG" || return 0
}

finalize() { # finalize <pfad-zum-gerade-ausgeführten-Skript> — letzter Schritt
  # 1) Startskripte in $DSH_HOME/bin
  # 2) Symlink update.sh → install.sh im Repo (nur im Install-Modus)
  # 3) curl-geholtes Skript außerhalb des Repos selbst löschen (nur Install-Modus)
  local self="$1" cand="" self_abs="" bindir="$DSH_HOME_DIR/bin"

  if mkdir -p "$bindir" 2>/dev/null; then
    cat > "$bindir/augmentares-web" <<EOF
#!/usr/bin/env bash
# Augmentares — Web-GUI (dsh-Profil augmentares-web)
export DSH_HOME="\${DSH_HOME:-$HOME/.dsh}"
cd "$REPO_DIR" || exit 1
exec node node_modules/@deepseek-ai/dsh/lib/bin.js --profile augmentares-web "\$@"
EOF
    cat > "$bindir/augmentares" <<EOF
#!/usr/bin/env bash
# Augmentares — Headless (dsh-Profil augmentares):  augmentares "dein Task"
export DSH_HOME="\${DSH_HOME:-$HOME/.dsh}"
cd "$REPO_DIR" || exit 1
exec node node_modules/@deepseek-ai/dsh/lib/bin.js --profile augmentares "\$@"
EOF
    chmod +x "$bindir/augmentares-web" "$bindir/augmentares"
    log_install dir "$bindir" "Startskripte (augmentares-web, augmentares)"
    say "✓ Startskripte: $bindir/augmentares-web, $bindir/augmentares"
  else
    warn "Startskripte: $bindir nicht anlegbar — manuell: node node_modules/@deepseek-ai/dsh/lib/bin.js --profile augmentares-web (aus $REPO_DIR)."
  fi

  if (( UPDATE == 0 )) && [[ -f "$REPO_DIR/install.sh" ]]; then
    ln -sfn install.sh "$REPO_DIR/update.sh" \
      && say "✓ Repo: update.sh als Symlink auf install.sh angelegt (Update später: cd $REPO_DIR && bash update.sh)."
  fi

  # $0 mit Pfad → explizit aufgerufen; ohne Pfad nur ./<name> wenn vorhanden
  # (schützt 'curl | bash' mit \$0="bash" davor).
  case "$self" in
    */*) cand="$self" ;;
    *)   [[ -f "./$self" ]] && cand="./$self" ;;
  esac
  if [[ -n "$cand" ]]; then
    self_abs="$(cd "$(dirname "$cand")" 2>/dev/null && pwd)/$(basename "$cand")"
    if [[ "$self_abs" != "$REPO_DIR/install.sh" && "$self_abs" != "$REPO_DIR/update.sh" && -f "$self_abs" ]]; then
      rm -f "$self_abs" && say "✓ Aufgeräumt: $self_abs entfernt (war nur ein Download)."
    fi
  fi
}

banner() {
  cat <<'EOF'
    _   _   _  ____ __  __ _____ _   _ _____  _    ____  _____ ____
   / \ | | | |/ ___|  \/  | ____| \ | |_   _|/ \  |  _ \| ____/ ___|
  / _ \| | | | |  _| |\/| |  _| |  \| | | | / _ \ | |_) |  _| \___ \
 / ___ \ |_| | |_| | |  | | |___| |\  | | |/ ___ \|  _ <| |___ ___) |
/_/   \_\___/ \____|_|  |_|_____|_| \_| |_/_/   \_\_| \_\_____|____/

EOF
  printf '  Augmentares v%s — Open-Source Agent-Harness auf deepseek-harness (dsh)\n' "$AUGMENTARES_VERSION"
  printf '  2×2 Memory-&-Skill-Architektur (global/user/project × deklarativ/episodisch)\n'
  printf '  von Adam Niestroj\n'
}

banner

# ---------------------------------------------------------------- Repository
say "=== Repo ==="
if (( UPDATE == 1 )); then
  is_repo "$PWD" || die "update.sh muss aus dem Repo-Root gestartet werden (dort liegen package.json, packages/dsh-memory und scripts/setup-profile.mjs)."
  REPO_DIR="$PWD"
  say "Repo-Modus (Update): $REPO_DIR"
elif is_repo "$PWD"; then
  REPO_DIR="$PWD"
  say "Repo-Modus: $(cd "$REPO_DIR" && pwd)"
else
  if is_repo "$CLONE_DIR"; then
    REPO_DIR="$(cd "$CLONE_DIR" && pwd)"
    say "Vorhandener Klon wird genutzt: $REPO_DIR"
  elif [[ -d "$CLONE_DIR/.git" ]]; then
    # Teil-Klon (z. B. von einem abgebrochenen earlier Lauf): aktualisieren statt neu klonen.
    say "Vorhandener Klon in $CLONE_DIR (evtl. unvollständig) — git pull …"
    git -C "$CLONE_DIR" pull --ff-only || warn "git pull scheiterte — vorhandener Stand wird trotzdem genutzt."
    is_repo "$CLONE_DIR" || die "'$CLONE_DIR' ist ein git-Repo, aber kein Augmentares-Repo. Verzeichnis prüfen oder AUGMENTARES_CLONE_DIR setzen."
    REPO_DIR="$(cd "$CLONE_DIR" && pwd)"
    say "Klon genutzt: $REPO_DIR"
  else
    if [[ -e "$CLONE_DIR" && -n "$(ls -A "$CLONE_DIR" 2>/dev/null)" ]]; then
      if [[ "$YES" == 1 ]]; then
        die "'$CLONE_DIR' ist nicht leer, aber kein Augmentares-Repo. Verzeichnis aufräumen oder AUGMENTARES_CLONE_DIR setzen."
      fi
      say "'$CLONE_DIR' existiert, ist nicht leer, aber kein Augmentares-Repo."
      ask "Dort trotzdem klonen (Inhalt wird nicht gelöscht, aber git clone verlangt ein leeres Ziel bzw. ein git-Repo)?" "n"
      [[ "$REPLY" == "n" ]] && die "Abbruch vom Nutzer. Option: install.sh aus dem Repo-Root starten oder AUGMENTARES_CLONE_DIR setzen."
    fi
    command -v git >/dev/null 2>&1 || die "git ist nicht installiert. git installieren (z. B. sudo apt-get install git), dann erneut starten."
    say "Klone $REPO_URL (Branch $BRANCH) nach $CLONE_DIR …"
    git clone --branch "$BRANCH" "$REPO_URL" "$CLONE_DIR" || die "git clone fehlgeschlagen (Netzwerk? Repo-Berechtigung?)."
    REPO_DIR="$(cd "$CLONE_DIR" && pwd)"
    log_install clone "$REPO_DIR" "Repo-Clone (inkl. node_modules, .env, Build)"
  fi
fi
cd "$REPO_DIR" || die "Verzeichnis $REPO_DIR nicht betretbar."

if (( UPDATE == 1 )); then
  say ""
  say "=== Update ==="
  if git -C "$REPO_DIR" rev-parse --git-dir >/dev/null 2>&1; then
    # Lokale Änderungen an getrackten Dateien blockieren das Pull — nicht
    # still mit altem Stand weitermachen (sonst läuft unerkannt die alte
    # Version). Laut abbrechen mit klarer Anleitung.
    dirty="$(git -C "$REPO_DIR" status --porcelain --untracked-files=no || true)"
    if [[ -n "$dirty" ]]; then
      warn "Lokale Änderungen an getrackten Dateien würden das git pull blockieren:"
      printf '%s\n' "$dirty"
      die "Bitte zuerst aufräumen: 'git stash push -m augmentares-update' (wiederherstellbar, danach 'git stash pop') oder 'git checkout -- <Datei>' für Dateien, die weg können. Danach erneut: bash update.sh"
    fi
    git -C "$REPO_DIR" pull --ff-only || die "git pull fehlgeschlagen — es wird NICHT mit dem alten Stand weitergemacht. Ursache oben prüfen, dann erneut: bash update.sh"
    say "Stand: $(git -C "$REPO_DIR" log -1 --format='%h %s (%cr)' 2>/dev/null || echo '?')"
  else
    warn "$REPO_DIR ist kein git-Repo — pull übersprungen."
  fi
fi

# ---------------------------------------------------------------- Node.js
say ""
say "=== Node.js (>= $MIN_NODE_MAJOR) ==="
MAJ="$(node_major)"
if (( MAJ >= MIN_NODE_MAJOR )); then
  say "✓ Node $(node --version) ist neu genug."
else
  # Vorhandenes nvm abfragen, BEVOR nach der Installation gefragt wird:
  # nvm ist oft schon da, aber die Shell hat ~/.bashrc bzw. ~/.zshrc nicht
  # geladen — dann steht node nicht auf PATH, obwohl die Version existiert.
  export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
  NVM_REUSED=0
  if [[ -s "$NVM_DIR/nvm.sh" ]] && . "$NVM_DIR/nvm.sh" >/dev/null 2>&1; then
    if nvm use "$TARGET_NODE" >/dev/null 2>&1; then
      MAJ="$(node_major)"
      if (( MAJ >= MIN_NODE_MAJOR )); then
        say "✓ Node $(node --version) liegt bereits in nvm ($NVM_DIR) — wird übernommen, keine Installation nötig."
        NVM_REUSED=1
      fi
    fi
  fi
  if (( NVM_REUSED == 0 )); then
  if (( MAJ == 0 )); then
    say "Node.js wurde nicht gefunden."
  else
    say "Node $(node --version) ist zu alt (gebraucht: >= $MIN_NODE_MAJOR)."
  fi
  if [[ "$YES" == 1 ]]; then
    die "Node >= $MIN_NODE_MAJOR fehlt. Ohne root: nvm — curl -o- $NVM_INSTALL_SH | bash && nvm install $TARGET_NODE. Mit sudo: NodeSource setup_${TARGET_NODE}.x. Danach install.sh erneut aufrufen."
  fi
  say "Wie soll Node $TARGET_NODE installiert werden?"
  say "  [1] Automatisch — nutzerlokal via nvm (\$HOME/.nvm), ohne root (empfohlen)"
  say "  [2] Abbruch — Installation selbst als root, z. B.:"
  say "        curl -fsSL https://deb.nodesource.com/setup_${TARGET_NODE}.x | sudo -E bash -"
  say "        sudo apt-get install -y nodejs"
  ask "Wahl [1/2]:" "1"
  case "$REPLY" in
    1)
      command -v curl >/dev/null 2>&1 || die "curl fehlt — die nvm-Installation braucht curl."
      export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
      if [[ -s "$NVM_DIR/nvm.sh" ]]; then
        say "nvm liegt bereits unter $NVM_DIR — wird wiederverwendet."
      else
        say "Installiere nvm ($NVM_DIR) …"
        NVM_NEW=1
        curl -fsSL "$NVM_INSTALL_SH" | bash || die "nvm-Installation fehlgeschlagen."
      fi
      # shellcheck source=/dev/null
      . "$NVM_DIR/nvm.sh" || die "$NVM_DIR/nvm.sh nicht ladbar."
      say "Installiere Node $TARGET_NODE via nvm …"
      nvm install "$TARGET_NODE" || die "nvm install $TARGET_NODE fehlgeschlagen."
      nvm use "$TARGET_NODE" >/dev/null 2>&1 || true
      [[ -n "${NVM_NEW:-}" ]] && log_install nvm "$NVM_DIR" "nvm + Node $TARGET_NODE (nutzerlokal, ohne root)"
      ;;
    *)
      die "Abbruch. Node $TARGET_NODE als root installieren (NodeSource s. o. oder Distro-Paket), dann install.sh erneut aufrufen."
      ;;
  esac
  MAJ="$(node_major)"
  (( MAJ >= MIN_NODE_MAJOR )) || die "Node ist weiterhin $(node --version 2>/dev/null || echo '?') — evtl. Shell/PATH neu laden, dann erneut aufrufen."
  say "✓ Node $(node --version) aktiv."
  fi
fi
command -v npm >/dev/null 2>&1 || die "npm wurde nicht gefunden (gehört zu Node)."

# ---------------------------------------------------------------- npm install
say ""
say "=== npm install ==="
NML="$REPO_DIR/node_modules/.package-lock.json"
if [[ "$REBUILD" == 1 ]]; then
  say "--rebuild: npm install läuft erneut."
  npm install --include=dev || die "npm install fehlgeschlagen (Ausgabe oben)."
elif [[ -d node_modules/@deepseek-ai/dsh && -d node_modules/@augmentares && -f "$NML" && "$NML" -nt "$REPO_DIR/package-lock.json" ]]; then
  say "node_modules vorhanden und aktueller als package-lock.json — übersprungen."
else
  npm install --include=dev || die "npm install fehlgeschlagen (Ausgabe oben)."
fi

# Vendor-Patches (Debranding etc.) sind idempotent und dürfen nicht am
# npm-install-Skip hängen — sonst greifen neue Patches erst nach Reinstall.
# (postinstall läuft nur bei echtem npm install.)
say ""
say "=== Vendor-Patches ==="
node scripts/apply-vendor-patches.mjs || die "Vendor-Patches fehlgeschlagen (Ausgabe oben)."

# ---------------------------------------------------------------- Build
say ""
say "=== Build ==="
STAMP="$REPO_DIR/.augmentares-build-stamp"
STALE=""
if [[ "$REBUILD" != 1 && -f "$STAMP" ]]; then
  # Neu gebaut wird nur, wenn eine Quelle neuer als der letzte Build ist.
  STALE="$(find packages scripts -type f -newer "$STAMP" -not -path '*/node_modules/*' -not -path '*/dist/*' 2>/dev/null | head -1)"
fi
if [[ -z "$STALE" && -d packages/dsh-memory/dist && -d node_modules/@deepseek-ai/dsh ]]; then
  if [[ "$REBUILD" == 1 ]]; then
    say "--rebuild: Build läuft erneut."
  else
    say "dist/ vorhanden, keine Quelle neuer als der letzte Build — übersprungen."
  fi
fi
if [[ -n "$STALE" || "$REBUILD" == 1 || ! -d packages/dsh-memory/dist ]]; then
  [[ -n "$STALE" ]] && say "Quelle neuer als letzter Build: ${STALE#"$REPO_DIR"/}"
  npm run build || die "Build fehlgeschlagen (Ausgabe oben)."
  touch "$STAMP"
fi
say "✓ Build ok (dist/ erzeugt)."

# ---------------------------------------------------------------- .env
say ""
say "=== Model-Routing (.env) ==="
ENV_FILE="$REPO_DIR/.env"
if [[ ! -f "$ENV_FILE" ]]; then
  cat > "$ENV_FILE" <<'EOENV'
# Augmentares model routing — konsumiert von profiles/*/cordis.patch.yml
AUGMENTARES_LLM_BASE_URL=
# Router-Edge (extern): sk-*-Bearer-Key aus der Router-Model-Console
# ausstellen (Keys → ausstellen). Ohne Key leitet der Edge auf SSO um
# (303/400). Für Gateways ohne Auth genügt ein Platzhalter.
AUGMENTARES_LLM_API_KEY=
# AUGMENTARES_LLM_MODEL=default-chat
# Olares-Username für den x-bfl-user-Header am Router-Edge
# (ohne ihn leitet der Router auf die Auth-Seite um -> 400)
AUGMENTARES_BFL_USER=
# Echtes Kontextfenster des Backends (Default: 131072). Bleibt es beim
# pi-ai-Default 1000000, greift der max-token-Clamp nie und der Router
# antwortet 400 "prompt + max tokens exceeds the context window".
# AUGMENTARES_LLM_CONTEXT_WINDOW=131072
EOENV
fi
env_get() { grep -m1 "^$1=" "$ENV_FILE" | cut -d= -f2-; }
set_env() { # set_env <key> <wert> — ersetzt vorhandene Zeile oder hängt sie an
  local k="$1" v="${2//&/\\&}"
  if grep -q "^$k=" "$ENV_FILE"; then
    sed -i "s|^$k=.*|$k=$v|" "$ENV_FILE"
  else
    printf '%s=%s\n' "$k" "$v" >> "$ENV_FILE"
  fi
}
BASE="$(env_get AUGMENTARES_LLM_BASE_URL)"
KEY="$(env_get AUGMENTARES_LLM_API_KEY)"
MODEL="$(env_get AUGMENTARES_LLM_MODEL)"
if [[ -n "$BASE" && -n "$KEY" ]]; then
  say "✓ .env ist gefüllt: $BASE"
else
  if [[ "$YES" == 1 ]]; then
    die ".env ist unvollständig. Trage in $REPO_DIR/.env ein: AUGMENTARES_LLM_BASE_URL (OpenAI-kompatibler /v1-Endpoint, von DIESEr Maschine aus erreichbar) und AUGMENTARES_LLM_API_KEY (bei Gateways ohne Auth genügt ein Platzhalter). Danach install.sh erneut aufrufen."
  fi

  ask_editable() { # ask_editable <variablenname> <frage> <aktuell> — nur nicht-leere Antwort überschreibt
    local __var="$1" __q="$2" __cur="$3" __ans
    if [[ "$YES" == 1 ]]; then [[ -n "$__cur" ]] && printf -v "$__var" '%s' "$__cur"; return 0; fi
    printf '%s [%s] ' "$__q" "$__cur"
    read -r __ans
    [[ -n "$__ans" ]] && printf -v "$__var" '%s' "$__ans"
  }

  pick_own() { # LLM-Endpunkt selbst angeben
    BASE=""; KEY=""
    ask "Basis-URL (OpenAI-kompatibel, inkl. /v1, von dieser Maschine aus erreichbar):" ""
    BASE="$REPLY"
    ask "API-Key (Platzhalter genügt, wenn das Gateway keine Auth verlangt):" ""
    KEY="$REPLY"
  }

  pick_local() { # Untermenü: lokale Engines
    say ""
    say "  [1] Ollama     — http://127.0.0.1:11434/v1"
    say "  [2] vLLM       — http://127.0.0.1:8000/v1"
    say "  [3] LM Studio  — http://127.0.0.1:1234/v1"
    say "  [4] Anderes lokal (selbst angeben)"
    ask "Wahl [1/2/3/4]:" "1"
    case "$REPLY" in
      2) BASE="http://127.0.0.1:8000/v1"; KEY="vllm" ;;
      3) BASE="http://127.0.0.1:1234/v1"; KEY="lmstudio" ;;
      4) pick_own ;;
      *) BASE="http://127.0.0.1:11434/v1"; KEY="ollama" ;;
    esac
  }

  pick_cloud() { # Untermenü: Cloud-Anbieter
    say ""
    say "  [1] DeepSeek       — https://api.deepseek.com/v1"
    say "  [2] OpenRouter     — https://openrouter.ai/api/v1"
    say "  [3] OpenAI         — https://api.openai.com/v1"
    say "  [4] Olares Router  — URL deiner Installation (in-Cluster oder extern)"
    say "  [5] Anderer Anbieter (selbst angeben)"
    ask "Wahl [1/2/3/4/5]:" "1"
    case "$REPLY" in
      2) BASE="https://openrouter.ai/api/v1"; KEY="" ;;
      3) BASE="https://api.openai.com/v1";    KEY="" ;;
      4) BASE=""; KEY=""
         ask "Basis-URL deines Olares-Routers (Beispiel: https://router.example.com/v1):" ""
         BASE="$REPLY"
         ask "API-Key (Router-Key aus den Olares-Einstellungen):" ""
         KEY="$REPLY" ;;
      5) pick_own ;;
      *) BASE="https://api.deepseek.com/v1"; KEY=""; MODEL="deepseek-chat" ;;
    esac
  }

  while :; do
    say ""
    say "Woher kommt das LLM? (OpenAI-kompatibel, von dieser Maschine aus erreichbar)"
    say "  [1] LLM-Endpunkt selbst angeben"
    say "  [2] Lokale Engines"
    say "  [3] Cloud-Anbieter"
    ask "Wahl [1/2/3]:" "1"
    case "$REPLY" in
      2) pick_local ;;
      3) pick_cloud ;;
      *) pick_own ;;
    esac

    # Feinabstimmung — alle Werte mit aktuellem Stand als Default überschreibbar.
    say ""
    ask_editable BASE "Basis-URL:" "$BASE"
    ask_editable KEY "API-Key:" "$KEY"
    ask_editable MODEL "Modell/Route (leer = Gateway-Default, z. B. default-chat):" "$MODEL"

    # Prüfung vor Übernahme. EOF-Schutz: ohne Eingabe kanalisieren würde der
    # Loop endlos mit dem Default weiterlaufen — dann sauber abbrechen.
    while ! [[ "$BASE" =~ ^https?://[^[:space:]]+$ ]]; do
      say "  (Basis-URL muss mit http:// oder https:// beginnen — ohne Leerzeichen)"
      printf 'Basis-URL [%s] ' "$BASE"
      read -r answer || die "Eingabe-Ende (EOF) bei der URL-Prüfung. Wert manuell in $ENV_FILE eintragen, dann install.sh erneut aufrufen."
      [[ -n "$answer" ]] && BASE="$answer"
    done
    while [[ -z "$KEY" ]]; do
      say "  (API-Key darf nicht leer sein — Platzhalter genügt, wenn keine Auth nötig ist)"
      printf 'API-Key [%s] ' "$KEY"
      read -r answer || die "Eingabe-Ende (EOF) bei der Key-Prüfung. Wert manuell in $ENV_FILE eintragen, dann install.sh erneut aufrufen."
      [[ -n "$answer" ]] && KEY="$answer"
    done

    say ""
    say "Übernahme in $ENV_FILE:"
    say "  AUGMENTARES_LLM_BASE_URL=$BASE"
    say "  AUGMENTARES_LLM_API_KEY=$KEY"
    [[ -n "$MODEL" ]] && say "  AUGMENTARES_LLM_MODEL=$MODEL"
    printf 'Übernehmen? [J/n] '
    read -r answer
    case "${answer,,}" in n|nein) say "  (zurück zum Menü)"; continue ;; *) break ;; esac
  done

  set_env AUGMENTARES_LLM_BASE_URL "$BASE"
  set_env AUGMENTARES_LLM_API_KEY "$KEY"
  if [[ -n "$MODEL" ]]; then
    set_env AUGMENTARES_LLM_MODEL "$MODEL"
  fi
  say "✓ .env geschrieben."
fi

# ---------------------------------------------------------------- Profile
say ""
say "=== Profile (headless + web) ==="
if ! mkdir -p "$DSH_HOME_DIR/profiles" 2>/dev/null; then
  die "DSH_HOME ($DSH_HOME_DIR) ist nicht schreibbar. Rechte prüfen (chown) oder DSH_HOME auf ein beschreibbares Verzeichnis setzen — es muss bei Setup und Start identisch sein."
fi
node scripts/setup-profile.mjs || die "setup-profile.mjs fehlgeschlagen (Ausgabe oben)."
log_install dir "$DSH_HOME_DIR/profiles/augmentares" "dsh-Profil (headless)"
log_install dir "$DSH_HOME_DIR/profiles/augmentares-web" "dsh-Profil (Web-GUI)"

# olares-*-Skills (verdichtet) für das dsh-skill-filesystem nach $DSH_HOME/skills/.
if [[ -d "$REPO_DIR/skills" ]]; then
  mkdir -p "$DSH_HOME_DIR/skills" 2>/dev/null || warn "\$DSH_HOME/skills nicht anlegbar — olares-Skills übersprungen."
  for skill_dir in "$REPO_DIR"/skills/olares-*; do
    [[ -d "$skill_dir" ]] || continue
    cp -r "$skill_dir" "$DSH_HOME_DIR/skills/" 2>/dev/null \
      && log_install dir "$DSH_HOME_DIR/skills/$(basename "$skill_dir")" "olares-Skill" \
      || warn "Skill $(basename "$skill_dir") konnte nicht kopiert werden."
  done
fi
if [[ -f "$REPO_DIR/uninstall.sh" ]]; then
  cp "$REPO_DIR/uninstall.sh" "$DSH_HOME_DIR/uninstall.sh" && chmod +x "$DSH_HOME_DIR/uninstall.sh" \
    || warn "uninstall.sh konnte nach $DSH_HOME_DIR nicht kopiert werden — im Repo-Root liegt sie ohnehin."
fi

finalize "$0"

# ---------------------------------------------------------------- Start
say ""
say "=== Fertig ==="
say "Start (Startskripte in $DSH_HOME_DIR/bin):"
say "  GUI:       $DSH_HOME_DIR/bin/augmentares-web"
say "  Headless:  $DSH_HOME_DIR/bin/augmentares \"dein Task\""
say "  Direkt:    node node_modules/@deepseek-ai/dsh/lib/bin.js --profile augmentares-web (aus $REPO_DIR)"
if (( UPDATE == 0 )); then
  say "Update:      cd $REPO_DIR && bash update.sh   (git pull + Installation/Build, gleiche Logik)"
fi
say "Profile liegen in \${DSH_HOME:-~/.dsh}/profiles/ — DSH_HOME muss bei Setup und"
say "Start identisch sein (Default ~/.dsh passt immer zusammen)."
say "Deinstallation: bash $DSH_HOME_DIR/uninstall.sh — fragt pro Eintrag nach."
say "Was install.sh angelegt hat, steht in $INSTALL_LOG."
say ""
if confirm_no "GUI jetzt starten?"; then
  exec node node_modules/@deepseek-ai/dsh/lib/bin.js --profile augmentares-web
fi
say "Installer beendet."