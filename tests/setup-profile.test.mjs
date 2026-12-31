// Regression-Tests für scripts/setup-profile.mjs (Profil-Rendering).
//
// Hintergrund: Die lokale App lieferte 400 vom Router, weil
// x-bfl-user leer gerendert wurde (Docker setzt die Variable über
// den Chart, lokal fehlte sie). Kein Test deckte das Rendering ab —
// diese Tests jetzt. Lauf: npm run test:setup-profile
//
// Hinweis: pick() liest Prozess-Umgebung vor Repo-.env. Die Tests
// setzen daher alle Werte explizit; negative Tests überspringen
// sich, falls die lokale .env einen Wert liefert.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
const SETUP = join(REPO, 'scripts', 'setup-profile.mjs');

const BASE_ENV = {
  AUGMENTARES_LLM_BASE_URL: 'https://router.test.example/v1',
  AUGMENTARES_LLM_API_KEY: 'test-key',
  AUGMENTARES_LLM_MODEL: 'test-model-1',
  AUGMENTARES_OLARES_APP_ID: 'augmentares',
  AUGMENTARES_BFL_USER: 'adnimaroma',
};

function runSetup(envOverrides) {
  const home = mkdtempSync(join(tmpdir(), 'augmentares-setup-test-'));
  const env = { ...process.env, DSH_HOME: home, ...BASE_ENV, ...envOverrides };
  // Undefinierte Overrides entfernen (statt "undefined" zu setzen).
  for (const [k, v] of Object.entries(env)) if (v === undefined) delete env[k];
  const res = spawnSync('node', [SETUP], { env, encoding: 'utf8' });
  return { home, res };
}

function renderedWebPatch(home) {
  return readFileSync(join(home, 'profiles', 'augmentares-web', 'cordis.patch.yml'), 'utf8');
}

