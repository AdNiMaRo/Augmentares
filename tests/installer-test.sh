#!/usr/bin/env bash
# ============================================================================
# Augmentares — Selbsttests für install.sh / uninstall.sh
#
# Hermetisch: kein Netz, keine bestehenden Profile, alles in mktemp.
# Laufen:  bash tests/installer-test.sh   (oder: npm run test:installer)
#
# Abgedeckt:
#   T1  Banner (ASCII-Art, Version, Name, Architekturzeile)
#   T2  log_install: Header + Einträge + Dedup
#   T3  uninstall: alles entfernen (pro Eintrag J + Self-Delete J)
#   T4  uninstall: selektiv (Eintrag behalten → bleibt im Log)
#   T5  uninstall: --yes (rückfragelos)
#   T6  uninstall: fehlender Pfad im Log (nur Log-Eintrag raus, kein Crash)
#   T7  Reihenfolge statisch: .env-Menü VOR Profil-Schritt (ACER1-Henne-Ei)
#   T8  Flags: --rebuild in --help, unbekanntes Argument → Exit 2
#   T9  .env-Menü (Section-Harness): leer→Ollama-Defaults, gefüllt→Skip,
#       EOF-Guard, Zurück-zum-Menü nach n
#   T10 Integration: kompletter install.sh-Lauf in frischem DSH_HOME
#       (Skip-Logik, Log-Einträge, uninstall.sh-Kopie)
#   T11 Node-Sektion: vorhandenes nvm mit passender Version wird übernommen
#       (Probe vor der Installations-Frage); kein/falsches nvm → Menu wie bisher
#   T12 finalize: Startskripte, Repo-Kopie → update.sh, curl-Download-Selbstlösch
#       (Repo-Modus, Download-Modus, curl|bash, UPDATE-Modus)
# ============================================================================
set -u
REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
INSTALL="$REPO/install.sh"
UNINSTALL="$REPO/uninstall.sh"
TMP="$(mktemp -d /tmp/aug-install-tests.XXXXXX)"
trap 'rm -rf "$TMP"' EXIT

PASS=0; FAIL=0
t() { printf '\n\033[1m▸ %s\033[0m\n' "$1"; }
pass() { PASS=$((PASS+1)); printf '  \033[32m✓\033[0m %s\n' "$1"; }
fail() { FAIL=$((FAIL+1)); printf '  \033[31m✗\033[0m %s\n' "$1"; }
ok() { local d="$1"; shift; if eval "$(printf '%q ' "$@")"; then pass "$d"; else fail "$d"; fi; }

# extract <datei> <fn1> <fn2> … — erste Definition jeder Funktion, inkl. Body
extract_funcs() {
  awk -v list="$(IFS='|'; echo "$*")" '
    BEGIN { n = split(list, a, "|") }
    FNR == 1 { on = "" }
    {
      if (on == "") {
        for (i = 1; i <= n; i++)
          if (a[i] != "" && index($0, a[i] "()") == 1) { on = a[i]; print; if (index($0, "}")) on = ""; next }
      } else {
        print; if ($0 == "}") on = ""
      }
    }' "$INSTALL"
}

# ---------------------------------------------------------------- T1 Banner
t "T1  Banner"
sed -n '1,/^banner$/p' "$INSTALL" > "$TMP/banner.sh"
bash "$TMP/banner.sh" > "$TMP/banner.out" 2>&1
ok "Art + Titel"        grep -q "Augmentares v" "$TMP/banner.out"
ok "Architekturzeile"   grep -q "2×2" "$TMP/banner.out"
ok "Autor"              grep -q "Adam Niestroj" "$TMP/banner.out"
ok "Version = package.json" \
  grep -q "$(sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' "$REPO/package.json" | head -1)" "$TMP/banner.out"

