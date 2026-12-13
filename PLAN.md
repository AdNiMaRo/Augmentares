# Augmentares — Projektplan

Stand: 2026-11-12 · Status: **Planung** (kein Repo, kein Code)
Urheberschaft: adnimaroma (Idee, Richtung) + Lares (Ausarbeitung)

---

## 1. Zielbild

Ein **offener Agenten-Harness** auf Basis von deepseek-harness (dsh):

- **Fundament:** dsh (MIT) als gepinnte npm-Dependency — LLM-Loop, Tools, Sessions, Sandbox, Hooks, Skill-Dateisystem.
- **Eigene Schicht:** Gedächtnis (2×2-Matrix), Skill-Promotion, Reflexion, Prompt-Bibliothek, Plattform-Adapter — open source, weil wir sie besitzen.
- **Referenzen:** Lares (Produktmodell für Olares-Integration), Augmentor Agent (Feature-Reichtum + Engine-Adapter-Architektur).
- **Portabilität von Tag 1:** vom Olares-Pod bis zum Embedded-SoC (Trend: Altera Agilex 5 HPS, dual Cortex-A76 + dual A55, Linux).

Leitsatz der Architektur: **deterministische Ausführung, Speicher- und Kontextsteuerung im Code/Harness; Planung, Auswahl und Verdichtung beim LLM.** Keine Token-Ketten für wiederkehrende Operationen — lokal geprüfte Skripte, gestuftes Nachladen von Wissen (Progressive Disclosure).

## 2. Festgelegte Entscheidungen

| # | Entscheidung | Status |
|---|---|---|
| D1 | Projektname **Augmentares** | fest |
| D2 | dsh als **npm-Dependency + marker-basierte Vendor-Patches** (Lares-Modell), kein Fork | fest |
| D3 | **Engine-Adapter-Architektur** (Augmentor-Modell: Engine-Prozess + schmale Adapter) statt Embedded-Schicht (Lares-Modell) | **fest** (2026-11-12) → ADR-0002 dokumentiert die Begründung |
| D4 | **Portabel halten**, Zielgerät offen (Kandidat: Agilex 5 HPS) — **Q7-Entscheidung (2026-11-12): Budget jetzt, Hardware später**; testbare Zwangslagen im Budget-Block (Kap. 3), Hardware-Entscheidung vor Phase 5 mit Messdaten | **fest** (2026-11-12) |
| D5 | GitHub: **persönliches Konto** (Q6), Auth per Device-Flow (`gh auth login`) | fest, Auth steht aus |
| D6 | Memory-Backend: **local-first mit sauberem Adapter-Interface** (Q3) — MD-Dateien mit YAML-Frontmatter (ein Eintrag = eine Datei; gleiches Format wie dsh-Skills `SKILL.md`), abgeleiteter Index, Retrieval Layer 1 = Index+grep (vollständig LLM-agnostisch, embedded-tauglich); Vektor-Backend (OpenViking o. ä.) als austauschbarer Layer 2 hinter demselben Interface | **fest** (2026-11-12) → ADR-0003 dokumentiert die Begründung |
| D7 | Lizenz des eigenen Codes: **MIT mit Resale-Restriktion „wie Augmentor"** (Q5) — eigene Lizenztexte formulieren, nicht deren Text kopieren; weiterhin: nur Konzepte aus Augmentor/Lares übernehmen, kein Code ohne Lizenzprüfung | **fest** (2026-11-12) |

## 3. Architektur-Zielbild

```
┌──────────────────────── Surfaces ────────────────────────┐
│  Olares-Integration  ·  Standalone (Web/Headless)        │
│  später: Android · Windows · macOS · VS Code ·           │
│  Embedded (ARM64, lean)                                  │
└──────────────────────────┬───────────────────────────────┘
                           │ (Adapter/IPC — D3)
┌──────────────────────────┴───────────────────────────────┐
│              Engine: dsh (gepinnte Version)              │
│  Sessions · Tools · Hooks · Sandbox · Skill-FS · Spill   │
└──────────────────────────┬───────────────────────────────┘
                           │ eigene Adapter-Pakete
┌──────────────────────────┴───────────────────────────────┐
│  packages/memory      2×2-Gedächtnis + abgeleiteter Index │
│  packages/skills      Skill-Format, Promotion-Queue       │
│  packages/reflection  End-of-Session-Verdichtung          │
│  packages/prompts     Prompt-Bibliothek                  │
│  packages/platform/*  Olares-Adapter u. ä. (isoliert!)   │
└───────────────────────────────────────────────────────────┘
```