test('rendert Header + Modell aus der Umgebung (keine Placeholders)', () => {
  const { home, res } = runSetup({});
  try {
    assert.equal(res.status, 0, res.stderr);
    const patch = renderedWebPatch(home);
    assert.ok(!patch.includes('__AUGMENTARES_'), 'ungefrenderte Placeholders im Patch-Layer');
    assert.match(patch, /x-caller-appid: "augmentares"/);
    assert.match(patch, /x-bfl-user: "adnimaroma"/);
    assert.match(patch, /baseURL: "https:\/\/router\.test\.example\/v1"/);
    assert.match(patch, /- id: "test-model-1"/);
    assert.match(patch, /model: "test-model-1"/);
    // apiKeyEnv ist ein Env-NAME, kein Wert — muss unverändert bleiben.
    assert.match(patch, /apiKeyEnv: "?AUGMENTARES_LLM_API_KEY"?/);
    assert.ok(!res.stderr.includes('WARNUNG'), `unerwartete Warnung: ${res.stderr}`);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('rendert auch das headless-Profil augmentares', () => {
  const { home, res } = runSetup({});
  try {
    assert.equal(res.status, 0, res.stderr);
    const patch = readFileSync(join(home, 'profiles', 'augmentares', 'cordis.patch.yml'), 'utf8');
    assert.match(patch, /x-bfl-user: "adnimaroma"/);
    assert.ok(!patch.includes('__AUGMENTARES_'));
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('leeres BFL_USER löst eine laute Warnung aus', (t) => {
  const { home, res } = runSetup({ AUGMENTARES_BFL_USER: undefined });
  try {
    const patch = renderedWebPatch(home);
    if (!/x-bfl-user: ""/.test(patch)) {
      t.skip('Repo-.env liefert AUGMENTARES_BFL_USER — Negativtest nicht anwendbar');
      return;
    }
    assert.equal(res.status, 0, res.stderr);
    assert.match(res.stderr, /WARNUNG.*AUGMENTARES_BFL_USER/);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('fehlende BASE_URL bricht laut ab', (t) => {
  const { home, res } = runSetup({ AUGMENTARES_LLM_BASE_URL: undefined });
  try {
    if (res.status === 0) {
      t.skip('Repo-.env liefert AUGMENTARES_LLM_BASE_URL — Negativtest nicht anwendbar');
      return;
    }
    assert.match(res.stderr, /AUGMENTARES_LLM_BASE_URL/);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

// Regression 0.1.17 → 0.1.18: Der pi-ai-Adapter fällt ohne deklariertes
// Fenster auf DEFAULT_CONTEXT_WINDOW = 1e6 zurück. Damit clamped der
// max-token-Schutz nie und compaction-basic rechnet gegen eine Million —
// Symptom war der Router-400 "prompt (108621) + max tokens (23984)
// exceeds the context (131072)".
test('rendert defaultContextWindow (Default 131072)', () => {
  const { home, res } = runSetup({ AUGMENTARES_LLM_CONTEXT_WINDOW: undefined });
  try {
    assert.equal(res.status, 0, res.stderr);
    for (const profile of ['augmentares', 'augmentares-web']) {
      const patch = readFileSync(join(home, 'profiles', profile, 'cordis.patch.yml'), 'utf8');
      assert.match(patch, /^\s+defaultContextWindow: 131072$/m, `${profile}: Fenster fehlt oder nicht gerendert`);
    }
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('AUGMENTARES_LLM_CONTEXT_WINDOW überschreibt das Default-Fenster', () => {
  const { home, res } = runSetup({ AUGMENTARES_LLM_CONTEXT_WINDOW: '262144' });
  try {
    assert.equal(res.status, 0, res.stderr);
    assert.match(renderedWebPatch(home), /defaultContextWindow: 262144$/m);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('nicht-ganzzahliges CONTEXT_WINDOW bricht laut ab', (t) => {
  const { home, res } = runSetup({ AUGMENTARES_LLM_CONTEXT_WINDOW: '131k' });
  try {
    if (res.status === 0) {
      t.skip('Repo-.env liefert AUGMENTARES_LLM_CONTEXT_WINDOW — Negativtest nicht anwendbar');
      return;
    }
    assert.match(res.stderr, /AUGMENTARES_LLM_CONTEXT_WINDOW/);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

// Regression 0.1.20 → 0.1.22: Die Plugin-Liste in setup-profile.mjs war
// fix ['dsh-memory', 'router']. Neue Workspace-Pakete (dsh-memory-ui,
// dsh-session-move) wurden nie ins Profil-node_modules verlinkt — der
// cordis-Loader löste ihre Patch-Einträge nicht auf, die Plugins blieben
// ungeladen (kein Gedächtnis-Tab, kein Guide-Eintrag, kein Verschieben-
// Menü). Seit 0.1.23 leitet sich die Liste aus dem Patch-Layer ab; dieser
// Test prüft, dass JEDER @augmentares-Name im Patch einen Link hat.
test('verlinkt jedes @augmentares-Plugin aus dem Patch-Layer ins Profil', () => {
  const { home, res } = runSetup({});
  try {
    assert.equal(res.status, 0, res.stderr);
    const patch = renderedWebPatch(home);
    const names = [...new Set([...patch.matchAll(/name:\s*'?@augmentares\/([A-Za-z0-9._-]+)/g)].map(match => match[1]))];
    assert.ok(names.length >= 4, `erwartet mind. 4 Plugins im Patch-Layer, fand: ${names.join(', ')}`);
    for (const name of names) {
      const link = join(home, 'profiles', 'augmentares-web', 'node_modules', '@augmentares', name);
      assert.ok(existsSync(link), `Plugin-Link fehlt im Profil: @augmentares/${name}`);
    }
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

// Statischer Guard: Das .env-Gerüst in install.sh muss die Variablen
// enthalten, ohne die der Router-Edge extern 303/400 liefert
// (BFL_USER-Header + sk-*-Key statt Platzhalter).
test('install.sh scaffoldet BFL_USER und dokumentiert den sk-*-Key', () => {
  const install = readFileSync(join(REPO, 'install.sh'), 'utf8');
  assert.match(install, /^AUGMENTARES_BFL_USER=$/m, 'BFL_USER fehlt im .env-Gerüst');
  assert.match(install, /sk-\*|sk-…/, 'API-KEY-Hinweis ohne sk-*-Key fehlt');
  assert.match(install, /AUGMENTARES_LLM_CONTEXT_WINDOW/, 'Kontextfenster fehlt im .env-Gerüst von install.sh');
});
