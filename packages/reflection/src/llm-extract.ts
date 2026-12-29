// SPDX-License-Identifier: LicenseRef-Augmentares-MIT-Resale-1.0
// LLM-Extraktor: verdichtet ein Transkript zu Memory-Einträgen über einen
// OpenAI-kompatiblen Endpoint (z. B. Olares Router / vLLM / Ollama).
//
// Implementiert dasselbe Extractor-Interface wie der Marker-Extraktor — die Pipeline
// (reflect.ts) bleibt unverändert; hier wird nur die Extraktion durch ein LLM ersetzt.
// Trennt deklaratives Wissen (fact/preference) von episodischem (experience/decision).
//
// Dsh-agnostisch: nutzt globales fetch (Node 18+), kein dsh-Import. Base-URL/Key/Model
// kommen aus Env (AUGMENTARES_LLM_*), wie das dsh-Model-Routing. fetchImpl ist
// injizierbar → deterministische Unit-Tests ohne echten LLM-Call.

import type { MemoryType } from '@augmentares/memory';
import type { ExtractedEntry, Extractor, TranscriptMessage } from './types.js';

export interface LlmExtractorOptions {
  /** OpenAI-kompatibler Base-URL (Default: env AUGMENTARES_LLM_BASE_URL). */
  baseUrl?: string;
  /** API-Key (Default: env AUGMENTARES_LLM_API_KEY; leer für keylose Gateways). */
  apiKey?: string;
  /** Modell-/Route-Name (Default: env AUGMENTARES_LLM_MODEL ?? 'default-chat'). */
  model?: string;
  /** fetch-Implementation (für Tests injizierbar). Default: globales fetch. */
  fetchImpl?: typeof fetch;
  /** Max. Transkript-Zeichen (Default: 24000, danach Trunkierung von vorn). */
  maxTranscriptChars?: number;
  /** Timeout pro LLM-Call in Millisekunden (Default: 120000). */
  requestTimeoutMs?: number;
  /** Versuche pro Call bei 429/5xx/Netzwerkfehlern (Default: 3). */
  maxAttempts?: number;
  /** Backoff-Basis in Millisekunden (Default: 500, exponentiell). */
  retryBaseDelayMs?: number;
}

const VALID_TYPES = new Set<string>(['fact', 'preference', 'experience', 'decision']);

const SYSTEM_PROMPT = `You are the memory-reflection component of an agent harness (Augmentares). Condense a session transcript into durable memory entries that stay useful across future sessions.

Extract ONLY what is worth remembering long-term:
- "fact": stable truths about the project, environment, or domain (declarative).
- "preference": user/team preferences and conventions (declarative).
- "experience": what happened, what was tried, lessons learned (episodic).
- "decision": choices made and their rationale (episodic).

Rules:
- Separate declarative knowledge (fact/preference) from episodic knowledge (experience/decision).
- No transient chit-chat, no tool errors, no restating what is already obvious from the code.
- Each entry needs: a unique kebab-case "name", a one-line "description", a "type" from the list above, optional "tags" (short strings), and a "body" (concise markdown, detailed enough to be useful later).
- Prefer few high-quality entries over many low-value ones.
- If nothing is worth remembering, return {"entries": []}.

Return ONLY a JSON object: {"entries": [{"name": "...", "description": "...", "type": "fact|preference|experience|decision", "tags": ["..."], "body": "..."}]}`;

function slugify(text: string): string {
  const slug = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return slug;
}

/** Entfernt ```json-Fences, falls das Modell sie trotzdem setzt. */
function stripFences(text: string): string {
  const m = text.match(/```(?:json)?\s*([\s\S]*?)\s*```/);
  return m !== null ? m[1] : text;
}

function buildUserPrompt(transcript: TranscriptMessage[], targetScope: string | undefined, maxChars: number): string {
  const scopeHint = targetScope !== undefined ? `\nDefault scope for new entries: ${targetScope}.` : '';
  const { text, truncated } = clipTranscript(transcript, maxChars);
  const note = truncated ? '\n…[Transkript gekürzt — älteste Nachrichten fallen weg]' : '';
  return `Condense this session transcript into memory entries.${scopeHint}\n\n--- TRANSCRIPT ---\n${text}${note}\n--- END OF TRANSCRIPT ---`;
}

/**
 * Transkript auf `maxChars` kürzen — von **vorn**, nicht von hinten.
 *
 * Vorher wurde der Kopf abgeschnitten (`text.slice(0, maxChars)`), also genau
 * das verworfen, was am wichtigsten ist: die letzten Nachrichten einer Session
 * tragen die Entscheidungen. Gekürzt wird jetzt nachrichtenweise vom Anfang her,
 * und die Zeichen werden beim Zählen nicht erst im ganzen String materialisiert.
 */
export function clipTranscript(
  transcript: TranscriptMessage[],
  maxChars: number,
): { text: string; truncated: boolean } {
  const parts = transcript.map((m) => `${m.role}: ${m.content}`);
  let total = 0;
  for (const part of parts) total += part.length + 2; // +2 für den "\n\n"-Trenner
  if (total <= maxChars) return { text: parts.join('\n\n'), truncated: false };
  // Rückwärts sammeln, bis das Budget voll ist: der Rest bleibt der Anfang.
  const kept: string[] = [];
  let used = 0;
  for (let i = parts.length - 1; i >= 0; i -= 1) {
    const cost = parts[i].length + 2;
    if (used + cost > maxChars) break;
    used += cost;
    kept.unshift(parts[i]);
  }
  if (kept.length === 0) {
    // Einzelne Nachricht größer als das ganze Budget: harter Schnitt, aber vom
    // Ende her, damit das Neueste erhalten bleibt.
    return { text: parts[parts.length - 1].slice(Math.max(0, parts[parts.length - 1].length - maxChars)), truncated: true };
  }
  return { text: kept.join('\n\n'), truncated: true };
}

