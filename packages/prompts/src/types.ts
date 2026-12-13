// SPDX-License-Identifier: LicenseRef-Augmentares-MIT-Resale-1.0
// Prompt-Bibliothek-Typen (Phase 3): benannte Prompts mit stabiler ID,
// Revisionen und [Variable]-Templates (Augmentor-Muster, u. a. `[clipboard]`).

/** Ein Revisionseintrag (Changelog) eines Prompts. */
export interface PromptRevision {
  /** Versionsnummer (aufsteigend). */
  version: number;
  /** Datum (ISO, YYYY-MM-DD). */
  date: string;
  /** Was hat sich in dieser Revision geändert? */
  note: string;
}

/** YAML-Frontmatter eines Prompts (Pflicht: name, description, version). */
export interface PromptFrontmatter {
  /** Kebab-case, stabile ID des Prompts. */
  name: string;
  /** Ein-Zeilen-Routing-Summary. */
  description: string;
  /** Aktuelle Versionsnummer (bei Revision erhöht). */
  version: number;
  /** Freie Such-Tags. */
  tags?: string[];
  /** Erwartete [Variable]-Namen im Template (z. B. `sprache`, `clipboard`). */
  variables?: string[];
  /** Revisions-Historie (neueste zuerst). */
  revisions?: PromptRevision[];
}

/** Geparster Prompt: Frontmatter + Template-Body + Pfad. */
export interface Prompt {
  frontmatter: PromptFrontmatter;
  /** Markdown-Body = Template mit [Variable]-Platzhaltern (getrimmt). */
  body: string;
  /** Absoluter Pfad zur Prompt-Datei. */
  path: string;
}