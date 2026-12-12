// SPDX-License-Identifier: LicenseRef-Augmentares-MIT-Resale-1.0
// Memory-Roots scannen → Einträge. Scope ist maßgeblich vom Root; Frontmatter-`scope`
// muss stimmen (sonst Warnung). Dubletten innerhalb eines Roots: erster gewinnt + Warnung.

import { readdir, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { MemoryEntry, MemoryScope } from './types.js';
import { MemoryParseError, parseMemoryFile } from './parse.js';
import type { MemoryRoots } from './roots.js';

export interface ScanOptions {
  /** Welche Scopes gescannt werden; Default alle drei (parallele Dimensionen). */
  scopes?: MemoryScope[];
  /** Warnungen einsammeln (Dubletten, Parse-Fehler) statt zuwerfen. */
  onWarning?: (warning: string) => void;
  /** Beim ersten Parse-Fehler werfen (Default: einsammeln + weitermachen). */
  strict?: boolean;
}

export interface ScanResult {
  entries: MemoryEntry[];
  warnings: string[];
}

/** `*.md`-Dateien eines Roots listen (sortiert); fehlender Root = keine Einträge. */
async function listMarkdownFiles(dir: string): Promise<string[]> {
  let names: string[];
  try {
    names = await readdir(dir);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
  return names
    .filter(name => name.endsWith('.md'))
    .sort()
    .map(name => join(dir, name));
}

/**
 * Memory-Roots auf Einträge scannen.
 * Scope kommt maßgeblich vom Root; ein abweichendes Frontmatter-`scope` ist eine Warnung.
 * @param roots - Aufgelöste Roots (siehe `resolveRoots`).
 * @param options - Scan-Optionen (Scopes-Subset, Warnungs-Handler, strict).
 */
export async function scanRoots(roots: MemoryRoots, options: ScanOptions = {}): Promise<ScanResult> {
  const scopes = options.scopes ?? ['global', 'user', 'project'];
  const entries: MemoryEntry[] = [];
  const warnings: string[] = [];
  const warn = (warning: string): void => {
    warnings.push(warning);
    options.onWarning?.(warning);
  };
  for (const scope of scopes) {
    const dir = roots.byScope[scope];
    const files = await listMarkdownFiles(dir);
    const seen = new Set<string>();
    for (const file of files) {
      let raw: string;
      try {
        raw = await readFile(file, 'utf8');
      } catch (error) {
        warn(`could not read ${file}: ${(error as Error).message}`);
        continue;
      }
      let parsed;
      try {
        parsed = parseMemoryFile(raw, file);
      } catch (error) {
        if (error instanceof MemoryParseError) {
          if (options.strict === true) throw error;
          warn(`${error.path}: ${error.message}`);
          continue;
        }
        throw error;
      }
      const { frontmatter, body } = parsed;
      if (frontmatter.scope !== undefined && frontmatter.scope !== scope) {
        warn(`${file}: frontmatter scope "${frontmatter.scope}" disagrees with root scope "${scope}"; using root`);
      }
      if (seen.has(frontmatter.name)) {
        warn(`${file}: duplicate name "${frontmatter.name}" within scope "${scope}"; first wins`);
        continue;
      }
      seen.add(frontmatter.name);
      entries.push({
        frontmatter: { ...frontmatter, scope },
        body,
        path: resolve(file),
        scope,
      });
    }
  }
  return { entries, warnings };
}