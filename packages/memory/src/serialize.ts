// SPDX-License-Identifier: LicenseRef-Augmentares-MIT-Resale-1.0
// Serialisierung + Schreiben von Memory-Einträgen — Symmetrie zu parse.ts.
// Ein Eintrag = eine `*.md` mit YAML-Frontmatter (docs/memory-standard.md).

import { join } from 'node:path';
import { stringify } from 'yaml';
import { writeTextAtomic } from './atomic.js';
import type { MemoryFrontmatter } from './types.js';

/**
 * Serialisiert einen Eintrag zurück in das `*.md`-Format (Frontmatter + Body).
 * Nur gesetzte Felder landen im Frontmatter (keine `undefined`-Keys).
 */
export function serializeEntry(frontmatter: MemoryFrontmatter, body: string): string {
  const fm: Record<string, unknown> = {
    name: frontmatter.name,
    description: frontmatter.description,
    type: frontmatter.type,
  };
  if (frontmatter.scope !== undefined) fm.scope = frontmatter.scope;
  if (frontmatter.tags !== undefined) fm.tags = frontmatter.tags;
  if (frontmatter.created !== undefined) fm.created = frontmatter.created;
  if (frontmatter.promoted !== undefined) fm.promoted = frontmatter.promoted;
  if (frontmatter.globalId !== undefined) fm.globalId = frontmatter.globalId;
  if (frontmatter.version !== undefined) fm.version = frontmatter.version;
  if (frontmatter.whenToUse !== undefined) fm.whenToUse = frontmatter.whenToUse;
  return `---\n${stringify(fm)}---\n\n${body.trim()}\n`;
}

/**
 * Schreibt einen Eintrag als `<dir>/<name>.md`.
 * Atomic (Temp + rename): ein Crash mitten im Write hinterlässt den alten Eintrag
 * statt einer halben Frontmatter-Datei.
 * @returns den geschriebenen Pfad.
 */
export async function writeEntry(dir: string, frontmatter: MemoryFrontmatter, body: string): Promise<string> {
  const path = join(dir, `${frontmatter.name}.md`);
  await writeTextAtomic(path, serializeEntry(frontmatter, body));
  return path;
}