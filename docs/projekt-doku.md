<!-- SPDX-License-Identifier: LicenseRef-Augmentares-MIT-Resale-1.0 -->
# Augmentares — Projektdokumentation

Stand: 2026-11-12 · Diagramme: Mermaid (GitHub rendert nativ)

Diese Dokumentation visualisiert das Gesamtgefüge: importierte Projekte, Architektur-Schichten, Gedächtnis-System (2×2) und Roadmap. Sie ergänzt [`PLAN.md`](../PLAN.md) (Master-Plan mit Checklisten) und die ADRs in [`docs/adr/`](adr/).

---

## 1. Systemkontext — importierte Projekte & Beziehungen

Augmentares steht auf **dsh** (gepinnte npm-Dependency) und übernimmt **ausschließlich Konzepte** aus Lares und Augmentor — keinen Code. LLM-Gateways sind austauschbar (OpenAI-kompatibel).

```mermaid
graph TB
    subgraph Augmentares["Augmentares (eigenes Repo)"]
        A_CORE["<b>packages/core</b><br/>Harness-Kern · ADR-Abgrenzung"]
        A_MEM["<b>packages/memory</b><br/>2×2-Gedächtnis-Schicht"]
        A_PROF["<b>profiles/augmentares</b><br/>cordis.patch.yml<br/>Env-gesteuertes LLM-Routing"]
        A_SCRIPTS["<b>scripts/</b><br/>setup-profile · e2e-headless<br/>build-skill-index · apply-vendor-patches"]
    end

    subgraph DSH["deepseek-harness (dsh) — Fundament · MIT"]
        DSH_CORE["<b>@deepseek-ai/dsh</b> 0.3.0-alpha.1<br/>Engine: Sessions · Tools · Sandbox · Hooks"]
        DSH_SKILL["<b>dsh-skill-filesystem</b><br/>SKILL.md-Format · Roots 100–500 · Hot-Reload"]
        DSH_LLM["<b>dsh-llm-pi-ai</b><br/>Multi-Provider (OpenAI-compatible)"]
        DSH_HEADLESS["<b>dsh-headless</b><br/>One-shot Runner · NDJSON-Events"]
        DSH_SPILL["<b>dsh-spill / compaction</b><br/>Context Offloading"]
    end

    subgraph Ref_Aug["Augmentor Agent — Konzept-Referenz"]
        AUG["Engine-Adapter-Muster (D3)<br/>Feature-Inventar · Prompt-Bibliothek<br/>Dual Memory · Branch/Edit · Steering"]
    end

    subgraph Ref_Lares["Lares — Produktmodell"]
        LAR["Olares-App-Modell<br/>Chart · Entrance · Router-Auth<br/>Marker-basierte Vendor-Patches"]
    end

    subgraph Gateways["LLM-Gateways (austauschbar)"]
        G_ROUTER["Olares Router<br/>http://127.0.0.1:8080/llm/v1"]
        G_OAI["OpenAI-kompatible Endpunkte<br/>vLLM · Ollama · DeepSeek · Cloud"]
    end

    DSH_CORE -->|gepinnte Dependency<br/>exakt 0.3.0-alpha.1| A_CORE
    DSH_SKILL -.->|Format adoptiert<br/>SKILL.md + Frontmatter| A_MEM
    DSH_HEADLESS -->|Template-Basis| A_PROF
    DSH_LLM -->|Provider-Route| A_PROF
    DSH_SPILL -.->|gemountet, Tuning Phase 2| A_CORE

    AUG -.->|nur Konzepte +<br/>Dokumentationsmuster| A_CORE
    LAR -.->|nur Architektur-Muster<br/>kein Code| A_CORE

    A_PROF -->|OpenAI-compatible API| G_ROUTER
    A_PROF -->|OpenAI-compatible API| G_OAI

    A_SCRIPTS -.->|installiert Patch-Layer| A_PROF
    A_SCRIPTS -.->|prüft Marker laut| DSH_CORE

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
graph TB
    subgraph SurfaceLayer["Schicht 1 — Surfaces (austauschbar)"]
        S_OLARES["<b>Olares-Integration</b><br/>App · Chart · Entrance<br/>Router-Auth · App-Identity"]
        S_WEB["<b>Web-Surface</b><br/>dsh-web-Basis<br/>Chat · Sessions · Settings"]
        S_HEAD["<b>Headless</b><br/>One-shot · NDJSON<br/>✅ Phase 1 umgesetzt"]
        S_VSCODE["<b>VS Code</b><br/>Adapter · Phase 5"]
        S_EMB["<b>Embedded</b><br/>ARM64 Linux lean<br/>Agilex 5 HPS · Phase 5"]
        S_MOB["<b>Mobile / Desktop</b><br/>Android · Win · macOS<br/>nur Surface, nie Kern-Fork"]
    end

    subgraph EngineLayer["Schicht 2 — Engine: dsh (gepinnte Version)"]
        E_AGENT["<b>Agent-Loop</b><br/>Turns · Tool-Calls · Streaming"]
        E_SESS["<b>Sessions · Hooks</b><br/>Lifecycle · Approval-Policy"]
        E_SBX["<b>Sandbox</b><br/>Workspace-Schreibgrenzen"]
        E_SKILLFS["<b>Skill-Filesystem</b><br/>Katalog-Rendering · Hot-Reload"]
        E_LLM["<b>LLM-Provider</b><br/>dsh-llm-pi-ai · env-gesteuert"]
    end

    subgraph PkgLayer["Schicht 3 — Eigene Pakete (Augmentares)"]
        P_MEM["<b>packages/memory</b> ✅ Phase 2 (WIP)<br/>2×2-Gedächtnis · abgeleiteter Index<br/>search_memory · load_skill"]
        P_SKILL["<b>packages/skills</b> · Phase 2/3<br/>Format · Promotion-Queue"]
        P_REFL["<b>packages/reflection</b> · Phase 2<br/>End-of-Session-Verdichtung"]
        P_PROMPT["<b>packages/prompts</b> · Phase 3<br/>Prompt-Bibliothek"]
        P_PLAT["<b>packages/platform/*</b><br/>Olares-Adapter u. a. (isoliert!)"]
    end

    S_OLARES -->|Adapter / IPC| EngineLayer
    S_WEB -->|Adapter / IPC| EngineLayer
    S_HEAD -->|Adapter / IPC| EngineLayer
    S_VSCODE -.->|Adapter / IPC · später| EngineLayer
    S_EMB -.->|Headless-Kern · später| EngineLayer
    S_MOB -.->|nur Surface · später| EngineLayer

    E_AGENT -.->|Tools| P_MEM
    E_AGENT -.->|Tools| P_SKILL
    E_SESS -.->|Hook| P_REFL
    E_SKILLFS -.->|Katalog| P_SKILL
    P_PLAT -.->|Adapter-Schnittstelle| EngineLayer

    classDef surf fill:#e3f2fd,stroke:#1565c0
    classDef eng fill:#e8f5e9,stroke:#2e7d32,stroke-width:2px
    classDef pkg fill:#fff8e1,stroke:#f9a825
    class S_OLARES,S_WEB,S_HEAD,S_VSCODE,S_EMB,S_MOB surf
    class E_AGENT,E_SESS,E_SBX,E_SKILLFS,E_LLM eng
    class P_MEM,P_SKILL,P_REFL,P_PROMPT,P_PLAT pkg
    style EngineLayer fill:#f1f8e9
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

Die Scope-Achse wurde am 2026-11-12 verallgemeinert: **global / user / projekt** als parallele Dimensionen (Management-Entscheidung: kein strikter Baum; Specificity gewinnt bei Konflikten).

```mermaid
graph LR
    subgraph Types["Typ-Achse (deklarativ ↔ episodisch)"]
        T_FACT["<b>fact</b><br/>Fakten · Tabellen<br/>nachschlagbar"]
        T_PREF["<b>preference</b><br/>Vorlieben · Konventionen<br/>nachschlagbar"]
        T_EXP["<b>experience</b><br/>Erfahrungen · Beobachtungen<br/>begründend"]
        T_DEC["<b>decision</b><br/>Entscheidungen · Begründungen<br/>begründend"]
    end

    subgraph Scopes["Scope-Achse (parallele Dimensionen)"]
        SC_GLOBAL["<b>global</b><br/>für alle geteilt<br/>~/.augmentares/global/"]
        SC_USER["<b>user</b><br/>Vorlieben + privat<br/>~/.augmentares/user/"]
        SC_PROJ["<b>project</b><br/>Projekt-Wissen<br/>&lt;projekt&gt;/.augmentares/"]
    end

    subgraph Matrix["2×2 (× parallele Scopes)"]
        M1["global × fact<br/>z. B. API-Signaturen"]
        M2["global × decision<br/>z. B. Architektur-Konvention"]
        M3["user × preference<br/>z. B. Coding-Stil"]
        M4["user × experience<br/>z. B. wiederkehrende Fehler"]
        M5["project × fact<br/>z. B. Modul-Landkarte"]
        M6["project × decision<br/>z. B. ADR-Kontext"]
    end

    SC_GLOBAL --> M1 & M2
    SC_USER --> M3 & M4
    SC_PROJ --> M5 & M6
    T_FACT --> M1 & M5
    T_PREF --> M3
    T_EXP --> M4
    T_DEC --> M2 & M6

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
    subgraph Home["$AUGMENTARES_HOME oder ~/.augmentares/"]
        G["<b>global/</b><br/>für alle User geteilt"]
        U["<b>user/</b><br/>Vorlieben · Privates<br/>später: users/&lt;id&gt;/ (Multi-User)"]
    end
    subgraph Proj["&lt;projectRoot&gt;/.augmentares/  (opt-in, default gitignore)"]
        P["<b>*.md</b><br/>Projekt-Einträge<br/>scope: project"]
        P_SKILL["<b>skills/</b><br/>projekt-lokale Skills<br/>(Phase 2)"]
    end
    subgraph DSH["dsh-native Skill-Roots (Phase 1, aktiv)"]
        R100["Rang 100 — &lt;root&gt;/.dsh/skills"]
        R200["Rang 200 — &lt;root&gt;/.agents/skills"]
        R400["Rang 400 — $DSH_HOME/skills"]
        R500["Rang 500 — ~/.agents/skills"]
    end

    ENTRY["<b>Eintrag = eine Datei</b><br/>Frontmatter: name · description · type<br/>optional: scope · tags · created · promoted<br/>Body: Markdown"]
    ENTRY -.-> G & U & P

    IDX["<b>Abgeleiteter Index</b> (JSON)<br/>Name · Scope · Beschreibung · Pfade<br/>Build-Artefakt — nie Hand-Pflege<br/>regeneriert durch Reflexion"]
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
    Q["<b>Query / Task</b><br/>Agent stellt Frage"]

    subgraph L1["Layer 1 — immer aktiv (deterministisch)"]
        IDX2["<b>Index</b><br/>kompakt: Name · Scope<br/>Beschreibung · Tags"]
        GREP["<b>grep</b><br/>über MD-Bodies<br/>LLM-agnostisch"]
    end

    subgraph PD["Progressive Disclosure"]
        HIT["<b>Treffer-Liste</b><br/>nur Metadaten<br/>name · description · scope"]
        LOAD["<b>load_skill / Volltext</b><br/>nur bei Bedarf<br/>gezielt nachladen"]
    end

    subgraph L2["Layer 2 — optional, austauschbar"]
        VEC["<b>Vektor-Backend</b><br/>OpenViking via dsh-openviking<br/>Mem0 · Letta · Zep<br/>hinter Adapter-Interface"]
    end

    Q --> IDX2
    IDX2 --> GREP
    GREP --> HIT
    HIT -->|passend| LOAD
    LOAD -->|Kontext| CTX["<b>Kontext</b><br/>Volltext im Prompt<br/>kein RAG-Format-Zwang"]
    Q -.->|opt-in: semantischer Recall| VEC
    VEC -.->|gleiche Schnittstelle| HIt2["Ergebnisse<br/>(Plain Text)"]
    HIt2 -.-> LOAD

    classDef query fill:#e3f2fd,stroke:#1565c0
    classDef layer fill:#e8f5e9,stroke:#2e7d32
    classDef pd fill:#fff8e1,stroke:#f9a825
    class Q query
    class IDX2,GREP layer
    class HIT,LOAD,CTX pd
    class VEC layer
