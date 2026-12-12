<!-- SPDX-License-Identifier: LicenseRef-Augmentares-MIT-Resale-1.0 -->
# Augmentares — Projektdokumentation

Stand: 2026-11-12 · Diagramme: Mermaid (GitHub rendert nativ)

Diese Dokumentation visualisiert das Gesamtgefüge: importierte Projekte, Architektur-Schichten, Gedächtnis-System (2×2) und Roadmap. Sie ergänzt [`PLAN.md`](../PLAN.md) (Master-Plan mit Checklisten) und die ADRs in [`docs/adr/`](adr/).

---

## 1. Systemkontext — importierte Projekte & Beziehungen

Augmentares steht auf **dsh** (gepinnte npm-Dependency) und übernimmt **ausschließlich Konzepte** aus Lares und Augmentor — keinen Code. LLM-Gateways sind austauschbar (OpenAI-kompatibel).

```mermaid
flowchart TB
    subgraph Augmentares["Augmentares (eigenes Repo)"]
        A_CORE["packages/core: Harness-Kern"]
        A_MEM["packages/memory: 2x2-Gedächtnis"]
        A_PROF["profiles/augmentares: cordis.patch.yml, LLM-Routing per Env"]
        A_SCRIPTS["scripts/: setup, E2E, Index, Patches"]
    end

    subgraph DSH["deepseek-harness (dsh) — Fundament, MIT"]
        DSH_CORE["@deepseek-ai/dsh 0.3.0-alpha.1: Engine"]
        DSH_SKILL["dsh-skill-filesystem: SKILL.md, Roots 100-500"]
        DSH_LLM["dsh-llm-pi-ai: OpenAI-kompatibel"]
        DSH_HEADLESS["dsh-headless: One-shot, NDJSON"]
        DSH_SPILL["dsh-spill/compaction: Offloading"]
    end

    subgraph RefAug["Augmentor Agent — Konzept-Referenz"]
        AUG["Engine-Adapter-Muster, Feature-Inventar, Prompt-Bibliothek"]
    end

    subgraph RefLares["Lares — Produktmodell"]
        LAR["Olares-App-Modell: Chart, Entrance, Router-Auth"]
    end

    subgraph Gateways["LLM-Gateways (austauschbar)"]
        G_ROUTER["Olares Router: 127.0.0.1:8080/llm/v1"]
        G_OAI["OpenAI-kompatibel: vLLM, Ollama, DeepSeek"]
    end

    DSH_CORE -->|gepinnte Dependency| A_CORE
    DSH_SKILL -.->|Format adoptiert| A_MEM
    DSH_HEADLESS -->|Template-Basis| A_PROF
    DSH_LLM -->|Provider-Route| A_PROF
    DSH_SPILL -.->|gemountet| A_CORE

    AUG -.->|nur Konzepte| A_CORE
    LAR -.->|nur Muster| A_CORE

    A_PROF -->|OpenAI-API| G_ROUTER
    A_PROF -->|OpenAI-API| G_OAI

    A_SCRIPTS -.->|installiert Patch| A_PROF
    A_SCRIPTS -.->|Marker-Check| DSH_CORE

    classDef own fill:#e3f2fd,stroke:#1565c0,stroke-width:2px
    classDef fund fill:#e8f5e9,stroke:#2e7d32,stroke-width:2px
    classDef ref fill:#fff3e0,stroke:#ef6c00,stroke-dasharray:5 5
    classDef gw fill:#f3e5f5,stroke:#7b1fa2
    class A_CORE,A_MEM,A_PROF,A_SCRIPTS own
    class DSH_CORE,DSH_SKILL,DSH_LLM,DSH_HEADLESS,DSH_SPILL fund
    class AUG,LAR ref
    class G_ROUTER,G_OAI gw
```

**Lesart:**
- **Durchgezogen** = harte Dependency zur Laufzeit (dsh-Engine, Gateway).
- **Gestrichelt** = Konzept-/Format-Übernahme, **kein Code** (Lizenzgrenze, §8 in PLAN.md).
- dsh ist exakt gepinnt (`0.3.0-alpha.1`, kein `^`) — Upgrades nur bei grünem Testlauf (ADR-0001).

