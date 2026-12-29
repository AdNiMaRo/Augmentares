// SPDX-License-Identifier: LicenseRef-Augmentares-MIT-Resale-1.0
// dsh-Hook-Layer für Reflexion: am Session-Ende (agent/disposed) wird das Transkript
// zu Memory-Einträgen verdichtet (@augmentares/reflection). Opt-in via Config.
//
// Das Transkript kommt aus agent.session.deriveMessages() (durable source of truth).
// Die Extraktion ist austauschbar: aktuell Marker-Extraktor (Stopgap), später LLM-Extraktor.

import type { Context } from '@deepseek-ai/cordis';
import type { Agent } from '@deepseek-ai/dsh-agent';
import { reflect, createLlmExtractor, type TranscriptMessage } from '@augmentares/reflection';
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
  /** Extraktor: 'marker' (Default, Stopgap) oder 'llm' (LLM-Extraktion). */
  extractor?: 'marker' | 'llm';
  /** Modell für den LLM-Extraktor (Default: env AUGMENTARES_LLM_MODEL ?? 'default-chat'). */
  model?: string;
  /** Trigger: 'session-end' (Default, agent/disposed) oder 'turn-end' (agent/turn-stopping, awaitable). */
  trigger?: 'session-end' | 'turn-end';
  /**
   * Nach jeder Reflexion: Cache der Memory-Roots verwerfen. Die Reflexion schreibt
   * Einträge; ohne Callback sähe der Scan-Cache (mtime-Invalidisierung) die neuen
   * Dateien erst beim nächsten readdir-Scan — der aber merkt sich mtime/size, also
   * würde er sie sehen. Der Callback ist die explizite Absicherung, damit ein
   * sofortiges Listing nach der Reflexion nicht vom alten Stand lebt.
   */
  onReflect?: () => void | Promise<void>;
}

/**
 * Registriert den Reflexions-Hook. Opt-in.
 * - trigger 'session-end' (Default): agent/disposed, fire-and-forget (End-of-Session-Semantik;
 *   bei One-Shot-Headless hängt der Abschluss vom Shutdown-Verhalten ab).
 * - trigger 'turn-end': agent/turn-stopping (serial/awaitable) — Reflexion abgeschlossen vor
 *   Turn-Close (zuverlässig, auch headless).
 * extractor 'llm' nutzt createLlmExtractor; 'marker' (Default) ist der deterministische Stopgap.
 * Reflexion ist best-effort: crashet/blockiert den Lifecycle nie.
 */
export function registerReflection(ctx: Context, config: ReflectionConfig = {}): void {
  if (config.enabled !== true) return;
  const extractor =
    config.extractor === 'llm'
      ? createLlmExtractor({ ...(config.model !== undefined ? { model: config.model } : {}) })
      : undefined;
  const reflectOptions = {
    ...(extractor !== undefined ? { extractor } : {}),
    ...(config.targetScope !== undefined ? { targetScope: config.targetScope } : {}),
    ...(config.indexOut !== undefined ? { indexOut: config.indexOut } : {}),
    ...(config.cwd !== undefined ? { cwd: config.cwd } : {}),
  };

  async function reflectAgent(agent: Agent): Promise<void> {
    try {
      const transcript = collectTranscript(agent);
      if (transcript.length === 0) return;
      await reflect(transcript, reflectOptions);
      await config.onReflect?.();
    } catch {
      // Reflexion ist best-effort; nie den Lifecycle crashen.
    }
  }

  if (config.trigger === 'turn-end') {
    ctx.on('agent/turn-stopping', async (ev) => {
      await reflectAgent(ev.agent);
    });
  } else {
    ctx.on('agent/disposed', (ev) => {
      void reflectAgent(ev.agent);
    });
  }
}