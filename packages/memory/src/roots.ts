// SPDX-License-Identifier: LicenseRef-Augmentares-MIT-Resale-1.0
// Root-Auflösung: global/user (~/.augmentares) + projekt (<projectRoot>/.augmentares).
// Projekterkennung wie dsh-skill-filesystem: nächster `.git`-Vorfahre, sonst cwd.

import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { existsSync } from 'node:fs';
import type { MemoryScope } from './types.js';

/** Aufgelöste Memory-Roots für einen Workspace (parallele Dimensionen). */
export interface MemoryRoots {
  /** Geteiltes Wissen für alle (z. B. `~/.augmentares/global`). */
  global: string;
  /** User-Vorlieben + privates Wissen (z. B. `~/.augmentares/user`). */
  user: string;
  /** Projekt-Wissen (z. B. `<projectRoot>/.augmentares`). */
  project: string;
  /** Vom cwd ermittelter Projekt-Root (nächster `.git`-Vorfahre, sonst cwd). */
  projectRoot: string;
  /** Scope → Root-Pfad (bequeme Karte für Scan/Mount). */
  byScope: Record<MemoryScope, string>;
}

/** Augmentares-Home: `$AUGMENTARES_HOME` oder `~/.augmentares`. */
export function augmentaresHome(): string {
  const env = process.env.AUGMENTARES_HOME;
  return env !== undefined && env.length > 0 ? resolve(env) : join(homedir(), '.augmentares');
}

/**
 * Projekt-Root = nächster Vorfahre mit `.git`, sonst der cwd selbst.
 * Spiegelt die dsh-skill-filesystem-Projekterkennung (nächster `.git`-Vorfahre).
 * @param cwd - Startverzeichnis.
 */
export function findProjectRoot(cwd: string): string {
  let dir = resolve(cwd);
  for (;;) {
    if (existsSync(join(dir, '.git'))) return dir;
    const parent = dirname(dir);
    if (parent === dir) break; // Dateisystem-Root erreicht
    dir = parent;
  }
  return resolve(cwd);
}

/**
 * Alle drei parallelen Memory-Roots für einen Workspace auflösen.
 * @param cwd - Projektverzeichnis; Default `process.cwd()`.
 */
export function resolveRoots(cwd: string = process.cwd()): MemoryRoots {
  const home = augmentaresHome();
  const projectRoot = findProjectRoot(cwd);
  const global = join(home, 'global');
  const user = join(home, 'user');
  const project = join(projectRoot, '.augmentares');
  return {
    global,
    user,
    project,
    projectRoot,
    byScope: { global, user, project },
  };
}