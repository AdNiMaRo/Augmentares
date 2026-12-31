#!/usr/bin/env node
// SPDX-License-Identifier: LicenseRef-Augmentares-MIT-Resale-1.0
// Augmentares Remote-Agent (Linux, Node >= 18) — läuft auf dem Zielrechner
// und meldet sich aktiv (Reverse-Verbindung) bei der Augmentares-Hostinstanz.
//
// Transport: Long-Polling über HTTP gegen die Webserver-Route
// `/remote-agent` der Hostinstanz (kein offener Port auf dem Ziel, kein
// WebSocket-Upgrade nötig). Der Agent meldet sich an (`announce`), holt
// Jobs per Long-Poll (`poll`), führt sie aus und schickt das Ergebnis
// zurück (`result`). Das funktioniert auch durch den Olares-Proxy, weil
// nur der bestehende HTTPS-Endpunkt der App benutzt wird.
//
// Rechte-Modell: Der Agent läuft mit den Rechten des Startusers. Befehle,
// Datei-Zugriffe und Bildschirmsteuerung sind auf das Arbeitsverzeichnis
// (`--cwd`) beschränkt. Privilegierte Ausführung ist nur mit
// `sudo -n` möglich (nicht-interaktiv) und nur, wenn der Host die
// Freigabe explizit pro Job sendet. Braucht sudo ein Passwort, verweigert
// der Agent — er fragt nie interaktiv nach.
//
// Bildschirm: Screenshot per `scrot` oder ImageMagick `import`, Eingabe
// per `xdotool` — nur wenn `DISPLAY` gesetzt ist und die Tools existieren.
// Fehlt etwas, meldet der Agent die Fähigkeit als nicht verfügbar.

import { spawn } from 'node:child_process';
import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import { hostname } from 'node:os';
import { dirname, resolve, sep } from 'node:path';
import { randomUUID } from 'node:crypto';

const VERSION = '0.1.0';
const MAX_OUTPUT_BYTES = 1_048_576; // 1 MiB pro Stream
const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MiB
const DEFAULT_TIMEOUT_MS = 120_000;
const MAX_TIMEOUT_MS = 600_000;
const POLL_HOLD_MS = 25_000;
const BACKOFF_INITIAL_MS = 1_000;
const BACKOFF_MAX_MS = 30_000;

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    if (flag === '--config') args.config = argv[++i];
    else if (flag === '--host') args.host = argv[++i];
    else if (flag === '--token') args.token = argv[++i];
    else if (flag === '--name') args.name = argv[++i];
    else if (flag === '--cwd') args.cwd = argv[++i];
    else if (flag === '--id') args.id = argv[++i];
    else if (flag === '--help' || flag === '-h') args.help = true;
    else throw new Error(`Unbekannte Option: ${flag}`);
  }
  return args;
}

function usage() {
  return [
    'augmentares-agent — Remote-Agent für Augmentares (Linux)',
    '',
    'Verwendung:',
    '  augmentares-agent --host <url> --token <token> [--name <name>] [--cwd <dir>] [--id <id>]',
    '  augmentares-agent --config <datei.json>',
    '',
    '  --host   Basis-URL der Augmentares-Instanz (z. B. https://augmentares.<domain>)',
    '  --token  Agent-Token aus der Download-Dialog der Augmentares-UI',
    '  --name   Anzeigename (Standard: Hostname)',
    '  --cwd    Arbeitsverzeichnis auf dem Zielrechner (Standard: $HOME)',
    '  --id     Stabile Agent-ID (Standard: generiert)',
  ].join('\n');
}

async function loadConfig(argv) {
  const args = parseArgs(argv);
  if (args.help) {
    console.log(usage());
    process.exit(0);
  }
  let fileConfig = {};
  if (args.config !== undefined) {
    fileConfig = JSON.parse(await readFile(args.config, 'utf8'));
  }
  const host = args.host ?? fileConfig.host;
  const token = args.token ?? fileConfig.token;
  if (host === undefined || host === '' || token === undefined || token === '') {
    console.error('Fehler: --host und --token sind erforderlich (oder --config mit beiden Feldern).');
    process.exit(2);
  }
  return {
    host: host.replace(/\/$/, ''),
    token,
    name: args.name ?? fileConfig.name ?? hostname(),
    cwd: resolve(args.cwd ?? fileConfig.cwd ?? process.env.HOME ?? process.cwd()),
    id: args.id ?? fileConfig.id ?? `${hostname()}-${randomUUID().slice(0, 8)}`,
  };
}

