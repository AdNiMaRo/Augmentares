# Augmentares Memory-Standard

Stand: 2026-12-12 · Phase 2 (Gedächtnis-Schicht) · Quelle der Wahrheit für das 2×2-Storage-Format.

Ein Memory-Eintrag ist **eine Markdown-Datei** mit YAML-Frontmatter — analog zum
dsh-Skill-Format (`SKILL.md` + Frontmatter). Dadurch bleibt das Gedächtnis
file-first, diff-bar, review-fähig und über das dsh-Skill-Mechanismus ladbar.

---

## 1. Die 2×2-Matrix

Zwei orthogonale Achsen:

**Scope** (parallele Dimensionen — *kein* strikter Baum; koexistieren):

| Scope | Ort | Inhalt |
|---|---|---|
| `global` | `~/.augmentares/global/` | Für alle User geteiltes Wissen (Konventionen, Standards). |
| `user` | `~/.augmentares/user/` | User-Vorlieben + privates Wissen. Der User ist ein „projekt-artiger" Scope. |
| `project` | `<projectRoot>/.augmentares/` | Projekt-spezifisches Wissen. |

**Typ** (deklativ vs. episodisch):

| Typ | Charakter | Beispiel |
|---|---|---|
| `fact` | deklarativ, nachschlagbar | „Das API nutzt REST/JSON." |
| `preference` | deklarativ, individuell | „Ich bevorzuge Neovim." |
| `experience` | episodisch, erfahrungsbasiert | „Rollback schlug fehl wegen X." |
| `decision` | episodisch, begründend | „Wir nutzen Helm, weil Y." |

**Merge beim Retrieval:** aktive Scopes (global + user + projekt) werden gemountet;
bei Namenskollision gewinnt die Specificity `project > user > global`
(Merge-Ordnung, kein Containment).

> **Multi-User-Constraint (kein Bau jetzt):** Der Scope ist user-axis-fähig geschnitten
> (`~/.augmentares/users/<id>/` als künftiger Namespace). Jetzt wird **kein** Multi-User
> gebaut (keine Auth/Rechte/IDs) — aber nichts ist ausdesignet, das später einen
> Refactor nötig machte. Kombinationen (z. B. user+projekt) sind ein späteres Extension.

## 2. Eintrags-Format

```markdown
---
name: deploy-rollback            # Pflicht: kebab-case, eindeutig im Scope
description: How to roll back …  # Pflicht: Ein-Zeilen-Summary (Index/Katalog)
type: decision                   # Pflicht: fact | preference | experience | decision
scope: project                   # optional: weglassbar → aus dem Root abgeleitet
tags: [deploy, helm]             # optional: freie Such-Tags
created: "2026-12-12"            # optional: ISO-Datum (Anführungszeichen für Date-Strings)
promoted: false                  # optional: ob nach global promoted (Phase 3)
whenToUse: …                     # optional: zusätzliche Routing-Hinweise
---

Volltext-Body: das eigentliche Wissen / die Erfahrung / die Entscheidung.
Lange Einträge, Skript-Rezepte, Begründungen.
```

**Pflichtfelder:** `name` (kebab-case), `description` (nicht leer), `type`.
**Scope-Ableitung:** liegt der Eintrag im global-/user-/projekt-Root, so ist dieser
Root maßgeblich für `scope`; ein abweichendes Frontmatter-`scope` ist eine Warnung.

## 3. Abgeleiteter Index (nie Hand-Pflege)

Der Index ist ein **Build-Artefakt** (Plan-Regel 2), regeneriert durch
`scripts/build-memory-index.mjs` bzw. die Reflexion — niemals von Hand gepflegt.

- Inhalt: kompakte Zeilen (`name`, `description`, `type`, `scope`, `tags`, `path`).
- Sortierung: Specificity (projekt > user > global), dann Name.
- Ort (Default): `<augmentares-home>/memory-index.json`.

```
node scripts/build-memory-index.mjs [--cwd <dir>] [--out <file>] [--home <augmentares-home>]
```

## 4. Retrieval

**Layer 1 (Default, deterministisch):** FS-Index + Substring-Suche über
`name`/`description`/`tags`/`body`. Kein Daemon, keine Vektoren.

```
node scripts/search-memory.mjs --query "roll back" [--cwd <dir>] [--scope project] [--type decision] [--limit 20] [--json]
```

**Layer 2 (opt-in, extern):** Vektor-Retrieval hinter dem Adapter-Interface
(ADR-0003: local-first + tauschbare Backends — lokal → OpenViking via
`dsh-openviking` → anderes). Auf Embedded (Agilex 5 HPS) likely entfallen.

## 5. Promotion (Projekt → Global, Phase 3)

Projekt-Einträge, die übertragbares Wissen enthalten, werden nach global promoted.
Phase 2 erkennt die **Kandidaten** (`findPromotionCandidates`: Projekt-Einträge mit
`promoted !== true`); Phase 3 fügt Scoring, Diff und Mensch-/Reviewer-Freigabe hinzu
(nach Freigabe: globale Skill-ID, Projektkopie wird Pointer).

## 6. Relation zu dsh-Skills

Memory-Einträge sind **skill-kompatibel** (`*.md` + Frontmatter + `metadata`).
Sie können über den dsh-Skill-Mechanismus (`skill`-Tool / `load_skill`) geladen werden,
sobald ihr Provider (`packages/memory` → dsh-Plugin) die `.augmentares/`-Roots an
`ctx.skills` meldet. Der Harness bleibt damit der single source for skill+memory loading.

## 7. Code-Substrat

`@augmentares/memory` (plattform-agnostisch, kein dsh-Import im Substrat):

- `types.ts` — Schema (Scope, Type, Frontmatter, Entry, Index, Hit).
- `roots.ts` — Root-Auflösung (global/user/projekt, `.git`-Projekterkennung).
- `parse.ts` — Frontmatter-Parser + Validierung (fail-loud).
- `scan.ts` — Roots scannen (Scope vom Root, Dubletten-Warnung).
- `build-index.ts` — abgeleiteter Index.
- `search.ts` — Layer-1-Suche.
- `promotion.ts` — Promotions-Kandidaten.

Tests: `node scripts/test-memory.mjs` (Fixtures: Index-Treffer, Fremdprojekt-Isolation,
Promotions-Kandidaten, Scope-Ableitung, Parse-Fehler).