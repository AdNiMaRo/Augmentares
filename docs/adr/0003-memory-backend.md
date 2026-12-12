# ADR-0003: Memory-Backend — local-first (MD + YAML-Frontmatter), Vektor optional dahinter

Status: **angenommen** (2026-11-12)
Träger: adnimaroma · Ausarbeitung: Lares

## Kontext

Der Harness braucht ein Langzeitgedächtnis (2×2-Matrix: Global/Projekt × Fakten-Tools/Episodisch-Entscheidungen). Kandidaten:

- **Lokal (FS):** MD-Dateien mit YAML-Frontmatter, ein Eintrag = eine Datei; abgeleiteter Index; Retrieval Layer 1 = Index + grep.
- **Vektor-Retrieval / externe Backends:** OpenViking (+ `dsh-openviking` als dsh-Brücke), Mem0, Letta, Zep, Hindsight (wie Augmentor).

Abwägung: Bei Hunderten bis tausenden Einträgen sind FS+grep und lokale Vektor-Suche alike in Millisekunden; der Unterschied liegt im **semantischen Recall** (Vektor) vs. **Determinismus + Null-Dependencies** (grep). Embedding-Pflege (Neu-Einbetten bei Änderungen, Drift) ist echte Dauerlast. Das Embedded-Ziel (Agilex 5 HPS) verbietet schwere Embedding-Stacks im Kern.

## Entscheidung

1. **Local-first:** Storage = `~/.augmentares/global/` + `<projekt>/.augmentares/` (opt-in per Config, default gitignore). Format: **MD mit YAML-Frontmatter** (`scope`, `type`, `tags`, `created`, `promoted`) — ein Eintrag = eine Datei, analog zum dsh-Skill-Format (`SKILL.md` + frontmatter).
2. **Abgeleiteter Index** (Build-Artefakt, regeneriert durch den Reflexions-Schritt; niemals Hand-Pflege).
3. **Retrieval Layer 1** = Index + grep: immer aktiv, deterministisch, vollständig LLM-agnostisch (kein Embedding-Modell nötig), embedded-tauglich.
4. **Retrieval Layer 2** = optionales Vektor-Backend (OpenViking via `dsh-openviking`, Mem0 o. ä.) **hinter demselben Adapter-Interface** — austauschbar, ohne das Storage-Format anzurühren. Auf Embedded tendenziell deaktiviert.
5. RAG output ist Plain Text → **jeder LLM funktioniert**; einzige LLM-Art-Komponente ist das (austauschbare bzw. fehlende) Embedding-Modell.

## Konsequenzen

- Git-Diffs funktionieren nativ: Promotion-Queue (Phase 3) = normale Date-Diffs; Review eines Memory-Eintrags = Datei-Review.
- Reflexions-Hook (Phase 2) schreibt MD+Frontmatter und regeneriert den Index — Index-Drift ist strukturell ausgeschlossen.
- Layer 2 ist eine später, optionale Erweiterung — kein Early-Bind an OpenViking/Mem0.
- Falls später ein anderes Format gewinnt (z. B. SQLite), bleibt das Adapter-Interface die Migrationsgrenze.