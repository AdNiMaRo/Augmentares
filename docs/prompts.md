<!-- SPDX-License-Identifier: LicenseRef-Augmentares-MIT-Resale-1.0 -->
# Prompt-Bibliothek

Phase 3. Benannte Prompts mit stabiler ID, Revisionen und `[Variable]`-Templates (Augmentor-Muster).

## Format

Ein Prompt = eine `*.md` (file-first wie das Memory-Substrat):

```
---
name: code-review
description: Ein-Zeilen-Summary.
version: 2
tags: [review, code]
variables: [sprache, focus]
revisions:
  - { version: 2, date: 2026-12-13, note: "Fokus-Variable ergänzt." }
  - { version: 1, date: 2026-12-13, note: "Erstfassung." }
---

Reviewe den Code für [sprache] mit Fokus auf [focus].
```

Der Body ist das **Template** mit `[Variable]`-Platzhaltern. `[clipboard]` ist ein normaler Variable-Name (Augmentor-Konvention: wird vom Aufrufer mit Clipboard-Inhalt gefüllt).

## Operationen (`@augmentares/prompts`)

| Funktion | Wirkung |
|---|---|
| `listPrompts(dir)` | Alle `*.md` listen (malformed → warnings) |
| `getPrompt(dir, name)` | Per stabiler ID holen (null wenn fehlt) |
| `createPrompt(dir, input)` | Neu anlegen (version 1); dupliziert → wirft |
| `revisePrompt(dir, name, body, note)` | version +1, Changelog-Note vorne dran, Body ersetzt |
| `renderPrompt(prompt, vars)` | `[Variable]` ersetzen (ungesetzte bleiben stehen) |
| `parsePromptFile(raw, path)` | Parsen (fail-loud → `PromptParseError`) |

## Design-Entscheidungen

- **Kein SQLite:** local-first wie das Memory-Substrat (ADR-0003); `dsh-prompt-library` (ManoloRemiddi) diente nur als Referenz.
- **Stabile ID = `name`:** Prompts werden über den Kebab-case-Namen referenziert.
- **Revisionen = Changelog:** `revisions[]` im Frontmatter (version/date/note); alte Bodies werden (v1) nicht separat gespeichert — nur das aktuelle Template + Historien-Notizen.

## Test

`scripts/test-prompts.mjs` — 23/23 grün (anlegen, holen, listen, rendern, revidieren/Revisions-Historie, Fail-loud-Parse).