```

**Prinzipien:** Layer 1 (Index + grep) ist bei Hunderten bis tausenden Einträgen millesekunden-schnell, deterministisch und braucht **kein Embedding-Modell** — voll embedded-tauglich. Layer 2 (Vektor) ist hinter demselben Adapter-Interface austauschbar, ohne das Storage-Format anzurühren; auf Embedded tendenziell deaktiviert (ADR-0003). RAG-Output ist Plain Text → jeder LLM funktioniert.

### 3.4 Skill-Format & Roots

Ein Skill ist eine **wiederverwendbare Operation**: Skript + Metadaten + Beschreibung, deterministisch aufgerufen statt Token-Kette. Format = dsh-SKILL.md (Frontmatter mit `name`, `description`, `whenToUse`), Augmentares-Konventionen als Ergänzung darüber.

```mermaid
flowchart TB
    subgraph SkillFile["SKILL.md (Frontmatter + Body)"]
        FM["<b>Frontmatter</b><br/>name (kebab-case) · description (Pflicht)<br/>whenToUse<br/>metadata.augmentares:<br/>· scope: project | global<br/>· params: { name, type, required }<br/>· dryRun: Flag-Konvention"]
        BODY["<b>Body</b><br/>## Was dieses Skill tut<br/>## Aufruf (bash scripts/&lt;name&gt;.sh …)<br/>## Nebenwirkung"]
        FM --> BODY
    end

    CONV["<b>Konventionen</b><br/>1. Dry-Run zuerst (Nebenwirkungen)<br/>2. Params dokumentieren (→ Review)<br/>3. scope: project (Default) | global<br/>4. Ein Skill = eine Operation"]

    subgraph Roots["Skill-Roots (dsh-native, Ränge)"]
        RT100["<b>100</b> &lt;projectRoot&gt;/.dsh/skills"]
        RT200["<b>200</b> &lt;projectRoot&gt;/.agents/skills"]
        RT400["<b>400</b> $DSH_HOME/skills"]
        RT500["<b>500</b> ~/.agents/skills"]
    end

    SkillFile --> CONV
    CONV --> RT100
    RT100 --> CAT["<b>Skill-Katalog</b><br/>dsh-tool-skill rendert<br/>Name + Beschreibung in Prompt<br/>Watch: Hot-Reload ohne Neustart"]
    RT200 --> CAT
    RT400 --> CAT
    RT500 --> CAT

    PR["<b>projectRoot</b> = nächster .git-Vorfahr<br/>sonst cwd (wie dsh-skill-filesystem)"]
    PR --> RT100 & RT200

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
    participant H as Augmentares (Engine)
    participant D as dsh (Sessions · Sandbox)
    participant L as LLM (Gateway)
    participant FS as Dateisystem
    participant R as Reflexion

    U->>H: Task (cwd = Projektverzeichnis)
    H->>H: Projekt-Root bestimmen<br/>(nächster .git-Vorfahre)<br/>Scopes mounten: global + user + project
    H->>FS: Gedächtnis-Index lesen<br/>(abgeleitet, nie gehandpflegt)
    H->>D: Session starten (cwd-aware)
    D->>H: Skill-Katalog rendern<br/>(Name + Beschreibung)
    H->>L: Prompt + Katalog + Index-Auszug
    loop Turn-basiert
        L-->>H: Tool-Call (z. B. run_script / bash)
        H->>H: Sandbox-Check<br/>Workspace-Grenze · Approval<br/>Dry-Run bei Side-Effects
        alt erlaubt
            H->>FS: Skript ausführen<br/>(deterministisch, geprüft)
            FS-->>H: Ergebnis (evtl. Spill bei Groß-Output)
        else verboten
            H-->>L: Tool-Fehler (sanft)<br/>Session stabil
        end
        H->>L: Ergebnis → nächster Turn
    end
    L-->>U: Finale Antwort
    U->>H: Session-Ende
    H->>R: Reflexions-Hook<br/>Transkript verdichten
    R->>R: Fakten/Skripte trennen<br/>von Entscheidungen/Erfahrungen
    R->>FS: Einträge lokal ablegen<br/>(scope × type)
    R->>FS: Index regenerieren
    R-->>H: Promotions-Kandidaten<br/>vorschlagen (Phase 3: Review-Queue)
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
    subgraph Upstream["dsh upstream<br/>(deepseek-ai/deepseek-harness)"]
        UP["486 MB · 250+ Pakete<br/>tägliche Pushes · ★293k<br/>npm-Releases"]
    end

    subgraph Aug["Augmentares"]
        PIN["<b>Exakt gepinnt</b><br/>0.3.0-alpha.1 (kein ^)<br/>package-lock.json"]
        PATCH["<b>Marker-basierte Patches</b><br/>patches/*.patch<br/>scripts/apply-vendor-patches.mjs<br/>läuft bei postinstall"]
        MARK["<b>Marker-Check</b><br/>Marker fehlt → Build bricht LAUT ab<br/>stiller Drift unmöglich"]
    end

    subgraph Fork["Voller Fork — VERWORFEN"]
        MERGE["Permanente Merge-Last<br/>486 MB / 250+ Pakete<br/>tägliche Pushes"]
    end

    UP -->|npm install| PIN
    PIN --> PATCH
    PATCH --> MARK
    MARK -->|ok| BUILD["Build grün"]
    MARK -->|fehlt| ABORT["❌ Build stoppt<br/>Patch re-basen nötig"]
    UP -.->|verworfen: zu teuer| MERGE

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
    ENV["<b>Umgebungs-Variablen</b><br/>AUGMENTARES_LLM_BASE_URL (Pflicht)<br/>AUGMENTARES_LLM_API_KEY (Pflicht, nicht leer)<br/>AUGMENTARES_LLM_MODEL (Default: default-chat)"]
    PATCHY["<b>cordis.patch.yml</b><br/>llm-pi-ai Provider 'augmentares'<br/>api: openai-completions<br/>models: [default-chat]<br/>defaultMaxTokens: 32000"]
    PIC["<b>dsh-llm-pi-ai</b><br/>Multi-Provider-Adapter"]
    GW["<b>Beliebiger OpenAI-kompatibler Gateway</b><br/>Olares Router · vLLM · Ollama<br/>DeepSeek · Cloud-Anbieter"]

    ENV --> PATCHY
    PATCHY --> PIC
    PIC -->|OpenAI-compatible API| GW

    NOTE["<b>Hinweis:</b> Für Gateways ohne Auth (In-Cluster-Proxy,<br/>Ollama, lokales vLLM) genügt ein Platzhalter-Key —<br/>pi-ai sendet ihn als Bearer, der Gateway ignoriert ihn<br/>bzw. stampft die Identität selbst."]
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
graph TB
    subgraph Deploy["Deployment-Formen"]
        D_OLARES["<b>Olares-App</b><br/>Chart · Entrance · Router-Auth<br/>wie Lares · Phase 4"]
        D_STAND["<b>Standalone</b><br/>Web-Surface (dsh-web)<br/>+ Headless · Phase 4"]
        D_HEAD["<b>Headless</b><br/>CLI · NDJSON · CI-tauglich<br/>✅ Phase 1"]
        D_EMB["<b>Embedded</b><br/>ARM64 Linux · Node LTS<br/>kein Docker · kein Browser<br/>Phase 5 (Smoke-Test)"]
    end

    subgraph Budget["Zielgerät-Budget (Q7, gemessen 2026-11-12)"]
        B_RAM["<b>RAM ≤ 384 MB Peak</b><br/>2× gemessene Baseline<br/>(~187 MB trivial headless)"]
        B_COLD["<b>Cold Start ≤ 5 s</b><br/>~2,8× Baseline (~1,8 s)<br/>bis erstes Event"]
        B_RET["<b>Retrieval Layer 1</b><br/>Default überall<br/>Layer 2 opt-in, Embedded: aus"]
        B_DEP["<b>Dependencies lean</b><br/>native Schwergewichte<br/>nur mit Begründung"]
    end

    subgraph HW["Hardware-Pfad"]
        CAND["<b>Altera Agilex 5 HPS</b><br/>dual Cortex-A76 + dual A55<br/>Linux/Zephyr · Node läuft<br/>Docker nicht · LLM extern"]
    end

    D_OLARES --> Budget
    D_STAND --> Budget
    D_HEAD --> Budget
    D_EMB --> Budget
    D_EMB -.->|Kandidat, Entscheidung vor Phase 5| CAND

    classDef deploy fill:#e3f2fd,stroke:#1565c0
    classDef budget fill:#fff8e1,stroke:#f9a825,stroke-width:2px
    classDef hw fill:#e8f5e9,stroke:#2e7d32
    class D_OLARES,D_STAND,D_HEAD,D_EMB deploy
    class B_RAM,B_COLD,B_RET,B_DEP budget
    class CAND hw
