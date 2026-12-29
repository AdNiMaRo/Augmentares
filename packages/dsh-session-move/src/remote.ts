// SPDX-License-Identifier: LicenseRef-Augmentares-MIT-Resale-1.0
// Remote-Namespace `augmentaresSessionMove` — Session in einen anderen
// Arbeitsbereich „verschieben“.
//
// dsh bindet eine Session unumkehrbar an ihr `header.cwd` (attachSession
// validiert `cwd == workspace.path`, Forks erben das cwd). Ein echtes
// Umhängen ohne Invariantenbruch ist daher nur als Kopie möglich:
// Fork mit `meta.cwd = Zielpfad`, Attach an das Ziel-Workspace, danach
// Archivierung der Quelle. Die neue Session trägt die komplette
// Verlaufshistorie (Fork-Seed), bekommt aber eine neue ID.

import { randomUUID } from 'node:crypto';
import type { Context } from '@deepseek-ai/cordis';
import { brandString } from '@deepseek-ai/dsh-brand';
import { SessionSeq } from '@deepseek-ai/dsh-session';
import type { SessionEvent, SessionId } from '@deepseek-ai/dsh-session';
import type { Workspace, WorkspaceId } from '@deepseek-ai/dsh-workspace';
import { Remote, RemoteError, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol';

/** Lose Sicht auf die benötigten Host-Services (kein dsh-Agent-Typ-Import nötig). */
interface MoveHost {
  sessionQuery: {
    observeSession(id: SessionId): Promise<{
      header: { id: SessionId; cwd?: string };
      events: readonly SessionEvent[];
      data: { fork(childId: SessionId, options: { at: ReturnType<typeof SessionSeq>; meta: Record<string, unknown> }): Promise<unknown> };
    }>;
  };
  agents: {
    presetForObservation(observation: unknown): unknown;
    composeAgent(preset: unknown): Promise<{ agentPreset?: string; setup: unknown }>;
    createFromData(data: unknown, options: { mode: string; agentOptions: { provider: string; model: string }; setup: unknown }): Promise<unknown>;
  };
  agentDefaultModel: { currentSelection(): { provider: string; model: string } };
  workspaceRegistry: {
    get(id: WorkspaceId): Workspace | undefined;
    archiveSession(id: SessionId, options?: { stopActivity?: boolean }): Promise<void>;
  };
}

export interface MoveSessionValue {
  sessionId: SessionId;
  sourceSessionId: SessionId;
  workspaceId: WorkspaceId;
}

/** Host-Remote für das Verschieben von Sessions zwischen Arbeitsbereichen. */
export class AugmentaresSessionMoveRemote extends TypertRemoteService {
  static inject = ['agents', 'agentDefaultModel', 'sessionQuery', 'workspaceRegistry'];

  constructor(ctx: Context) {
    super(ctx, 'augmentaresSessionMove');
  }

  /**
   * Kopiert die Session in den Ziel-Arbeitsbereich (Fork mit cwd-Override),
   * hängt sie dort an und archiviert die Quelle.
   */
  @Remote
  async move(sessionId: SessionId, workspaceId: WorkspaceId, signal: AbortSignal): Promise<MoveSessionValue> {
    signal.throwIfAborted();
    const host = this.ctx as unknown as Context & MoveHost;
    const target = host.workspaceRegistry.get(workspaceId);
    if (target === undefined) {
      throw new RemoteError('workspace/not-found', `workspace "${workspaceId}" not found`, { workspaceId });
    }
    if (target.sessionIds.includes(sessionId)) {
      throw new RemoteError('gateway/bad-request', `session "${sessionId}" is already in workspace "${workspaceId}"`, {});
    }
    let observed: Awaited<ReturnType<MoveHost['sessionQuery']['observeSession']>>;
    try {
      observed = await host.sessionQuery.observeSession(sessionId);
    } catch (error) {
      throw new RemoteError('session/not-found', `session "${sessionId}" not found`, { sessionId }, { cause: error });
    }
    using source = observed as unknown as Disposable;
    const boundary = latestCompletedPrefixBoundary(observed.events);
    if (boundary === undefined || observed.events[boundary]?.seq !== boundary) {
      throw new RemoteError('gateway/internal', `session "${sessionId}" has no completed turn to copy from`, {});
    }
    const composition = await host.agents.composeAgent(host.agents.presetForObservation(observed));
    const childId = brandString<SessionId>(`session-${randomUUID()}`);
    const { provider, model } = host.agentDefaultModel.currentSelection();
    let child: unknown;
    try {
      child = await observed.data.fork(childId, {
        at: SessionSeq(boundary),
        meta: {
          cwd: target.path,
          parentSession: sessionId,
          ...(composition.agentPreset === undefined ? {} : { agentPreset: composition.agentPreset }),
        },
      });
      await host.agents.createFromData(child, {
        mode: 'create',
        agentOptions: { provider, model },
        setup: composition.setup,
      });
    } catch (error) {
      throw new RemoteError('gateway/internal', `failed to copy session "${sessionId}" into workspace "${workspaceId}": ${String(error)}`, { cause: error });
    }
    try {
      await target.attachSession(childId);
    } catch (error) {
      throw new RemoteError('gateway/internal', `copy "${childId}" could not attach to workspace "${workspaceId}": ${String(error)}`, { cause: error });
    }
    // Quelle archivieren — erst nach erfolgreichem Attach, damit nichts verloren geht.
    await host.workspaceRegistry.archiveSession(sessionId, { stopActivity: true });
    return { sessionId: childId, sourceSessionId: sessionId, workspaceId };
  }
}

function latestCompletedPrefixBoundary(events: readonly SessionEvent[]): number | undefined {
  let lastTurnEnd: SessionEvent | undefined;
  for (const event of events) if (event.type === 'turn/end') lastTurnEnd = event;
  if (lastTurnEnd === undefined) return undefined;
  let boundary = lastTurnEnd.seq as unknown as number;
  for (const next of events.slice(boundary + 1)) {
    if (next.type === 'turn/start' || next.type === 'user/message' ) break;
  }
  return boundary;
}

export default AugmentaresSessionMoveRemote;
