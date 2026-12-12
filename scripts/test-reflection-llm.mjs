// SPDX-License-Identifier: LicenseRef-Augmentares-MIT-Resale-1.0
// Unit-Tests für den LLM-Extraktor (packages/reflection/src/llm-extract.ts).
// Nutzt ein gemocktes fetch (fetchImpl) — deterministisch, kein echter LLM-Call.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createLlmExtractor, parseLlmEntries, reflect } from '@augmentares/reflection';
import { scanRoots } from '@augmentares/memory';

let passed = 0;
let failed = 0;
function check(name, fn) {
  return Promise.resolve()
    .then(fn)
    .then(() => {
      passed++;
      console.log(`  PASS  ${name}`);
    })
    .catch((err) => {
      failed++;
      console.log(`  FAIL  ${name} — ${err && err.message ? err.message : err}`);
    });
}

/** Minimaler fetch-Response-Stub (ok/text/json). */
function mockResponse(body, { ok = true, status = 200 } = {}) {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  return {
    ok,
    status,
    statusText: ok ? 'OK' : 'Error',
    text: async () => text,
    json: async () => JSON.parse(text),
  };
}

console.log('== parseLlmEntries ==');

await check('parst {"entries": [...]}', () => {
  const entries = parseLlmEntries(
    JSON.stringify({ entries: [{ name: 'a', description: 'd', type: 'fact', body: 'b' }] }),
  );
  assert.equal(entries.length, 1);
  assert.equal(entries[0].name, 'a');
  assert.equal(entries[0].type, 'fact');
});

await check('parst bare Array', () => {
  const entries = parseLlmEntries(JSON.stringify([{ name: 'a', description: 'd', type: 'preference' }]));
  assert.equal(entries.length, 1);
  assert.equal(entries[0].type, 'preference');
});

await check('entfernt ```json-Fences', () => {
  const entries = parseLlmEntries('```json\n{"entries": [{"name": "a", "description": "d", "type": "decision"}]}\n```');
  assert.equal(entries.length, 1);
  assert.equal(entries[0].type, 'decision');
});

await check('malformed JSON -> [] (wirft nicht)', () => {
  const entries = parseLlmEntries('not json at all {');
  assert.deepEqual(entries, []);
});

await check('ungültiger type -> experience', () => {
  const entries = parseLlmEntries(JSON.stringify({ entries: [{ name: 'a', description: 'd', type: 'bogus' }] }));
  assert.equal(entries[0].type, 'experience');
});

await check('fehlende description -> übersprungen', () => {
  const entries = parseLlmEntries(JSON.stringify({ entries: [{ name: 'a', type: 'fact' }] }));
  assert.deepEqual(entries, []);
});

await check('fehlender name -> aus description slugifiziert', () => {
  const entries = parseLlmEntries(JSON.stringify({ entries: [{ description: 'My Cool Fact', type: 'fact' }] }));
  assert.equal(entries[0].name, 'my-cool-fact');
});

await check('doppelte names -> dedupliziert', () => {
  const entries = parseLlmEntries(
    JSON.stringify({
      entries: [
        { name: 'dup', description: 'd1', type: 'fact' },
        { name: 'dup', description: 'd2', type: 'fact' },
      ],
    }),
  );
  assert.equal(entries.length, 1);
});

await check('leere entries -> []', () => {
  assert.deepEqual(parseLlmEntries(JSON.stringify({ entries: [] })), []);
});

console.log('== createLlmExtractor (gemocktes fetch) ==');

await check('ruft /chat/completions mit System+User-Prompt, liefert Entries', async () => {
  const captured = {};
  const extractor = createLlmExtractor({
    baseUrl: 'http://test.local/v1',
    apiKey: 'k',
    model: 'test-model',
    fetchImpl: async (url, opts) => {
      captured.url = url;
      captured.body = JSON.parse(opts.body);
      return mockResponse({
        choices: [{ message: { content: JSON.stringify({ entries: [{ name: 'proj-x', description: 'Project X fact', type: 'fact', body: 'b' }] }) } }],
      });
    },
  });
  const entries = await extractor([
    { role: 'user', content: 'hello' },
    { role: 'assistant', content: 'hi there' },
  ]);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].name, 'proj-x');
  assert.equal(captured.url, 'http://test.local/v1/chat/completions');
  assert.equal(captured.body.model, 'test-model');
  assert.equal(captured.body.messages[0].role, 'system');
  assert.equal(captured.body.messages[1].role, 'user');
  assert.ok(captured.body.messages[1].content.includes('hello'));
});

