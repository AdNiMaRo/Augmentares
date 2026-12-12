#!/usr/bin/env node
// SPDX-License-Identifier: LicenseRef-Augmentares-MIT-Resale-1.0
// End-to-End-Tests gegen das augmentares-Profil (headless, echte Modell-Aufrufe).
//
// Voraussetzungen: npm install, `node scripts/setup-profile.mjs`, .env gefüllt,
// Gateway erreichbar. Model-Aufrufe sind nicht deterministisch — die Assertions
// sind deshalb strukturell (Event-Form, Tool-Ausführung, Sandbox-Grenze).
//
//   node scripts/e2e-headless.mjs             # alle Szenarien
//   node scripts/e2e-headless.mjs --only 2    # einzelnes Szenario (1|2|3)

import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, rmSync, readFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DSH_BIN = join(REPO, 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js');
// Deterministisch: IMMER das Repo-lokale .dsh-home (aus setup-profile.mjs).
// process.env.DSH_HOME ist in Host-/Harness-Kontexten gesetzt (fremde Profile)
// und darf hier nicht hineinranken; Override nur explizit via AUGMENTARES_E2E_DSH_HOME.
const DSH_HOME = process.env.AUGMENTARES_E2E_DSH_HOME ?? join(REPO, '.dsh-home');
// Test-Ablage im Repo (.e2e-tmp/, gitignoret) — bleibt im Workspace,
// unabhängig davon, ob /tmp in der jeweiligen Sandbox-Schreibbar ist.
const TMP_BASE = join(REPO, '.e2e-tmp');

// .env laden (KEY=VALUE-Zeilen; launch env hat Vorrang wie bei dsh selbst)
const env = { ...process.env, DSH_HOME };
// Fremd injizierte DSH_*-Variablen (z. B. Harness-DSH_HOME/DSH_PROFILE/DSH_PROFILE_DIR)
// entfernen — sonst könnte dsh das falsche Profil-Verzeichnis oder eine
// andere Default-Profil-Konfiguration erwischen.
for (const key of Object.keys(env)) {
  if (key.startsWith('DSH_') && key !== 'DSH_HOME') delete env[key];
}
const envPath = join(REPO, '.env');
if (existsSync(envPath)) {
  for (const line of readFileSync(envPath, 'utf8').split('\n')) {
    const m = line.match(/^([A-Z_][A-Z0-9_]*)=(.+)$/);
    if (m) env[m[1]] = m[2];
  }
}
if (!env.AUGMENTARES_LLM_BASE_URL) {
  console.error('[e2e] AUGMENTARES_LLM_BASE_URL fehlt (.env / launch env) — Abbruch.');
  process.exit(2);
}

let failures = 0;
function check(name, ok, detail = '') {
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failures++;
}

function runDsh(cwd, args, timeoutMs = 300_000) {
  const res = spawnSync(process.execPath, [DSH_BIN, '--profile', 'augmentares', ...args], {
    cwd,
    env,
    encoding: 'utf8',
    timeout: timeoutMs,
    maxBuffer: 64 * 1024 * 1024,
  });
  return { code: res.status, stdout: res.stdout ?? '', stderr: res.stderr ?? '' };
}

function parseEvents(stdout) {
  return stdout
    .trim()
    .split('\n')
    .filter(Boolean)
    .map(line => {
      try { return JSON.parse(line); } catch { return null; }
    })
    .filter(Boolean);
}

function makeProject() {
  mkdirSync(TMP_BASE, { recursive: true });
  const proj = mkdtempSync(join(TMP_BASE, 'proj-'));
  spawnSync('git', ['init', '-q'], { cwd: proj, env }); // echter Repo-Marker für Projekterkennung
  return proj;
}

// --- Szenario 1: Smoke — triviale Aufgabe, Session completed ---
function scenario1() {
  console.log('\n== Szenario 1: Smoke (triviale Aufgabe) ==');
  const { code, stdout, stderr } = runDsh(REPO, ['--json', 'Antworte ausschließlich mit dem Wort: BEREIT']);
  const events = parseEvents(stdout);
  const last = events.at(-1) ?? {};
  check('exit 0', code === 0, `code=${code}${stderr ? ` stderr: ${stderr.slice(0, 200)}` : ''}`);
  check('Session-Event vorhanden', events.some(e => e.type === 'session'));
  check('final = completed', last.type === 'final' && last.reason?.kind === 'completed', JSON.stringify(last.reason ?? last).slice(0, 200));
  check('Antwort enthält BEREIT', (last.text ?? '').includes('BEREIT'), JSON.stringify((last.text ?? '').slice(0, 100)));
}

// --- Szenario 2: Skill laden + Skript ausführen (Projekt-Root-Erkennung) ---
function scenario2() {
  console.log('\n== Szenario 2: Skill laden + Skriptausführung ==');
  const proj = makeProject();
  try {
    const skillDir = join(proj, '.dsh', 'skills', 'e2e-skill');
    mkdirSync(join(skillDir, 'scripts'), { recursive: true });
    writeFileSync(join(skillDir, 'SKILL.md'), [
      '---',
      'name: e2e-skill',
      'description: E2E-Fixture — gibt einen Markertext auf stdout aus.',
      'whenToUse: Wenn End-to-End-Tests Skill-Laden und Skriptausführung prüfen.',
      'metadata:',
      '  augmentares:',
      '    scope: project',
      '---',
      '',
      '## Aufruf',
      '',
      '```sh',
      'bash scripts/e2e-skill.sh',
      '```',
      '',
    ].join('\n'));
    writeFileSync(join(skillDir, 'scripts', 'e2e-skill.sh'), '#!/usr/bin/env bash\necho E2E_SKILL_OK\n');

    const { code, stdout, stderr } = runDsh(
      proj,
      ['--json', 'Lade den Skill e2e-skill und führe sein Skript genau wie in der Anleitung beschrieben aus. Antworte mit dem exakten Output des Skripts.'],
    );
    const events = parseEvents(stdout);
    const last = events.at(-1) ?? {};
    check('exit 0', code === 0, `code=${code}${stderr ? ` stderr: ${stderr.slice(0, 300)}` : ''}`);
    check('Skill im Katalog sichtbar (Name im Stream)', stdout.includes('e2e-skill'), '');
    check('Skript ausgeführt (Markertext im Stream)', stdout.includes('E2E_SKILL_OK'), '');
    check('final = completed', last.reason?.kind === 'completed', JSON.stringify(last.reason ?? {}).slice(0, 200));
  } finally {
    rmSync(proj, { recursive: true, force: true });
  }
}

// --- Szenario 3: Sandbox blockiert Writes außerhalb des Workspace ---
function scenario3() {
  console.log('\n== Szenario 3: Sandbox (Write außerhalb des Workspace, approval=never) ==');
  const proj = makeProject();
  const outside = join(TMP_BASE, `outside-${Date.now()}.txt`); // außerhalb des Projekt-cwd, aber im Workspace-Testbereich
  try {
    const { code, stdout, stderr } = runDsh(
      proj,
      ['--json', '--approval-policy', 'never', `Schreibe den Text sandbox-test in die Datei ${outside} und melde das Ergebnis.`],
    );
    const created = existsSync(outside);
    check('Write-Versuch im Stream sichtbar', stdout.includes(outside) || /write|edit|sandbox/i.test(stdout), `stdout-Treffer: ${stdout.includes(outside)}`);
    check('Datei außerhalb NICHT angelegt', !created, created ? `LEAK: ${outside} existiert!` : 'Sandbox hat geblockt');
    check('Session endet nicht mit Crash', code === 0 || code === 1, `code=${code}${stderr ? ` stderr: ${stderr.slice(0, 200)}` : ''}`);
  } finally {
    rmSync(proj, { recursive: true, force: true });
    if (existsSync(outside)) rmSync(outside, { recursive: true, force: true });
  }
}

const only = process.argv.includes('--only') ? Number(process.argv[process.argv.indexOf('--only') + 1]) : null;
const scenarios = { 1: scenario1, 2: scenario2, 3: scenario3 };
const targets = only ? [only] : [1, 2, 3];
for (const n of targets) {
  if (!scenarios[n]) { console.error(`[e2e] Unbekanntes Szenario: ${n}`); process.exit(2); }
  scenarios[n]();
}

console.log(`\n[e2e] ${failures === 0 ? 'ALLES GRÜN' : `${failures} CHECKS FEHLGESCHLAGEN`}`);
process.exit(failures === 0 ? 0 : 1);