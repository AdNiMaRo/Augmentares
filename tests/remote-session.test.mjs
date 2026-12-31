// SPDX-License-Identifier: LicenseRef-Augmentares-MIT-Resale-1.0
// Remote-Session-Tests: Agent-Hub (Long-Polling, Token), Registry, SSH-Parsing
// und ein echter End-to-End-Test des Agents gegen einen Fake-Host
// (Announce → Poll → Job → Result), inklusive cwd-Einschränkung und
// sudo-Verweigerung ohne sudo-Recht.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AgentHub } from '../packages/dsh-remote-session/lib/hub.js';
import { RemoteSessionRegistry } from '../packages/dsh-remote-session/lib/registry.js';
import { parseDestination, shQuote } from '../packages/dsh-remote-session/lib/ssh.js';

const AGENT = new URL('../packages/dsh-remote-agent/agent.mjs', import.meta.url).pathname;

let hubDir;
before(async () => { hubDir = await mkdtemp(join(tmpdir(), 'augmentares-hub-')); });
after(async () => { await rm(hubDir, { recursive: true, force: true }); });

test('hub: Token erzeugen und persistieren', async () => {
  const hub = new AgentHub(join(hubDir, 'a'));
  const t1 = await hub.ensureToken();
  const t2 = await hub.ensureToken();
  assert.equal(t1, t2);
  assert.equal(t1.length, 64);
  const hub2 = new AgentHub(join(hubDir, 'a'));
  assert.equal(await hub2.ensureToken(), t1, 'Token muss über Instanzen hinweg gleich sein');
});

test('hub: unbefugte Requests werden mit 401 abgelehnt', async () => {
  const hub = new AgentHub(join(hubDir, 'b'));
  await hub.ensureToken();
  const server = createServer((req, res) => void hub.handle(req, res));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const res = await fetch(`http://127.0.0.1:${port}/remote-agent/announce`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ agent: { id: 'x' } }),
  });
  assert.equal(res.status, 401);
  await new Promise((r) => server.close(r));
});

test('hub: announce → request → result (Long-Polling)', async () => {
  const hub = new AgentHub(join(hubDir, 'c'));
  const token = await hub.ensureToken();
  const server = createServer((req, res) => void hub.handle(req, res));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}/remote-agent`;
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };
  const announce = await fetch(`${base}/announce`, {
    method: 'POST', headers, body: JSON.stringify({ agent: { id: 'agent-1', name: 'Ziel', hostname: 'ziel', cwd: '/home/u', version: '0.1.0', capabilities: { exec: true, files: true, screen: { screenshot: false, input: false }, sudo: false, shell: 'bash' } } }),
  });
  assert.equal(announce.status, 200);
  assert.equal(hub.listAgents().length, 1);
  assert.equal(hub.listAgents()[0].online, true);

  // Fake-Agent: pollt und beantwortet den Job.
  const pollPromise = (async () => {
    const res = await fetch(`${base}/poll`, { method: 'POST', headers, body: JSON.stringify({ agentId: 'agent-1' }) });
    const { job } = await res.json();
    assert.ok(job, 'Poll muss einen Job liefern');
    await fetch(`${base}/result`, { method: 'POST', headers, body: JSON.stringify({ requestId: job.requestId, result: { ok: true, echo: job.command } }) });
  })();
  const result = await hub.request('agent-1', { type: 'exec', requestId: 'req-1', command: 'echo hi' }, 5000);
  assert.deepEqual(result, { ok: true, echo: 'echo hi' });
  await pollPromise;
  await new Promise((r) => server.close(r));
  hub.dispose();
});

test('hub: unbekannter Agent wird abgelehnt', async () => {
  const hub = new AgentHub(join(hubDir, 'd'));
  await hub.ensureToken();
  await assert.rejects(() => hub.request('nope', { type: 'ping', requestId: 'x' }, 1000), /nicht verbunden/);
});

test('registry: markieren, lesen, auflisten, entfernen', async () => {
  const registry = new RemoteSessionRegistry(join(hubDir, 'reg'));
  const meta = await registry.mark('sess-1', { name: 'Ziel-1', transport: 'agent', agentId: 'a1', remoteCwd: '/home/u/proj' });
  assert.equal(meta.sessionId, 'sess-1');
  assert.equal((await registry.get('sess-1')).agentId, 'a1');
  assert.equal((await registry.all()).length, 1);
  const updated = await registry.mark('sess-1', { name: 'Ziel-1', transport: 'agent', agentId: 'a1', remoteCwd: '/home/u/anderes' });
  assert.equal(updated.remoteCwd, '/home/u/anderes');
  assert.equal(updated.createdAt, meta.createdAt, 'createdAt muss beim Re-Mark erhalten bleiben');
  await registry.remove('sess-1');
  assert.equal(await registry.get('sess-1'), undefined);
});

test('ssh: parseDestination und shQuote', () => {
  assert.deepEqual(parseDestination('user@host'), { target: 'user@host' });
  assert.deepEqual(parseDestination('user@host:2222'), { target: 'user@host', port: 2222 });
  assert.deepEqual(parseDestination('alias:2200'), { target: 'alias', port: 2200 });
  assert.deepEqual(parseDestination('host'), { target: 'host' });
  assert.throws(() => parseDestination('  '));
  assert.equal(shQuote("a'b"), `'a'\\''b'`);
  assert.equal(shQuote('$HOME'), `'$HOME'`);
});

