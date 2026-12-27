// SPDX-License-Identifier: LicenseRef-Augmentares-MIT-Resale-1.0
// Tests für @augmentares/router (Client + Tools) — fetch-Stub, kein Netz.
//   npm run build && node --test tests/router.test.mjs

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const { RouterClient, RouterError, resolveRouterConfig, buildRouterTools } = await import(
  join(REPO, 'packages', 'router', 'dist', 'index.js')
);

function stubFetch(routes) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    const route = routes.find((r) => r.match(String(url), init));
    if (!route) return { ok: false, status: 404, text: async () => 'no stub route', json: async () => ({}) };
    return route.respond(String(url), init);
  };
  return { fetchImpl, calls };
}

const jsonRes = (body, status = 200) => ({
  ok: status < 300, status,
  json: async () => body,
  text: async () => JSON.stringify(body),
  arrayBuffer: async () => new TextEncoder().encode(JSON.stringify(body)).buffer,
});

function clientWith(routes, extra = {}) {
  const { fetchImpl, calls } = stubFetch(routes);
  const client = new RouterClient({
    baseURL: 'https://router.example.test/v1',
    apiKey: 'sk-test',
    bflUser: 'adnimaroma',
    pollIntervalMs: 1,
    pollTimeoutMs: 5000,
    fetchImpl,
    ...extra,
  });
  return { client, calls };
}

describe('RouterClient', () => {
  it('models() liest /v1/models mit Bearer + BFL-Headern', async () => {
    const { client, calls } = clientWith([
      { match: (u) => u.endsWith('/v1/models'), respond: () => jsonRes({ data: [{ id: 'm1', mode: 'chat' }, { id: 'm2', mode: 'tts' }] }) },
    ]);
    const models = await client.models();
    assert.equal(models.length, 2);
    assert.equal(calls[0].init.headers.Authorization, 'Bearer sk-test');
    assert.equal(calls[0].init.headers['x-bfl-user'], 'adnimaroma');
    assert.equal(calls[0].init.headers['x-caller-appid'], 'augmentares');
  });

  it('embed sendet JSON-Body', async () => {
    const { client, calls } = clientWith([
      { match: (u) => u.endsWith('/v1/embeddings'), respond: () => jsonRes({ data: [{ embedding: [1, 2] }] }) },
    ]);
    const res = await client.embed('emb-1', 'hallo');
    assert.deepEqual(res, { data: [{ embedding: [1, 2] }] });
    assert.equal(JSON.parse(calls[0].init.body).input, 'hallo');
  });

  it('HTTP-Fehler wird als RouterError mit Status geworfen', async () => {
    const { client } = clientWith([
      { match: () => true, respond: () => jsonRes({ error: 'nope' }, 503) },
    ]);
    await assert.rejects(() => client.models(), (e) => e instanceof RouterError && e.status === 503);
  });

  it('submitGeneration: Inline-b64 wird als completed normalisiert', async () => {
    const { client, calls } = clientWith([
      { match: (u) => u.endsWith('/v1/images/generations'), respond: () => jsonRes({ data: [{ b64_json: 'aGk=' }] }) },
    ]);
    const receipt = await client.image('cat');
    assert.equal(receipt.status, 'completed');
    assert.ok(calls[0].init.headers['Idempotency-Key']);
  });

  it('submitGeneration → pollUntilDone → fetchResultBytes (async-Pfad)', async () => {
    let polls = 0;
    const { client } = clientWith([
      { match: (u) => u.endsWith('/v1/generations'), respond: () => jsonRes({ id: 'g1', status: 'pending', poll: '/v1/tasks/g1', result_url: '/v1/tasks/g1/result' }) },
      { match: (u) => u.endsWith('/v1/tasks/g1/result'), respond: () => ({ ok: true, status: 200, arrayBuffer: async () => new TextEncoder().encode('BYTES').buffer }) },
      { match: (u) => u.endsWith('/tasks/g1'), respond: () => jsonRes({ id: 'g1', status: ++polls < 2 ? 'pending' : 'completed', result_url: '/v1/tasks/g1/result' }) },
    ]);
    const receipt = await client.generate('video', 'a cat');
    const done = await client.pollUntilDone(receipt);
    assert.equal(done.status, 'completed');
    const bytes = await client.fetchResultBytes(done);
    assert.equal(new TextDecoder().decode(bytes), 'BYTES');
  });

  it('pollUntilDone wirft bei failed-Status', async () => {
    const { client } = clientWith([
      { match: (u) => u.endsWith('/v1/tasks/x'), respond: () => jsonRes({ id: 'x', status: 'failed' }) },
    ]);
    await assert.rejects(() => client.pollUntilDone({ id: 'x', poll: '/v1/tasks/x', status: 'pending' }), RouterError);
  });
});

