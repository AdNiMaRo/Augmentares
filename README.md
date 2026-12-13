# Augmentares

Open agent harness built on [deepseek-harness](https://github.com/deepseek-ai/deepseek-harness) (dsh, MIT).

**Kernidee / core idea:** eine 2×2-Architektur aus Gedächtnis und Skills —
*Global vs. Projekt* × *deklarative Fakten/Tools vs. episodische Erfahrungen/Entscheidungen* —
mit progressive disclosure, Skript-Wiederverwendung statt Token-Ketten,
Promotion (Projekt → Global) mit Review, Reflexion am Session-Ende und
abgeleiteten (nie handgepflegten) Indizes.

Conceptual inspiration from: **Lares** (product model, Olares integration) and
**Augmentor Agent** (feature reference). No code or license text copied from
either — own implementation, own wording ([LICENSE](LICENSE)).

## Architecture (target)

```
Surfaces (Web · Headless · VS Code · Mobile · Olares · Embedded)
        │  thin adapters (IPC/contract, versioned)
        ▼
Engine layer: dsh (pinned npm dependency + marker-based vendor patches)
        +  packages/memory · packages/skills · packages/reflection
        +  packages/prompts · packages/platform/* (platform adapters)
```

Key decisions (full text in [`docs/adr/`](docs/adr/)):

| # | Decision |
|---|----------|
| ADR-0001 | dsh as pinned npm dependency + marker-based patches — **no fork** |
| ADR-0002 | **Engine-adapter architecture** (engine process + thin adapters), not embedded |
| ADR-0003 | Memory **local-first** (MD + YAML frontmatter, derived index, grep layer 1); optional vector layer 2 behind a clean adapter interface |

## Status

Phase 0 (scaffold) + Phase 1 (headless harness) + Phase 2 (memory layer) +
Phase 3 (promotion queue + prompt library) + Phase 4 (Web-Surface) —
see [`PLAN.md`](PLAN.md) for the full roadmap, decision log, and phase checklist.

## Quickstart (neue Maschine, komplett)

Voraussetzungen: **Node.js ≥ 22** (verifiziert; dsh deklariert ^24.22.3 || >=26.13.1), git. Alles andere kommt aus dem Repo.

### Empfohlen: Installer

Eine Datei holen und ausführen — interaktiv, root-frei, idempotent
(bei erneutem Aufruf setzt der Installer nahtlos fort; er erkennt Repo,
Node, Build, Profile und gefüllte `.env`). Inside the repo it's just
`bash install.sh`; from anywhere else:

```sh
curl -fsSL https://raw.githubusercontent.com/AdNiMaRo/Augmentares/main/install.sh | bash
```

Der Installer cloned (falls nicht im Repo), prüft Node ≥ 22 (bei Bedarf:
vorhandenes **nvm** wird probe-weise übernommen, sonst **nvm ohne root** oder
NodeSource mit sudo — deine Wahl, Abbruch jederzeit), installiert, baut, legt
beide Profile an, verlinkt das Memory-Plugin ins Profil (Loader löst sonst am
DSH_HOME-Vorfahren auf), und fragt das Model-Routing über ein Menü ab (Endpunkt
selbst / lokale Engines / Cloud-Anbieter — mit Validierung und
Übernahme-Bestätigung). `--yes` läuft komplett ohne Rückfragen (bei Problemen
Abbruch mit Hinweis). `npm install` und `npm run build` werden übersprungen,
wenn `node_modules` aktueller als `package-lock.json` ist und keine Quelle
neuer als der letzte Build; `--rebuild` erzwingt beide.

Am Ende legt der Installer zwei **Startskripte** unter `$DSH_HOME/bin/` an und
`update.sh` im Repo als **Symlink auf `install.sh`** (gitignored — überlebt
`git pull`, im Gegensatz zu einem Umbenennen):

```sh
~/.dsh/bin/augmentares-web            # Web-GUI (Profil augmentares-web)
~/.dsh/bin/augmentares "dein Task"    # Headless (Profil augmentares)
```

Ein per curl geholtes `install.sh` außerhalb des Repos löscht sich am Ende
selbst (das getrackte `install.sh` im Repo-Root wird nicht gelöscht — auf es
verlinkt ja `update.sh`).

#### Update

`update.sh` ist dieselbe Datei wie `install.sh` und erkennt sich am Namen:

```sh
cd <Repo-Root> && bash update.sh      # git pull --ff-only + Installation/Build
```

Mit derselben Skip-Logik, demselben `.env`-Menü und denselben Flags
(`--yes`, `--rebuild`).

#### Deinstallation

Jedes Artefakt, das der Installer **selbst** anlegt (Repo-Clone, nvm,
dsh-Profile), protokolliert er in `$DSH_HOME/augmentares-install.log` und
legt aus dem Repo eine Kopie von [`uninstall.sh`](uninstall.sh) nach
`$DSH_HOME/uninstall.sh` ab — die überlebt auch das Löschen des Clones:

```sh
bash ~/.dsh/uninstall.sh        # fragt pro Eintrag einzeln nach (J/n)
bash ~/.dsh/uninstall.sh --yes  # ohne Rückfragen alles entfernen
```

Behaltene Einträge bleiben im Log. Am Ende wird optional auch das
Skript + Log selbst entfernt. Vorhandene Profile aus einem manuellen
Setup stehen nicht im Log und werden nicht angerührt.

### Manuell

```sh
git clone https://github.com/AdNiMaRo/Augmentares.git
cd Augmentares
npm install          # note: if your global npm config sets omit=dev, use: npm install --include=dev
npm run build        # Pflicht: die Pakete exportieren dist/ — ohne Build lädt dsh das Memory-Plugin nicht
node scripts/setup-profile.mjs   # legt BEIDE Profile in $DSH_HOME (default ~/.dsh) an:
                                 #   augmentares (headless) + augmentares-web (Browser-GUI)
# .env ausfüllen (vom Setup angelegt): AUGMENTARES_LLM_BASE_URL + AUGMENTARES_LLM_API_KEY

# — Headless —
node node_modules/@deepseek-ai/dsh/lib/bin.js --profile augmentares "your task"

# — Web-GUI — (URL mit Token wird ausgegeben, z. B. http://127.0.0.1:3080/?token=…)
node node_modules/@deepseek-ai/dsh/lib/bin.js --profile augmentares-web

node scripts/e2e-headless.mjs    # end-to-end tests (needs a reachable gateway)
```

`DSH_HOME` ist optional: ohne Angabe nutzt Setup und CLI `~/.dsh`. Für isolation
pro Repo kannst du es auf `$PWD/.dsh-home` setzen (muss dann bei **jedem**
Aufruf mitgegeben werden — Setup und Start müssen dasselbe DSH_HOME sehen).

Die Memory-Wurzeln (`~/.augmentares/global/`, `~/.augmentares/user/` und
`<projekt>/.augmentares/`) legt das Memory-Plugin beim ersten Lauf an.

Model routing is env-driven and gateway-agnostic (any OpenAI-compatible endpoint —
Olares Router, vLLM, Ollama, DeepSeek). For gateways without auth, any non-empty
placeholder key works. Details: [`profiles/augmentares/cordis.patch.yml`](profiles/augmentares/cordis.patch.yml)
and [`docs/skill-standard.md`](docs/skill-standard.md).

## Development

```sh
npm install          # note: if your global npm config sets omit=dev, use: npm install --include=dev
npm run typecheck
npm run build
```

### Tests

```sh
npm run test:installer   # bzw. bash tests/installer-test.sh
```

Hermetische Selbsttests für `install.sh` / `uninstall.sh` (kein Netz, alles in
`mktemp`): Banner, Installations-Log inkl. Dedup, Deinstallation (voll,
selektiv, `--yes`, fehlender Pfad), Menü-Reihenfolge, Flags, `.env`-Menü
(Section-Harness), Node-Sektion mit Fake-nvm (vorhandene Version wird
übernommen statt neu installiert), `finalize` (Startskripte, Umbenennung zu
`update.sh`, Selbstlöschung des curl-Downloads — je Modus) und ein kompletter
`install.sh`-Lauf in frischem `DSH_HOME`.
Bei jeder Änderung an Installer, Deinstallation oder `.env`-Flow läuft sie
vor dem Commit — sie hat schon Henne-Ei-Fehler auf fremden Maschinen
(geladener Installer vs. leere `.env`) erwischt, die der Pod-Test nicht sah.

- Node ≥ 22 — verifiziert auf 22.23.x; dsh selbst deklariert `^24.22.3 || >=26.13.1`
  (npm warnt bei Abweichung, erzwingt nicht). Node 24 LTS passt zur dsh-Deklaration.
- TypeScript, npm workspaces (`packages/core`).
- dsh is pinned exactly (`0.3.0-alpha.1`) — upgrades only on a fully green test run (see `scripts/apply-vendor-patches.mjs` for the patch contract).
- Working docs (plan, ADRs, idea backlog) are in German: `PLAN.md`, `docs/`.

## License

[Augmentares License — MIT with Resale Restriction, v1.0](LICENSE)
(`LicenseRef-Augmentares-MIT-Resale-1.0`). Personal and business use are free,
including in production and paid work; selling/reselling the Software itself
requires prior written permission.