// SPDX-License-Identifier: LicenseRef-Augmentares-MIT-Resale-1.0
// Layer-1-Retrieval: deterministische FS-Suche über Memory-Einträge
// (name/description/tags/body). Keine Vektoren, kein Daemon — wie im Plan:
// Layer 1 = FS-Index + grep. Layer 2 (Vektor) ist ein opt-in Adapter (ADR-0003).

import type { MemoryEntry, MemorySearchHit, MemoryScope, MemoryType } from './types.js';

export interface SearchOptions {
  /** Query (case-insensitive). Leer = alle Einträge (List-Modus). */
  query: string;
  /** Max. Treffer (Default 20). */
  limit?: number;
  /** Auf Scopes beschränken. */
  scopes?: MemoryScope[];
  /** Auf Typen beschränken. */
  types?: MemoryType[];
  /** Body-Snippets bei Body-Treffer anhängen (Default: ja). */
  snippets?: boolean;
}

function includes(haystack: string, needle: string): boolean {
  return haystack.toLowerCase().includes(needle.toLowerCase());
}

/** Kurzer Snippet um den ersten Body-Treffer (Whitespace-normalisiert). */
function snippetAround(body: string, query: string, radius = 80): string {
  const idx = body.toLowerCase().indexOf(query.toLowerCase());
  if (idx < 0) return '';
  const start = Math.max(0, idx - radius);
  const end = Math.min(body.length, idx + query.length + radius);
  const prefix = start > 0 ? '…' : '';
  const suffix = end < body.length ? '…' : '';
  return `${prefix}${body.slice(start, end).replace(/\s+/g, ' ').trim()}${suffix}`;
}

/**
 * Layer-1-Suche: deterministische Substring-Matches über Index-Felder (+ Body).
 * Leere Query gibt alle Einträge (bis `limit`) zurück — List-Modus.
 * @param entries - Gescannte Einträge.
 * @param options - Suchoptionen.
 */
export async function searchEntries(entries: MemoryEntry[], options: SearchOptions): Promise<MemorySearchHit[]> {
  const query = options.query.trim();
  // limit 0 ist eine gültige Anfrage ("gib nichts zurück"), nicht "Default nehmen".
  const limit = options.limit ?? 20;
  if (limit <= 0) return [];
  const wantSnippets = options.snippets !== false;
  const hits: MemorySearchHit[] = [];
  for (const entry of entries) {
    if (options.scopes !== undefined && !options.scopes.includes(entry.scope)) continue;
    if (options.types !== undefined && !options.types.includes(entry.frontmatter.type)) continue;
    const fm = entry.frontmatter;
    const matched: MemorySearchHit['matched'] = [];
    let snippet: string | undefined;
    if (query === '') {
      matched.push('name');
    } else {
      if (includes(fm.name, query)) matched.push('name');
      if (includes(fm.description, query)) matched.push('description');
      if (fm.tags?.some(tag => includes(tag, query))) matched.push('tags');
      // Body wird immer geprüft — `snippets: false` dämpft nur den Auszug,
      // nicht den Treffer. (Vorher fiel der Body-Match mit weg.)
      if (includes(entry.body, query)) {
        matched.push('body');
        if (wantSnippets) snippet = snippetAround(entry.body, query);
      }
    }
    if (matched.length === 0) continue;
    hits.push({
      entry: {
        name: fm.name,
        description: fm.description,
        type: fm.type,
        scope: entry.scope,
        tags: fm.tags ?? [],
        path: entry.path,
      },
      matched,
      ...(snippet !== undefined ? { snippet } : {}),
    });
    if (hits.length >= limit) break;
  }
  return hits;
}