# Augmentares — Ideen-Backlog

Stand: 2026-11-12 · Rohfassung, ungefiltert. Status: `[gesammelt]` = recorded · `[offen]` = Entscheidung nötig · `[bewertet]` = bewertet (Tendenz notiert) · `[verworfen]` = verworfen (mit Grund).

Legende Quellen: **A** = Augmentor Agent (Konzept-Referenz, kein Code übernommen) · **2×2** = eigene Idee (adnimaroma) · **dsh** = im deepseek-harness-Fundament bereits vorhanden · **Öko** = Ökosystem-Recherche

---

## Gedächtnis & Skills (Projektkern)

- `[gesammelt]` **2×2-Matrix** (2×2-Idee): Global/Projekt × Fakten-Tools/Episodisch-Entscheidungen. Storage: MD + YAML-Frontmatter, ein Eintrag = eine Datei (D6, ADR-0003).
- `[gesammelt]` **Abgeleiteter Index**: kompakter Index (Namen, Scopes, Kurzdescription) als Build-Artefakt, regeneriert durch Reflexion; niemals Hand-Pflege (Plan-Regel 2). Progressive Disclosure: Index → Volltext via `search_memory`/`load_skill`.
- `[gesammelt]` **Zero-Noise-Isolation**: beim Projektstart nur Global + aktives Projekt mounten; fremde Projektkontexte stören weder Reasoning noch Retrieval.
- `[gesammelt]` **Promotion Projekt → Global**: Queue mit Diff + Freigabe (Mensch oder Reviewer-Agent); nach Freigabe globale Skill-ID, Projektkopie wird Pointer. Verhindert Überladen des globalen Gedächtnisses.
- `[gesammelt]` **Skill-Standard**: Skript + Metadaten/Beschreibung + Parameter-/Dry-Run-Konvention; Prüf-/Freigabeschritt vor dauerhafter Aufnahme; Versionierung, damit Promotion ein nachvollziehbarer Diff bleibt.
- `[gesammelt]` **End-of-Session-Reflexion**: automatischer Verdichtungsschritt, trennt neue Fakten/Skripte von Entscheidungen/Erfahrungen, legt lokal ab, schlägt Promotions-Kandidaten vor.
- `[gesammelt]` **Skript-Wiederverwendung statt Token-Ketten**: wiederkehrende Operationen (z. B. Batch-Dateiumbenennung) einmal als Skript anlegen/testen, dann deterministisch aufrufen (`run_script` + Sandbox + Approval).
- `[offen]` **Embedding-Modell für Layer 2**: wenn Vektor-Retrieval dazu kommt — lokal via Router, Cloud-API, oder ganz weglassen? Auf Embedded (Agilex 5 HPS) likely weglassen.
- `[offen]` **`.augmentares/` im Projekt-Repo**: opt-in per Config, default gitignore — fremde Repos nicht verschmutzen.

## Features aus Augmentor (Konzept-Referenz — Lizenz: MIT + Resale-Restriktion, nur Ideen übernehmen)

- `[gesammelt]` **Dual Memory** (A): Hindsight-Knowledge-Pages (Beziehungen) + semantische Suche (Projekte), automatische Konsolidierung, Transkript-Companion. → deckt sich mit unserer 2×2-Reflexion; Implementierung lokal statt Hindsight (ADR-0003).
- `[gesammelt]` **Prompt-Bibliothek** (A): benannte Prompts, stabile IDs, Revisionen, geteilt über Surfaces, `[clipboard]`-Template. Referenz: `dsh-prompt-library` (SQLite). → Phase 3.
- `[gesammelt]` **Branch/Edit-Semantik** (A): „safe closed-turn branches" — Fork nur an abgeschlossenen Turns, Edit auf Child-Branch, Original-Chats bleiben erhalten. → erst prüfen, ob dsh das schon hat (Phase 4).
- `[gesammelt]` **Context Budget + Steering** (A): `dsh-context-budget`, Queue/Steering-Adapter. → Phase 4.
- `[gesammelt]` **Recovery** (A): Connection-Repair, duplizierte History mit Backups reparieren, bounded-execution-recovery. → Phase 4.
- `[gesammelt]` **Voice / Hands-free** (A: Resonant Voice; Lares-Plugins): hold-to-record, slide-to-lock, geteilter Voice-Transport. → Phase 5.
- `[gesammelt]` **Browser-/Desktop-Tools** (A): navigate/snapshot/type/click via Extension; consented desktop capture/click/keys; „bounded desktop specialist" mit isoliertem Kontext. → Phase 5.

## Ökosystem-Referenzen