# ------------------------------------------------------------- T2 log_install
t "T2  log_install (Header, Einträge, Dedup)"
mkdir -p "$TMP/loghome"
{
  echo "DSH_HOME_DIR=$TMP/loghome"
  echo 'INSTALL_LOG="$DSH_HOME_DIR/augmentares-install.log"'
  echo 'AUGMENTARES_VERSION="test"'
  extract_funcs "$INSTALL" say warn log_install
  cat <<'EOF'
log_install clone /x/repo "Repo-Clone"
log_install dir   /x/p1   "Profil 1"
log_install clone /x/repo "Duplikat — muss verpuffen"
log_install dir   /x/p1   "Duplikat 2"
log_install nvm   /x/nvm  "nvm"
EOF
} > "$TMP/logh.sh"
bash "$TMP/logh.sh" >/dev/null 2>&1
LOG="$TMP/loghome/augmentares-install.log"
ok "Header geschrieben"        head -1 "$LOG" | grep -q "^# augmentares-install-log"
ok "3 Einträge (2 Duplikate verpufft)" bash -c 'test "$(grep -vc "^#" "$0")" -eq 3' "$LOG"
ok "TSV mit Tab"               grep -q "$(printf 'clone\t/x/repo\t')" "$LOG"

# ------------------------------------------------------- uninstall-Fixture(n)
mk_un() { # mk_un <tag> — frisches Fixture-DSH_HOME mit 4-Logeinträgen
  local d="$TMP/$1"
  mkdir -p "$d/dsh-home/profiles/augmentares" "$d/dsh-home/profiles/augmentares-web" \
           "$d/repo/Augmentares" "$d/nvm"
  touch "$d/dsh-home/profiles/augmentares-web/p" "$d/repo/Augmentares/.env"
  cp "$UNINSTALL" "$d/dsh-home/uninstall.sh"
  printf '# augmentares-install-log  version=t\nclone\t%s/repo/Augmentares\tRepo-Clone\ndir\t%s/dsh-home/profiles/augmentares\tProfil headless\ndir\t%s/dsh-home/profiles/augmentares-web\tProfil web\nnvm\t%s/nvm\tnvm + Node\n' \
    "$d" "$d" "$d" "$d" > "$d/dsh-home/augmentares-install.log"
  echo "$d"
}

# ---------------------------------------------------------------- T3 uninstall
t "T3  uninstall: alles entfernen"
D="$(mk_un un-full)"
printf 'J\nJ\nJ\nJ\nJ\n' | (cd "$D/dsh-home" && DSH_HOME="$D/dsh-home" bash uninstall.sh) > "$TMP/t3.out" 2>&1
RC=$?
ok "Exit 0"                     test "$RC" -eq 0
ok "Repo weg"                   test ! -e "$D/repo/Augmentares"
ok "beide Profile weg"          test ! -e "$D/dsh-home/profiles/augmentares-web"
ok "nvm weg"                    test ! -e "$D/nvm"
ok "Log weg (Self-Delete J)"    test ! -e "$D/dsh-home/augmentares-install.log"
ok "uninstall.sh weg"           test ! -e "$D/dsh-home/uninstall.sh"

# ---------------------------------------------------------------- T4 uninstall
t "T4  uninstall: selektiv (J,n,J,J + Self-Delete n)"
D="$(mk_un un-sel)"
printf 'J\nn\nJ\nJ\nn\n' | (cd "$D/dsh-home" && DSH_HOME="$D/dsh-home" bash uninstall.sh) > "$TMP/t4.out" 2>&1
ok "gelöschtes Repo weg"        test ! -e "$D/repo/Augmentares"
ok "behaltenes Profil intakt"   test -e "$D/dsh-home/profiles/augmentares"
ok "gelöschtes Profil weg"      test ! -e "$D/dsh-home/profiles/augmentares-web"
ok "nvm weg"                    test ! -e "$D/nvm"
ok "Log bleibt mit 1 Eintrag" \
  bash -c 'test "$(grep -vc "^#" "$0")" -eq 1' "$D/dsh-home/augmentares-install.log"
