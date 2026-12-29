// SPDX-License-Identifier: LicenseRef-Augmentares-MIT-Resale-1.0
// Scan-Cache für die Memory-Roots.
//
// Vorher: jedes `search_memory` und jede Skills-Listen-Runde lieferte
// resolveRoots() + scanRoots() — also readdir über drei Roots, jedes `*.md` gelesen
// und jedes Frontmatter neu geparst. Suchen und Skill-Listing laufen pro Turn; das ist
// der größte Performance-Hebel im Substrat.
//
// Strategie: gemerkte (mtimeMs, size) je Datei. Ein Call prüft nur die Verzeichnis-
// einträge gegen den Cache; wirklich gelesen wird, was neu oder anders ist. Nicht mehr
// vorhandene Dateien fallen aus dem Cache. Solange sich nichts ändert, kostet ein
// Suchaufruf drei readdirs + N×stat statt N×(readFile + YAML-Parse).
//
// Prozesslokal by design — der Cache lebt im Plugin, nicht auf dem Datenträger.
// Die Einträge werden von `scan()` aus nie abgeändert (search/promotion/index lesen),
// wer sie verändernd benutzt, kopiert sie selbst.

import { readFile, readdir, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { MemoryEntry, MemoryScope } from './types.js';
import { MemoryParseError, parseMemoryFile } from './parse.js';
import type { MemoryRoots } from './roots.js';

/** Je Datei gemerkter Zustand. */
interface FileStamp {
  mtimeMs: number;
  size: number;
  /** Geparster Eintrag; undefined = Lesefehler/Parse-Fehler (Warnung liegt im Root). */
  entry: MemoryEntry | undefined;
}

/** Je Root gemerkter Stand. */
interface RootStamp {
  /** Dateiname → gemerkter Zustand (Einfüge-Reihenfolge = Sortierung, "first wins"). */
  files: Map<string, FileStamp>;
  /** Gesehene Eintrags-Namen in Dateireihenfolge (Dubletten-Entscheidung, persistiert). */
  seenNames: string[];
}

export interface ScanCacheOptions {
  /** Welche Scopes gescannt werden; Default alle drei. */
  scopes?: MemoryScope[];
  /** Warnungen einsammeln statt zuwerfen. */
  onWarning?: (warning: string) => void;
  /** Beim ersten Parse-Fehler werfen. */
  strict?: boolean;
}

export interface CachedScanResult {
  entries: MemoryEntry[];
  warnings: string[];
  /** Wie viele Dateien seit dem letzten Call neu gelesen werden mussten. */
  rescanned: number;
}

/** `*.md`-Namen eines Verzeichnisses (sortiert); fehlendes Verzeichnis = []. */
async function listMarkdownNames(dir: string): Promise<string[] | undefined> {
  let names: string[];
  try {
    names = await readdir(dir);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
  return names.filter(name => name.endsWith('.md')).sort();
}

/**
 * Inkrementeller Scan über (mtimeMs, size).
 *
 * Eine Datei wird nur neu gelesen, wenn sie dazugekommen ist oder sich
 * mtime/size geändert hat. Gescannt wird Root für Root, Dateien parallel.
 */
export class MemoryScanCache {
  private readonly byScope = new Map<string, RootStamp>();
  private readonly scopes: MemoryScope[];

  constructor(options: ScanCacheOptions = {}) {
    this.scopes = options.scopes ?? ['global', 'user', 'project'];
  }

  /** Roots scannen — nur was sich seit dem letzten Aufruf geändert hat. */
  async scan(roots: MemoryRoots, options: ScanCacheOptions = {}): Promise<CachedScanResult> {
    const scopes = options.scopes ?? this.scopes;
    const entries: MemoryEntry[] = [];
    const warnings: string[] = [];
    let rescanned = 0;
    for (const scope of scopes) {
      const dir = resolve(roots.byScope[scope]);
      const stamp: RootStamp = this.byScope.get(dir) ?? { files: new Map(), seenNames: [] };
      const names = await listMarkdownNames(dir);
      if (names === undefined) continue;
      const scopeWarnings: string[] = [];
      const live = new Set<string>();
      // Nur geänderte Dateien arbeiten; der Rest kommt aus dem Cache. Die
      // Endreihenfolge ergibt sich aus den sortierten Dateinamen.
      const touched = await Promise.all(
        names.map(async (name) => {
          const file = join(dir, name);
          live.add(name);
          let info;
          try {
            info = await stat(file);
          } catch (error) {
            // zwischen readdir und stat verschwunden — wie eine Nicht-Datei behandeln.
            if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { name, file, changed: true as const, info: undefined };
            throw error;
          }
          const known = stamp.files.get(name);
          const changed = known === undefined || known.mtimeMs !== info.mtimeMs || known.size !== info.size;
          return { name, file, changed, info };
        }),
      );
      rescanned += touched.filter(item => item.changed).length;
      for (const item of touched) {
        if (!item.changed) continue;
        if (item.info === undefined) {
          // Datei zwischen readdir und stat verschwunden: auch ihr gemerkter
          // Name fällt aus seenNames, sonst würde ein späteres Erscheinen
          // derselben Datei als Dublette gelten.
          const stale = stamp.files.get(item.name)?.entry;
          if (stale !== undefined) {
            const idx = stamp.seenNames.indexOf(stale.frontmatter.name);
            if (idx >= 0) stamp.seenNames.splice(idx, 1);
          }
          stamp.files.delete(item.name);
          continue;
        }
        // Neulesen: der bisher gemerkte Name dieser Datei zählt nicht mehr
        // als Dublette — sonst meldet der Cache sich selbst.
        const previous = stamp.files.get(item.name)?.entry;
        if (previous !== undefined) {
          const idx = stamp.seenNames.indexOf(previous.frontmatter.name);
          if (idx >= 0) stamp.seenNames.splice(idx, 1);
        }
        const entry = await this.readEntry(item.file, item.name, scope, stamp.seenNames, scopeWarnings, options);
        stamp.files.set(item.name, { mtimeMs: item.info.mtimeMs, size: item.info.size, entry });
      }
      for (const name of names) {
        const known = stamp.files.get(name);
        if (known?.entry !== undefined) entries.push(known.entry);
      }
      for (const name of [...stamp.files.keys()]) {
        if (!live.has(name)) {
          const stale = stamp.files.get(name)?.entry;
          if (stale !== undefined) {
            const idx = stamp.seenNames.indexOf(stale.frontmatter.name);
            if (idx >= 0) stamp.seenNames.splice(idx, 1);
          }
          stamp.files.delete(name);
        }
      }
      this.byScope.set(dir, stamp);
      for (const warning of scopeWarnings) {
        warnings.push(warning);
        options.onWarning?.(warning);
      }
    }
    return { entries, warnings, rescanned };
  }

  /**
   * Eine Datei lesen + parsen. Scope-Abweichung + Dubletten wie im platten Scan
   * (`seenNames` ist der gemerkte Stand des Roots, Dubletten-Entscheidung bleibt).
   */
  private async readEntry(
    file: string,
    name: string,
    scope: MemoryScope,
    seenNames: string[],
    warnings: string[],
    options: ScanCacheOptions,
  ): Promise<MemoryEntry | undefined> {
    let raw: string;
    try {
      raw = await readFile(file, 'utf8');
    } catch (error) {
      warnings.push(`could not read ${file}: ${(error as Error).message}`);
      return undefined;
    }
    let parsed;
    try {
      parsed = parseMemoryFile(raw, file);
    } catch (error) {
      if (error instanceof MemoryParseError) {
        if (options.strict === true) throw error;
        warnings.push(`${error.path}: ${error.message}`);
        return undefined;
      }
      throw error;
    }
    const { frontmatter, body } = parsed;
    if (frontmatter.scope !== undefined && frontmatter.scope !== scope) {
      warnings.push(`${file}: frontmatter scope "${frontmatter.scope}" disagrees with root scope "${scope}"; using root`);
    }
    if (seenNames.includes(frontmatter.name)) {
      warnings.push(`${file}: duplicate name "${frontmatter.name}" within scope "${scope}"; first wins`);
      return undefined;
    }
    seenNames.push(frontmatter.name);
    return {
      frontmatter: { ...frontmatter, scope },
      body,
      path: file,
      scope,
    };
  }

  /** Gemerkten Stand eines Roots (oder aller Roots, ohne Pfad) verwerfen. */
  invalidate(dir?: string): void {
    if (dir === undefined) {
      this.byScope.clear();
      return;
    }
    this.byScope.delete(resolve(dir));
  }

  /** Anzahl gemerkter Dateien (Tests/Beobachtbarkeit). */
  get size(): number {
    let total = 0;
    for (const stamp of this.byScope.values()) total += stamp.files.size;
    return total;
  }
}

/**
 * Cache-Fassade: ein Cache je Roots-Set, geteilt von Tool und Skills-Provider.
 * Schlüssel ist der Projekt-Root (die global/user-Roots hängen am Home) plus
 * Scopes-Subset.
 */
const caches = new Map<string, MemoryScanCache>();

/** Geteilten Cache für eine Root-Auflösung holen. */
export function scanCacheFor(roots: MemoryRoots, scopes?: MemoryScope[]): MemoryScanCache {
  const key = `${roots.projectRoot}\u0000${scopes?.join(',') ?? 'all'}`;
  let cache = caches.get(key);
  if (cache === undefined) {
    cache = new MemoryScanCache(scopes !== undefined ? { scopes } : {});
    caches.set(key, cache);
  }
  return cache;
}

/**
 * roots.byScope eines Verzeichnisses verwerfen — z. B. nach einer Reflexion, die
 * Einträge geschrieben hat. Deckt global/user/project desselben Sets ab.
 */
export function invalidateScanCaches(dir: string): void {
  for (const cache of caches.values()) cache.invalidate(dir);
}

/** Alle Caches verwerfen (Tests). */
export function clearScanCaches(): void {
  caches.clear();
}