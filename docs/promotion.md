<!-- SPDX-License-Identifier: LicenseRef-Augmentares-MIT-Resale-1.0 -->
# Promotion — Projekt → Global

Phase 3. Skill-Promotion: Projekt-Wissen nach global bringen (über Projekte hinweg geteilt), mit Diff + Freigabe.

## Modell

- **Kandidat:** Ein Projekt-Eintrag, der noch nicht promoted ist (`findPromotionCandidates`, `@augmentares/memory`).
- **Vorschlag:** Ein Projekt-Eintrag wird als Proposal in die Queue gestellt (`proposePromotion`). Der Vorschlag trägt den vorgeschlagenen Global-Eintrag, einen lesbaren Diff und eine Version.
- **Review:** Mensch oder Reviewer-Agent entscheidet (`reviewPromotion`: `approved`/`rejected`, `reviewer` = Name oder Agent-ID).
- **Nach Freigabe:** Der Global-Eintrag wird geschrieben (`scope: global`, `version` erhöht) — die kanonische Fassung. Die Projektkopie wird zum **Pointer** (`promoted: true` + `globalId` + `version`, Body = Pointer-Notiz).

## Queue

Persistente JSON unter `<augmentaresHome>/promotion-queue.json` (per `queuePath` übersteuerbar). Ein Vorschlag pro Quelle (Re-Promotion ersetzt den vorhandenen).

## Versionierung + Diff

- `version` im Frontmatter: wird bei jeder Promotion/Re-Promotion gegen den aktuellen Global-Stand erhöht.
- `diffEntries(before, after)`: Frontmatter-Feldänderungen + Body-Zeilen-Diff. `before === null` → neuer Global-Eintrag.

## Score

`scoreCandidate(entry)`: Heuristik — deklarative Typen (fact/preference) +2, decision +1, Tags (max. 3), Body > 200 Zeichen +1, `whenToUse` +1.

## API (`@augmentares/skills`)

| Funktion | Wirkung |
|---|---|
| `proposePromotion(entry, roots, {queuePath?})` | Vorschlag in die Queue stellen |
| `reviewPromotion(id, decision, reviewer, roots, queuePath?)` | Freigeben/Ablehnen; bei Freigabe anwenden (Global + Pointer) |
| `loadQueue` / `saveQueue` / `listPending` | Queue-Zugriff |
| `scoreCandidate` / `diffEntries` | Score / Diff |

## Test

`scripts/test-promotion.mjs` — 27/27 grün (Vorschlag, Diff, Freigabe → Global + Pointer, Ablehnung, Re-Promotion/Version-Bump, Reviewer-Agent).