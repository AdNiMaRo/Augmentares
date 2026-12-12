// SPDX-License-Identifier: LicenseRef-Augmentares-MIT-Resale-1.0
// Promotions-Kandidaten-Erkennung (Phase 2: Roh-Pool; Phase 3: Scoring + Diff + Review).

import type { MemoryEntry } from './types.js';

/**
 * Promotions-Kandidaten: Projekt-Einträge, die noch nicht nach global promoted sind.
 * Phase 2 liefert den Roh-Kandidaten-Pool (alles Promotion-fähige Projekt-Wissen);
 * Phase 3 verfeinert mit Scoring, Diff und Mensch-/Reviewer-Freigabe.
 * @param entries - Gescannte Einträge (alle Scopes).
 */
export function findPromotionCandidates(entries: MemoryEntry[]): MemoryEntry[] {
  return entries.filter(entry => entry.scope === 'project' && entry.frontmatter.promoted !== true);
}