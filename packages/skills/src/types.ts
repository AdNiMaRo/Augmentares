// SPDX-License-Identifier: LicenseRef-Augmentares-MIT-Resale-1.0
// Typen der Promotions-Queue (Phase 3): Projekt→Global-Promotion mit Diff + Freigabe.

import type { MemoryFrontmatter } from '@augmentares/memory';

/** Freigabe-Status eines Promotions-Vorschlags. */
export type PromotionStatus = 'pending' | 'approved' | 'rejected';

/**
 * Vorgeschlagener Global-Eintrag (Frontmatter + Body) — das, was bei Freigabe
 * nach global geschrieben wird. `scope` ist auf `global` gesetzt.
 */
export interface ProposedGlobalEntry {
  frontmatter: MemoryFrontmatter;
  body: string;
}

/**
 * Ein Promotions-Vorschlag: Projekt-Eintrag → global, mit Diff und
 * Freigabe-Status. Mensch oder Reviewer-Agent entscheiden (reviewedBy).
 */
export interface PromotionProposal {
  /** Stabile Vorschlags-ID (eindeutig in der Queue). */
  id: string;
  /** Name des Quell-Projekt-Eintrags (kebab-case). */
  sourceName: string;
  /** Absoluter Pfad zur Projekt-Eintrags-Datei. */
  sourcePath: string;
  /** Vorgeschlagener Global-Eintrag. */
  proposed: ProposedGlobalEntry;
  /** Freigabe-Status. */
  status: PromotionStatus;
  /** Lesbarer Diff (bestehender Global-Stand → vorgeschlagener Global-Stand). */
  diff: string;
  /** Promotions-Version (1. = 1; bei Re-Promotion erhöht). */
  version: number;
  /** Erstellungs-Zeitstempel (ISO). */
  createdAt: string;
  /** Freige-/abgelehnt-Zeitstempel (ISO), falls reviewed. */
  reviewedAt?: string;
  /** Reviewer (Mensch-Name oder Reviewer-Agent-ID). */
  reviewedBy?: string;
}

/** Persistente Promotions-Queue (JSON-Datei). */
export interface PromotionQueue {
  /** Schema-Version. */
  version: 1;
  proposals: PromotionProposal[];
}