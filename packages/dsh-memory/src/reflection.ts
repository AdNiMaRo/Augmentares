// SPDX-License-Identifier: LicenseRef-Augmentares-MIT-Resale-1.0
// dsh-Hook-Layer für Reflexion: am Session-Ende (agent/disposed) wird das Transkript
// zu Memory-Einträgen verdichtet (@augmentares/reflection). Opt-in via Config.
//
// Das Transkript kommt aus agent.session.deriveMessages() (durable source of truth).
// Die Extraktion ist austauschbar: aktuell Marker-Extraktor (Stopgap), später LLM-Extraktor.

import type { Context } from '@deepseek-ai/cordis';
import type { Agent } from '@deepseek-ai/dsh-agent';
import { reflect, type TranscriptMessage } from '@augmentares/reflection';
import type { MemoryScope } from '@augmentares/memory';

/** Projektion des Agent-Session-Transkripts in TranscriptMessage[] (Rolle + Text). */
export function collectTranscript(agent: Agent): TranscriptMessage[] {
  const out: TranscriptMessage[] = [];
  let messages: unknown[];
  try {
    messages = agent.session.deriveMessages() as unknown[];
  } catch {
    return out;
  }
  for (const m of messages) {
    const msg = m as { role?: unknown; content?: unknown };
    out.push({
      role: typeof msg.role === 'string' ? msg.role : 'unknown',
      content: contentToText(msg.content),
    });
  }
  return out;
}

/** Extrahiert Text aus Message-Content (String oder Block-Array). */
function contentToText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    const parts: string[] = [];
    for (const block of content) {
      if (typeof block === 'string') {
        parts.push(block);
        continue;
      }
      if (block !== null && typeof block === 'object') {
        const b = block as { text?: unknown; content?: unknown };
        if (typeof b.text === 'string') parts.push(b.text);
        else if (typeof b.content === 'string') parts.push(b.content);
      }
    }
    return parts.join('\n');
  }
  return '';
}

export interface ReflectionConfig {
  /** Hook aktivieren. Default: false (opt-in). */
  enabled?: boolean;
  /** Ziel-Scope für Einträge ohne expliziten scope. Default: 'project'. */
  targetScope?: MemoryScope;
  /** Index-Ausgabepfad (Default: <augmentares-home>/memory-index.json). */
  indexOut?: string;
  /** Arbeitsverzeichnis für Root-Auflösung (Default: process.cwd()). */
  cwd?: string;
}

/**
 * Registriert den End-of-Session-Reflexions-Hook (agent/disposed → reflect).
 * Fire-and-forget: Reflexion darf den Agent-Lifecycle nie crashen oder blockieren.
 * Hinweis: bei One-Shot-Headless-Läufen hängt der Abschluss vom dsh-Shutdown-Verhalten ab.
 */
export function registerReflection(ctx: Context, config: ReflectionConfig = {}): void {
  if (config.enabled !== true) return;
  ctx.on('agent/disposed', (ev) => {
    const agent = ev.agent;
    void (async () => {
      try {
        const transcript = collectTranscript(agent);
        if (transcript.length === 0) return;
        await reflect(transcript, {
          ...(config.targetScope !== undefined ? { targetScope: config.targetScope } : {}),
          ...(config.indexOut !== undefined ? { indexOut: config.indexOut } : {}),
          ...(config.cwd !== undefined ? { cwd: config.cwd } : {}),
        });
      } catch {
        // Reflexion ist best-effort; nie den Lifecycle crashen.
      }
    })();
  });
}