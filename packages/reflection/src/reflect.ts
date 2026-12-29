// SPDX-License-Identifier: LicenseRef-Augmentares-MIT-Resale-1.0
// Reflexions-Pipeline: Transkript → (Extraktor) → Einträge schreiben → Index regenerieren.
//
// Dschungel-rule-konform: der Index wird hier regeneriert (Build-Artefakt), nie Handpflege.
// Die Extraktion ist ausatable; ohne gesetzten Extraktor greift der Marker-Extraktor (Stopgap).

import { join } from 'node:path';
import {
  resolveRoots,
  scanRoots,
  buildIndex,
  writeIndex,
  writeEntry,
  augmentaresHome,
  type MemoryIndex,
} from '@augmentares/memory';
import { createMarkerExtractor } from './extract.js';
import type { ReflectOptions, ReflectResult } from './types.js';

export async function reflect(
  transcript: Array<{ role: string; content: string }>,
  options: ReflectOptions = {},
): Promise<ReflectResult> {
  const extractor = options.extractor ?? createMarkerExtractor();
  const roots = options.roots ?? resolveRoots(options.cwd);
  const targetScope = options.targetScope ?? 'project';

  const extracted = await extractor(transcript, { targetScope });

  const written: string[] = [];
  const seen = new Set<string>();
  for (const entry of extracted) {
    const scope = entry.scope ?? targetScope;
    const dir = roots.byScope[scope];
    if (dir === undefined) {
      options.onWarning?.(`unbekannter Scope "${scope}" — Eintrag "${entry.name}" übersprungen`);
      continue;
    }
    const key = `${scope}/${entry.name}`;
    if (seen.has(key)) {
      options.onWarning?.(`doppelter Eintrag "${key}" — zweiter Writer übersprungen`);
      continue;
    }
    seen.add(key);
    const path = await writeEntry(
      dir,
      {
        name: entry.name,
        description: entry.description,
        type: entry.type,
        ...(entry.tags !== undefined ? { tags: entry.tags } : {}),
        created: new Date().toISOString().slice(0, 10),
      },
      entry.body,
    );
    written.push(path);
  }

  let index: MemoryIndex | undefined;
  if (options.regenerateIndex !== false) {
    // Kein Treffer, kein Grund für einen Voll-Rescan + Index-Neubau: die
    // Reflection läuft am Ende jeder Session, die Roots ändern sich nur hier.
    if (written.length > 0 || options.regenerateIndex === true) {
      const { entries } = await scanRoots(roots, { onWarning: options.onWarning });
      index = buildIndex(entries);
      const out = options.indexOut ?? join(augmentaresHome(), 'memory-index.json');
      await writeIndex(index, out);
    }
  }

  return { written, extracted, ...(index !== undefined ? { index } : {}) };
}