---

## 2. Architektur — Engine-Adapter-Modell (ADR-0002 / D3)

Drei Schichten, strikt getrennt. **Regel 1: Der Kern kennt keine Plattform.** Jede Oberfläche ist ein schmaler Adapter; Plattform-Spezifisches lebt nur in `packages/platform/*`.

```mermaid
flowchart TB
    subgraph SurfaceLayer["Schicht 1 — Surfaces (austauschbar)"]
        S_OLARES["Olares-Integration: App, Chart, Entrance"]
        S_WEB["Web-Surface: dsh-web, Chat, Sessions"]
        S_HEAD["Headless: One-shot, NDJSON (Phase 1)"]
        S_VSCODE["VS Code Adapter (Phase 5)"]
        S_EMB["Embedded ARM64 lean (Phase 5)"]
        S_MOB["Mobile/Desktop: Android, Win, macOS"]
    end

    subgraph EngineLayer["Schicht 2 — Engine: dsh (gepinnte Version)"]
        E_AGENT["Agent-Loop: Turns, Tool-Calls"]
        E_SESS["Sessions und Hooks"]
        E_SBX["Sandbox: Workspace-Grenzen"]
        E_SKILLFS["Skill-Filesystem: Katalog, Hot-Reload"]
        E_LLM["LLM-Provider: pi-ai, env-gesteuert"]
    end

    subgraph PkgLayer["Schicht 3 — Eigene Pakete (Augmentares)"]
        P_MEM["packages/memory: 2x2, Index, Suche"]
        P_SKILL["packages/skills: Format, Promotion"]
        P_REFL["packages/reflection: Session-Verdichtung"]
        P_PROMPT["packages/prompts: Bibliothek"]
        P_PLAT["packages/platform: Olares-Adapter isoliert"]
    end

    S_OLARES -->|Adapter/IPC| E_AGENT
    S_WEB -->|Adapter/IPC| E_AGENT
    S_HEAD -->|Adapter/IPC| E_AGENT
    S_VSCODE -.->|Adapter/IPC, später| E_AGENT
    S_EMB -.->|Headless-Kern, später| E_AGENT
    S_MOB -.->|nur Surface, später| E_AGENT

    E_AGENT -.->|Tools| P_MEM
    E_AGENT -.->|Tools| P_SKILL
    E_SESS -.->|Hook| P_REFL
    E_SKILLFS -.->|Katalog| P_SKILL
    P_PLAT -.->|Adapter| E_AGENT

    classDef surf fill:#e3f2fd,stroke:#1565c0
    classDef eng fill:#e8f5e9,stroke:#2e7d32,stroke-width:2px
    classDef pkg fill:#fff8e1,stroke:#f9a825
    class S_OLARES,S_WEB,S_HEAD,S_VSCODE,S_EMB,S_MOB surf
    class E_AGENT,E_SESS,E_SBX,E_SKILLFS,E_LLM eng
    class P_MEM,P_SKILL,P_REFL,P_PROMPT,P_PLAT pkg
```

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

