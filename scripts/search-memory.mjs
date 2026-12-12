#!/usr/bin/env node
// SPDX-License-Identifier: LicenseRef-Augmentares-MIT-Resale-1.0
// Layer-1-Memory-Suche: deterministische FS-Suche über name/description/tags/body.
// Keine Vektoren, kein Daemon (Plan: Layer 1 = FS-Index + grep; Layer 2 = opt-in Adapter).
//
//   node scripts/search-memory.mjs --query "roll back" [--cwd <dir>] [--scope project,user]
//                                  [--type decision] [--limit 20] [--home <augmentares-home>] [--json]
//
// Leere Query = List-Modus (alle Einträge bis --limit).

import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const { resolveRoots, scanRoots, searchEntries } = await import(
  join(REPO, 'packages', 'memory', 'dist', 'index.js')
);

const args = process.argv.slice(2);
function arg(name, def) {
  const inline = args.find((a) => a.startsWith(`--${name}=`));
  if (inline !== undefined) return inline.slice(`--${name}=`.length);
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : def;
}

const query = arg('query', '');
const cwd = arg('cwd', process.cwd());
if (args.includes('--home')) process.env.AUGMENTARES_HOME = arg('home', '');
const scopeArg = arg('scope', '');
const typeArg = arg('type', '');
const limit = parseInt(arg('limit', '20'), 10);
const asJson = args.includes('--json');

const roots = resolveRoots(cwd);
const { entries } = await scanRoots(roots, { onWarning: (w) => console.warn(`warn: ${w}`) });
const hits = await searchEntries(entries, {
  query,
  limit,
  ...(scopeArg ? { scopes: scopeArg.split(',').map((s) => s.trim()) } : {}),
  ...(typeArg ? { types: typeArg.split(',').map((t) => t.trim()) } : {}),
});

if (asJson) {
  console.log(JSON.stringify(hits, null, 2));
} else if (hits.length === 0) {
  console.log(`no hits for "${query}"`);
} else {
  for (const h of hits) {
    console.log(`${h.entry.scope.padEnd(7)} ${h.entry.name.padEnd(28)} [${h.entry.type}] — ${h.entry.description}`);
    if (h.snippet) console.log(`        …${h.snippet}…`);
  }
  console.log(`\n${hits.length} hit(s)`);
}