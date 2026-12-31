// SPDX-License-Identifier: LicenseRef-Augmentares-MIT-Resale-1.0
// Remote-Namespace `augmentaresRemote` — Datenkanal für die Remote-Session-UI
// (Kontextmenü, Dialoge, Badge) und die Exec-Tools.
//
// Der Hub und die Registry werden in `apply()` erzeugt und über den
// Modul-State geteilt (ein Host-Prozess, eine Instanz).

import { randomUUID } from 'node:crypto';
import type { Context } from '@deepseek-ai/cordis';
import { Remote, RemoteError, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol';
import { AgentHub } from './hub.js';
import { RemoteSessionRegistry } from './registry.js';
import { loadAgentSource, loadInstallTemplate } from './agent-source.js';
import type {
  AgentJob, AgentStatus, ExecResult, ReadFileResult, RemoteSessionMeta, RemoteTransport, ScreenshotResult, WriteFileResult,
} from './types.js';

export let hub: AgentHub | undefined;
export let registry: RemoteSessionRegistry | undefined;

export function initRemoteState(baseDir: string): void {
  hub = new AgentHub(baseDir);
  registry = new RemoteSessionRegistry(baseDir);
}

function requireHub(): AgentHub {
  if (hub === undefined) throw new RemoteError('gateway/internal', 'Remote-Hub ist nicht initialisiert', {});
  return hub;
}

function requireRegistry(): RemoteSessionRegistry {
  if (registry === undefined) throw new RemoteError('gateway/internal', 'Remote-Registry ist nicht initialisiert', {});
  return registry;
}

export interface MarkSessionInput {
  name: string;
  transport: RemoteTransport;
  agentId?: string;
  sshDestination?: string;
  remoteCwd: string;
}

export class AugmentaresRemote extends TypertRemoteService {
  static inject: never[] = [];

  constructor(ctx: Context) {
    super(ctx, 'augmentaresRemote');
  }

  /** Verbundene (und bekannte) Agents mit Live-Status. */
  @Remote
  async listAgents(signal: AbortSignal): Promise<AgentStatus[]> {
    signal.throwIfAborted();
    return requireHub().listAgents();
  }

  /** Sidecar-Metadaten einer Session (undefined = normale lokale Session). */
  @Remote
  async getSessionMeta(sessionId: string, signal: AbortSignal): Promise<RemoteSessionMeta | undefined> {
    signal.throwIfAborted();
    return requireRegistry().get(sessionId);
  }

  /**
   * Session als Remote-Session markieren. Die Session selbst wird vorher
   * vom Client über `session.create` angelegt (lokales cwd); hier wird nur
   * die Bindung zum Ziel persistiert.
   */
  @Remote
  async markSession(sessionId: string, input: MarkSessionInput, signal: AbortSignal): Promise<RemoteSessionMeta> {
    signal.throwIfAborted();
    if (input.transport === 'agent') {
      if (input.agentId === undefined || input.agentId === '') {
        throw new RemoteError('gateway/bad-request', 'Agent-Transport braucht eine agentId', {});
      }
      if (!requireHub().isOnline(input.agentId)) {
        throw new RemoteError('gateway/internal', `Agent "${input.agentId}" ist nicht verbunden`, {});
      }
    } else if (input.transport === 'ssh') {
      if (input.sshDestination === undefined || input.sshDestination.trim() === '') {
        throw new RemoteError('gateway/bad-request', 'SSH-Transport braucht eine sshDestination', {});
      }
    } else {
      throw new RemoteError('gateway/bad-request', `Unbekannter Transport: ${String(input.transport)}`, {});
    }
    return requireRegistry().mark(sessionId, {
      name: input.name.trim() === '' ? 'Remote-Session' : input.name,
      transport: input.transport,
      agentId: input.agentId,
      sshDestination: input.sshDestination,
      remoteCwd: input.remoteCwd,
    });
  }

  /** Befehl auf einem Agent ausführen (Long-Polling). */
  @Remote
  async exec(agentId: string, command: string, options: { cwd?: string; timeoutMs?: number; privileged?: boolean }, signal: AbortSignal): Promise<ExecResult> {
    signal.throwIfAborted();
    const job: AgentJob = { type: 'exec', requestId: randomUUID(), command, cwd: options.cwd, timeoutMs: options.timeoutMs, privileged: options.privileged };
    return requireHub().request<ExecResult>(agentId, job, options.timeoutMs ?? 130_000);
  }

  /** Datei vom Agent lesen (Base64). */
  @Remote
  async readFile(agentId: string, path: string, signal: AbortSignal): Promise<ReadFileResult> {
    signal.throwIfAborted();
    const job: AgentJob = { type: 'readFile', requestId: randomUUID(), path };
    return requireHub().request<ReadFileResult>(agentId, job, 70_000);
  }

  /** Datei auf dem Agent atomar schreiben. */
  @Remote
  async writeFile(agentId: string, path: string, contentBase64: string, signal: AbortSignal): Promise<WriteFileResult> {
    signal.throwIfAborted();
    const job: AgentJob = { type: 'writeFile', requestId: randomUUID(), path, contentBase64 };
    return requireHub().request<WriteFileResult>(agentId, job, 70_000);
  }

  /** Screenshot des Ziel-Displays (PNG, Base64). */
  @Remote
  async screenshot(agentId: string, signal: AbortSignal): Promise<ScreenshotResult> {
    signal.throwIfAborted();
    const job: AgentJob = { type: 'screenshot', requestId: randomUUID() };
    return requireHub().request<ScreenshotResult>(agentId, job, 40_000);
  }

  /** Eingabe (Tastatur/Maus) auf dem Ziel auslösen. */
  @Remote
  async input(agentId: string, action: { action: 'key' | 'mouse'; keys?: string; x?: number; y?: number; button?: number; clicks?: number }, signal: AbortSignal): Promise<{ ok: boolean; action: string }> {
    signal.throwIfAborted();
    const job: AgentJob = { type: 'input', requestId: randomUUID(), ...action };
    return requireHub().request(agentId, job, 20_000);
  }

  /** Verbindungsdaten für den Download-Dialog (URL des Hosts + Token). */
  @Remote
  async getConnectionInfo(signal: AbortSignal): Promise<{ host: string; token: string }> {
    signal.throwIfAborted();
    const token = await requireHub().ensureToken();
    // Die URL kommt aus der Umgebung der Instanz (Olares-Domain). Der
    // Client kennt seine eigene Origin und nutzt sie, falls `host` leer ist.
    const host = process.env.AUGMENTARES_PUBLIC_URL ?? '';
    return { host, token };
  }

  /** Agent-Quelle für den Download (agent.mjs). */
  @Remote
  async getAgentScript(signal: AbortSignal): Promise<{ filename: string; content: string }> {
    signal.throwIfAborted();
    return { filename: 'agent.mjs', content: await loadAgentSource() };
  }

  /** Installations-Skript mit eingebetteter Agent-Quelle. */
  @Remote
  async getInstallScript(signal: AbortSignal): Promise<{ filename: string; content: string }> {
    signal.throwIfAborted();
    const [template, agent] = await Promise.all([loadInstallTemplate(), loadAgentSource()]);
    return { filename: 'install-remote-agent.sh', content: template.replace('__AGENT_SOURCE__', () => agent) };
  }
}

export default AugmentaresRemote;