- `[gesammelt]` **volcengine/OpenViking** (★43,5k): geschichtete Kontext-/Wissensspeicherung (Resources, Memories, Skills), gestuftes Nachladen. → Layer-2-Kandidat hinter dem D6-Adapter-Interface.
- `[gesammelt]` **Rxiain/dsh-openviking**: fertiges OpenViking-Plugin für dsh (Retrieval, Ressourcen, Auto-Recall, Session-Memory) → Brücke, wenn Layer 2 kommt.
- `[gesammelt]` **strands-agents/harness-sdk** (★9,5k, TS): Referenz für Agent-Loop, lokale Tool-/Shell-/Code-Ausführung, Skill-Loading, Context Offloading, Hooks (Dry-Run-Prüfung).
- `[gesammelt]` **Mem0 / Letta / Zep**: auslagertes Langzeitgedächtnis — Alternativen/Kandidaten für Layer 2.
- `[bewertet]` **@modelcontextprotocol/server-memory** (persistenter Wissensgraph, Daten in `.mcp/memory.json`): **Konzept ja, Kern-Dependency nein.** Schema-Impuls (Entity/Type/Observation + Relations) für den deklarativen Fakten-Quadrant → strukturierte Fakten in unserm Frontmatter tragen (Konzept übernehmen, keinen Server). Kern-Ablehnung: Graph-in-einer-JSON vs. unser 1-Eintrag-pro-Datei-Modell; monolithische `memory.json` trägt Promotions-Diff/Review nicht; Layer-1-grep ≠ graph_search; D4/Budget (extra Prozess). Später optional als MCP-Tool-Add-on via `dsh-mcp-client` mountbar (dsh hat MCP-Support: `dsh-mcp-client`/`-manager` + `@modelcontextprotocol` v2.2.0).
- `[gesammelt]` **Skill-Ökosystem (Q4: alle behalten)**: zhuyansen/agent-skills-hub (security-graded directory), binance/binance-skills-hub, nextlevelbuilder/skillx, zjunlp/SkillX (akademisch: automatische Skill-Wissensbasen).
- `[gesammelt]` **dsh-headless**: „one-shot bundle: direct core Agent/Session runner over dsh-base with no Host, HTTP, or browser layer" → Light-Mode + Embedded-Kandidat.
- `[gesammelt]` **VS-Code-Surfaces**: skymecode/deepseek-harness-for-vscode (★177), Fengze233/dsh-vscode (embedded Web-UI + Auth-Relay), mcdottok/vscode-dsh. Codium/Open-VSX-Verfügbarkeit noch zu prüfen. → Phase 5.
- `[gesammelt]` **Desktop-Wraps** (ggf. statt eigener Shell): anywhere-labs/dsh-desktop (★37,5k), dataelement/dsh-desktop (★20,5k), dsh-tauri (★3,8k).

## Plattformen & Deployment

- `[gesammelt]` **Olares-Integration**: App-Modell wie Lares (Chart, Entrance, Router-Auth, App-Identity). Q8 geklärt (2026-11-12): „Olares One" = Olares-OS-App, nicht Hardware-Gerät.
- `[gesammelt]` **Standalone-App**: Web-Surface (dsh-web) + Headless; eigene Model-Endpoint-Konfiguration wie bei Augmentor.
- `[gesammelt]` **Android / Windows / macOS später** (???): nur als Surface + Adapter, nie Kern-Fork (D3).
- `[gesammelt]` **Agilex 5 HPS** (dual A76 + dual A55, Linux/Zephyr): Embedded-Kandidat. Konsequenzen: Node läuft; kein Docker; LLM extern via Router; RAM ist die Grenze → Dependency-Lean-Disziplin (Plan-Regel 5); Retrieval Layer 1 (grep) als Default.
- `[offen]` **Persistentes Backend + Multi-Kanal + Multi-User** (Idee 2026-11-12): Engine läuft dauerhaft (Daemon); Kanäle (Web, VS Code, Telegram, WhatsApp, Home Assistant, Olares-App) als Adapter daran — **D3-Engine-Adapter ist genau dafür, kein Bruch.** Neu gegenüber Phase 4 ist **Multi-User**: verwaltete Benutzerrechte + Benutzerkennung (wer ruft auf? welches Wissen/welche Tools?). → Eigene Planungsphase (Kandidat: Phase 6). **Phase-2-Constraint (präzisiert 2026-11-12):** Scope-Modell = **global / user / projekt** als **parallele Dimensionen** (koexistieren) — global für alle User geteilt; user = User-Vorlieben + privates Wissen (der User ist ein „projekt-artiger" Scope); projekt = Projekt-Wissen; Kombinationen möglich (z. B. user+projekt). Jetzt kein Multi-User (keine Auth/Rechte), aber Scope so schneiden, dass Multi-User später Erweiterung statt Refactor ist.

## Vision & spätere Produkte

- `[offen]` **Butler-Vision — proaktiver Daemon-Assistent** (Idee 2026-11-12): Messenger-Kanäle (Telegram/WhatsApp) + Daemon-Backend sind **im Rahmen** (D3: Kanäle = Adapter, Daemon = Deploy-Modus). **Proaktive Fürsorge** — Termin-Erinnerungen, Task-Koordination zwischen Usern, autonomer Sessionstart, Outbound-Messaging — ist **eine eigene Produkt-Schicht auf Augmentares, nicht Harness-Kern**. Harness bleibt reaktiv (User → Task → Ergebnis); einen Butler in den Kern zu bauen, würde Regel 1 (Kern kennt kein Produkt) + D3 (Engine vs. Produkt) verletzen. **Fundament passt aber genau:** Memory/Skills (Phase 2-3) liefern user-Vorlieben (user-Scope), Termine/Tasks (episodisch), Task-Koordination (Multi-User-Scope). Butler = Separat-Projekt bzw. Konsumator von Augmentares (wie Lares ein Produkt auf Olares ist). Kandidat: eigene Roadmap nach Phase 5 oder eigenes Repo.

## Verworfen

- `[verworfen]` **Voller Fork von dsh** — Grund: 486 MB / 250+ Pakete / tägliche Pushes = permanente Merge-Last; npm-Releases + marker-basierte Patches decken die Lücken (D2, ADR-0001).
- `[verworfen]` **Embedded-Schicht-Integration (Lares-Modell)** als Hauptpfad — Grund: multi-surface + Embedded-Ziel begünstigen Engine-Prozess + schmale Adapter (D3, ADR-0002). Lares-Modell bleibt Referenz für die Olares-Adapter-Pakete selbst.