```

**Langfristig offen (Ideen-Backlog):** persistentes Daemon-Backend mit Multi-Kanal-Zugang (Web, VS Code, Telegram, Home Assistant, Olares-App) und Multi-User-Rechten — architektonisch passt das exakt in D3 (Engine läuft fest, Kanäle sind Adapter), ist aber eine eigene Planungsphase (Kandidat: Phase 6). Der Scope ist dafür bereits user-axis-fähig geschnitten (s. §3.1).

---

## 8. Roadmap — Phasen 0 bis 5

```mermaid
timeline
    title Augmentares Phasen
    section Erledigt
        Phase 0 — Setup : Repo · Lizenz · dsh-Pin 0.3.0-alpha.1<br/>Gerüst · ADRs 0001–0003
        Phase 1 — Harness-Kern : Headless-Profil · Skill-Index<br/>Sandbox-E2E · 3 Szenarien grün : ✅ 2026-11-12
    section Laufend / Nächster Schritt
        Phase 2 — Gedächtnis : 2×2-Storage · Index · search_memory<br/>Reflexions-Hook · Retrieval Layer 1
    section Geplant
        Phase 3 — Promotion : Queue + Diff + Freigabe<br/>Prompt-Bibliothek (Augmentor-Muster)
        Phase 4 — Surfaces : Olares-App · Web-Surface<br/>ARM64-Smoke · Rechtemodell (ADR-0004)
        Phase 5 — Spätkandidaten : Voice · Browser/Desktop-Tools<br/>VS Code · Android · Desktop-Wraps<br/>Trigger: Hardware-Entscheidung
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
graph TD
    ROOT["<b>augmentares/</b>"]
    ROOT --> PLAN["<b>PLAN.md</b><br/>Master-Plan · Entscheidungen D1–D7<br/>Phasen-Checklisten · Budget"]
    ROOT --> README["<b>README.md</b><br/>Quickstart · Architektur-Zielbild"]
    ROOT --> DOCS["<b>docs/</b>"]
    DOCS --> ADR["<b>adr/</b> 0001 · 0002 · 0003"]
    DOCS --> SKILL_STD["<b>skill-standard.md</b><br/>Format + Konventionen"]
    DOCS --> IDEEN["<b>ideen.md</b><br/>Ideen-Backlog"]
    ROOT --> PROFILES["<b>profiles/augmentares/</b><br/>cordis.patch.yml (Quelle der Wahrheit)"]
    ROOT --> SCRIPTS["<b>scripts/</b>"]
    SCRIPTS --> S1["setup-profile.mjs"]
    SCRIPTS --> S2["e2e-headless.mjs (3 Szenarien)"]
    SCRIPTS --> S3["build-skill-index.mjs"]
    SCRIPTS --> S4["apply-vendor-patches.mjs"]
    ROOT --> PKG["<b>packages/</b>"]
    PKG --> P_CORE["<b>core/</b> @augmentares/core<br/>Harness-Kern (Phase 0-Baseline)"]
    PKG --> P_MEM["<b>memory/</b> @augmentares/memory<br/>Typen · Roots · Parser (Phase 2 WIP)"]
    ROOT --> EX["<b>examples/skills/echo-params/</b><br/>SKILL.md + Skript (E2E-Fixture)"]
    ROOT --> PATCHES["<b>patches/</b><br/>marker-basierte Vendor-Patches (leer, Phase 0)"]

    classDef root fill:#e3f2fd,stroke:#1565c0,stroke-width:2px
    classDef doc fill:#fff8e1,stroke:#f9a825
    classDef code fill:#e8f5e9,stroke:#2e7d32
    class ROOT root
    class PLAN,README,DOCS,ADR,SKILL_STD,IDEEN doc
    class PROFILES,SCRIPTS,S1,S2,S3,S4,PKG,P_CORE,P_MEM,EX,PATCHES code
```

---

## 10. Lizenz- & Sauberkeitsgrenzen

```mermaid
graph LR
    subgraph OK["Erlaubt"]
        O1["<b>dsh (MIT)</b><br/>Dependency + Patches<br/>Patch-Header mit Upstream-Bezug"]
        O2["<b>Augmentor (MIT + Resale)</b><br/>nur Konzepte + Doku-Muster<br/>kein Code ohne Lizenzprüfung pro Datei"]
        O3["<b>Lares</b><br/>nur Architektur-Muster<br/>Source nicht verfügbar"]
    end
    subgraph Own["Eigenes"]
        OWN["<b>MIT mit Resale-Restriktion</b><br/>eigene Formulierung (D7/Q5)<br/>SPDX-Header in jeder Datei<br/>keine Secrets (öffentliches Repo)"]
    end
    subgraph No["Nicht tun"]
        N1["Code aus Augmentor/Lares<br/>übernehmen (ohne Prüfung)"]
        N2["Lizenztexte kopieren"]
        N3["Secrets / fremde Snapshots<br/>in die Historie committen"]
    end

    O1 --> OWN
    O2 -.->|Ideen, kein Code| OWN
    O3 -.->|Muster, kein Code| OWN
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
