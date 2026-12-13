// SPDX-License-Identifier: LicenseRef-Augmentares-MIT-Resale-1.0
// Augmentares memory schema — 2×2 (scope × type), file-first: ein Eintrag = eine `*.md`.

/**
 * Scope-Dimension — parallele Dimensionen (global / user / projekt), kein strikter Baum.
 * Retrieval mount die aktiven Scopes; bei Konflikte gewinnt die Specificity
 * projekt > user > global (Merge-Ordnung, kein Containment).
 */
export type MemoryScope = 'global' | 'user' | 'project';

/**
 * Typ-Achse der 2×2 — deklarativ (fact, preference) vs. episodisch
 * (experience, decision). Deklaratives Wissen ist nachschlagbar; episodisches
 * Wissen begründet Entscheidungen.
 */
export type MemoryType = 'fact' | 'preference' | 'experience' | 'decision';

/** Gültige Werte für die beiden Achsen (Validierung + Doku). */
export const MEMORY_SCOPES: readonly MemoryScope[] = ['global', 'user', 'project'];
export const MEMORY_TYPES: readonly MemoryType[] = ['fact', 'preference', 'experience', 'decision'];

/** Specificity-Reihenfolge beim Merge paralleler Scopes (niedrigere Zahl = gewinnt). */
export const SCOPE_SPECIFICITY: Record<MemoryScope, number> = { project: 0, user: 1, global: 2 };

/** YAML-Frontmatter eines Memory-Eintrags (Pflicht: name, description, type). */
export interface MemoryFrontmatter {
  /** Kebab-case, eindeutige ID innerhalb eines Scopes (analog dsh-Skill-Name). */
  name: string;
  /** Ein-Zeilen-Routing-Summary für Index/Katalog. */
  description: string;
  /** 2×2-Typ-Achse. */
  type: MemoryType;
  /** Scope-Dimension; weglassbar — dann aus dem Root abgeleitet, in dem der Eintrag liegt. */
  scope?: MemoryScope;
  /** Freie Such-Tags. */
  tags?: string[];
  /** Erstellungsdatum (ISO, YYYY-MM-DD). */
  created?: string;
  /** Ob ein Projekt-Eintrag nach global promoted wurde (Phase 3). */
  promoted?: boolean;
  /**
   * Globale Skill-ID (Name des Global-Eintrags), auf den ein promoteter
   * Projekt-Eintrag zeigt. Setzt sich bei einer Freigabe; die Projektkopie wird
   * zum Pointer, der Global-Eintrag die kanonische Fassung.
   */
  globalId?: string;
  /** Versionsstand des Eintrags — bei Promotion / Re-Promotion erhöht (Phase 3). */
  version?: number;
  /** Optionale zusätzliche Routing-Hinweise (dsh-skill-kompatibel). */
  whenToUse?: string;
}

/** Geparster Memory-Eintrag: Frontmatter + Body + Speicherort. */
export interface MemoryEntry {
  frontmatter: MemoryFrontmatter;
  /** Markdown-Body nach dem Frontmatter (getrimmt). */
  body: string;
  /** Absoluter Pfad zur Eintrags-Datei. */
  path: string;
  /** Root, in dem der Eintrag gefunden wurde — maßgebliche Quelle für `scope`. */
  scope: MemoryScope;
}

/** Eine Zeile des abgeleiteten Index (Build-Artefakt, niemals Hand-Pflege — Plan-Regel 2). */
export interface MemoryIndexEntry {
  name: string;
  description: string;
  type: MemoryType;
  scope: MemoryScope;
  tags: string[];
  path: string;
}

/** Abgeleiteter Memory-Index (regeneriert durch Build/Reflexion). */
export interface MemoryIndex {
  /** ISO-Zeitstempel der Generierung. */
  generated: string;
  entries: MemoryIndexEntry[];
}

/** Ein Suchtreffer: Index-Zeile + getroffene Felder + optionaler Body-Snippet. */
export interface MemorySearchHit {
  entry: MemoryIndexEntry;
  /** Feld(er), die mit der Query übereinstimmen. */
  matched: Array<'name' | 'description' | 'tags' | 'body'>;
  /** Kurzer Snippet um den ersten Body-Treffer (nur wenn der Body getroffen hat). */
  snippet?: string;
}