describe('resolveRouterConfig', () => {
  it('Fallbacks: LLM_BASE_URL / LLM_API_KEY, Data-Plane nur bei explizitem Setzen', () => {
    const cfg = resolveRouterConfig({
      AUGMENTARES_LLM_BASE_URL: 'https://router.z/v1',
      AUGMENTARES_LLM_API_KEY: 'sk-llm',
      AUGMENTARES_BFL_USER: 'u1',
    });
    assert.equal(cfg.baseURL, 'https://router.z/v1');
    assert.equal(cfg.apiKey, 'sk-llm');
    assert.equal(cfg.dataPlaneURL, undefined);
    assert.equal(cfg.bflUser, 'u1');
  });
});

describe('buildRouterTools', () => {
  it('registriert 11 Tools mit den erwarteten Namen', () => {
    const tools = buildRouterTools({});
    assert.deepEqual(tools.map((t) => t.name).sort(), [
      'router_embed', 'router_generate', 'router_image', 'router_models', 'router_rerank',
      'router_search', 'router_speak', 'router_transcribe', 'router_translate',
      'router_voice_design', 'router_voices',
    ]);
  });

  it('router_models filtert per mode', async () => {
    const { fetchImpl } = stubFetch([
      { match: () => true, respond: () => jsonRes({ data: [{ id: 'c1', mode: 'chat' }, { id: 't1', mode: 'tts' }] }) },
    ]);
    const tools = buildRouterTools({
      makeClient: () => new RouterClient({ baseURL: 'https://x/v1', fetchImpl, pollIntervalMs: 1 }),
    });
    const tool = tools.find((t) => t.name === 'router_models');
    const res = await tool.execute({ mode: 'tts' }, {});
    assert.deepEqual(res, { models: [{ id: 't1', mode: 'tts' }] });
  });

  it('router_image speichert request.json mit Idempotency-Key und Ergebnisdatei', async () => {
    const cwd = mkdtempSync(join(tmpdir(), 'aug-router-'));
    const { fetchImpl } = stubFetch([
      { match: (u) => u.endsWith('/v1/images/generations'), respond: () => jsonRes({ data: [{ b64_json: Buffer.from('PNGDATA').toString('base64') }] }) },
    ]);
    const tools = buildRouterTools({
      outDir: 'out',
      makeClient: () => new RouterClient({ baseURL: 'https://x/v1', fetchImpl, pollIntervalMs: 1 }),
    });
    const prev = process.cwd();
    process.chdir(cwd);
    try {
      const res = await tools.find((t) => t.name === 'router_image').execute({ prompt: 'a cat' }, {});
      assert.equal(res.status, 'completed');
      assert.ok(existsSync(res.path));
      assert.equal(readFileSync(res.path, 'utf8'), 'PNGDATA');
      const req = JSON.parse(readFileSync(join(dirname(res.path), 'request.json'), 'utf8'));
      assert.equal(req.kind, 'image');
      assert.ok(req.idempotency_key);
    } finally {
      process.chdir(prev);
    }
  });
});