```mermaid
flowchart LR
    subgraph Types["Typ-Achse (deklarativ / episodisch)"]
        T_FACT["fact: Fakten, nachschlagbar"]
        T_PREF["preference: Vorlieben, nachschlagbar"]
        T_EXP["experience: Erfahrungen, begründend"]
        T_DEC["decision: Entscheidungen, begründend"]
    end

    subgraph Scopes["Scope-Achse (parallele Dimensionen)"]
        SC_GLOBAL["global: für alle User, ~/.augmentares/global/"]
        SC_USER["user: Vorlieben und privat, ~/.augmentares/user/"]
        SC_PROJ["project: Projekt-Wissen, projekt/.augmentares/"]
    end

    subgraph Matrix["2x2 mit parallelen Scopes"]
        M1["global x fact: API-Signaturen"]
        M2["global x decision: Konventionen"]
        M3["user x preference: Coding-Stil"]
        M4["user x experience: typische Fehler"]
        M5["project x fact: Modul-Landkarte"]
        M6["project x decision: ADR-Kontext"]
    end

    SC_GLOBAL --> M1
    SC_GLOBAL --> M2
    SC_USER --> M3
    SC_USER --> M4
    SC_PROJ --> M5
    SC_PROJ --> M6
    T_FACT --> M1
    T_FACT --> M5
    T_PREF --> M3
    T_EXP --> M4
    T_DEC --> M2
    T_DEC --> M6

    classDef scope fill:#e3f2fd,stroke:#1565c0
    classDef type fill:#e8f5e9,stroke:#2e7d32
    classDef cell fill:#fff8e1,stroke:#f9a825
    class SC_GLOBAL,SC_USER,SC_PROJ scope
    class T_FACT,T_PREF,T_EXP,T_DEC type
    class M1,M2,M3,M4,M5,M6 cell
```

**Merge-Regel:** Retrieval mount die aktiven Scopes zusammen (global + user + projekt). Bei Konflikten (z. B. widersprüchliche Vorlieben) gewinnt **projekt > user > global** — Specificity, kein Containment. Der User ist dabei ein „projekt-artiger" Scope: ein Container wie ein Projekt, nur an die Person gebunden.

### 3.2 Storage-Layout (file-first, lokal)

Ein Eintrag = eine `*.md`-Datei mit YAML-Frontmatter. Git-Diffs funktionieren nativ (Promotion = Review-Diff, Phase 3).

```mermaid
flowchart TB
    subgraph Home["AUGMENTARES_HOME oder ~/.augmentares/"]
        G["global/: geteilt für alle"]
        U["user/: Vorlieben, privat, später users/ID/"]
    end
    subgraph Proj["Projekt: .augmentares/ (opt-in, gitignore)"]
        P["Einträge: *.md mit Frontmatter"]
        P_SKILL["skills/: lokale Skills (Phase 2)"]
    end
    subgraph DSHRoots["dsh-native Skill-Roots (Phase 1, aktiv)"]
        R100["Rang 100: projectRoot/.dsh/skills"]
        R200["Rang 200: projectRoot/.agents/skills"]
        R400["Rang 400: DSH_HOME/skills"]
        R500["Rang 500: ~/.agents/skills"]
    end

    ENTRY["Eintrag = eine Datei: name, description, type, optional scope/tags"]
    IDX["Abgeleiteter Index (JSON): Build-Artefakt, nie Handpflege"]

    ENTRY -.-> G
    ENTRY -.-> U
    ENTRY -.-> P
    IDX -.-> ENTRY

    classDef home fill:#e3f2fd,stroke:#1565c0
    classDef proj fill:#e8f5e9,stroke:#2e7d32
    classDef dsh fill:#f3e5f5,stroke:#7b1fa2
    classDef entry fill:#fff8e1,stroke:#f9a825,stroke-width:2px
    class G,U home
    class P,P_SKILL proj
    class R100,R200,R400,R500 dsh
    class ENTRY,IDX entry
```

### 3.3 Retrieval — Progressive Disclosure (Layer 1 → Layer 2)

```mermaid
flowchart LR
    Q["Query / Task"]

    subgraph L1["Layer 1 — immer aktiv (deterministisch)"]
        IDX2["Index: Name, Scope, Beschreibung, Tags"]
        GREP["grep über MD-Bodies (LLM-agnostisch)"]
    end

    subgraph PD["Progressive Disclosure"]
        HIT["Treffer: nur Metadaten"]
        LOAD["Volltext laden (gezielt)"]
        CTX["Kontext im Prompt (Plain Text)"]
    end

    subgraph L2["Layer 2 — optional, austauschbar"]
        VEC["Vektor-Backend: OpenViking, Mem0, Letta, Zep"]
        HIT2["Ergebnisse"]
    end

    Q --> IDX2
    IDX2 --> GREP
    GREP --> HIT
    HIT -->|passend| LOAD
    LOAD --> CTX
    Q -.->|opt-in| VEC
    VEC -.->|gleiche Schnittstelle| HIT2
    HIT2 -.-> LOAD

    classDef query fill:#e3f2fd,stroke:#1565c0
    classDef layer fill:#e8f5e9,stroke:#2e7d32
    classDef pd fill:#fff8e1,stroke:#f9a825
    class Q query
    class IDX2,GREP layer
    class HIT,LOAD,CTX pd
    class VEC,HIT2 layer
```