Regeln:

1. **Kern kennt keine Plattform.** Alles Olares-/Gerätesspezifische hinter Adapter-Interfaces.
2. **Indexe sind abgeleitete Artefakte**, nie von Hand gepflegt (Regenerierung durch Reflexions-Schritt).
3. **Patches sind marker-basiert** und brechen laut, wenn sich die Zielseite bewegt.
4. **Least Privilege per Default**, Eskalation explizit (Permission-Presets).
5. **Dependencies lean halten** — jedes native Schwergewicht braucht Begründung (Embedded-Ziel).

### Zielgerät-Budget (Q7-Entscheidung 2026-11-12: „Budget jetzt, Hardware später")

D4 bleibt „Zielgerät offen" — aber „lean" wird jetzt testbar. Das Budget ist aus
gemessener Baseline **abgeleitet, nicht geraten**: Headless-One-Shot-Trivialtask,
warmes Modell, x86-64-Container, gemessen 2026-11-12 → **Peak-RSS ~187 MB,
Wandzeit ~1,8 s**.

| Zwangslage | Wert | Herleitung |
|---|---|---|
| Runtime-Klasse | ARM64 Linux + Node.js LTS; kein Docker, keine Browser-Engine, kein GPU-Zwang | Embedded-Kandidaten (Agilex 5 HPS: Linux, Node läuft, Docker nicht) |
| RAM (Headless-Kern) | ≤ 384 MB Peak | 2× gemessene Baseline — Headroom für Skills/Index/Memory-Wachstum |
| Cold Start → erstes Event | ≤ 5 s | ~2,8× gemessene Baseline |
| Retrieval | Layer 1 (Index+grep) überall Default; Layer 2 (Vektor) opt-in, auf Embedded ausgeschlossen | D6/ADR-0003; RAM ist die Grenze |
| Dependencies | Regel 5: native Schwergewichte nur mit Begründung; ARM64-Build-Pflicht (node-gyp-Risiko pro Dep prüfen) | Portabilität von Tag 1 |

**Durchsetzung:** Phase-5-Smoke-Test auf ARM64 (qemu-user oder echtes Board) +
Dependency-Review; Budget-Messung als CI-Schritt (x86-Proxy) möglich.
**Hardware-Entscheidung** (Agilex 5 HPS o. ä.) fällt vor Phase 5 — dann mit
diesen Messdaten und verfügbarkeitsrealer Hardware. Bis dahin gilt: jede
Phase-2/3-Dependency wird gegen diese Zeilen geprüft.

### Surfaces (Anspruch, 2026-11-12)

1. **In Olares One integriert** — **bestätigt (adnimaroma, 2026-11-12): Olares-OS-App**, läuft als erstklassige Olares-App wie Lares (Chart, Entrance, Router-Auth, App-Identity). Nicht das Hardware-Gerät.
2. **Standalone-App** — ohne Olares lauffähig (Web-Surface auf dsh-web + Headless-Betrieb), eigene Model-Endpoint-Konfiguration wie bei Augmentor.
3. **Später, offen (???):** Android, Windows, macOS. Die Engine-Adapter-Architektur (D3) ist die Voraussetzung dafür: jede Plattform wird Surface + Adapter, nie ein Kern-Fork.

## 4. Feature-Inventar (priorisiert)

Aus Augmentor + 2×2-Idee + dsh-Bestand, sortiert nach Wert:

