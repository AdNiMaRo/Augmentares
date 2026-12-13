#!/usr/bin/env bash
# SPDX-License-Identifier: LicenseRef-Augmentares-MIT-Resale-1.0
#
# Augmentares — Deinstallation.
#
#   bash uninstall.sh                 interaktiv: pro Eintrag eine Rückfrage
#   bash uninstall.sh --yes           Rückfragen überspringen (alles entfernen)
#   bash uninstall.sh <log-datei>     alternatives Installations-Log angeben
#
# Liest das Installations-Log, das install.sh unter
#   ${DSH_HOME:-~/.dsh}/augmentares-install.log
# geführt hat, und bietet JEDEM Eintrag einzeln an, ihn zu entfernen:
#   clone  Repo-Clone (inkl. node_modules, .env, Build)
#   dir    dsh-Profil-Verzeichnis
#   nvm    nvm + Node (nutzerlokal, ohne root installiert)
#
# Gefragt wird immer, bevor etwas gelöscht wird — --yes überspringt nur die
# Rückfragen. Einträge, die der Nutzer behält, bleiben im Log. Am Ende wird
# optional auch dieses Skript (Kopie in $DSH_HOME) plus das Log entfernt.

set -uo pipefail

VERSION="0.1.0" # nur Anzeige; maßgeblich ist der Header im Log

LOG_FILE=""
YES=0
for arg in "$@"; do
  case "$arg" in
    -y|--yes) YES=1 ;;
    -h|--help)
      sed -n '3,20p' "$0" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    -*)
      echo "Unbekanntes Argument: $arg  (erlaubt: --yes, --help, <log-datei>)" >&2
      exit 2
      ;;
    *) LOG_FILE="$arg" ;;
  esac
done
[[ -n "$LOG_FILE" ]] || LOG_FILE="${DSH_HOME:-$HOME/.dsh}/augmentares-install.log"

say()  { printf '%s\n' "$*"; }
warn() { printf '\033[33m!\033[0m %s\n' "$*"; }
die()  { say ""; warn "$*"; exit 1; }

confirm_yes() { # confirm_yes <frage> → 0 wenn entfernen (--yes → ja; EOF/n → nein)
  local a
  if [[ "$YES" == 1 ]]; then return 0; fi
  printf '%s [J/n] ' "$*"
  read -r a || return 1
  case "${a,,}" in n|nein) return 1 ;; *) return 0 ;; esac
}

banner() {
  cat <<'EOF'
    _   _   _  ____ __  __ _____ _   _ _____  _    ____  _____ ____
   / \ | | | |/ ___|  \/  | ____| \ | |_   _|/ \  |  _ \| ____/ ___|
  / _ \| | | | |  _| |\/| |  _| |  \| | | | / _ \ | |_) |  _| \___ \
 / ___ \ |_| | |_| | |  | | |___| |\  | | |/ ___ \|  _ <| |___ ___) |
/_/   \_\___/ \____|_|  |_|_____|_| \_| |_/_/   \_\_| \_\_____|____/

EOF
  printf '  Augmentares v%s — Uninstaller\n' "$VERSION"
  printf '  entfernt, was install.sh auf diesem System angelegt hat\n'
}

banner

[[ -f "$LOG_FILE" ]] || die "Kein Installations-Log unter $LOG_FILE.
Entweder lief install.sh noch nicht (dann gibt es nichts zu entfernen) oder
DSH_HOME passt nicht — Log-Pfad dann als Argument übergeben: uninstall.sh <log-datei>."

TYPES=(); PATHS=(); DESCS=(); KEPT=()
HEADER=""
while IFS= read -r line; do
  if [[ "$line" =~ ^# ]]; then [[ -z "$HEADER" ]] && HEADER="$line"; continue; fi
  [[ -z "$line" ]] && continue
  IFS=$'\t' read -r t p d <<< "$line"
  [[ -n "$t" && -n "$p" ]] || continue
  TYPES+=("$t"); PATHS+=("$p"); DESCS+=("$d"); KEPT+=("$line")
done < "$LOG_FILE"
((${#TYPES[@]} > 0)) || die "Das Log ist leer — install.sh hat nichts protokolliert.
Vorhandene Verzeichnisse bei Bedarf manuell entfernen."

say ""
say "Protokollierte Einträge ($LOG_FILE):"
for i in "${!TYPES[@]}"; do
  printf '  [%d] %s\t%s\n' "$((i + 1))" "${TYPES[$i]}" "${PATHS[$i]}"
done
say ""

REMAINING=()
for i in "${!TYPES[@]}"; do
  t="${TYPES[$i]}"; p="${PATHS[$i]}"; d="${DESCS[$i]}"
  say "── [$((i + 1))/${#TYPES[@]}] $t: $d"
  say "   Pfad:  $p"
  if [[ -e "$p" ]]; then
    say "   Größe: $(du -sh "$p" 2>/dev/null | cut -f1)"
    if [[ "$t" == "nvm" ]]; then
      say "   Hinweis: enthält die von install.sh installierte Node-Version. Danach"
      say "   steht Node nur noch über andere Installationen zur Verfügung; ggf."
      say "   nvm-Zeilen in ~/.bashrc bzw. ~/.zshrc manuell entfernen."
    fi
  else
    say "   (Pfad existiert nicht mehr — Eintrag wird nur aus dem Log genommen)"
  fi
  if confirm_yes "Entfernen?"; then
    if [[ -e "$p" ]]; then
      rm -rf "$p" || die "rm -rf $p fehlgeschlagen."
      say "   ✓ entfernt"
    fi
  else
    say "   (behalten)"
    REMAINING+=("${KEPT[$i]}")
  fi
done

# ---------------------------------------------------------------- Log finale
[[ -n "$HEADER" ]] || HEADER="# augmentares-install-log"
if ((${#REMAINING[@]} > 0)); then
  { printf '%s\n' "$HEADER"; printf '%s\n' "${REMAINING[@]}"; } > "$LOG_FILE"
else
  rm -f "$LOG_FILE"
fi

SELF="${DSH_HOME:-$HOME/.dsh}/uninstall.sh"
say ""
if [[ -f "$SELF" ]]; then
  if confirm_yes "Auch $SELF + das Installations-Log entfernen?"; then
    # rm eines laufenden Skripts ist unix-seitig sauber: der Inode bleibt
    # offen, bis bash mit dem Lesen fertig ist.
    rm -f "$SELF" "$LOG_FILE"
    say "Uninstall abgeschlossen — Skript und Log sind weg."
    exit 0
  fi
fi
say "Uninstall abgeschlossen. (Skript: $SELF · Log: $LOG_FILE)"