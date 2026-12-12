// SPDX-License-Identifier: LicenseRef-Augmentares-MIT-Resale-1.0
// Augmentares core — Phase-0-Baseline.
//
// Hier entsteht der Harness-Kern: 2×2-Gedächtnis (packages/memory),
// Skill-Registry + Promotion (packages/skills), Reflexions-Hooks
// (packages/reflection). Plattform-Spezifisches gehört ausschließlich
// hinter Adapter-Interfaces (packages/platform/*) — nie in den Kern.
//
// Engine: deepseek-harness (dsh), gepinnte Version, siehe packages/core/package.json.

export const PROJECT = "augmentares" as const;

/** Gepinnte dsh-Linie (Q2, 2026-11-12): 0.3.0-alpha; Upgrades nur bei grünem Testlauf. */
export const DSH_PINNED_LINE = "0.3.0-alpha" as const;