await check('targetScope wird in den User-Prompt injiziert', async () => {
  let userContent = '';
  const extractor = createLlmExtractor({
    baseUrl: 'http://test.local/v1',
    fetchImpl: async (url, opts) => {
      userContent = JSON.parse(opts.body).messages[1].content;
      return mockResponse({ choices: [{ message: { content: '{"entries": []}' } }] });
    },
  });
  await extractor([{ role: 'user', content: 'x' }], { targetScope: 'global' });
  assert.ok(userContent.includes('global'));
});

await check('LLM liefert Non-JSON -> [] (robust)', async () => {
  const extractor = createLlmExtractor({
    baseUrl: 'http://test.local/v1',
    fetchImpl: async () => mockResponse({ choices: [{ message: { content: 'I could not extract anything.' } }] }),
  });
  const entries = await extractor([{ role: 'user', content: 'x' }]);
  assert.deepEqual(entries, []);
});

await check('LLM liefert leere content -> []', async () => {
  const extractor = createLlmExtractor({
    baseUrl: 'http://test.local/v1',
    fetchImpl: async () => mockResponse({ choices: [{ message: {} }] }),
  });
  assert.deepEqual(await extractor([{ role: 'user', content: 'x' }]), []);
});

await check('HTTP-Fehler -> wirft mit Status', async () => {
  const extractor = createLlmExtractor({
    baseUrl: 'http://test.local/v1',
    fetchImpl: async () => mockResponse('rate limited', { ok: false, status: 429 }),
  });
  await assert.rejects(() => extractor([{ role: 'user', content: 'x' }]), /429/);
});

await check('ohne baseUrl -> wirft klare Fehlermeldung', async () => {
  const saved = process.env.AUGMENTARES_LLM_BASE_URL;
  delete process.env.AUGMENTARES_LLM_BASE_URL;
  const extractor = createLlmExtractor({ fetchImpl: async () => mockResponse({}) });
  await assert.rejects(() => extractor([{ role: 'user', content: 'x' }]), /AUGMENTARES_LLM_BASE_URL/);
  if (saved !== undefined) process.env.AUGMENTARES_LLM_BASE_URL = saved;
});

await check('Authorization-Header nur mit apiKey', async () => {
  let headers = {};
  const extractor = createLlmExtractor({
    baseUrl: 'http://test.local/v1',
    apiKey: 'secret',
    fetchImpl: async (url, opts) => {
      headers = opts.headers;
      return mockResponse({ choices: [{ message: { content: '{"entries": []}' } }] });
    },
  });
  await extractor([{ role: 'user', content: 'x' }]);
  assert.equal(headers.authorization, 'Bearer secret');
});

console.log('== Integration: reflect() + LLM-Extraktor ==');

await check('reflect() mit LLM-Extraktor (gemockt) schreibt Entries + Index', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'augllm-'));
  const projectRoot = path.join(root, 'proj');
  fs.mkdirSync(projectRoot, { recursive: true });
  const projectDir = path.join(projectRoot, '.augmentares');
  const globalDir = path.join(root, 'global');
  const userDir = path.join(root, 'user');
  const roots = {
    global: globalDir,
    user: userDir,
    project: projectDir,
    projectRoot,
    byScope: { global: globalDir, user: userDir, project: projectDir },
  };
  const extractor = createLlmExtractor({
    baseUrl: 'http://test.local/v1',
    fetchImpl: async () =>
      mockResponse({
        choices: [
          {
            message: {
              content: JSON.stringify({
                entries: [{ name: 'uses-pnpm', description: 'Uses pnpm', type: 'preference', body: 'The project uses pnpm.' }],
              }),
            },
          },
        ],
      }),
  });
  const result = await reflect(
    [
      { role: 'user', content: 'Das Projekt nutzt pnpm.' },
      { role: 'assistant', content: 'Notiert.' },
    ],
    { roots, extractor, targetScope: 'project', regenerateIndex: true, indexOut: path.join(root, 'idx.json') },
  );
  assert.equal(result.written.length, 1);
  assert.ok(fs.existsSync(path.join(projectDir, 'uses-pnpm.md')));
  const { entries } = await scanRoots(roots);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].frontmatter.name, 'uses-pnpm');
  assert.ok(fs.existsSync(path.join(root, 'idx.json')));
  fs.rmSync(root, { recursive: true, force: true });
});

console.log(`\n[reflection-llm] ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);