ok "Log nennt das behaltene Profil" grep -q "headless" "$D/dsh-home/augmentares-install.log"
ok "uninstall.sh bleibt"        test -e "$D/dsh-home/uninstall.sh"

# ---------------------------------------------------------------- T5 --yes
t "T5  uninstall: --yes"
D="$(mk_un un-yes)"
printf '' | (cd "$D/dsh-home" && DSH_HOME="$D/dsh-home" bash uninstall.sh --yes) > "$TMP/t5.out" 2>&1
ok "alles weg inkl. Log" \
  bash -c 'test ! -e "$0/repo/Augmentares" && test ! -e "$0/nvm" && test ! -e "$0/dsh-home/augmentares-install.log"' "$D"
ok "keine Rückfragen im Text"   bash -c '! grep -q "Entfernen?" "$0"' "$TMP/t5.out"

# ------------------------------------------------------- T6 fehlender Pfad
t "T6  uninstall: Pfad fehlt bereits (nur Log-Eintrag)"
D="$(mk_un un-miss)"
rm -rf "$D/repo/Augmentares"
printf 'J\nn\nn\nn\nn\n' | (cd "$D/dsh-home" && DSH_HOME="$D/dsh-home" bash uninstall.sh) > "$TMP/t6.out" 2>&1
RC=$?
ok "kein Crash"                 test "$RC" -eq 0
ok "meldet 'existiert nicht mehr'" grep -q "existiert nicht mehr" "$TMP/t6.out"
ok "Eintrag raus, Rest bleibt"  grep -q "web" "$D/dsh-home/augmentares-install.log"

# ---------------------------------------------------------- T7 Reihenfolge
t "T7  statisch: .env-Menü vor Profil-Schritt"
L_ENV="$(grep -n '^# -\+ \.env$' "$INSTALL" | head -1 | cut -d: -f1)"
L_PRO="$(grep -n '^# -\+ Profile$' "$INSTALL" | head -1 | cut -d: -f1)"
L_STA="$(grep -n '^# -\+ Start$' "$INSTALL" | head -1 | cut -d: -f1)"
ok "Marker vorhanden"           test -n "$L_ENV$L_PRO$L_STA"
ok ".env ($L_ENV) < Profile ($L_PRO) < Start ($L_STA)" \
  bash -c 'test "$1" -lt "$2" -a "$2" -lt "$3"' _ "$L_ENV" "$L_PRO" "$L_STA"

# ---------------------------------------------------------------- T8 Flags
t "T8  Flags"
bash "$INSTALL" --help > "$TMP/t8.out" 2>&1
ok "--rebuild in --help"        grep -q -- "--rebuild" "$TMP/t8.out"
bash "$INSTALL" --bogus > /dev/null 2>"$TMP/t8.err"; RC=$?
ok "unbekanntes Argument → 2"   test "$RC" -eq 2
ok "Fehler nennt erlaubte Flags" grep -q -- "--rebuild" "$TMP/t8.err"