**Prinzipien:** Layer 1 (Index + grep) ist bei Hunderten bis tausenden Einträgen millesekunden-schnell, deterministisch und braucht **kein Embedding-Modell** — voll embedded-tauglich. Layer 2 (Vektor) ist hinter demselben Adapter-Interface austauschbar, ohne das Storage-Format anzurühren; auf Embedded tendenziell deaktiviert (ADR-0003). RAG-Output ist Plain Text → jeder LLM funktioniert.

### 3.4 Skill-Format & Roots

Ein Skill ist eine **wiederverwendbare Operation**: Skript + Metadaten + Beschreibung, deterministisch aufgerufen statt Token-Kette. Format = dsh-SKILL.md (Frontmatter mit `name`, `description`, `whenToUse`), Augmentares-Konventionen als Ergänzung darüber.

```mermaid
flowchart TB
    subgraph SkillFile["SKILL.md (Frontmatter + Body)"]
        FM["Frontmatter: name, description, scope, params, dryRun"]
        BODY["Body: Zweck, Aufruf (scripts/NAME.sh), Nebenwirkung"]
    end

    CONV["Konventionen: Dry-Run zuerst, Params dokumentieren, ein Skill = eine Operation"]

    subgraph Roots["Skill-Roots (dsh-native Ränge)"]
        RT100["100: projectRoot/.dsh/skills"]
        RT200["200: projectRoot/.agents/skills"]
        RT400["400: DSH_HOME/skills"]
        RT500["500: ~/.agents/skills"]
    end

    CAT["Skill-Katalog: Name+Beschreibung im Prompt, Hot-Reload"]
    PR["projectRoot: nächster .git-Vorfahre, sonst cwd"]

    FM --> BODY
    BODY -.-> CONV
    CONV -.-> CAT
    RT100 --> CAT
    RT200 --> CAT
    RT400 --> CAT
    RT500 --> CAT
    PR --> RT100
    PR --> RT200

    classDef file fill:#fff8e1,stroke:#f9a825,stroke-width:2px
    classDef conv fill:#e8f5e9,stroke:#2e7d32
    classDef root fill:#e3f2fd,stroke:#1565c0
    class SkillFile,FM,BODY file
    class CONV conv
    class RT100,RT200,RT400,RT500 root
```

---

## 4. Lebenszyklus einer Session

Vom Start über die Ausführung bis zur Reflexion — deterministische Ausführung im Code, Planung/Verdichtung beim LLM.

```mermaid
sequenceDiagram
    participant U as User / Surface
    participant H as Augmentares Engine
    participant D as dsh Sessions+Sandbox
    participant L as LLM Gateway
    participant FS as Dateisystem
    participant R as Reflexion

    U->>H: Task (cwd = Projektverzeichnis)
    H->>H: Projekt-Root bestimmen (naechster .git-Vorfahre)
    H->>H: Scopes mounten: global + user + project
    H->>FS: Gedächtnis-Index lesen (abgeleitet)
    H->>D: Session starten (cwd-aware)
    D->>H: Skill-Katalog rendern (Name + Beschreibung)
    H->>L: Prompt + Katalog + Index-Auszug
    loop Turn-basiert
        L-->>H: Tool-Call (z. B. run_script)
        H->>H: Sandbox-Check: Workspace-Grenze + Approval
        H->>H: Dry-Run bei Side-Effects
        alt erlaubt
            H->>FS: Skript ausführen (deterministisch)
            FS-->>H: Ergebnis (ggf. Spill)
        else verboten
            H-->>L: Tool-Fehler, Session stabil
        end
        H->>L: Ergebnis an LLM
    end
    L-->>U: Finale Antwort
    U->>H: Session-Ende
    H->>R: Reflexions-Hook: Transkript verdichten
    R->>R: Fakten/Skripte von Entscheidungen trennen
    R->>FS: Einträge lokal ablegen (scope x type)
    R->>FS: Index regenerieren
    R-->>H: Promotions-Kandidaten vorschlagen
```

