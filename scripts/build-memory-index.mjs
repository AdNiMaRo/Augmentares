#!/usr/bin/env node
// SPDX-License-Identifier: LicenseRef-Augmentares-MIT-Resale-1.0
// Abgeleiteten Memory-Index bauen (Plan-Regel 2: Build-Artefakt, niemals Hand-Pflege).
// Scannt die parallelen Roots (global/user/projekt), projiziert auf kompakte Zeilen,
// sortiert nach Specificity (projekt > user > global), schreibt JSON.
//
//   node scripts/build-memory-index.mjs [--cwd <dir>] [--out <file>] [--home <augmentares-home>]
//
// Default --out: <augmentares-home>/memory-index.json

import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const { resolveRoots, scanRoots, buildIndex, writeIndex, augmentaresHome } = await import(
  join(REPO, 'packages', 'memory', 'dist', 'index.js')
);

const args = process.argv.slice(2);
function arg(name, def) {
  const inline = args.find((a) => a.startsWith(`--${name}=`));
  if (inline !== undefined) return inline.slice(`--${name}=`.length);
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : def;
}

const cwd = arg('cwd', process.cwd());
if (args.includes('--home')) process.env.AUGMENTARES_HOME = arg('home', '');
const out = arg('out', join(augmentaresHome(), 'memory-index.json'));

const roots = resolveRoots(cwd);
const { entries, warnings } = await scanRoots(roots, { onWarning: (w) => console.warn(`warn: ${w}`) });
const index = buildIndex(entries);
await writeIndex(index, out);

console.log(`index: ${index.entries.length} entries (project/user/global) -> ${out}`);
if (warnings.length > 0) console.log(`warnings: ${warnings.length} (siehe oben)`);