| Feature | Quelle | Aufwand | Phase |
|---|---|---|---|
| 2×2-Gedächtnis (Global/Projekt × Fakten/Episodisch) | eigene Idee | mittel | 2 |
| End-of-Session-Reflexion (trennt Fakten vs. Erfahrungen) | eigene Idee + Augmentor | mittel | 2 |
| Skill-Format + Wiederverwendung (`run_script`, Dry-Run) | eigene Idee + dsh-skill | klein (dsh trägt viel) | 1 |
| Context Offloading / Compaction | dsh-spill, dsh-compaction | klein (vorhanden) | 1 |
| Hooks: Prüfung/Freigabe vor Skriptausführung | dsh-hook-protocol | klein | 1 |
| Promotion Projekt → Global (Queue + Diff + Freigabe) | eigene Idee | mittel | 3 |
| Prompt-Bibliothek (stabile IDs, Revisionen, Clipboard-Templates) | Augmentor | klein–mittel | 3 |
| Branch/Edit-Semantik (closed-turn branches) | Augmentor | mittel | 4 (prüfen, ob dsh das schon hat) |
| Context Budget + Steering | Augmentor (`dsh-context-budget`, `dsh-steering`) | mittel | 4 |
| Recovery (History-Reparatur, Connection-Reconnect) | Augmentor | mittel | 4 |
| Voice / Hands-free | Augmentor (Resonant Voice), Lares-Plugins | groß | 5 |
| Browser-/Desktop-Tools (consented capture/click) | Augmentor | groß | 5 |
| VS-Code-Surface | Ökosystem (dsh-vscode-Erweiterungen existieren) | klein (Adapter) | 5 |

## 5. Roadmap — Arbeitsschritte

### Phase 0 — Setup (Gate: explizites Go)

