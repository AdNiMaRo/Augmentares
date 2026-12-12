#!/usr/bin/env node
// SPDX-License-Identifier: LicenseRef-Augmentares-MIT-Resale-1.0
// Unit-Tests für das @augmentares/memory-Substrat (parse/scan/index/search/promotion).
// Fixtures liegen in einem Temp-Verzeichnis (.e2e-tmp/, gitignoret). Deterministisch,
// keine Modell-Aufrufe — assertions sind strukturell.
//
//   node scripts/test-memory.mjs

import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const MEM_DIST = join(REPO, 'packages', 'memory', 'dist', 'index.js');
const TMP_BASE = join(REPO, '.e2e-tmp');

const {
  resolveRoots,
  findProjectRoot,
  parseMemoryFile,
  MemoryParseError,
  scanRoots,
  buildIndex,
  searchEntries,
  findPromotionCandidates,
} = await import(MEM_DIST);

let passed = 0;
let failed = 0;
const failures = [];
async function test(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`  ok   ${name}`);
  } catch (error) {
    failed += 1;
    failures.push(name);
    console.log(`  FAIL ${name}`);
    console.log(`       ${error.message}`);
  }
}

function tmpRoot(prefix) {
  mkdirSync(TMP_BASE, { recursive: true });
  return mkdtempSync(join(TMP_BASE, `${prefix}-`));
}

function writeEntry(dir, file, fm, body = 'Body.') {
  mkdirSync(dir, { recursive: true });
  const lines = Object.entries(fm).map(([k, v]) => {
    if (Array.isArray(v)) return `${k}: [${v.map((x) => JSON.stringify(x)).join(', ')}]`;
    if (typeof v === 'boolean') return `${k}: ${v}`;
    return `${k}: ${JSON.stringify(v)}`;
  });
  writeFileSync(join(dir, file), `---\n${lines.join('\n')}\n---\n\n${body}\n`);
}

// ---- Fixture-Baum -------------------------------------------------------------
const home = tmpRoot('mem-home');
const globalDir = join(home, 'global');
const userDir = join(home, 'user');
const projectA = tmpRoot('mem-projA');
const projectB = tmpRoot('mem-projB');
const projectPromoted = tmpRoot('mem-promoted');
for (const p of [projectA, projectB, projectPromoted]) mkdirSync(join(p, '.git'), { recursive: true });

writeEntry(globalDir, 'git-convention.md', { name: 'git-convention', description: 'Commit message convention', type: 'fact', scope: 'global', tags: ['git'], created: '2026-11-01' }, 'Use conventional commits.');
writeEntry(userDir, 'editor-preference.md', { name: 'editor-preference', description: 'Preferred editor', type: 'preference', scope: 'user', tags: ['editor'] }, 'I prefer neovim.');
writeEntry(join(projectA, '.augmentares'), 'deploy-rollback.md', { name: 'deploy-rollback', description: 'How to roll back a deploy', type: 'decision', scope: 'project', tags: ['deploy'] }, 'Roll back via helm rollback.');
writeEntry(join(projectB, '.augmentares'), 'secret-sauce.md', { name: 'secret-sauce', description: 'Project B secret', type: 'fact', scope: 'project', tags: ['b'] }, 'Project B only.');
writeEntry(join(projectPromoted, '.augmentares'), 'already-promoted.md', { name: 'already-promoted', description: 'Already promoted', type: 'fact', scope: 'project', promoted: true }, 'Nothing to do.');

process.env.AUGMENTARES_HOME = home;

// ---- Tests --------------------------------------------------------------------
console.log('parse:');
await test('parses valid entry', () => {
  const raw = '---\nname: foo\ndescription: bar\ntype: fact\n---\n\nBody.';
  const { frontmatter, body } = parseMemoryFile(raw, 'test.md');
  assert.equal(frontmatter.name, 'foo');
  assert.equal(frontmatter.type, 'fact');
  assert.equal(body, 'Body.');
});
await test('rejects missing frontmatter', () => {
  assert.throws(() => parseMemoryFile('no frontmatter here', 'test.md'), MemoryParseError);
});
await test('rejects invalid type', () => {
  const raw = '---\nname: foo\ndescription: bar\ntype: bogus\n---\n';
  assert.throws(() => parseMemoryFile(raw, 'test.md'), /invalid "type"/);
});
await test('rejects non-kebab name', () => {
  const raw = '---\nname: Foo_Bar\ndescription: bar\ntype: fact\n---\n';
  assert.throws(() => parseMemoryFile(raw, 'test.md'), /kebab-case/);
});
await test('rejects empty description', () => {
  const raw = '---\nname: foo\ndescription: ""\ntype: fact\n---\n';
  assert.throws(() => parseMemoryFile(raw, 'test.md'), /description/);
});

