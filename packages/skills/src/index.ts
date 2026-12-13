// SPDX-License-Identifier: LicenseRef-Augmentares-MIT-Resale-1.0
// @augmentares/skills — Skill-Promotion (Phase 3): Projekt→Global-Queue mit Diff,
// Freigabe (Mensch oder Reviewer-Agent), globaler Skill-ID, Projekt-Pointer,
// Versionierung. Baut auf dem Memory-Substrat auf (Einträge sind Skills).

export * from './types.js';
export {
  defaultQueuePath,
  loadQueue,
  saveQueue,
  listPending,
  scoreCandidate,
  diffEntries,
  proposePromotion,
  reviewPromotion,
  type ProposeOptions,
} from './queue.js';