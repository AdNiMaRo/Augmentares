// SPDX-License-Identifier: LicenseRef-Augmentares-MIT-Resale-1.0
// Reflexion-Typen: Transkript → extrahierte Einträge → geschrieben + Index.
// Die Extraktion ist ausatable (Extractor-Interface); der LLM-Extraktor (nächster
// Schritt) implementiert dasselbe Interface und ersetzt den Marker-Extraktor.

import type { MemoryIndex, MemoryRoots, MemoryScope, MemoryType } from '@augmentares/memory';

/** Eine Transkript-Nachricht (Rolle + Textinhalt). */
export interface TranscriptMessage {
  role: string;
  content: string;
}

/** Ein aus dem Transkript extrahierter Eintrag (vor dem Schreiben). */
export interface ExtractedEntry {
  /** kebab-case, eindeutig im Ziel-Scope. */
  name: string;
  description: string;
  type: MemoryType;
  /** Überschreibt den Ziel-Scope (optional). */
  scope?: MemoryScope;
  tags?: string[];
  body: string;
}

/** Optionen, die ein Extraktor bekommt. */
export interface ExtractorOptions {
  targetScope?: MemoryScope;
  signal?: AbortSignal;
  /**
   * Timeout pro Extraktor-Call in Millisekunden (Default: 120000). Der
   * Extraktor ist best-effort: ein hängender Call darf die Session-Reflection
   // nicht unbegrenzt halten.
   */
  timeoutMs?: number;
}

/**
 * Ausatable Extraktion: Transkript → Einträge. Der Marker-Extraktor (Stopgap) und
 * künftig der LLM-Extraktor implementieren dieses Interface — die Pipeline bleibt gleich.
 */
export type Extractor = (
  transcript: TranscriptMessage[],
  options?: ExtractorOptions,
) => Promise<ExtractedEntry[]>;

export interface ReflectOptions {
  /** Roots, in die geschrieben wird (Default: resolveRoots(cwd)). */
  roots?: MemoryRoots;
  /** Ziel-Scope für Einträge ohne expliziten scope (Default: 'project'). */
  targetScope?: MemoryScope;
  /** Extraktor (Default: Marker-Extraktor). LLM-Extraktor plugged hier ein. */
  extractor?: Extractor;
  /**
   * Index nach dem Schreiben regenerieren (Default: true). `false` schaltet ab;
   * `true` erzwingt den Neubau auch ohne geschriebene Einträge.
   */
  regenerateIndex?: boolean;
  /** Index-Ausgabepfad (Default: <augmentares-home>/memory-index.json). */
  indexOut?: string;
  /** Arbeitsverzeichnis für Root-Auflösung (falls roots nicht gesetzt). */
  cwd?: string;
  onWarning?: (w: string) => void;
}

export interface ReflectResult {
  /** Geschriebene Eintrags-Pfade. */
  written: string[];
  /** Extrahierte Einträge (vor dem Schreiben). */
  extracted: ExtractedEntry[];
  /** Regenerierter Index (nur wenn regenerateIndex). */
  index?: MemoryIndex;
}