# --------------------------------------------------------- T9 .env-Menü
t "T9  .env-Menü (Section-Harness)"
mk_envh() { # mk_envh <case-dir> — Harness: Helper + .env-Section
  local d="$TMP/$1"; mkdir -p "$d"
  {
    echo 'say(){ printf "%s\n" "$*"; }; warn(){ printf "! %s\n" "$*"; }'
    echo 'die(){ warn "$*"; exit 1; }; YES=0'
    extract_funcs "$INSTALL" ask confirm_no
    echo "REPO_DIR=\"$d\""
    awk '/^# -+ \.env$/{f=1} /^# -+ Profile$/{f=0} f' "$INSTALL"
  } > "$d/harness.sh"
  echo "$d"
}
# T9a: leer → [2] lokale Engines → Ollama-Defaults → übernehmen
D="$(mk_envh env-ollama)"
printf '2\n1\n\n\n\nJ\n' | (cd "$D" && bash harness.sh) > "$TMP/t9a.out" 2>&1
ok "BASE = Ollama"              grep -q "^AUGMENTARES_LLM_BASE_URL=http://127.0.0.1:11434/v1" "$D/.env"
ok "KEY = ollama"               grep -q "^AUGMENTARES_LLM_API_KEY=ollama" "$D/.env"
# T9b: gefüllt → Skip ohne Rückfragen
D="$(mk_envh env-full)"
printf 'AUGMENTARES_LLM_BASE_URL=http://x/v1\nAUGMENTARES_LLM_API_KEY=k\n' > "$D/.env"
printf '' | (cd "$D" && bash harness.sh) > "$TMP/t9b.out" 2>&1
ok "Skip-Meldung"               grep -q "ist gefüllt" "$TMP/t9b.out"
ok ".env unverändert"           grep -q "^AUGMENTARES_LLM_BASE_URL=http://x/v1" "$D/.env"
# T9c: EOF-Guard (leere .env, stdin sofort zu) — kein Endlosschleifen-Loop
D="$(mk_envh env-eof)"
timeout 15 bash -c "cd '$D' && bash harness.sh < /dev/null" > "$TMP/t9c.out" 2>&1
ok "beendet sich (timeout nicht)" test $? -ne 124
# T9d: Übernahme n → zurück ins Menü → zweiter Versuch J
D="$(mk_envh env-retry)"
printf '2\n1\n\n\n\nn\n2\n1\n\n\n\nJ\n' | (cd "$D" && bash harness.sh) > "$TMP/t9d.out" 2>&1
ok "nach Retry geschrieben"     grep -q "^AUGMENTARES_LLM_BASE_URL=http://127.0.0.1:11434/v1" "$D/.env"
ok "Menü zweimal gefragt"       test "$(grep -c 'Woher kommt das LLM' "$TMP/t9d.out")" -eq 2

# ------------------------------------------------------- T10 Integration
t "T10 install.sh komplett (frisches DSH_HOME, Repo-Modus)"
if [[ ! -d "$REPO/node_modules/@deepseek-ai/dsh" ]]; then
  printf '  (übersprungen — Repo ohne node_modules)\n'
else
  D="$TMP/integ"; mkdir -p "$D/dsh-home"
  (cd "$REPO" && printf 'n\n' | DSH_HOME="$D/dsh-home" bash install.sh) > "$TMP/t10.out" 2>&1
  ok "npm-install-Entscheidung getroffen" grep -q "npm install" "$TMP/t10.out"
  ok "irgendein Schritt übersprungen (Skip-Logik aktiv)" grep -q "übersprungen" "$TMP/t10.out"
  ok "beide Profile angelegt"   test -d "$D/dsh-home/profiles/augmentares-web"
  ok "Log: 2 Profile"           bash -c 'test "$(grep -c "profiles/augmentares" "$0")" -eq 2' "$D/dsh-home/augmentares-install.log"
  ok "uninstall.sh kopiert"     test -x "$D/dsh-home/uninstall.sh"
  ok "Startskripte angelegt"    test -x "$D/dsh-home/bin/augmentares-web" -a -x "$D/dsh-home/bin/augmentares"
  ok "Web-Skript referenziert Profil" grep -q -- "--profile augmentares-web" "$D/dsh-home/bin/augmentares-web"
  ok "Repo: install.sh → update.sh umbenannt" bash -c 'test -e "$1/update.sh" -a ! -e "$1/install.sh"' _ "$REPO"
  ok "Log: bin-Eintrag"         grep -q "Startskripte" "$D/dsh-home/augmentares-install.log"
  # Repo-Wiederherstellung (T10 hat die Repo-Kopie umbenannt —Suite läuft weiter)
  if [[ -f "$REPO/update.sh" && ! -f "$REPO/install.sh" ]]; then
    mv "$REPO/update.sh" "$REPO/install.sh"
  fi
