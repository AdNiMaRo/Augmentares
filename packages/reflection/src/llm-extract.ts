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
  /** Max. Transkript-Zeichen (Default: 24000, danach Trunkierung). */
  maxTranscriptChars?: number;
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
  let text = transcript.map((m) => `${m.role}: ${m.content}`).join('\n\n');
  if (text.length > maxChars) text = `${text.slice(0, maxChars)}\n…[Transkript gekürzt]`;
  const scopeHint = targetScope !== undefined ? `\nDefault scope for new entries: ${targetScope}.` : '';
  return `Condense this session transcript into memory entries.${scopeHint}\n\n--- TRANSCRIPT ---\n${text}\n--- END OF TRANSCRIPT ---`;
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

    const response = await doFetch(`${baseUrl.replace(/\/+$/, '')}/chat/completions`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(apiKey !== '' ? { authorization: `Bearer ${apiKey}` } : {}),
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: buildUserPrompt(transcript, extractorOptions?.targetScope, maxChars) },
        ],
        temperature: 0,
      }),
      ...(extractorOptions?.signal !== undefined ? { signal: extractorOptions.signal } : {}),
    });
    if (!response.ok) {
      const body = await response.text().catch(() => '');
      throw new Error(`[reflection] LLM-Anfrage fehlgeschlagen: ${response.status} ${response.statusText}${body !== '' ? ` — ${body.slice(0, 200)}` : ''}`);
    }
    const data = (await response.json()) as { choices?: Array<{ message?: { content?: unknown } }> };
    const content = data.choices?.[0]?.message?.content;
    if (typeof content !== 'string') return [];
    return parseLlmEntries(content);
  };
}