console.log('roots:');
await test('findProjectRoot stops at .git', () => {
  assert.equal(resolve(findProjectRoot(projectA)), resolve(projectA));
});
await test('resolveRoots maps parallel scopes', () => {
  const roots = resolveRoots(projectA);
  assert.equal(roots.global, globalDir);
  assert.equal(roots.user, userDir);
  assert.equal(roots.project, join(projectA, '.augmentares'));
});

console.log('scan + isolation:');
const rootsA = resolveRoots(projectA);
const scanA = await scanRoots(rootsA);
await test('scans global + user + project A', () => {
  const names = scanA.entries.map((e) => e.frontmatter.name).sort();
  assert.deepEqual(names, ['deploy-rollback', 'editor-preference', 'git-convention']);
});
await test('isolates foreign project B', () => {
  const names = scanA.entries.map((e) => e.frontmatter.name);
  assert.ok(!names.includes('secret-sauce'), 'project B entry must not leak into project A');
});
await test('derives scope from root', () => {
  const git = scanA.entries.find((e) => e.frontmatter.name === 'git-convention');
  const deploy = scanA.entries.find((e) => e.frontmatter.name === 'deploy-rollback');
  assert.equal(git.scope, 'global');
  assert.equal(deploy.scope, 'project');
});
await test('warns on scope/root disagreement', async () => {
  const bad = tmpRoot('mem-badscope');
  mkdirSync(join(bad, '.git'), { recursive: true });
  writeEntry(join(bad, '.augmentares'), 'mismatch.md', { name: 'mismatch', description: 'x', type: 'fact', scope: 'global' }, 'y');
  const warnings = [];
  await scanRoots(resolveRoots(bad), { onWarning: (w) => warnings.push(w) });
  assert.ok(warnings.some((w) => w.includes('disagrees')), 'expected scope-mismatch warning');
  rmSync(bad, { recursive: true, force: true });
});

console.log('index:');
const index = buildIndex(scanA.entries);
await test('index sorted by specificity then name', () => {
  const scopes = index.entries.map((e) => e.scope);
  assert.equal(scopes[0], 'project');
  assert.equal(scopes[scopes.length - 1], 'global');
});
await test('index is a derived artifact (has generated timestamp)', () => {
  assert.ok(typeof index.generated === 'string' && index.generated.length > 0);
});

console.log('search (Layer 1):');
await test('search matches description', async () => {
  const hits = await searchEntries(scanA.entries, { query: 'roll back' });
  assert.ok(hits.some((h) => h.entry.name === 'deploy-rollback'));
});
await test('search matches tag', async () => {
  const hits = await searchEntries(scanA.entries, { query: 'editor' });
  assert.ok(hits.some((h) => h.entry.name === 'editor-preference'));
});
await test('search scoped to project only', async () => {
  const hits = await searchEntries(scanA.entries, { query: '', scopes: ['project'], limit: 50 });
  assert.ok(hits.length > 0);
  assert.ok(hits.every((h) => h.entry.scope === 'project'));
});
await test('empty query lists all (limit honored)', async () => {
  const hits = await searchEntries(scanA.entries, { query: '', limit: 100 });
  assert.equal(hits.length, 3);
});
await test('body match yields snippet', async () => {
  const hits = await searchEntries(scanA.entries, { query: 'helm rollback' });
  const hit = hits.find((h) => h.entry.name === 'deploy-rollback');
  assert.ok(hit && hit.matched.includes('body'));
  assert.ok(hit && typeof hit.snippet === 'string' && hit.snippet.includes('helm'));
});

console.log('promotion:');
await test('finds unpromoted project entries as candidates', () => {
  const candidates = findPromotionCandidates(scanA.entries);
  assert.ok(candidates.some((c) => c.frontmatter.name === 'deploy-rollback'));
  assert.ok(candidates.every((c) => c.scope === 'project'));
});
await test('excludes already-promoted entries', async () => {
  const scan = await scanRoots(resolveRoots(projectPromoted));
  const candidates = findPromotionCandidates(scan.entries);
  assert.equal(candidates.length, 0);
});

// ---- Cleanup ------------------------------------------------------------------
for (const dir of [home, projectA, projectB, projectPromoted]) {
  rmSync(dir, { recursive: true, force: true });
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) {
  console.log(`Failed: ${failures.join(', ')}`);
  process.exit(1);
}