- [x] GitHub-Auth: Fine-Grained-PAT übergeben + verwaltet (`.gh/token`, gitignoret, Mode 600); Identität verifiziert: **AdNiMaRo** (Adam Niestroj). Device-Flow entfällt.
- [x] Repo `Augmentares` **öffentlich** angelegt (Q1): manuell via github.com/new durch adnimaroma (leer angelegt), da Fine-Grained-PATs `createRepository` nicht dürfen (verifiziert 2026-11-12); Push via PAT. Ab Tag 1: SPDX-Header in allen Quelldateien (ts/mjs), keine Secrets, saubere Commit-Historie
- [x] `LICENSE`: MIT mit Resale-Restriktion (D7/Q5, „wie Augmentor") — eigene Formulierung steht; **Wortlaut von adnimaroma bestätigt (2026-11-12, Produkt-Entscheidung — kein juristisches Review)**
- [x] Gerüst: `package.json` (workspaces), `tsconfig.base.json`, `patches/`, `scripts/apply-vendor-patches.mjs` (eigene Implementierung nach Lares-Muster)
- [x] Docs: **PLAN.md bleibt die Master-Datei** (keine separate ROADMAP.md — Doppelführung vermeiden); `docs/ideen.md` + `docs/adr/` angelegt; `docs/plan/` entfällt (PLAN.md = Plan)
- [x] dsh auf **0.3.0-alpha-Linie** gepinnt (Q2): exakt `0.3.0-alpha.1`, kein `^`; Alpha-Upgrades nur bei grünem Testlauf
- [x] `npm install` + Baseline-Build + Typecheck grün (673 Pakete; Hinweis: globale npm-Config dieses Containers setzt `omit=dev` → `--include=dev` nötig)
- [x] ADR-0001 (Dependency-vs-Fork), ADR-0002 (Engine-Adapter — entschieden, D3), ADR-0003 (Memory-Backend — entschieden, D6/Q3) ausformuliert

### Phase 1 — Harness-Kern (schlanker Runner) — ✅ abgeschlossen 2026-11-12

- [x] Session-Start mit Projekt-Erkennung (cwd) — dsh-Session-Event trägt cwd; Projekterkennung über nächstem `.git` in E2E-Szenario 2 verifiziert
- [x] Kompakter Global- + Projekt-Skill-Index laden (Progressive Disclosure) — `dsh-tool-skill` rendert Katalog (Name/Beschreibung) in den Prompt (E2E-Nachweis); zusätzlich `scripts/build-skill-index.mjs` als abgeleiteter JSON-Index (Build-Artefakt, nie Hand-Pflege)
- [x] `dsh-skill-filesystem` anbinden — im Headless-Template bereits gemountet (via `--dump-config` verifiziert); Projekt-Root-Ränge 100/200, global 400/500, Hot-Reload aktiv
- [x] Skill-Standard definieren — `docs/skill-standard.md` (Format adoptiert, Augmentares-Konventionen: Dry-Run-zuerst, `metadata.augmentares` params/scope, Ein-Skill-eine-Operation) + Minimalbeispiel `examples/skills/echo-params/`
- [x] `run_script`-Pfad: Sandbox + Approval — E2E-Szenario 3: Write außerhalb des Workspace mit `--approval-policy never` wird geblockt (Datei nicht angelegt, Tool-Fehler im Stream, Session stabil). dsh-nativ über bash-Tool + Sandbox-Policy; dediziertes `run_script`-Tool mit Param-Validierung in Phase 2
- [x] `dsh-spill` + `dsh-compaction` verdrahtet — im Headless-Template gemountet (`dsh-spill-local/policy`, `dsh-compaction-basic/-tool-result-pruner/-image-offload`); eigenes Tuning + Spill-E2E bei großen Outputs in Phase 2
- [x] Headless-Betrieb als minimales Surface — Profil `augmentares` (Template headless + eigener Patch-Layer): env-gesteuertes Model-Routing über `dsh-llm-pi-ai` (openai-completions, gateway-agnostisch), NDJSON-Event-Stream
- [x] Test: E2E-Session mit Skill-Laden + Sandbox/Approval — `scripts/e2e-headless.mjs`, 3 Szenarien grün (Smoke, Skill-Laden + Skriptausführung, Sandbox-Grenze). Restliche Verifikation (Spill bei großen Outputs, Dry-Run-Erzwingung) in Phase 2 mit den Memory-Tools
- Hinweis Profil-Installation: `node scripts/setup-profile.mjs` legt das Profil in `$DSH_HOME` an (Repo = Quelle der Wahrheit für den Patch-Layer); `.env` mit `AUGMENTARES_LLM_BASE_URL` + `AUGMENTARES_LLM_API_KEY` (für Auth-lose Gateways genügt Platzhalter — pi-ai verlangt einen nicht-leeren Key-Referenz bei hand-deklarierten Routen)

### Phase 2 — Gedächtnis-Schicht (2×2)

- [x] Storage-Layout: `~/.augmentares/{global,user}/` + `<projekt>/.augmentares/` — **ein Eintrag = eine `*.md` mit YAML-Frontmatter** (`name`, `description`, `type`, `scope`, `tags`, `created`, `promoted`), skill-kompatibel zum dsh-Format. Implementiert in `@augmentares/memory` (`roots.ts`, `parse.ts`, `scan.ts`). Standard: `docs/memory-standard.md`.
- [x] Ablage-Matrix: Fakten/Tools (deklarativ: `fact`, `preference`) vs. Erfahrungen/Entscheidungen (episodisch: `experience`, `decision`), je Scope. Schema in `types.ts`.
- [x] **Scope-Modell user-axis-fähig (parallele Dimensionen global/user/projekt):** in `types.ts`/`roots.ts` gebaut; Specificity-Merge projekt > user > global; Multi-User-Namespace (`users/<id>/`) als künftige Extension vorbereitet, jetzt kein Bau (keine Auth/Rechte/IDs).
- [x] **Abgeleiteter Index** (Build-Artefakt, regeneriert durch Reflexion; niemals Hand-Pflege): `build-index.ts` + `scripts/build-memory-index.mjs` (nach Specificity sortiert).
- [x] **Retrieval Layer 1** (FS-Index + deterministische Suche): `search.ts` + `scripts/search-memory.mjs`. Layer 2 (Vektor) = opt-in Adapter-Interface (ADR-0003), noch nicht implementiert.
- [x] Test: Retrieval-Fixtures — `scripts/test-memory.mjs`, **20/20 grün** (Index-Treffer, Fremdprojekt-Isolation, Promotions-Kandidaten, Scope-Ableitung, Parse-Fehler).
- [x] ADR-0003 (local-first + Adapter-Interface): Substrat ist local-first (FS + JSON); Layer-2-Adapter-Interface ist die Nahtstelle (Backend tauschbar, Storage-Format bleibt).
- [x] **Tools (dsh-Integration):** `packages/dsh-memory` (cordis-Plugin) — `search_memory`-Tool (Layer-1-Suche) + Memory-as-skills-Provider (Einträge via `ctx.skills`, ladbar per `skill`/load_skill, Rank 550). Gemountet via `insert`-Patch in `cordis.patch.yml`. **End-to-end verifiziert:** Tool-Call liefert Hits über Scopes hinweg; Einträge als Skills ladbar (Provider „augmentares-memory"). Mount-Test `scripts/test-plugin-mount.mjs`.
- [x] **End-of-Session-Reflexion — Struktur + Hook-Layer:** `packages/reflection` (Pipeline: Transkript → Extractor → schreiben + Index; `Extractor`-Interface; deterministischer Marker-Extraktor als Stopgap) + dsh-Hook-Layer (`registerReflection`/`collectTranscript` in dsh-memory, opt-in via `agent/disposed`, fire-and-forget). Tests `scripts/test-reflection.mjs` **13/13 grün** (Pipeline, Marker-Extraktion, Index-Regeneration, Custom-Extractor-Seam). Hinweis: bei One-Shot-Headless hängt der Hook-Abschluss vom Shutdown-Verhalten ab.
- [x] **LLM-Extraktion:** `createLlmExtractor` (`packages/reflection/src/llm-extract.ts`) — identisches `Extractor`-Interface, OpenAI-kompatibler Endpoint via `AUGMENTARES_LLM_*`-Env (Modell-Default `default-chat`), als Option `reflection.extractor: 'llm'` neben dem Marker-Extraktor. Trennt deklaratives Wissen (fact/preference) von episodischem (experience/decision); robustes Parsing (Fences / malformed JSON / unbekannte Typen → Default/Skip); injizierbares `fetchImpl` für deterministische Tests. Hook-Trigger konfigurierbar (`reflection.trigger`: `session-end` Default / `turn-end` awaitable). Tests `scripts/test-reflection-llm.mjs` **17/17 grün** (gemocktes fetch + `reflect()`-Integration) **sowie Live-Verifikation**: echte One-Shot-Session (`turn-end`) → LLM-Extraktion → Eintrag nach `<proj>/.augmentares/` geschrieben (Typ `fact`, Scope `project`, Tags + Kebab-Name korrekt).

### Phase 3 — Promotion & Prompt-Bibliothek — ✅ abgeschlossen 2026-12-13

- [x] Promotion-Queue: Projekt → Global, mit Diff + Freigabe (Mensch oder Reviewer-Agent) — `packages/skills` (`queue.ts`): `proposePromotion` (Kandidaten-Pool via `findPromotionCandidates`, heuristischer `scoreCandidate`), `reviewPromotion` (`approved`/`rejected`, `reviewer` = Mensch-Name oder Reviewer-Agent-ID), persistente Queue als JSON (`<augmentaresHome>/promotion-queue.json`).
- [x] Nach Freigabe: globale Skill-ID, Projektkopie wird Pointer — `applyPromotion` schreibt den Global-Eintrag (`scope: global`) und macht den Projekt-Eintrag zum Pointer (`promoted: true` + `globalId` + `version`, Body = Pointer-Notiz). Der Global-Eintrag ist die kanonische Fassung.
- [x] Versionierung der Skripte (Promotion = nachvollziehbarer Diff) — `version`-Feld im Frontmatter (bei Promotion/Re-Promotion erhöht) + lesbarer `diffEntries`-Diff (Frontmatter-Feldänderungen + Body-Zeilen) je Vorschlag. Memory-Frontmatter um `globalId`/`version` erweitert (additiv, abwärtskompatibel).
- [x] Prompt-Bibliothek nach Augmentor-Muster (benannte Prompts, stabile IDs, Revisionen, `[clipboard]`-Template) — `packages/prompts`: file-first (ein Prompt = eine `*.md`), stabile ID = `name`, `version` + `revisions[]`-Changelog, `[Variable]`-Templates via `renderPrompt` (`[clipboard]` ist ein normaler Variable-Name). Kein SQLite (local-first wie das Memory-Substrat, ADR-0003); `dsh-prompt-library` (ManoloRemiddi) diente nur als Referenz.
- [x] Test: Promotions-Flow Ende-zu-Ende, Prompt-Revisionen — `scripts/test-promotion.mjs` **27/27 grün** (Vorschlag, Diff, Freigabe → Global + Pointer, Ablehnung, Re-Promotion/Version-Bump, Reviewer-Agent), `scripts/test-prompts.mjs` **23/23 grün** (anlegen, holen, listen, rendern, revidieren/Revisions-Historie, Fail-loud-Parse).

### Phase 4 — Surfaces & Portabilität

- [ ] **Olares-Surface** (fester Anspruch, Kap. 3): App-Integration wie Lares — Chart, Entrance, Router-Auth, App-Identity
- [x] Web-Surface auf dsh-web-Basis (Chat-UI, Sessions, Settings) — ist zugleich das Basis-Standalone-Surface (`--profile augmentares-web`, Token-URL, Patch-Layer mit `augmentares`-LLM-Provider + Memory-Plugin; verifiziert: 303→200-Token-Flow, Plugin ohne Warnung aktiv)
- [x] **Installer** `install.sh` — interaktiv, root-frei, idempotent (Repo-/Node-/Profile-/`.env`-Erkennung, nvm-oder-NodeSource-Wahl, `--yes`); Standalone-Test grün
- [ ] Dependency-Lean-Audit für arm64 (Native-Pakete prüfen, Substitute suchen)
- [ ] Rechtemodell: dedizierter User, Sandbox-Presets als Default, Eskalation explizit — dokumentiert in ADR-0004
- [ ] Headless-Smoke-Test auf ARM (Gerät oder Qemu-Emulation)
- [ ] Feature-Matrix-Doku (Surface × Harness, Augmentor-Muster)
- [ ] Prüfen, ob Branch/Edit-Semantik, Context Budget, Recovery bereits in dsh abgedeckt sind — sonst als eigene Pakete nachziehen

### Phase 5 — Spätkandidaten (Trigger: Hardware-Entscheidung; Budget seit Q7 definiert)

- [ ] Voice / Hands-free (Resonant-Voice-Muster, geteilter Voice-Transport)
- [ ] Browser-/Desktop-Tools (consented capture/click/keys, bounded specialist)
- [ ] VS-Code-Adapter (bestehende dsh-vscode-Erweiterungen als Referenz; Codium/Open-VSX-Verfügbarkeit prüfen)
- [ ] Android-Surface (Remote-Ansatz wie Augmentares' Mobile-Preview oder native App)
- [ ] Windows/macOS-Desktop-Surface (offen „???" — nur bei konkretem Bedarf; fertige dsh-desktop-Wraps als Referenz)

## 6. Teststrategie

| Ebene | Mittel |
|---|---|
| Unit/Integration | `tsx --test` (Muster aus Lares' `package.json`) |
| Patch-Verifikation | marker-basierte Patches; Build bricht laut, wenn Marker fehlt |
| E2E | Session-Szenarien (Skill → Dry-Run → Approval → Spill → Reflexion) |
| Memory | Retrieval-Fixtures + Isolationstests (fremde Projekte nicht sichtbar) |
| Embedded | headless smoke test (ARM64), Speicherverbrauch messen |
| Doku-Disziplin | Feature-Matrix + Evidence (Augmentor-Vorbild); jede Qualifikation datiert |

## 7. Fragen — Status (Stand 2026-11-12)

| # | Frage | Status / Antwort |
|---|---|---|
| Q1 | Repo sichtbar: privat oder öffentlich? | **geklärt: öffentlich ab Tag 1** (für alle sichtbar) |
| Q2 | dsh-Linie: 0.2.x stabil oder 0.3.0? | **geklärt: 0.3.0** — Hinweis: auf npm existiert bisher nur `0.3.0-alpha.1`; wir pinnen die Alpha-Linie und upgraden nur bei grünem Testlauf |
| Q3 | Memory-Backend: lokal oder OpenViking? | **geklärt: local-first mit sauberem Adapter-Interface**; Vektor-Backend austauschbar dahinter |
| Q4 | Welche Skills-Hub/SkillX-Referenz? | **geklärt: alle behalten** (siehe Referenzen) |
| Q5 | Lizenz des eigenen Codes? | **geklärt: wie Augmentor** — MIT mit Resale-Restriktion, eigene Formulierung |
| Q6 | GitHub: Konto oder Org? | **geklärt: persönliches Konto** |
| Q7 | Zielgerät: wann festgelegt? | **geklärt (2026-11-12): Budget jetzt, Hardware später** — testbare Zwangslagen + Mess-Baseline in Kap. 3; Hardware-Stück vor Phase 5 |
| Q8 | „Olares One integriert": Olares-OS (App-Integration wie Lares) oder das Hardware-Gerät? | **geklärt (2026-11-12): Olares-OS — App-Integration wie Lares** |

## 8. Referenzen

- Fundament: [deepseek-ai/deepseek-harness](https://github.com/deepseek-ai/deepseek-harness) (MIT) — npm: `@deepseek-ai/dsh*`
- Produktmodell: [beclab/apps/lares](https://github.com/beclab/apps/tree/main/lares) (Chart), Image `beclab/lares` (Source-Repo aktuell privat)
- Feature-/Architektur-Referenz: [ManoloRemiddi/augmentor-agent](https://github.com/ManoloRemiddi/augmentor-agent) (MIT + Resale-Restriktion — **nur Konzepte übernehmen, kein Code ohne Lizenzprüfung**)
- Gedächtnis-Referenzen: [volcengine/OpenViking](https://github.com/volcengine/OpenViking), [mem0ai/mem0](https://github.com/mem0ai/mem0), [letta-ai/letta](https://github.com/letta-ai/letta), [getzep/zep](https://github.com/getzep/zep)
- Skill-Ökosystem-Referenzen (Q4: alle behalten): [zhuyansen/agent-skills-hub](https://github.com/zhuyansen/agent-skills-hub) (security-graded directory), [binance/binance-skills-hub](https://github.com/binance/binance-skills-hub), [nextlevelbuilder/skillx](https://github.com/nextlevelbuilder/skillx), [zjunlp/SkillX](https://github.com/zjunlp/SkillX) (akademisch: automatische Skill-Wissensbasen)
- dsh-Memory-Brücke: [Rxiain/dsh-openviking](https://github.com/Rxiain/dsh-openviking)
- Agent-Loop-Referenz: [strands-agents/harness-sdk](https://github.com/strands-agents/harness-sdk)
- Prompt-Library-Referenz: [ManoloRemiddi/dsh-prompt-library](https://github.com/ManoloRemiddi/dsh-prompt-library)
- VS-Code-Surface-Referenzen: [skymecode/deepseek-harness-for-vscode](https://github.com/skymecode/deepseek-harness-for-vscode), [Fengze233/dsh-vscode](https://github.com/Fengze233/dsh-vscode)
- Desktop-Wraps (ggf. statt eigener Shell): [anywhere-labs/dsh-desktop](https://github.com/anywhere-labs/dsh-desktop), [dataelement/dsh-desktop](https://github.com/dataelement/dsh-desktop)
- Embedded-Kandidat: [Altera Agilex 5 HPS](https://docs.altera.com/r/docs/762191/current/agilex-5-fpgas-and-socs-device-overview/hard-processor-system-in-agilex-5-socs) (dual A76 + dual A55, Linux/Zephyr)

## 9. Lizenz- und Sauberkeitsgrenzen

1. **dsh:** MIT — Dependency + Patches sind unproblematisch; Patch-Header mit Upstream-Bezug führen.
2. **Augmentor:** MIT + Resale-Restriktion. Wir übernehmen **Konzepte und Dokumentationsmuster**, keinen Code — außer wir prüfen die Lizenz pro Datei erneut und dokumentieren es.
3. **Lares:** Source nicht verfügbar; aus kompiliertem JS lernen ist erlaubt, Code kopieren wäre urheberrechtlich riskant → nur Architektur-Muster übernehmen.
4. **Eigener Code:** **MIT mit Resale-Restriktion** (D7/Q5 entschieden, „wie Augmentor") — eigene Lizenzformulierung schreiben, deren Lizenztext nicht kopieren; SPDX-Header in jeder Datei. Da das Repo öffentlich ist (Q1): keine Secrets, keine fremden Code-Snapshots in der Historie.