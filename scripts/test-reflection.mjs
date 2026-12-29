// SPDX-License-Identifier: LicenseRef-Augmentares-MIT-Resale-1.0
// test-reflection.mjs — verifies the reflection pipeline end-to-end:
// transcript → (extractor) → written entries → regenerated index.
// Run: node scripts/test-reflection.mjs  (from repo root)
//
// Uses the deterministic marker extractor (stopgap). The LLM extractor (next step)
// plugs into the same Extractor interface — verified here via a custom extractor.

import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, access } from 'node:fs/promises';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

import { reflect, createMarkerExtractor } from '@augmentares/reflection';
import { resolveRoots, scanRoots, searchEntries } from '@augmentares/memory';

const REPO = new URL('..', import.meta.url).pathname;
let pass = 0;
let fail = 0;
function ok(name, cond) {
  if (cond) {
    pass += 1;
    console.log(`  ✓ ${name}`);
  } else {
    fail += 1;
    console.log(`  ✗ ${name}`);
  }
}

async function makeProject() {
  const tmp = await mkdtemp(join(REPO, '.e2e-tmp', 'reflect-'));
  const home = join(tmp, 'home');
  const proj = join(tmp, 'proj');
  await mkdir(join(home, 'global'), { recursive: true });
  await mkdir(proj, { recursive: true });
  execFileSync('git', ['init', '-q'], { cwd: proj });
  process.env.AUGMENTARES_HOME = home;
  return { tmp, home, proj };
}

// --- marker extractor unit ---
console.log('\n[marker extractor]');
{
  const extractor = createMarkerExtractor();
  const transcript = [
    { role: 'user', content: 'memory: deploy-rollback | decision | How to roll back a bad deploy | tags: deploy, helm' },
    { role: 'assistant', content: 'remember: prefer pnpm over npm for this repo' },
    { role: 'user', content: 'no marker here' },
  ];
  const entries = await extractor(transcript);
  ok('extracts memory: + remember: lines', entries.length === 2);
  const dec = entries.find((e) => e.name === 'deploy-rollback');
  ok('memory: entry parsed (name/type/desc/tags)', dec !== undefined && dec.type === 'decision' && dec.description === 'How to roll back a bad deploy' && dec.tags?.includes('helm'));
  const rem = entries.find((e) => e.name === 'prefer-pnpm-over-npm-for-this-repo');
  ok('remember: entry slugified, type=experience', rem !== undefined && rem.type === 'experience');
  ok('non-marker lines ignored', !entries.some((e) => e.name.includes('no-marker') || e.description === 'no marker here'));
}

// --- pipeline end-to-end ---
console.log('\n[reflect pipeline]');
{
  const { tmp, proj } = await makeProject();
  try {
    const roots = resolveRoots(proj);
    const transcript = [
      { role: 'user', content: 'memory: api-retries | decision | Retry 3x with backoff on 5xx | tags: api, resilience' },
      { role: 'assistant', content: 'remember: always run lint before commit' },
    ];
    const indexOut = join(tmp, 'memory-index.json');
    const result = await reflect(transcript, { roots, targetScope: 'project', indexOut });

    ok('wrote 2 entries', result.written.length === 2);
    ok('extracted matches written', result.extracted.length === 2);

    // entries land in the project scope
    await access(join(proj, '.augmentares', 'api-retries.md'));
    ok('api-retries.md written to project root', true);
    await access(join(proj, '.augmentares', 'always-run-lint-before-commit.md'));
    ok('remember entry written (slug name)', true);

    // index regenerated
    await access(indexOut);
    ok('index regenerated', true);
    ok('index has 2 entries', result.index !== undefined && result.index.entries.length === 2);

    // searchable
    const { entries } = await scanRoots(roots);
    const hits = await searchEntries(entries, { query: 'retry' });
    ok('search finds written entry', hits.some((h) => h.entry.name === 'api-retries'));
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
}

// --- custom extractor pluggability (the LLM seam) ---
console.log('\n[custom extractor seam]');
{
  const { tmp, proj } = await makeProject();
  try {
    const roots = resolveRoots(proj);
    const customExtractor = async () => [
      { name: 'llm-extracted-fact', description: 'From a (fake) LLM extractor', type: 'fact', body: 'LLM seam works.' },
    ];
    const result = await reflect([{ role: 'user', content: 'anything' }], {
      roots,
      targetScope: 'global',
      extractor: customExtractor,
      indexOut: join(tmp, 'idx.json'),
    });
    ok('custom extractor used (not marker)', result.written.length === 1 && result.written[0].endsWith('llm-extracted-fact.md'));
    ok('written to global scope', result.written[0].includes(join('home', 'global')));
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
}


// --- Index-Regeneration nur bei Änderungen ---
console.log('\n[index-skip]');
{
  const { tmp, proj } = await makeProject();
  try {
    const roots = resolveRoots(proj);
    const empty = await reflect(
      [{ role: 'user', content: 'nichts merkenswertes' }],
      { roots, targetScope: 'project', indexOut: join(tmp, 'idx-empty.json') },
    );
    ok('kein Treffer → kein Index geschrieben', empty.written.length === 0 && empty.index === undefined);
    await access(join(tmp, 'idx-empty.json')).then(
      () => ok('Index-Datei existiert nicht', false),
      () => ok('Index-Datei existiert nicht', true),
    );
    const forced = await reflect(
      [{ role: 'user', content: 'nichts merkenswertes' }],
      { roots, targetScope: 'project', regenerateIndex: true, indexOut: join(tmp, 'idx-forced.json') },
    );
    ok('regenerateIndex: true erzwingt den Index auch ohne Treffer', forced.index !== undefined);
    await access(join(tmp, 'idx-forced.json'));
    ok('erzwungener Index auf Platte', true);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);