fi

# ------------------------------------------------- T11 Node-Sektion (nvm)
t "T11 Node-Sektion: vorhandenes nvm wird probing-weise übernommen"
mk_nodeh() { # mk_nodeh <case-dir> <fake-node-major|none> — Harness der Node-Sektion
  local d="$TMP/$1"; mkdir -p "$d/empty" "$d/nvm/bin"
  if [[ "$2" != none ]]; then
    {
      echo '#!/bin/bash'   # absoliutes Shebang: PATH ist im Harness bewusst fast leer
      echo 'case "$1" in'
      echo "  -p) echo \"$2\" ;;"
      echo "  --version) echo \"v$2.0.0\" ;;"
      echo 'esac'
    } > "$d/nvm/bin/node"
    echo '#!/bin/bash' > "$d/nvm/bin/npm"
    chmod +x "$d/nvm/bin/node" "$d/nvm/bin/npm"
    cat > "$d/nvm/nvm.sh" <<'EOS'
nvm() {
  case "$1" in
    # kein dirname/cd-Subshell: PATH ist im Harness bewusst fast leer
    use) export PATH="${BASH_SOURCE[0]%/*}/bin:$PATH" ;;
    *) return 1 ;;
  esac
}
EOS
  fi
  {
    echo 'say(){ printf "%s\n" "$*"; }; warn(){ printf "! %s\n" "$*"; }; die(){ warn "$*"; exit 1; }'
    echo 'YES=0; MIN_NODE_MAJOR=22; TARGET_NODE=22; NVM_INSTALL_SH="https://example.invalid/nvm.sh"'
    extract_funcs "$INSTALL" ask confirm_no node_major
    echo "export NVM_DIR=\"$d/nvm\"; export PATH=\"$d/empty\""
    awk '/^# -+ Node\.js$/{f=1} /^# -+ npm install$/{f=0} f' "$INSTALL"
  } > "$d/harness.sh"
  echo "$d"
}
# T11a: node nicht auf PATH, aber nvm hat 22 → übernehmen, KEINE Frage
D="$(mk_nodeh node-reuse 22)"
printf '' | (cd "$D" && bash harness.sh) > "$TMP/t11a.out" 2>&1
ok "übernimmt vorhandenes nvm"  grep -q "liegt bereits in nvm" "$TMP/t11a.out"
ok "keine Installations-Frage"  bash -c '! grep -q "Wie soll Node" "$0"' "$TMP/t11a.out"
# T11b: kein nvm → Menu wie bisher (Antwort 2 = Abbruch → Exit 1)
D="$(mk_nodeh node-none none)"
printf '2\n' | (cd "$D" && bash harness.sh) > "$TMP/t11b.out" 2>&1
ok "ohne nvm: Frage kommt"      grep -q "Wie soll Node" "$TMP/t11b.out"
ok "ohne nvm: Abbruch → Exit 1" bash -c 'test "$(cd "$1" && printf "2\n" | bash harness.sh >/dev/null 2>&1; echo $?)" = 1' _ "$D"
# T11c: nvm vorhanden, aber falsche Version → Menu kommt trotzdem
D="$(mk_nodeh node-old 18)"
printf '2\n' | (cd "$D" && bash harness.sh) > "$TMP/t11c.out" 2>&1
ok "nvm mit 18: Frage kommt"    grep -q "Wie soll Node" "$TMP/t11c.out"
ok "nvm mit 18: 'zu alt'-Meldung" grep -q "zu alt" "$TMP/t11c.out"

