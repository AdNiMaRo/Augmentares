// SPDX-License-Identifier: LicenseRef-Augmentares-MIT-Resale-1.0
// Agent-Hub: nimmt Announce/Poll/Result der Remote-Agenten über die
// Webserver-Route `/remote-agent` entgegen (Long-Polling, Token-geschützt)
// und leitet Jobs an die Agents weiter.
//
// Warum Long-Polling statt WebSocket: Der Agent läuft auf einem anderen
// Rechner und soll durch den bestehenden Olares-Proxy erreichbar sein.
// Eine reine HTTP-Route funktioniert dafür ohne Upgrade-Mechanismus und
// ohne offenen Port auf dem Ziel. Der Poll ist bis zu 25 s lang gehalten;
// Jobs werden sofort ausgeliefert, wenn sie anstehen.

import { randomBytes, timingSafeEqual } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { AgentInfo, AgentJob, AgentStatus } from './types.js';

export const AGENT_ROUTE = '/remote-agent';
export const POLL_HOLD_MS = 25_000;
export const OFFLINE_AFTER_MS = 35_000;

interface AgentState {
  info: AgentInfo;
  lastSeen: number;
  queue: AgentJob[];
  waiter: ((job: AgentJob | null) => void) | undefined;
}

interface PendingRequest {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

function json(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) });
  res.end(payload);
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > 16 * 1024 * 1024) throw new Error('Request-Body zu groß');
    chunks.push(chunk as Buffer);
  }
  if (chunks.length === 0) return {};
  return JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>;
}

export class AgentHub {
  private readonly agents = new Map<string, AgentState>();
  private readonly pending = new Map<string, PendingRequest>();
  private token: string | undefined;
  private readonly baseDir: string;

  constructor(baseDir: string) {
    this.baseDir = baseDir;
  }

  /** Agent-Token laden oder einmalig erzeugen (persistiert, Modus 600). */
  async ensureToken(): Promise<string> {
    if (this.token !== undefined) return this.token;
    await mkdir(this.baseDir, { recursive: true });
    const file = join(this.baseDir, 'token');
    try {
      const existing = (await readFile(file, 'utf8')).trim();
      if (existing !== '') {
        this.token = existing;
        return existing;
      }
    } catch {
      // Datei fehlt — neu erzeugen.
    }
    this.token = randomBytes(32).toString('hex');
    await writeFile(file, `${this.token}\n`, { mode: 0o600 });
    return this.token;
  }

  private authorized(req: IncomingMessage): boolean {
    const header = req.headers.authorization ?? '';
    const presented = header.startsWith('Bearer ') ? header.slice('Bearer '.length) : '';
    if (this.token === undefined || presented === '') return false;
    const a = Buffer.from(presented);
    const b = Buffer.from(this.token);
    return a.length === b.length && timingSafeEqual(a, b);
  }

