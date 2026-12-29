// SPDX-License-Identifier: LicenseRef-Augmentares-MIT-Resale-1.0
// E2E-Test: Prompt-Bibliothek (Phase 3) — anlegen, holen, listen, revidieren,
// rendern ([Variable]-Templates), Revisions-Historie, Fail-loud-Parse.

import { mkdtemp, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import {
  createPrompt, getPrompt, listPrompts, revisePrompt, renderPrompt,
  parsePromptFile, PromptParseError,
} from '@augmentares/prompts';

let passed = 0;
function ok(cond, msg) { assert.ok(cond, msg); passed += 1; console.log('  ✓', msg); }
function eq(actual, expected, msg) { assert.equal(actual, expected, msg); passed += 1; console.log('  ✓', msg); }

const dir = join(await mkdtemp(join(tmpdir(), 'prompts-test-')), 'prompts');

// --- Test 1: anlegen ---
console.log('Test 1: createPrompt');
const created = await createPrompt(dir, {
  name: 'code-review',
  description: 'Strukturierte Prompt-Vorlage für Code-Reviews.',
  body: 'Reviewe den Code für [sprache] mit Fokus auf [focus].',
  tags: ['review', 'code'],
  variables: ['sprache', 'focus'],
});
eq(created.frontmatter.version, 1, 'Version 1');
eq(created.frontmatter.revisions.length, 1, '1 Revision (Erstfassung)');
eq(created.frontmatter.revisions[0].note, 'Erstfassung.', 'Revisions-Note');
eq(created.frontmatter.variables.join(','), 'sprache,focus', 'Variablen gespeichert');
let dupThrows = false;
try { await createPrompt(dir, { name: 'code-review', description: 'x', body: 'y' }); } catch (e) { dupThrows = e.message.includes('already exists'); }
ok(dupThrows, 'dupliziertes Anlegen wirft');

// --- Test 2: holen + listen ---
console.log('Test 2: getPrompt + listPrompts');
const got = await getPrompt(dir, 'code-review');
eq(got.frontmatter.name, 'code-review', 'Holen per Name (stabile ID)');
eq(got.frontmatter.tags.join(','), 'review,code', 'Tags geparst');
const listed = await listPrompts(dir);
eq(listed.prompts.length, 1, 'Liste: 1 Prompt');
eq(listed.warnings.length, 0, 'keine Warnungen');
const missing = await getPrompt(dir, 'nonexistent');
eq(missing, null, 'Holen Nichtvorhandenes → null');

// --- Test 3: rendern ---
console.log('Test 3: renderPrompt');
const rendered = renderPrompt(got, { sprache: 'TypeScript', focus: 'Sicherheit' });
eq(rendered, 'Reviewe den Code für TypeScript mit Fokus auf Sicherheit.', 'Render füllt Variablen');
const partial = renderPrompt(got, { sprache: 'Go' });
ok(partial.includes('Go') && partial.includes('[focus]'), 'Render lässt ungesetzten Platzhalter stehen');
const clipboard = renderPrompt(
  { frontmatter: { name: 'c', description: 'd', version: 1 }, body: 'Inhalt: [clipboard]', path: '/f' },
  { clipboard: 'AUS DER ZWISCHENABLAG' },
);
eq(clipboard, 'Inhalt: AUS DER ZWISCHENABLAG', '[clipboard]-Template funktioniert');

// --- Test 4: revidieren → Version + Changelog ---
console.log('Test 4: revisePrompt');
const revised = await revisePrompt(
  dir, 'code-review',
  'Reviewe den Code für [sprache] mit Fokus auf [focus]. zusätzlich: [additional].',
  'Zusätzlichen Fokus-Variable ergänzt.',
);
eq(revised.frontmatter.version, 2, 'Version 2');
eq(revised.frontmatter.revisions.length, 2, '2 Revisionen');
eq(revised.frontmatter.revisions[0].version, 2, 'neueste Revision zuerst');
eq(revised.frontmatter.revisions[0].note, 'Zusätzlichen Fokus-Variable ergänzt.', 'neueste Note');
eq(revised.frontmatter.revisions[1].version, 1, 'ältere Revision erhalten');
const got2 = await getPrompt(dir, 'code-review');
eq(got2.frontmatter.version, 2, 'persistierte Version 2');
ok(got2.body.includes('[additional]'), 'persistierter neuer Body');

// --- Test 5: Fail-loud-Parse ---
console.log('Test 5: parsePromptFile');
let noFmThrows = false;
try { parsePromptFile('no frontmatter here', '/fake.md'); } catch (e) { noFmThrows = e instanceof PromptParseError; }
ok(noFmThrows, 'fehlendes Frontmatter → PromptParseError');
let noVersionThrows = false;
try { parsePromptFile('---\nname: x\ndescription: y\n---\nbody', '/fake.md'); } catch (e) { noVersionThrows = e instanceof PromptParseError && e.message.includes('version'); }
ok(noVersionThrows, 'fehlende version → PromptParseError');
let badNameThrows = false;
try { parsePromptFile('---\nname: Not_Kebab\ndescription: y\nversion: 1\n---\nbody', '/fake.md'); } catch (e) { badNameThrows = e instanceof PromptParseError; }
ok(badNameThrows, 'Non-Kebab-Name → PromptParseError');


// --- Test: paralleles listPrompts (≥4 Dateien) bleibt deterministisch ---
console.log('Test: paralleles listPrompts');
{
  const manyDir = join(await mkdtemp(join(tmpdir(), 'prompts-parallel-')), 'prompts');
  for (const name of ['zeta', 'alpha', 'mike', 'bravo', 'kilo', 'delta']) {
    await createPrompt(manyDir, { name, description: `Prompt ${name}`, body: `Body ${name}.` });
  }
  const { prompts } = await listPrompts(manyDir);
  eq(prompts.map((p) => p.frontmatter.name).join(','), 'alpha,bravo,delta,kilo,mike,zeta', 'parallele Liste sortiert nach Dateiname');
  const { prompts: again } = await listPrompts(manyDir);
  eq(JSON.stringify(again), JSON.stringify(prompts), 'zweiter paralleler List identisch');
  const files = await readdir(manyDir);
  eq(files.filter((f) => f.endsWith('.tmp')).length, 0, 'keine Temp-Reste nach createPrompt');
  // Parallel createPrompt: keine verlorene Revision / kein korruptes File.
  await Promise.all(
    ['one', 'two', 'three'].map((name) => createPrompt(manyDir, { name, description: `Parallel ${name}`, body: 'x' })),
  );
  const { prompts: afterParallel } = await listPrompts(manyDir);
  eq(afterParallel.length, 9, 'parallele Anlegungen alle vorhanden');
}
console.log(`\n[Prompts] ${passed} Asserts — ALLES GRÜN`);