// --- E2E: echter Agent gegen Fake-Host -------------------------------------

async function startFakeHost() {
  const queue = [];
  const results = new Map();
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};
    if (url.pathname === '/remote-agent/announce') { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{"ok":true}'); return; }
    if (url.pathname === '/remote-agent/poll') {
      const job = queue.shift();
      if (job) { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ job })); return; }
      // Kurz warten, dann leeres Poll (Agent re-pollt sofort).
      setTimeout(() => { if (!res.headersSent) { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{"job":null}'); } }, 20);
      return;
    }
    if (url.pathname === '/remote-agent/result') { results.set(body.requestId, body.result); res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{"ok":true}'); return; }
    res.writeHead(404); res.end();
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return {
    port: server.address().port,
    push: (job) => queue.push(job),
    waitResult: async (requestId, timeoutMs = 10000) => {
      const start = Date.now();
      while (Date.now() - start < timeoutMs) {
        if (results.has(requestId)) return results.get(requestId);
        await new Promise((r) => setTimeout(r, 25));
      }
      throw new Error(`Kein Ergebnis für ${requestId}`);
    },
    close: () => new Promise((r) => server.close(r)),
  };
}

test('agent e2e: exec, dateien, cwd-Grenze, sudo-Verweigerung', async () => {
  const work = await mkdtemp(join(tmpdir(), 'augmentares-agent-cwd-'));
  const outside = await mkdtemp(join(tmpdir(), 'augmentares-outside-'));
  await writeFile(join(outside, 'geheim.txt'), 'geheim');
  const host = await startFakeHost();
  const child = spawn('node', [AGENT, '--host', `http://127.0.0.1:${host.port}`, '--token', 'test-token', '--name', 'e2e', '--cwd', work], { stdio: ['ignore', 'pipe', 'pipe'] });
  try {
    // exec im Arbeitsverzeichnis
    host.push({ type: 'exec', requestId: 'e1', command: 'pwd' });
    const exec = await host.waitResult('e1');
    assert.equal(exec.ok, true);
    assert.equal(exec.stdout.trim(), work);

    // writeFile + readFile
    host.push({ type: 'writeFile', requestId: 'w1', path: 'notiz.txt', contentBase64: Buffer.from('hallo ziel').toString('base64') });
    const written = await host.waitResult('w1');
    assert.equal(written.ok, true);
    assert.equal(await readFile(join(work, 'notiz.txt'), 'utf8'), 'hallo ziel');
    host.push({ type: 'readFile', requestId: 'r1', path: 'notiz.txt' });
    const read = await host.waitResult('r1');
    assert.equal(Buffer.from(read.dataBase64, 'base64').toString('utf8'), 'hallo ziel');

    // cwd-Grenze: Datei außerhalb des Arbeitsverzeichnisses darf nicht gelesen werden
    host.push({ type: 'readFile', requestId: 'r2', path: `../${outside.split('/').pop()}/geheim.txt` });
    const escaped = await host.waitResult('r2');
    assert.equal(escaped.ok, false);
    assert.equal(escaped.code, 'path-outside-root');

    // absolut außerhalb
    host.push({ type: 'readFile', requestId: 'r3', path: join(outside, 'geheim.txt') });
    const absolute = await host.waitResult('r3');
    assert.equal(absolute.ok, false);
    assert.equal(absolute.code, 'path-outside-root');

    // privileged ohne sudo-Recht wird verweigert (Agent ohne sudo -n)
    host.push({ type: 'exec', requestId: 'e2', command: 'id', privileged: true });
    const privileged = await host.waitResult('e2');
    assert.equal(privileged.ok, false);
    assert.equal(privileged.code, 'sudo-unavailable');
  } finally {
    child.kill('SIGTERM');
    await host.close();
    await rm(work, { recursive: true, force: true });
    await rm(outside, { recursive: true, force: true });
  }
});