**Schlüsselpunkte:**
- **Zero-Noise-Isolation:** Beim Projektstart nur Global + aktives Projekt (+ user) mounten; fremde Projektkontexte stören weder Reasoning noch Retrieval.
- **Sandbox + Approval** sind dsh-nativ aktiv (E2E-Szenario 3 verifiziert: Write außerhalb des Workspace wird mit `--approval-policy never` sanft geblockt).
- **Kein Kontext-Folder = kein Projekt-Wissen:** Ohne `.augmentares/` im Projekt läuft der Harness rein global weiter — graceful degradation, kein Fehler.
- **Spill:** Große Tool-Outputs werden via `dsh-spill` ausgelagert (Context Offloading, Phase 1 verdrahtet, Tuning Phase 2).

---

## 5. Dependency-Modell — gepinnt, nie geforkt (ADR-0001)

```mermaid
flowchart LR
    subgraph Upstream["dsh upstream (deepseek-ai/deepseek-harness)"]
        UP["486 MB, 250+ Pakete, tägliche Pushes, npm-Releases"]
    end

    subgraph Aug["Augmentares"]
        PIN["Exakt gepinnt: 0.3.0-alpha.1 (kein ^)"]
        PATCH["Marker-basierte Patches: patches/, postinstall"]
        MARK["Marker-Check: fehlt = Build stoppt laut"]
    end

    subgraph Fork["Voller Fork — verworfen"]
        MERGE["Permanente Merge-Last (486 MB, täglich)"]
    end

    BUILD["Build grün"]
    ABORT["Build stoppt (FEHLER): Patch re-basen"]

    UP -->|npm install| PIN
    PIN --> PATCH
    PATCH --> MARK
    MARK -->|ok| BUILD
    MARK -->|fehlt| ABORT
    UP -.->|verworfen| MERGE

    classDef up fill:#f3e5f5,stroke:#7b1fa2
    classDef aug fill:#e8f5e9,stroke:#2e7d32
    classDef bad fill:#ffebee,stroke:#c62828
    class UP up
    class PIN,PATCH,MARK aug
    class MERGE bad
```

**Upgrade-Pfad:** Versions-Bump → Testlauf → Patch-Re-Verifikation. Ein Fork wird nur bei tiefen Kern-Änderungen (z. B. eigene Sandbox-Architektur) wieder relevant — dann explizit als neues ADR.

---

## 6. LLM-Routing — gateway-agnostisch (Phase 1)

Model-Routing ist **rein env-gesteuert** und an kein bestimmtes Gateway gebunden. Jeder OpenAI-kompatible Endpoint funktioniert ohne Codeänderung.

```mermaid
flowchart LR
    ENV["Env: BASE_URL + API_KEY + MODEL"]
    PATCHY["cordis.patch.yml: Provider augmentares, openai-completions, maxTokens 32000"]
    PIC["dsh-llm-pi-ai: Multi-Provider-Adapter"]
    GW["OpenAI-kompatibler Gateway: Router, vLLM, Ollama, DeepSeek"]
    NOTE["Platzhalter-Key genügt für auth-lose Gateways"]

    ENV --> PATCHY
    PATCHY --> PIC
    PIC -->|OpenAI-API| GW
    NOTE -.-> PIC

    classDef env fill:#fff8e1,stroke:#f9a825
    classDef patch fill:#e3f2fd,stroke:#1565c0
    classDef gw fill:#e8f5e9,stroke:#2e7d32
    class ENV env
    class PATCHY,PIC patch
    class GW gw
```

