// SPDX-License-Identifier: LicenseRef-Augmentares-MIT-Resale-1.0
// Abgeleiteter Memory-Index (Build-Artefakt; Plan-Regel 2: niemals Hand-Pflege).
// Wird durch Build/Reflexion regeneriert — nie von Hand editiert.

import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { SCOPE_SPECIFICITY, type MemoryEntry, type MemoryIndex, type MemoryIndexEntry } from './types.js';

/** Gescannte Einträge auf eine kompakte Index-Zeile projezieren. */
export function toIndexEntry(entry: MemoryEntry): MemoryIndexEntry {
  return {
    name: entry.frontmatter.name,
    description: entry.frontmatter.description,
    type: entry.frontmatter.type,
    scope: entry.scope,
    tags: entry.frontmatter.tags ?? [],
    path: entry.path,
  };
}

/**
 * Abgeleiteten Index aus Einträgen bauen.
 * Sortierung: Specificity (projekt > user > global), dann Name — so liegt beim
 * Lesen die gewinnreichste Scope-Stufe vorne.
 * @param entries - Gescannte Einträge.
 * @param now - Generierungs-Zeitstempel (Default: jetzt).
 */
export function buildIndex(entries: MemoryEntry[], now: Date = new Date()): MemoryIndex {
  const indexEntries = entries
    .map(toIndexEntry)
    .sort(
      (a, b) =>
        SCOPE_SPECIFICITY[a.scope] - SCOPE_SPECIFICITY[b.scope] ||
        a.name.localeCompare(b.name),
    );
  return { generated: now.toISOString(), entries: indexEntries };
}

/** Index-JSON schreiben (Parent-Verzeichnisse werden angelegt). */
export async function writeIndex(index: MemoryIndex, outPath: string): Promise<void> {
  await mkdir(dirname(outPath), { recursive: true });
  await writeFile(outPath, `${JSON.stringify(index, null, 2)}\n`, 'utf8');
}