/** Parst + validiert die LLM-Antwort zu ExtractedEntry[] (robust gegen malformed JSON). */
export function parseLlmEntries(content: string): ExtractedEntry[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stripFences(content));
  } catch {
    return [];
  }
  const arr = Array.isArray(parsed)
    ? parsed
    : parsed !== null && typeof parsed === 'object' && Array.isArray((parsed as { entries?: unknown }).entries)
      ? ((parsed as { entries: unknown[] }).entries)
      : [];
  const out: ExtractedEntry[] = [];
  const seen = new Set<string>();
  for (const raw of arr) {
    if (raw === null || typeof raw !== 'object') continue;
    const e = raw as { name?: unknown; description?: unknown; type?: unknown; tags?: unknown; body?: unknown };
    const description = typeof e.description === 'string' ? e.description.trim() : '';
    if (description === '') continue;
    const name = slugify(typeof e.name === 'string' && e.name.trim() !== '' ? e.name : description);
    if (name === '' || seen.has(name)) continue;
    seen.add(name);
    const type = (VALID_TYPES.has(String(e.type)) ? String(e.type) : 'experience') as MemoryType;
    const tags = Array.isArray(e.tags)
      ? e.tags.filter((t): t is string => typeof t === 'string' && t.trim() !== '').map((t) => t.trim())
      : undefined;
    const body = typeof e.body === 'string' && e.body.trim() !== '' ? e.body : description;
    out.push({ name, description, type, body, ...(tags !== undefined && tags.length > 0 ? { tags } : {}) });
  }
  return out;
}

export function createLlmExtractor(options: LlmExtractorOptions = {}): Extractor {
  return async (transcript, extractorOptions) => {
    const baseUrl = options.baseUrl ?? process.env.AUGMENTARES_LLM_BASE_URL;
    if (baseUrl === undefined || baseUrl === '') {
      throw new Error('[reflection] AUGMENTARES_LLM_BASE_URL ist nicht gesetzt — LLM-Extraktion braucht einen OpenAI-kompatiblen Endpoint.');
    }
    const apiKey = options.apiKey ?? process.env.AUGMENTARES_LLM_API_KEY ?? '';
    const model = options.model ?? process.env.AUGMENTARES_LLM_MODEL ?? 'default-chat';
    const maxChars = options.maxTranscriptChars ?? 24000;
    const doFetch = options.fetchImpl ?? fetch;
    const timeoutMs = options.requestTimeoutMs ?? 120_000;
    const maxAttempts = options.maxAttempts ?? 3;
    const retryBaseDelayMs = options.retryBaseDelayMs ?? 500;
    const callerSignal = extractorOptions?.signal;
    const effectiveTimeoutMs = extractorOptions?.timeoutMs ?? timeoutMs;
    const url = `${baseUrl.replace(/\/+$/, '')}/chat/completions`;
    const body = JSON.stringify({
      model,
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: buildUserPrompt(transcript, extractorOptions?.targetScope, maxChars) },
      ],
      temperature: 0,
    });

    // Timeout + Retry wie im Router-Client: ein 503 oder ein hängender Call
    // darf die ganze Reflection nicht killen, nur die Deadline zählt.
    let lastError: Error | undefined;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      if (attempt > 1) await sleep(Math.min(retryBaseDelayMs * 2 ** (attempt - 1), 8000));
      let response: Response;
      try {
        response = await doFetch(url, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            ...(apiKey !== '' ? { authorization: `Bearer ${apiKey}` } : {}),
          },
          body,
          ...(callerSignal !== undefined
            ? { signal: callerSignal.aborted ? callerSignal : AbortSignal.any([callerSignal, AbortSignal.timeout(effectiveTimeoutMs)]) }
            : { signal: AbortSignal.timeout(effectiveTimeoutMs) }),
        });
      } catch (error) {
        const abortError = error instanceof Error && error.name === 'AbortError';
        if (abortError && callerSignal?.aborted === true) throw error; // Aufrufer hat abgebrochen
        lastError = error instanceof Error ? error : new Error(String(error));
        if (attempt === maxAttempts) break;
        continue;
      }
      if (response.ok) {
        const data = (await response.json()) as { choices?: Array<{ message?: { content?: unknown } }> };
        const content = data.choices?.[0]?.message?.content;
        if (typeof content !== 'string') return [];
        return parseLlmEntries(content);
      }
      const text = await response.text().catch(() => '');
      const retryable = response.status === 429 || response.status >= 500;
      if (!retryable || attempt === maxAttempts) {
        throw new Error(`[reflection] LLM-Anfrage fehlgeschlagen: ${response.status} ${response.statusText}${text !== '' ? ` — ${text.slice(0, 200)}` : ''}`);
      }
      lastError = new Error(`[reflection] LLM-Anfrage → HTTP ${response.status} (Versuch ${attempt}/${maxAttempts})`);
    }
    throw lastError ?? new Error(`[reflection] LLM-Anfrage: alle ${maxAttempts} Versuche fehlgeschlagen`);
  };
}

/** Wartezeit in Millisekunden (Retry-Backoff). */
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}