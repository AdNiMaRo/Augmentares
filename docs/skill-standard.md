# Augmentares Skill-Standard (Phase 1)

Stand: 2026-11-12 · Entwurf, verfeinerbar durch Phase-2/3-Erfahrung.

Ein Skill ist eine **wiederverwendbare Operation**: Skript + Metadaten +
Beschreibung, die der Agent statt einer Token-Kette deterministisch aufruft.
Das Format ist das von `dsh-skill-filesystem` geparste SKILL.md-Format —
wir adoptieren es statt es zu erfinden (ADR-0001-Geist: auf existierenden
Normen aufsetzen, wo sie passen).

## Format

Ein Skill ist eines von zwei:

- **Bundle:** `<root>/<name>/SKILL.md` (+ optional `scripts/`, `references/`, `assets/`)
- **Flat-File:** `<root>/<name>.md`

Verschachtelte `**/SKILL.md` werden bewusst nicht entdeckt (dsh-Limit).
`name` muss kebab-case sein, `description` ist Pflicht.

```markdown
---
name: rename-batch
description: Benennt Dateien eines Verzeichnisses nach einem Muster um (dry-run zuerst).
whenToUse: Wenn der Agent wiederholt Dateiumbenennungen nach Schema durchführen soll.
metadata:
  augmentares:
    scope: project        # project | global — Ziel der Promotion-Queue (Phase 3)
    params:
      dir: { type: path, required: true, description: Zielverzeichnis }
      pattern: { type: string, required: true, description: Umbenennungsmuster }
    dryRun: "--dry-run"   # Konvention: Erstaufruf IMMER als Dry-Run
---

## Was dieses Skill tut

Kurzbeschreibung der Operation.

## Aufruf

​```sh
bash scripts/rename-batch.sh --dir <dir> --pattern <pattern> --dry-run
​```

## Nebenwirkung

Schreibt/umbenennt Dateien unter `<dir>`. Ohne `--dry-run` approval-pflichtig
(sandbox + user-approval greifen).
```

## Konventionen (Augmentares-Ergänzung, keine Formatänderung)

1. **Dry-Run zuerst:** Skills mit Nebenwirkungen müssen `--dry-run` unterstützen;
   der Agent ruft sie im ersten Aufruf damit auf (im Prompt verankert, erzwungen
   durch Sandbox/Approval bei Überschreitung).
2. **Parameter-Dokumentation:** `metadata.augmentares.params` listet Parameter
   mit Typ + Pflicht — Quelle für die Promotion-Review (Phase 3) und für
   spätere `run_script`-Validierung.
3. **scope-Feld:** `project` (Default) oder `global`. Promotion Projekt → Global
   ist ein reviewter Diff (Phase 3), nie direkt.
4. **Ein Skill = eine Operation.** Keine Sammel-Skills.

## Roots (Phase 1, dsh-native)

| Rang | Quelle | Pfad |
|---|---|---|
| 100 | Projekt | `<projectRoot>/.dsh/skills` |
| 200 | Projekt (cross-tool) | `<projectRoot>/.agents/skills` |
| 400 | Global (User) | `$DSH_HOME/skills` |
| 500 | Global (Agenten-Home) | `~/.agents/skills` |

`projectRoot` = nächster `.git`-Ahne, sonst cwd. Watch aktiv: neue/gelöschte
Skills erreichen den Katalog ohne Neustart.

**Phase 2 wird dazu kommen:** Augmentares-eigener Provider für
`~/.augmentares/global/skills` + `<projekt>/.augmentares/skills` (Memory-Layout
aus ADR-0003) — dann konsolidieren wir die Roots hier. Bis dahin: dsh-native
Roots nutzen, `.augmentares/` für Memory-Einträge.

## Abgeleiteter Index

`node scripts/build-skill-index.mjs [--out <datei>]` scannt die Roots, parst
Frontmatter und schreibt einen kompakten Index (Name, Scope, Description, Pfade)
als JSON. Der Index ist ein **Build-Artefakt** — niemals Hand-Pflege (Plan-Regel 2);
ab Phase 2 regeneriert ihn der Reflexions-Hook.