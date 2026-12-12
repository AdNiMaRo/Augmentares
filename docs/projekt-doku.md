<!-- SPDX-License-Identifier: LicenseRef-Augmentares-MIT-Resale-1.0 -->
# Augmentares — Projektdokumentation

Stand: 2026-12-12 · Diagramme: SVG-Render aus Mermaid-Quellcode (`docs/diagrams/`). Workaround: GitHub rendert Mermaid aktuell plattformseitig nicht ([#206485](https://github.com/orgs/community/discussions/206485)); die `.mmd`-Quellen bleiben erhalten.

Diese Dokumentation visualisiert das Gesamtgefüge: importierte Projekte, Architektur-Schichten, Gedächtnis-System (2×2) und Roadmap. Sie ergänzt [`PLAN.md`](../PLAN.md) (Master-Plan mit Checklisten) und die ADRs in [`docs/adr/`](adr/).

---

## 1. Systemkontext — importierte Projekte & Beziehungen

Augmentares steht auf **dsh** (gepinnte npm-Dependency) und übernimmt **ausschließlich Konzepte** aus Lares und Augmentor — keinen Code. LLM-Gateways sind austauschbar (OpenAI-kompatibel).

![Systemkontext — importierte Projekte & Beziehungen](diagrams/01-systemkontext.svg)

<sub>Mermaid-Quellcode: [`diagrams/01-systemkontext.mmd`](diagrams/01-systemkontext.mmd) · SVG-Workaround, sobald GitHub rendert wieder auf Mermaid umstellen</sub>

**Lesart:**
- **Durchgezogen** = harte Dependency zur Laufzeit (dsh-Engine, Gateway).
- **Gestrichelt** = Konzept-/Format-Übernahme, **kein Code** (Lizenzgrenze, §8 in PLAN.md).
- dsh ist exakt gepinnt (`0.3.0-alpha.1`, kein `^`) — Upgrades nur bei grünem Testlauf (ADR-0001).

---

## 2. Architektur — Engine-Adapter-Modell (ADR-0002 / D3)

Drei Schichten, strikt getrennt. **Regel 1: Der Kern kennt keine Plattform.** Jede Oberfläche ist ein schmaler Adapter; Plattform-Spezifisches lebt nur in `packages/platform/*`.

![Architektur — Engine-Adapter-Modell](diagrams/02-architektur-engine-adapter.svg)

<sub>Mermaid-Quellcode: [`diagrams/02-architektur-engine-adapter.mmd`](diagrams/02-architektur-engine-adapter.mmd) · SVG-Workaround, sobald GitHub rendert wieder auf Mermaid umstellen</sub>

**Warum Engine-Adapter statt Embedded (Lares-Modell)?**
Embedded (dsh direkt in der App) vererbt die App-Schicht an jede Oberfläche; Engine-Adapter hält Surfaces austauschbar und den Kern embedded-tauglich (headless). Die Olares-Integration ist **ein Adapter unter vielen**, kein Sonderpfad — Lares bleibt Referenz dafür, *wie* ein Olares-Adapter gebaut wird, nicht dafür, *wie* der Kern eingebettet wird (ADR-0002).

**Fünf Architektur-Regeln** (PLAN.md §3):
1. Kern kennt keine Plattform — alles Spezifische hinter Adapter-Interfaces.
2. Indizes sind abgeleitete Artefakte, nie Hand-Pflege.
3. Patches sind marker-basiert und brechen laut bei Drift.
4. Least Privilege per Default, Eskalation explizit.
5. Dependencies lean halten (Embedded-Ziel).

---

## 3. Gedächtnis-System — die 2×2-Matrix

Kernidee: **Skript-Wiederverwendung statt Token-Ketten.** Wiederkehrende Operationen werden einmal als geprüftes Skript angelegt und danach deterministisch aufgerufen. Wissen wird gestuft nachgeladen (Progressive Disclosure).

### 3.1 Matrix: Scope × Typ

Die Scope-Achse wurde am 2026-11-12 verallgemeinert: **global / user / projekt** als parallele Dimensionen (kein strikter Baum; Specificity gewinnt bei Konflikten).

![2×2-Matrix: Scope × Typ](diagrams/03-1-matrix-scope-typ.svg)

<sub>Mermaid-Quellcode: [`diagrams/03-1-matrix-scope-typ.mmd`](diagrams/03-1-matrix-scope-typ.mmd) · SVG-Workaround, sobald GitHub rendert wieder auf Mermaid umstellen</sub>

**Merge-Regel:** Retrieval mount die aktiven Scopes zusammen (global + user + projekt). Bei Konflikten (z. B. widersprüchliche Vorlieben) gewinnt **projekt > user > global** — Specificity, kein Containment. Der User ist dabei ein „projekt-artiger" Scope: ein Container wie ein Projekt, nur an die Person gebunden.

### 3.2 Storage-Layout (file-first, lokal)

Ein Eintrag = eine `*.md`-Datei mit YAML-Frontmatter. Git-Diffs funktionieren nativ (Promotion = Review-Diff, Phase 3).

![Storage-Layout (file-first, lokal)](diagrams/03-2-storage-layout.svg)

<sub>Mermaid-Quellcode: [`diagrams/03-2-storage-layout.mmd`](diagrams/03-2-storage-layout.mmd) · SVG-Workaround, sobald GitHub rendert wieder auf Mermaid umstellen</sub>

### 3.3 Retrieval — Progressive Disclosure (Layer 1 → Layer 2)

![Retrieval — Progressive Disclosure](diagrams/03-3-retrieval.svg)

<sub>Mermaid-Quellcode: [`diagrams/03-3-retrieval.mmd`](diagrams/03-3-retrieval.mmd) · SVG-Workaround, sobald GitHub rendert wieder auf Mermaid umstellen</sub>

**Prinzipien:** Layer 1 (Index + grep) ist bei Hunderten bis tausenden Einträgen millesekunden-schnell, deterministisch und braucht **kein Embedding-Modell** — voll embedded-tauglich. Layer 2 (Vektor) ist hinter demselben Adapter-Interface austauschbar, ohne das Storage-Format anzurühren; auf Embedded tendenziell deaktiviert (ADR-0003). RAG-Output ist Plain Text → jeder LLM funktioniert.

### 3.4 Skill-Format & Roots

Ein Skill ist eine **wiederverwendbare Operation**: Skript + Metadaten + Beschreibung, deterministisch aufgerufen statt Token-Kette. Format = dsh-SKILL.md (Frontmatter mit `name`, `description`, `whenToUse`), Augmentares-Konventionen als Ergänzung darüber.

![Skill-Format & Roots](diagrams/03-4-skill-format-roots.svg)

<sub>Mermaid-Quellcode: [`diagrams/03-4-skill-format-roots.mmd`](diagrams/03-4-skill-format-roots.mmd) · SVG-Workaround, sobald GitHub rendert wieder auf Mermaid umstellen</sub>

---

## 4. Lebenszyklus einer Session

Vom Start über die Ausführung bis zur Reflexion — deterministische Ausführung im Code, Planung/Verdichtung beim LLM.

![Lebenszyklus einer Session](diagrams/04-session-lebenszyklus.svg)

<sub>Mermaid-Quellcode: [`diagrams/04-session-lebenszyklus.mmd`](diagrams/04-session-lebenszyklus.mmd) · SVG-Workaround, sobald GitHub rendert wieder auf Mermaid umstellen</sub>

**Schlüsselpunkte:**
- **Zero-Noise-Isolation:** Beim Projektstart nur Global + aktives Projekt (+ user) mounten; fremde Projektkontexte stören weder Reasoning noch Retrieval.
- **Sandbox + Approval** sind dsh-nativ aktiv (E2E-Szenario 3 verifiziert: Write außerhalb des Workspace wird mit `--approval-policy never` sanft geblockt).
- **Kein Kontext-Folder = kein Projekt-Wissen:** Ohne `.augmentares/` im Projekt läuft der Harness rein global weiter — graceful degradation, kein Fehler.
- **Spill:** Große Tool-Outputs werden via `dsh-spill` ausgelagert (Context Offloading, Phase 1 verdrahtet, Tuning Phase 2).

---

## 5. Dependency-Modell — gepinnt, nie geforkt (ADR-0001)

![Dependency-Modell — gepinnt, nie geforkt](diagrams/05-dependency-modell.svg)

<sub>Mermaid-Quellcode: [`diagrams/05-dependency-modell.mmd`](diagrams/05-dependency-modell.mmd) · SVG-Workaround, sobald GitHub rendert wieder auf Mermaid umstellen</sub>

**Upgrade-Pfad:** Versions-Bump → Testlauf → Patch-Re-Verifikation. Ein Fork wird nur bei tiefen Kern-Änderungen (z. B. eigene Sandbox-Architektur) wieder relevant — dann explizit als neues ADR.

---

## 6. LLM-Routing — gateway-agnostisch (Phase 1)

Model-Routing ist **rein env-gesteuert** und an kein bestimmtes Gateway gebunden. Jeder OpenAI-kompatible Endpoint funktioniert ohne Codeänderung.

![LLM-Routing — gateway-agnostisch](diagrams/06-llm-routing.svg)

<sub>Mermaid-Quellcode: [`diagrams/06-llm-routing.mmd`](diagrams/06-llm-routing.mmd) · SVG-Workaround, sobald GitHub rendert wieder auf Mermaid umstellen</sub>

**Auffälligkeiten aus Phase 1 (dokumentiert):**
- Hand-deklarierte Routen brauchen eine explizite `models:`-Liste (pi-ai-Katalog hat keinen Discovery-Mechanismus für Custom-Endpunkte).
- `defaultMaxTokens: 32000` statt pi-ai-Default (128000) — viele Gateways haben niedrigere Limits (Router: 40960).
- `!!js`-Ausdrücke im YAML dürfen keine `: `-Sequenzen enthalten (YAML-Syntax) — `&&`-Shorthand statt Ternary.

---

## 7. Deployment & Zielgerät

Portabilität von Tag 1: vom Olares-Pod bis zum Embedded-SoC. Hardware-Entscheidung fällt vor Phase 5; das **Budget ist jetzt definiert** (Q7: „Budget jetzt, Hardware später").

![Deployment & Zielgerät](diagrams/07-deployment.svg)

<sub>Mermaid-Quellcode: [`diagrams/07-deployment.mmd`](diagrams/07-deployment.mmd) · SVG-Workaround, sobald GitHub rendert wieder auf Mermaid umstellen</sub>

**Langfristig offen (Ideen-Backlog):** persistentes Daemon-Backend mit Multi-Kanal-Zugang (Web, VS Code, Telegram, Home Assistant, Olares-App) und Multi-User-Rechten — architektonisch passt das exakt in D3 (Engine läuft fest, Kanäle sind Adapter), ist aber eine eigene Planungsphase (Kandidat: Phase 6). Der Scope ist dafür bereits user-axis-fähig geschnitten (s. §3.1).

---

## 8. Roadmap — Phasen 0 bis 5

![Roadmap — Phasen 0 bis 5](diagrams/08-roadmap.svg)

<sub>Mermaid-Quellcode: [`diagrams/08-roadmap.mmd`](diagrams/08-roadmap.mmd) · SVG-Workaround, sobald GitHub rendert wieder auf Mermaid umstellen</sub>

| Phase | Inhalt | Gate / Status |
|---|---|---|
| 0 — Setup | Öffentliches Repo, Lizenz (MIT + Resale-Restriktion, eigener Text), dsh-Pin `0.3.0-alpha.1`, Monorepo-Gerüst, ADRs | ✅ abgeschlossen |
| 1 — Harness-Kern | Headless-Profil + env-gesteuertes Routing, Skill-Katalog, Sandbox/Approval-E2E (3 Szenarien grün), abgeleiteter Skill-Index | ✅ abgeschlossen (2026-11-12) |
| 2 — Gedächtnis | 2×2-Storage (`~/.augmentares/` + `<projekt>/.augmentares/`), abgeleiteter Index, `search_memory`/`load_skill`, Reflexions-Hook, Layer-1-Retrieval | 🔨 nächste Phase |
| 3 — Promotion | Projekt→Global-Queue mit Diff + Freigabe, Versionierung, Prompt-Bibliothek | geplant |
| 4 — Surfaces | Olares-App-Integration, Web-Surface (dsh-web), ARM64-Smoke-Test, Rechtemodell | geplant |
| 5 — Spätkandidaten | Voice, Browser/Desktop-Tools, VS-Code-Adapter, Android/Desktop-Surfaces | Trigger: Hardware-Entscheidung |

**Gemessene Baseline (Phase 1, x86-64, warmes Modell):** Peak-RSS ~187 MB, Wandzeit ~1,8 s für Trivial-Task headless — daraus abgeleitet: RAM-Budget ≤ 384 MB (2×), Cold Start ≤ 5 s.

---

## 9. Repository-Struktur (Ist-Stand)

![Repository-Struktur](diagrams/09-repo-struktur.svg)

<sub>Mermaid-Quellcode: [`diagrams/09-repo-struktur.mmd`](diagrams/09-repo-struktur.mmd) · SVG-Workaround, sobald GitHub rendert wieder auf Mermaid umstellen</sub>

---

## 10. Lizenz- & Sauberkeitsgrenzen

![Lizenz- & Sauberkeitsgrenzen](diagrams/10-lizenz.svg)

<sub>Mermaid-Quellcode: [`diagrams/10-lizenz.mmd`](diagrams/10-lizenz.mmd) · SVG-Workaround, sobald GitHub rendert wieder auf Mermaid umstellen</sub>

---

## Weiterführend

- [`PLAN.md`](../PLAN.md) — Master-Plan: Entscheidungen (D1–D7), Phasen-Checklisten, Zielgerät-Budget, Feature-Inventar.
- [`docs/adr/0001-dsh-dependency-vs-fork.md`](adr/0001-dsh-dependency-vs-fork.md) — Dependency vs. Fork.
- [`docs/adr/0002-engine-adapter-architektur.md`](adr/0002-engine-adapter-architektur.md) — Engine-Adapter.
- [`docs/adr/0003-memory-backend.md`](adr/0003-memory-backend.md) — Memory-Backend (local-first).
- [`docs/skill-standard.md`](skill-standard.md) — Skill-Format & Konventionen.
- [`docs/ideen.md`](ideen.md) — Ideen-Backlog (inkl. Multi-User/Butler-Vision, bewertete Ökosystem-Referenzen).
- [`README.md`](../README.md) — Quickstart (Headless-Harness).