# ------------------------------------------------------------- T12 finalize
t "T12 finalize: Startskripte, Umbenennung, Selbstlösch-Logik"
mk_fin() { # mk_fin <case-dir> <update 0|1> — Harness für finalize()
  local d="$TMP/$1"; mkdir -p "$d/repo" "$d/dl"
  printf '#!/usr/bin/env bash\n' > "$d/repo/install.sh"
  printf '#!/usr/bin/env bash\n' > "$d/repo/uninstall.sh"
  printf '#!/usr/bin/env bash\n' > "$d/dl/install.sh"
  {
    echo 'say(){ printf "%s\n" "$*"; }; warn(){ printf "! %s\n" "$*"; }; die(){ warn "$*"; exit 1; }'
    echo "AUGMENTARES_VERSION=\"test\"; YES=0; UPDATE=$2"
    echo "DSH_HOME_DIR=\"$d/home\"; INSTALL_LOG=\"\$DSH_HOME_DIR/augmentares-install.log\""
    echo "REPO_DIR=\"$d/repo\""
    extract_funcs "$INSTALL" log_install finalize
    echo 'finalize "${SELF:-harness.sh}"'
  } > "$d/harness.sh"
  echo "$d"
}
# 12a Repo-Modus: $0 zeigt aufs Repo-Skript → umbenennen, NICHTS löschen
D="$(mk_fin fin-repo 0)"
printf '' | (cd "$D/dl" && SELF="$D/repo/install.sh" bash "$D/harness.sh") > "$TMP/t12a.out" 2>&1
ok "12a umbenannt"        test -e "$D/repo/update.sh" -a ! -e "$D/repo/install.sh"
ok "12a Startskripte"     test -x "$D/home/bin/augmentares-web" -a -x "$D/home/bin/augmentares"
ok "12a kein Selbstlösch" bash -c '! grep -q "Aufgeräumt" "$1"' _ "$TMP/t12a.out"
ok "12a Download intakt"  test -f "$D/dl/install.sh"
# 12b Download-Modus: ./install.sh außerhalb des Repos → weg nach Lauf
D="$(mk_fin fin-dl 0)"
printf '' | (cd "$D/dl" && SELF="./install.sh" bash "$D/harness.sh") > "$TMP/t12b.out" 2>&1
ok "12b Download gelöscht" bash -c '! test -e "$1/dl/install.sh"' _ "$D"
ok "12b meldet Aufräumen"  grep -q "Aufgeräumt" "$TMP/t12b.out"
ok "12b Repo umbenannt"    test -e "$D/repo/update.sh"
# 12c curl|bash: $0="bash" ohne Pfad und ohne ./bash-Datei → nichts löschen
D="$(mk_fin fin-pipe 0)"
printf '' | (cd "$D/dl" && SELF="bash" bash "$D/harness.sh") > "$TMP/t12c.out" 2>&1
ok "12c nichts gelöscht"  test -f "$D/dl/install.sh"
ok "12c kein Lösch-Meldung" bash -c '! grep -q "Aufgeräumt" "$1"' _ "$TMP/t12c.out"
# 12d UPDATE-Modus: kein Umbenennen, kein Löschen — nur Startskripte
D="$(mk_fin fin-update 1)"
printf '' | (cd "$D/dl" && SELF="$D/repo/update.sh" bash "$D/harness.sh") > "$TMP/t12d.out" 2>&1
ok "12d kein Umbenennen"  test -e "$D/repo/install.sh" -a ! -e "$D/repo/update.sh"
ok "12d kein Löschen"     test -f "$D/dl/install.sh"
ok "12d Startskripte"     test -x "$D/home/bin/augmentares"

# Sicherheitsnetz: Repo-Install-Skript muss für nächste Tests/Suite-Läufe da sein
if [[ ! -f "$REPO/install.sh" && -f "$REPO/update.sh" ]]; then
  mv "$REPO/update.sh" "$REPO/install.sh"
fi

# ---------------------------------------------------------------- Ergebnis
printf '\n\033[1m%s von %s Tests bestanden.\033[0m\n' "$PASS" "$((PASS + FAIL))"
[ "$FAIL" -eq 0 ]