  /**
   * Webserver-Handler für `/remote-agent/*`. Wird über `ctx.inject(['webServer'])`
   * registriert. `auth: 'anonymous'` — die Authentifizierung erfolgt hier per Token.
   */
  async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    try {
      if (!this.authorized(req)) {
        json(res, 401, { error: 'unauthorized' });
        return;
      }
      const url = new URL(req.url ?? '/', 'http://localhost');
      if (req.method !== 'POST') {
        json(res, 405, { error: 'method-not-allowed' });
        return;
      }
      if (url.pathname === `${AGENT_ROUTE}/announce`) return this.handleAnnounce(req, res);
      if (url.pathname === `${AGENT_ROUTE}/poll`) return this.handlePoll(req, res);
      if (url.pathname === `${AGENT_ROUTE}/result`) return this.handleResult(req, res);
      json(res, 404, { error: 'not-found' });
    } catch (error) {
      json(res, 400, { error: 'bad-request', message: error instanceof Error ? error.message : String(error) });
    }
  }

  private async handleAnnounce(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const body = await readJsonBody(req);
    const agent = body.agent as AgentInfo | undefined;
    if (agent === undefined || typeof agent.id !== 'string' || agent.id === '') {
      json(res, 400, { error: 'bad-announce' });
      return;
    }
    const existing = this.agents.get(agent.id);
    this.agents.set(agent.id, {
      info: agent,
      lastSeen: Date.now(),
      queue: existing?.queue ?? [],
      waiter: existing?.waiter,
    });
    json(res, 200, { ok: true });
  }

  private async handlePoll(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const body = await readJsonBody(req);
    const agentId = body.agentId as string | undefined;
    const state = agentId === undefined ? undefined : this.agents.get(agentId);
    if (state === undefined) {
      json(res, 404, { error: 'unknown-agent' });
      return;
    }
    state.lastSeen = Date.now();
    if (state.queue.length > 0) {
      json(res, 200, { job: state.queue.shift() });
      return;
    }
    // Long-Poll: bis zu POLL_HOLD_MS warten, bis ein Job ansteht.
    const job = await new Promise<AgentJob | null>((resolvePromise) => {
      const timer = setTimeout(() => {
        if (state.waiter === resolvePromise) state.waiter = undefined;
        resolvePromise(null);
      }, POLL_HOLD_MS);
      state.waiter = (queued) => {
        clearTimeout(timer);
        resolvePromise(queued);
      };
    });
    json(res, 200, { job });
  }

  private async handleResult(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const body = await readJsonBody(req);
    const requestId = body.requestId as string | undefined;
    if (requestId === undefined) {
      json(res, 400, { error: 'missing-request-id' });
      return;
    }
    const pendingEntry = this.pending.get(requestId);
    if (pendingEntry === undefined) {
      json(res, 404, { error: 'unknown-request' });
      return;
    }
    this.pending.delete(requestId);
    clearTimeout(pendingEntry.timer);
    pendingEntry.resolve(body.result);
    json(res, 200, { ok: true });
  }

  /** Alle bekannten Agents mit Live-Status, alphabetisch nach Name. */
  listAgents(): AgentStatus[] {
    const now = Date.now();
    return [...this.agents.values()]
      .map((state) => ({ ...state.info, online: now - state.lastSeen <= OFFLINE_AFTER_MS, lastSeen: new Date(state.lastSeen).toISOString() }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  isOnline(agentId: string): boolean {
    const state = this.agents.get(agentId);
    return state !== undefined && Date.now() - state.lastSeen <= OFFLINE_AFTER_MS;
  }

  /**
   * Job an einen Agent schicken und auf das Ergebnis warten.
   * Wirft, wenn der Agent unbekannt/Offline ist oder das Timeout läuft ab.
   */
  request<T>(agentId: string, job: AgentJob, timeoutMs = 130_000): Promise<T> {
    const state = this.agents.get(agentId);
    if (state === undefined || Date.now() - state.lastSeen > OFFLINE_AFTER_MS) {
      return Promise.reject(new Error(`Agent "${agentId}" ist nicht verbunden`));
    }
    return new Promise<T>((resolvePromise, rejectPromise) => {
      const timer = setTimeout(() => {
        this.pending.delete(job.requestId);
        rejectPromise(new Error(`Zeitüberschreitung (${timeoutMs} ms) auf Agent "${agentId}"`));
      }, timeoutMs);
      this.pending.set(job.requestId, {
        resolve: (value) => resolvePromise(value as T),
        reject: rejectPromise,
        timer,
      });
      if (state.waiter !== undefined) {
        const waiter = state.waiter;
        state.waiter = undefined;
        waiter(job);
      } else {
        state.queue.push(job);
      }
    });
  }

  /** Test-/Shutdown-Hilfe: alle ausstehenden Requests ablehnen. */
  dispose(): void {
    for (const entry of this.pending.values()) {
      clearTimeout(entry.timer);
      entry.reject(new Error('Hub wird heruntergefahren'));
    }
    this.pending.clear();
  }
}