function sleep(ms) {
  return new Promise((resolvePromise) => setTimeout(resolvePromise, ms));
}

async function which(binary) {
  return new Promise((resolvePromise) => {
    const child = spawn('sh', ['-c', `command -v -- ${binary}`], { stdio: ['ignore', 'pipe', 'ignore'] });
    let out = '';
    child.stdout.on('data', (chunk) => { out += String(chunk); });
    child.on('error', () => resolvePromise(undefined));
    child.on('close', (code) => resolvePromise(code === 0 && out.trim() !== '' ? out.trim() : undefined));
  });
}

async function probeSudo() {
  // Nur nicht-interaktiv: braucht sudo ein Passwort, bleibt die Fähigkeit aus.
  return new Promise((resolvePromise) => {
    const child = spawn('sudo', ['-n', 'true'], { stdio: 'ignore' });
    child.on('error', () => resolvePromise(false));
    child.on('close', (code) => resolvePromise(code === 0));
  });
}

async function detectCapabilities() {
  const [scrot, importTool, xdotool, bash, sh] = await Promise.all([
    which('scrot'), which('import'), which('xdotool'), which('bash'), which('sh'),
  ]);
  const display = process.env.DISPLAY !== undefined && process.env.DISPLAY !== '';
  const sudo = await probeSudo();
  return {
    exec: bash !== undefined || sh !== undefined,
    files: true,
    screen: {
      screenshot: display && (scrot !== undefined || importTool !== undefined),
      input: display && xdotool !== undefined,
    },
    sudo,
    shell: bash !== undefined ? 'bash' : 'sh',
  };
}

/** Pfad gegen das Arbeitsverzeichnis auflösen; ohne Freigabe kein Escape. */
function resolveWithin(root, path, privileged) {
  const target = resolve(root, path);
  if (privileged) return target;
  if (target !== root && !target.startsWith(root + sep)) {
    const error = new Error(`Pfad "${path}" liegt außerhalb des Arbeitsverzeichnisses ${root}`);
    error.code = 'path-outside-root';
    throw error;
  }
  return target;
}

function runProcess(command, args, { cwd, input, timeoutMs, binary = false } = {}) {
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawn(command, args, { cwd, stdio: ['pipe', 'pipe', 'pipe'] });
    const stdoutChunks = [];
    const stderrChunks = [];
    let stdoutBytes = 0;
    let stderrBytes = 0;
    let truncated = false;
    let timedOut = false;
    let killTimer;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGTERM');
      killTimer = setTimeout(() => child.kill('SIGKILL'), 2_000);
    }, timeoutMs);
    child.stdout.on('data', (chunk) => {
      if (stdoutBytes < MAX_OUTPUT_BYTES) {
        const room = MAX_OUTPUT_BYTES - stdoutBytes;
        stdoutChunks.push(chunk.subarray(0, room));
        stdoutBytes += Math.min(chunk.length, room);
        if (chunk.length > room) truncated = true;
      } else {
        truncated = true;
      }
    });
    child.stderr.on('data', (chunk) => {
      if (stderrBytes < MAX_OUTPUT_BYTES) {
        const room = MAX_OUTPUT_BYTES - stderrBytes;
        stderrChunks.push(chunk.subarray(0, room));
        stderrBytes += Math.min(chunk.length, room);
        if (chunk.length > room) truncated = true;
      } else {
        truncated = true;
      }
    });
    child.on('error', rejectPromise);
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      if (killTimer !== undefined) clearTimeout(killTimer);
      const stdout = binary
        ? Buffer.concat(stdoutChunks)
        : Buffer.concat(stdoutChunks).toString('utf8');
      resolvePromise({ exitCode: timedOut ? null : code, signal: timedOut ? 'timeout' : signal, stdout, stderr: Buffer.concat(stderrChunks).toString('utf8'), truncated, timedOut });
    });
    if (input !== undefined) child.stdin.end(input);
    else child.stdin.end();
  });
}