**Auffälligkeiten aus Phase 1 (dokumentiert):**
- Hand-deklarierte Routen brauchen eine explizite `models:`-Liste (pi-ai-Katalog hat keinen Discovery-Mechanismus für Custom-Endpunkte).
- `defaultMaxTokens: 32000` statt pi-ai-Default (128000) — viele Gateways haben niedrigere Limits (Router: 40960).
- `!!js`-Ausdrücke im YAML dürfen keine `: `-Sequenzen enthalten (YAML-Syntax) — `&&`-Shorthand statt Ternary.

---

## 7. Deployment & Zielgerät

Portabilität von Tag 1: vom Olares-Pod bis zum Embedded-SoC. Hardware-Entscheidung fällt vor Phase 5; das **Budget ist jetzt definiert** (Q7: „Budget jetzt, Hardware später").

```mermaid
flowchart TB
    subgraph Deploy["Deployment-Formen"]
        D_OLARES["Olares-App: Chart, Entrance, Router-Auth (Phase 4)"]
        D_STAND["Standalone: Web + Headless (Phase 4)"]
        D_HEAD["Headless: CLI, NDJSON (Phase 1 erledigt)"]
        D_EMB["Embedded: ARM64 Linux, Node LTS (Phase 5)"]
    end

    subgraph Budget["Zielgerät-Budget (Q7, gemessen 2026-11-12)"]
        BUDGET["Zielbudget (Q7)"]
        B_RAM["RAM max. 384 MB Peak (Baseline ca. 187 MB)"]
        B_COLD["Cold Start max. 5 s (Baseline ca. 1,8 s)"]
        B_RET["Retrieval Layer 1 als Default"]
        B_DEP["Dependencies lean (Regel 5)"]
    end

    CAND["Altera Agilex 5 HPS: dual A76 + A55, Linux, kein Docker"]

    D_OLARES --> BUDGET
    D_STAND --> BUDGET
    D_HEAD --> BUDGET
    D_EMB --> BUDGET
    BUDGET -.-> B_RAM
    BUDGET -.-> B_COLD
    BUDGET -.-> B_RET
    BUDGET -.-> B_DEP
    D_EMB -.->|Kandidat| CAND

    classDef deploy fill:#e3f2fd,stroke:#1565c0
    classDef budget fill:#fff8e1,stroke:#f9a825,stroke-width:2px
    classDef hw fill:#e8f5e9,stroke:#2e7d32
    class D_OLARES,D_STAND,D_HEAD,D_EMB deploy
    class BUDGET,B_RAM,B_COLD,B_RET,B_DEP budget
    class CAND hw
```

**Langfristig offen (Ideen-Backlog):** persistentes Daemon-Backend mit Multi-Kanal-Zugang (Web, VS Code, Telegram, Home Assistant, Olares-App) und Multi-User-Rechten — architektonisch passt das exakt in D3 (Engine läuft fest, Kanäle sind Adapter), ist aber eine eigene Planungsphase (Kandidat: Phase 6). Der Scope ist dafür bereits user-axis-fähig geschnitten (s. §3.1).

---

## 8. Roadmap — Phasen 0 bis 5

```mermaid
flowchart LR
    P0["Phase 0 Setup: Repo, Lizenz, Pin (erledigt)"]
    P1["Phase 1 Harness-Kern: Headless, E2E (erledigt)"]
    P2["Phase 2 Gedächtnis: 2x2, Index, Reflexion"]
    P3["Phase 3 Promotion: Queue, Prompts"]
    P4["Phase 4 Surfaces: Olares, Web, ARM"]
    P5["Phase 5 Spätkandidaten: Voice, VS Code, Mobile"]
    P0 --> P1 --> P2 --> P3 --> P4 --> P5

    classDef done fill:#e8f5e9,stroke:#2e7d32
    classDef next fill:#fff8e1,stroke:#f9a825,stroke-width:2px
    classDef plan fill:#e3f2fd,stroke:#1565c0
    class P0,P1 done
    class P2 next
    class P3,P4,P5 plan
```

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

```mermaid
flowchart TD
    ROOT["augmentares/"]
    ROOT --> PLAN["PLAN.md: Master-Plan, D1-D7, Checklisten"]
    ROOT --> README["README.md: Quickstart"]
    ROOT --> DOCS["docs/"]
    DOCS --> ADR["adr/: 0001, 0002, 0003"]
    DOCS --> SKILLSTD["skill-standard.md"]
    DOCS --> IDEEN["ideen.md: Backlog"]
    ROOT --> PROFILES["profiles/augmentares/cordis.patch.yml"]
    ROOT --> SCRIPTS["scripts/"]
    SCRIPTS --> S1["setup-profile.mjs"]
    SCRIPTS --> S2["e2e-headless.mjs (3 Szenarien)"]
    SCRIPTS --> S3["build-skill-index.mjs"]
    SCRIPTS --> S4["apply-vendor-patches.mjs"]
    ROOT --> PKG["packages/"]
    PKG --> PCORE["core/: Harness-Baseline"]
    PKG --> PMEM["memory/: Typen, Roots, Parser"]
    ROOT --> EX["examples/skills/echo-params/"]
    ROOT --> PATCHES["patches/: leer (Phase 0)"]

    classDef root fill:#e3f2fd,stroke:#1565c0,stroke-width:2px
    classDef doc fill:#fff8e1,stroke:#f9a825
    classDef code fill:#e8f5e9,stroke:#2e7d32
    class ROOT root
    class PLAN,README,DOCS,ADR,SKILLSTD,IDEEN doc
    class PROFILES,SCRIPTS,S1,S2,S3,S4,PKG,PCORE,PMEM,EX,PATCHES code
```

---

## 10. Lizenz- & Sauberkeitsgrenzen

```mermaid
flowchart LR
    subgraph OKBOX["Erlaubt"]
        O1["dsh (MIT): Dependency + Patches"]
        O2["Augmentor: nur Konzepte, kein Code"]
        O3["Lares: nur Muster, kein Code"]
    end
    subgraph OWNBOX["Eigenes"]
        OWN["MIT mit Resale-Restriktion, SPDX-Header"]
    end
    subgraph NOBOX["Nicht tun"]
        N1["Kein Code ohne Prüfung übernehmen"]
        N2["Keine Lizenztexte kopieren"]
        N3["Keine Secrets committen"]
    end

    O1 --> OWN
    O2 -.->|Ideen| OWN
    O3 -.->|Muster| OWN
    N1 -.->|verboten| OWN
    N2 -.->|verboten| OWN
    N3 -.->|verboten| OWN

    classDef ok fill:#e8f5e9,stroke:#2e7d32
    classDef own fill:#e3f2fd,stroke:#1565c0,stroke-width:2px
    classDef no fill:#ffebee,stroke:#c62828
    class O1,O2,O3 ok
    class OWN own
    class N1,N2,N3 no
```

---

## Weiterführend

- [`PLAN.md`](../PLAN.md) — Master-Plan: Entscheidungen (D1–D7), Phasen-Checklisten, Zielgerät-Budget, Feature-Inventar.
- [`docs/adr/0001-dsh-dependency-vs-fork.md`](adr/0001-dsh-dependency-vs-fork.md) — Dependency vs. Fork.
- [`docs/adr/0002-engine-adapter-architektur.md`](adr/0002-engine-adapter-architektur.md) — Engine-Adapter.
- [`docs/adr/0003-memory-backend.md`](adr/0003-memory-backend.md) — Memory-Backend (local-first).
- [`docs/skill-standard.md`](skill-standard.md) — Skill-Format & Konventionen.
- [`docs/ideen.md`](ideen.md) — Ideen-Backlog (inkl. Multi-User/Butler-Vision, bewertete Ökosystem-Referenzen).
- [`README.md`](../README.md) — Quickstart (Headless-Harness).
