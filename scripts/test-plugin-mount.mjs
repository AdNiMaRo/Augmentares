#!/usr/bin/env node
// SPDX-License-Identifier: LicenseRef-Augmentares-MIT-Resale-1.0
// Mount-Test für das dsh-Plugin @augmentares/dsh-memory.
//
// Startet dsh (headless) aus einem Wegwerf-Projekt mit einem Fixtur-Gedächtnis und
// prüft: (1) Plugin lädt ohne Fehler, (2) search_memory-Tool erscheint, (3) Memory-
// Einträge werden als Skills im Katalog sichtbar (memory-as-skills).
//
// Voraussetzung: `node scripts/setup-profile.mjs` lief (Profil + Patch kopiert), .env gefüllt.
//
//   node scripts/test-plugin-mount.mjs
//
// Env-Handling wie e2e-headless.mjs: fremde DSH_*-Variablen werden gestrippt,
// DSH_HOME auf das Repo-lokal gesetzt, .env geladen.

import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync, readFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DSH_BIN = join(REPO, 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js');
const DSH_HOME = process.env.AUGMENTARES_E2E_DSH_HOME ?? join(REPO, '.dsh-home');
const TMP_BASE = join(REPO, '.e2e-tmp');

if (!existsSync(DSH_BIN)) {
  console.error(`[mount] dsh bin fehlt: ${DSH_BIN} — npm install?`);
  process.exit(1);
}
if (!existsSync(join(DSH_HOME, 'profiles', 'augmentares', 'cordis.patch.yml'))) {
  console.error(`[mount] Profil nicht installiert — zuerst: node scripts/setup-profile.mjs`);
  process.exit(1);
}

// --- Fixtur: Gedächtnis-Roots + Projekt ---------------------------------------
mkdirSync(TMP_BASE, { recursive: true });
const home = mkdtempSync(join(TMP_BASE, 'mount-home-'));
const proj = mkdtempSync(join(TMP_BASE, 'mount-proj-'));
const GLOBAL_ENTRY = 'global-convention-fixture';
const PROJECT_ENTRY = 'project-decision-fixture';

function writeEntry(dir, name, type, description) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, `${name}.md`),
    `---\nname: ${name}\ndescription: ${JSON.stringify(description)}\ntype: ${type}\n---\n\nBody for ${name}.\n`,
  );
}
writeEntry(join(home, 'global'), GLOBAL_ENTRY, 'fact', 'A global fixture fact for mount testing.');
mkdirSync(join(proj, '.git'), { recursive: true });
writeEntry(join(proj, '.augmentares'), PROJECT_ENTRY, 'decision', 'A project fixture decision for mount testing.');

// --- Env (wie e2e) -------------------------------------------------------------
const env = { ...process.env, DSH_HOME, AUGMENTARES_HOME: home };
for (const key of Object.keys(env)) {
  if (key.startsWith('DSH_') && key !== 'DSH_HOME') delete env[key];
}
const envPath = join(REPO, '.env');
if (existsSync(envPath)) {
  for (const line of readFileSync(envPath, 'utf8').split('\n')) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m) env[m[1]] = m[2];
  }
}
if (!env.AUGMENTARES_LLM_BASE_URL) {
  console.error('[mount] AUGMENTARES_LLM_BASE_URL fehlt (.env) — Abbruch.');
  process.exit(1);
}

// --- Boot ----------------------------------------------------------------------
const task = 'Search your memory for any fixture facts or decisions about this project, using the search_memory tool if available. Then reply with exactly: MOUNT_TEST_DONE';
console.log(`[mount] boote dsh aus ${proj} (Task: memory search)…`);
const res = spawnSync(process.execPath, [DSH_BIN, '--profile', 'augmentares', '--json', task], {
  cwd: proj,
  env,
  encoding: 'utf8',
  timeout: 120_000,
});
const out = `${res.stdout ?? ''}\n${res.stderr ?? ''}`;

// --- Befunde --------------------------------------------------------------------
const pluginError = /augmentares-memory[\s\S]{0,200}(error|cannot find|failed|throw)/i.test(out)
  || /cannot find module '@augmentares\/dsh-memory'/i.test(out);
// Robuste Detektion: NDJSON-Events parsen statt String-Match (vermeidet False-Positives
// durch Modell-Text/Thinking, der Tool-/Skill-Namen nur erwähnt).
let searchToolCalled = false;
const skillCalls = new Set();
let resultText = '';
for (const line of out.split('\n')) {
  const trimmed = line.trim();
  if (!trimmed.startsWith('{')) continue;
  let ev;
  try {
    ev = JSON.parse(trimmed);
  } catch {
    continue;
  }
  if (ev.type === 'tool_call') {
    if (ev.tool === 'search_memory') searchToolCalled = true;
    if (ev.tool === 'skill' && ev.input && typeof ev.input.name === 'string') skillCalls.add(ev.input.name);
  }
  if (ev.type === 'tool_result' && typeof ev.result === 'string') resultText += `${ev.result}\n`;
}
const hasSearchTool = searchToolCalled;
const hasGlobalSkill = skillCalls.has(GLOBAL_ENTRY) || resultText.includes(GLOBAL_ENTRY);
const hasProjectSkill = skillCalls.has(PROJECT_ENTRY) || resultText.includes(PROJECT_ENTRY);

console.log('\n=== Mount-Befunde ===');
console.log(`exit code:        ${res.status ?? `(signal ${res.signal})`}`);
console.log(`Plugin-Fehler:    ${pluginError ? 'JA ⚠' : 'nein ✓'}`);
console.log(`search_memory aufgerufen: ${hasSearchTool ? 'ja ✓' : 'nein (LLM-dependent)'}`);
console.log(`global skill sichtbar:    ${hasGlobalSkill ? 'ja ✓' : 'nein'}`);
console.log(`project skill sichtbar:   ${hasProjectSkill ? 'ja ✓' : 'nein'}`);

if (pluginError) {
  console.log('\n--- Output (Auszug, Plugin-Fehler) ---');
  console.log(out.split('\n').filter((l) => /augmentares|memory|error|cannot/i.test(l)).slice(0, 25).join('\n'));
}

// Cleanup (Output für Debug-Inspektion speichern)
writeFileSync(join(TMP_BASE, 'last-mount-output.txt'), out);
rmSync(home, { recursive: true, force: true });
rmSync(proj, { recursive: true, force: true });

if (pluginError) {
  console.log('\n[mount] FEHLGESCHLAGEN: Plugin-Ladefehler.');
  process.exit(1);
}
console.log('\n[mount] Plugin lädt ohne Fehler. (Tool/Skill-Sichtbarkeit je nach Output.)');