class Agent {
  constructor(config, capabilities) {
    this.config = config;
    this.capabilities = capabilities;
    this.aborted = false;
  }

  async post(path, body) {
    const response = await fetch(`${this.config.host}${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.config.token}`,
      },
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      throw new Error(`Host antwortete ${response.status} auf ${path}`);
    }
    return response.json();
  }

  async announce() {
    await this.post('/remote-agent/announce', {
      agent: {
        id: this.config.id,
        name: this.config.name,
        hostname: hostname(),
        cwd: this.config.cwd,
        version: VERSION,
        capabilities: this.capabilities,
        announcedAt: new Date().toISOString(),
      },
    });
  }

  async poll() {
    const response = await this.post('/remote-agent/poll', { agentId: this.config.id });
    return response.job ?? null;
  }

  async sendResult(requestId, result) {
    await this.post('/remote-agent/result', { agentId: this.config.id, requestId, result });
  }

  async run() {
    let backoff = BACKOFF_INITIAL_MS;
    console.log(`Augmentares-Agent ${VERSION} — ID ${this.config.id}, Arbeitsverzeichnis ${this.config.cwd}`);
    console.log(`Verbunden mit ${this.config.host} (Long-Polling, Token-geschützt)`);
    while (!this.aborted) {
      try {
        await this.announce();
        const job = await this.poll();
        if (job !== null) {
          backoff = BACKOFF_INITIAL_MS;
          let result;
          try {
            result = await this.execute(job);
          } catch (error) {
            result = { ok: false, code: error.code ?? 'agent-error', message: error.message };
          }
          await this.sendResult(job.requestId, result).catch((error) => {
            console.error(`Ergebnis für ${job.requestId} nicht lieferbar: ${error.message}`);
          });
        }
      } catch (error) {
        if (this.aborted) break;
        console.error(`Verbindung unterbrochen: ${error.message} — neuer Versuch in ${backoff / 1000}s`);
        await sleep(backoff);
        backoff = Math.min(backoff * 2, BACKOFF_MAX_MS);
      }
    }
  }

  async execute(job) {
    switch (job.type) {
      case 'ping': return { ok: true, pong: true };
      case 'exec': return this.exec(job);
      case 'readFile': return this.readFile(job);
      case 'writeFile': return this.writeFile(job);
      case 'screenshot': return this.screenshot();
      case 'input': return this.input(job);
      default: throw Object.assign(new Error(`Unbekannter Job-Typ: ${job.type}`), { code: 'unknown-job' });
    }
  }

  async exec(job) {
    if (!this.capabilities.exec) throw Object.assign(new Error('Keine Shell verfügbar (bash/sh fehlt)'), { code: 'exec-unavailable' });
    const privileged = job.privileged === true;
    if (privileged && !this.capabilities.sudo) {
      throw Object.assign(new Error('Privilegierte Ausführung nicht freigegeben: sudo -n ist auf dem Ziel nicht verfügbar'), { code: 'sudo-unavailable' });
    }
    const cwd = resolveWithin(this.config.cwd, job.cwd ?? '.', privileged);
    const timeoutMs = Math.min(Math.max(job.timeoutMs ?? DEFAULT_TIMEOUT_MS, 1_000), MAX_TIMEOUT_MS);
    const shell = this.capabilities.shell;
    const command = privileged
      ? await runProcess('sudo', ['-n', shell, '-c', job.command], { cwd, timeoutMs })
      : await runProcess(shell, ['-c', job.command], { cwd, timeoutMs });
    return {
      ok: command.exitCode === 0 && !command.timedOut,
      exitCode: command.exitCode,
      stdout: command.stdout,
      stderr: command.stderr,
      truncated: command.truncated,
      timedOut: command.timedOut,
      cwd,
      privileged,
    };
  }

  async readFile(job) {
    const target = resolveWithin(this.config.cwd, job.path, job.privileged === true);
    const info = await stat(target);
    if (info.isDirectory()) throw Object.assign(new Error(`"${job.path}" ist ein Verzeichnis`), { code: 'is-directory' });
    if (info.size > MAX_FILE_BYTES) throw Object.assign(new Error(`"${job.path}" ist größer als ${MAX_FILE_BYTES} Bytes`), { code: 'file-too-large' });
    const data = await readFile(target);
    return { ok: true, path: target, bytes: data.length, dataBase64: data.toString('base64') };
  }

  async writeFile(job) {
    const target = resolveWithin(this.config.cwd, job.path, job.privileged === true);
    const data = Buffer.from(job.contentBase64 ?? '', 'base64');
    if (data.length > MAX_FILE_BYTES) throw Object.assign(new Error(`Inhalt größer als ${MAX_FILE_BYTES} Bytes`), { code: 'file-too-large' });
    await mkdir(dirname(target), { recursive: true });
    const tmp = `${target}.${randomUUID()}.tmp`;
    await writeFile(tmp, data);
    await rename(tmp, target);
    return { ok: true, path: target, bytes: data.length };
  }

  async screenshot() {
    if (!this.capabilities.screen.screenshot) {
      throw Object.assign(new Error('Screenshot nicht verfügbar: DISPLAY fehlt oder scrot/import ist nicht installiert'), { code: 'screen-unavailable' });
    }
    const scrot = await which('scrot');
    const run = scrot !== undefined
      ? await runProcess('scrot', ['-o', '-'], { timeoutMs: 30_000, binary: true })
      : await runProcess('import', ['-window', 'root', 'png:-'], { timeoutMs: 30_000, binary: true });
    if (run.exitCode !== 0) {
      throw Object.assign(new Error(`Screenshot fehlgeschlagen (Exit ${run.exitCode}): ${run.stderr.trim()}`), { code: 'screenshot-failed' });
    }
    return { ok: true, mime: 'image/png', dataBase64: run.stdout.toString('base64') };
  }

  async input(job) {
    if (!this.capabilities.screen.input) {
      throw Object.assign(new Error('Eingabe nicht verfügbar: DISPLAY fehlt oder xdotool ist nicht installiert'), { code: 'input-unavailable' });
    }
    if (job.action === 'key') {
      if (typeof job.keys !== 'string' || job.keys.trim() === '') throw Object.assign(new Error('key-Eingabe braucht "keys"'), { code: 'bad-input' });
      const run = await runProcess('xdotool', ['key', ...job.keys.split(/\s+/).filter(Boolean)], { timeoutMs: 10_000 });
      if (run.exitCode !== 0) throw Object.assign(new Error(`xdotool key fehlgeschlagen: ${run.stderr.trim()}`), { code: 'input-failed' });
      return { ok: true, action: 'key' };
    }
    if (job.action === 'mouse') {
      if (!Number.isFinite(job.x) || !Number.isFinite(job.y)) throw Object.assign(new Error('mouse-Eingabe braucht numerische x/y'), { code: 'bad-input' });
      const args = ['mousemove', String(Math.round(job.x)), String(Math.round(job.y))];
      if (job.button !== undefined) {
        args.push('click', String(job.button), ...(job.clicks !== undefined ? [String(job.clicks)] : []));
      }
      const run = await runProcess('xdotool', args, { timeoutMs: 10_000 });
      if (run.exitCode !== 0) throw Object.assign(new Error(`xdotool mousemove fehlgeschlagen: ${run.stderr.trim()}`), { code: 'input-failed' });
      return { ok: true, action: 'mouse' };
    }
    throw Object.assign(new Error(`Unbekannte Eingabe-Aktion: ${job.action}`), { code: 'bad-input' });
  }
}

async function main() {
  const config = await loadConfig(process.argv.slice(2));
  const capabilities = await detectCapabilities();
  const agent = new Agent(config, capabilities);
  const stop = () => {
    agent.aborted = true;
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  await agent.run();
}

await main();
