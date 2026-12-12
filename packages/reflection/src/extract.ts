// SPDX-License-Identifier: LicenseRef-Augmentares-MIT-Resale-1.0
// Deterministischer Marker-Extraktor (STOPGAP, kein LLM).
//
// Erkennt explizite Memory-Marker in Transkript-Zeilen:
//   memory: <name> | <type> | <description> [| tags: a, b, c]
//   remember: <description>            (Name aus Beschreibung slugt, type=experience)
//
// Der LLM-Extraktor (nächster Schritt) ersetzt dieses Interface 1:1 — die Pipeline
// (reflect.ts) bleibt unverändert. Bis dahin genügt es, die Pipeline + das Schreiben
// + Index-Regeneration end-to-end nachweisbar zu machen.

import type { MemoryType } from '@augmentares/memory';
import type { ExtractedEntry, Extractor, TranscriptMessage } from './types.js';

const MEMORY_LINE = /^memory:\s*(.+)$/i;
const REMEMBER_LINE = /^remember:\s*(.+)$/i;
const VALID_TYPES = new Set<string>(['fact', 'preference', 'experience', 'decision']);

function slugify(text: string): string {
  const slug = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return slug.length > 0 ? slug : 'entry';
}

function parseTags(rest: string): string[] | undefined {
  const m = rest.match(/\|\s*tags:\s*([^|]+)$/i);
  if (m === null) return undefined;
  const tags = m[1]
    .split(',')
    .map((t) => t.trim())
    .filter((t) => t.length > 0);
  return tags.length > 0 ? tags : undefined;
}

export function createMarkerExtractor(): Extractor {
  return async (transcript: TranscriptMessage[]): Promise<ExtractedEntry[]> => {
    const entries: ExtractedEntry[] = [];
    for (const msg of transcript) {
      for (const rawLine of msg.content.split('\n')) {
        const line = rawLine.trim();

        const mem = line.match(MEMORY_LINE);
        if (mem !== null) {
          const withoutTags = line.replace(MEMORY_LINE, '$1').replace(/\|\s*tags:[^|]+$/i, '');
          const parts = withoutTags.split('|').map((p) => p.trim());
          const name = parts[0];
          const type = (VALID_TYPES.has(parts[1]) ? parts[1] : 'experience') as MemoryType;
          const description = parts[2] ?? name;
          const tags = parseTags(line);
          entries.push({ name, description, type, body: description, ...(tags ? { tags } : {}) });
          continue;
        }

        const rem = line.match(REMEMBER_LINE);
        if (rem !== null) {
          const description = rem[1].trim();
          entries.push({ name: slugify(description), description, type: 'experience', body: description });
        }
      }
    }
    return entries;
  };
}