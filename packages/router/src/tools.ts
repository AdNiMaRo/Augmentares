// SPDX-License-Identifier: LicenseRef-Augmentares-MIT-Resale-1.0
// Tool-Definitionen für @augmentares/router. Alle Tools sind host:
// 'independent' (wie search_memory) und sprechen die Router-Data-Plane
// über den injizierbaren RouterClient an. Async-Generierung folgt dem
// Lares-Pattern: Request + Idempotency-Key werden vor der Submission in
// outputs/router-<ts>/request.json gespeichert, dann wird gepollt und
// das Ergebnis nach outputs/ geschrieben.

import { mkdir, writeFile } from 'node:fs/promises';
import { writeTextAtomic } from '@augmentares/memory';
import { join, resolve } from 'node:path';
import { defineTool } from '@deepseek-ai/dsh-tools';
import type { JsonValue } from '@deepseek-ai/dsh-util-values';
import {
  RouterClient,
  resolveRouterConfig,
  randomIdempotencyKey,
  type RouterConfig,
} from './client.js';

export interface RouterToolOptions {
  /** Ausgabeverzeichnis (relativ zu cwd). Default: 'outputs'. */
  outDir?: string;
  /** Client-Fabrik (Tests). Default: Env-Auflösung, lazily, ein Client pro Builder. */
  makeClient?: () => RouterClient;
}

function jsonRender(value: unknown) {
  return [{ type: 'text' as const, text: JSON.stringify(value, null, 2) }];
}

/** execute() muss Record<string, JsonValue> liefern — JSON-Roundtrip normalisiert. */
function asJson(value: unknown): Record<string, JsonValue> {
  return JSON.parse(JSON.stringify(value)) as Record<string, JsonValue>;
}

/** Request + Idempotency-Key persistieren, dann einreichen und sammeln. */
async function runGeneration(
  client: () => RouterClient,
  outDir: string | undefined,
  kind: string,
  submit: (client: RouterClient, idem: string) => Promise<import('./client.js').GenerationReceipt>,
  ext: string,
) {
  const router = client();
  const idem = randomIdempotencyKey();
  const dir = resolve(process.cwd(), outDir ?? 'outputs', `router-${Date.now().toString(36)}`);
  await mkdir(dir, { recursive: true });
  await writeTextAtomic(join(dir, 'request.json'), JSON.stringify({ kind, idempotency_key: idem, submitted_at: new Date().toISOString() }, null, 2));
  // Derselbe Key geht an submit() und in den Body: ein Crash zwischen Einreichen
  // und Antworten darf beim Wiederholen nicht doppelt generieren.
  let receipt = await submit(router, idem);
  // Inline-Antworten (b64_json) direkt schreiben.
  const inline = (receipt.data as Array<Record<string, unknown>> | undefined)?.[0]?.b64_json;
  if (inline) {
    const outPath = join(dir, `result.${ext}`);
    await writeFile(outPath, Buffer.from(String(inline), 'base64'));
    return { id: receipt.id, status: 'completed', path: outPath };
  }
  receipt = await router.pollUntilDone(receipt);
  const bytes = await router.fetchResultBytes(receipt);
  const outPath = join(dir, `result.${ext}`);
  await writeFile(outPath, Buffer.from(bytes));
  return { id: receipt.id, status: receipt.status ?? 'completed', path: outPath };
}

export function buildRouterTools(opts: RouterToolOptions = {}) {
  const tools = [];
  // Ein geteilter, lazyer Client für alle Tools desselben Builders.
  let shared: RouterClient | undefined;
  const client = (): RouterClient => {
    if (shared === undefined) {
      shared = opts.makeClient ? opts.makeClient() : new RouterClient(resolveRouterConfig(process.env));
    }
    return shared;
  };

  tools.push(defineTool({
    name: 'router_models',
    host: 'independent',
    description: 'List models the Router may serve, grouped by mode (chat, rerank, embedding, image_generation, tts, search, …). Use mode to filter.',
    parameters: {
      mode: { type: 'string', description: 'Optional mode filter, e.g. "chat" or "image_generation".' },
    },
    output: { schema: { type: 'object', additionalProperties: true, properties: { models: { type: 'array', items: { type: 'object', additionalProperties: true } } } }, render: (_a, v) => jsonRender(v) },
    async execute(args) {
      const all = await client().models();
      const models = typeof args.mode === 'string' && args.mode
        ? all.filter((m) => m.mode === args.mode)
        : all;
      return { models: models.map((m) => ({ id: m.id, mode: m.mode ?? null })) };
    },
  }));

  tools.push(defineTool({
    name: 'router_embed',
    host: 'independent',
    description: 'Embed text (or a list of texts) via Router /v1/embeddings.',
    parameters: {
      model: { type: 'string', required: true, description: 'Embedding model id.' },
      input: { type: 'string', required: true, description: 'Text, or JSON array of texts.' },
    },
    output: { schema: { type: 'object', additionalProperties: true }, render: (_a, v) => jsonRender(v) },
    async execute(args) {
      let input: string | string[] = String(args.input);
      try { const parsed = JSON.parse(input); if (Array.isArray(parsed)) input = parsed.map(String); } catch { /* plain text */ }
      return asJson(await client().embed(String(args.model), input));
    },
  }));

  tools.push(defineTool({
    name: 'router_rerank',
    host: 'independent',
    description: 'Order documents by relevance to a query via Router /v1/rerank.',
    parameters: {
      model: { type: 'string', required: true },
      query: { type: 'string', required: true },
      documents: { type: 'string', required: true, description: 'JSON array of document strings.' },
      top_k: { type: 'number', description: 'Max results (optional).' },
    },
    output: { schema: { type: 'object', additionalProperties: true }, render: (_a, v) => jsonRender(v) },
    async execute(args) {
      const documents = JSON.parse(String(args.documents)) as string[];
      return asJson(await client().rerank(String(args.model), String(args.query), documents, typeof args.top_k === 'number' ? args.top_k : undefined));
    },
  }));

  tools.push(defineTool({
    name: 'router_search',
    host: 'independent',
    description: 'Search the web via Router /v1/search.',
    parameters: {
      query: { type: 'string', required: true },
      model: { type: 'string', description: 'Search model id (optional).' },
    },
    output: { schema: { type: 'object', additionalProperties: true }, render: (_a, v) => jsonRender(v) },
    async execute(args) {
      return asJson(await client().search(String(args.model ?? 'default-search'), String(args.query)));
    },
  }));

  tools.push(defineTool({
    name: 'router_translate',
    host: 'independent',
    description: 'Translate text via Router, or detect its language (detect=true).',
    parameters: {
      text: { type: 'string', required: true },
      to: { type: 'string', description: 'Target language code, e.g. "zh" or "en".' },
      detect: { type: 'boolean', description: 'Detect language instead of translating.' },
    },
    output: { schema: { type: 'object', additionalProperties: true }, render: (_a, v) => jsonRender(v) },
    async execute(args) {
      return asJson(await client().translate(String(args.text), {
        to: typeof args.to === 'string' ? args.to : undefined,
        detect: args.detect === true,
      }));
    },
  }));

  tools.push(defineTool({
    name: 'router_image',
    host: 'independent',
    description: 'Generate an image via Router (async). Saves the result under outputs/ and returns {id, path}.',
    parameters: {
      prompt: { type: 'string', required: true },
      model: { type: 'string', description: 'Image model id (optional).' },
      size: { type: 'string', description: 'Size, e.g. "1024x1024" (not with aspect_ratio).' },
      aspect_ratio: { type: 'string', description: 'Aspect ratio, e.g. "16:9" (not with size).' },
      negative: { type: 'string', description: 'Negative prompt (optional).' },
      seed: { type: 'number', description: 'Reproducibility seed (optional).' },
    },
    output: { schema: { type: 'object', additionalProperties: false, properties: { id: { type: 'string' }, status: { type: 'string' }, path: { type: 'string' } } }, render: (_a, v) => jsonRender(v) },
    async execute(args) {
      return runGeneration(client, opts.outDir, 'image', async (router, idem) => router.image(String(args.prompt), {
        model: typeof args.model === 'string' ? args.model : undefined,
        size: typeof args.size === 'string' ? args.size : undefined,
        aspectRatio: typeof args.aspect_ratio === 'string' ? args.aspect_ratio : undefined,
        negative: typeof args.negative === 'string' ? args.negative : undefined,
        seed: typeof args.seed === 'number' ? args.seed : undefined,
        idempotencyKey: idem,
      }), 'png');
    },
  }));

  tools.push(defineTool({
    name: 'router_generate',
    host: 'independent',
    description: 'Generate video, music or a 3D model via Router unified generations (async). Saves the result under outputs/ and returns {id, path}.',
    parameters: {
      family: { type: 'string', required: true, description: '"video" | "music" | "3d".' },
      prompt: { type: 'string', description: 'Prompt (optional for 3d when inputs.images is given).' },
      model: { type: 'string', description: 'Model id (required for music/3d; FlowStudio/<workflow> for workflows).' },
      inputs: { type: 'string', description: 'JSON object, e.g. {"images":["data:image/png;base64,…"]} for 3d.' },
      negative: { type: 'string' },
      seed: { type: 'number' },
    },
    output: { schema: { type: 'object', additionalProperties: false, properties: { id: { type: 'string' }, status: { type: 'string' }, path: { type: 'string' } } }, render: (_a, v) => jsonRender(v) },
    async execute(args) {
      const families = ['video', 'music', '3d'];
      const family = String(args.family).trim().toLowerCase();
      if (!families.includes(family)) {
        throw new Error(`router_generate: unbekanntes family "${args.family}" — erwartet: ${families.join(' | ')}`);
      }
      const ext = family === 'video' ? 'mp4' : family === 'music' ? 'mp3' : 'glb';
      return runGeneration(client, opts.outDir, family, async (router, idem) => router.generate(family as 'video' | 'music' | '3d', String(args.prompt ?? ''), {
        model: typeof args.model === 'string' ? args.model : undefined,
        inputs: typeof args.inputs === 'string' ? JSON.parse(args.inputs) as Record<string, unknown> : undefined,
        negative: typeof args.negative === 'string' ? args.negative : undefined,
        seed: typeof args.seed === 'number' ? args.seed : undefined,
        idempotencyKey: idem,
      }), ext);
    },
  }));

  tools.push(defineTool({
    name: 'router_speak',
    host: 'independent',
    description: 'Synthesize speech via Router (async). Pass a known voice ID from router_voices. Saves the audio under outputs/ and returns {id, path}.',
    parameters: {
      text: { type: 'string', required: true, description: 'Literal speech text.' },
      model: { type: 'string', description: 'TTS model id (optional).' },
      voice: { type: 'string', description: 'Voice ID from router_voices (required for path-addressed engines).' },
      format: { type: 'string', description: 'Audio format, e.g. "mp3".' },
    },
    output: { schema: { type: 'object', additionalProperties: false, properties: { id: { type: 'string' }, status: { type: 'string' }, path: { type: 'string' } } }, render: (_a, v) => jsonRender(v) },
    async execute(args) {
      return runGeneration(client, opts.outDir, 'speech', async (router, idem) => router.speak(String(args.text), {
        model: typeof args.model === 'string' ? args.model : undefined,
        voice: typeof args.voice === 'string' ? args.voice : undefined,
        format: typeof args.format === 'string' ? args.format : undefined,
        idempotencyKey: idem,
      }), typeof args.format === 'string' ? args.format.replace(/^\./, '') : 'wav');
    },
  }));

  tools.push(defineTool({
    name: 'router_voices',
    host: 'independent',
    description: 'List reusable voices from the Router voice library. Use a returned voice ID with router_speak.',
    parameters: {},
    output: { schema: { type: 'object', additionalProperties: true }, render: (_a, v) => jsonRender(v) },
    async execute() {
      return asJson(await client().voices());
    },
  }));

  tools.push(defineTool({
    name: 'router_voice_design',
    host: 'independent',
    description: 'Design a reusable voice from a description (e.g. "a tired night-shift radio host"). Save it with the save argument.',
    parameters: {
      description: { type: 'string', required: true },
      save: { type: 'string', description: 'Name to save the voice under (optional).' },
    },
    output: { schema: { type: 'object', additionalProperties: true }, render: (_a, v) => jsonRender(v) },
    async execute(args) {
      return asJson(await client().voiceDesign(String(args.description), {
        save: typeof args.save === 'string' ? args.save : undefined,
      }));
    },
  }));

  tools.push(defineTool({
    name: 'router_transcribe',
    host: 'independent',
    description: 'Transcribe an audio file via Router /v1/audio/transcriptions.',
    parameters: {
      file: { type: 'string', required: true, description: 'Path to an audio file.' },
      model: { type: 'string', description: 'STT model id (optional).' },
    },
    output: { schema: { type: 'object', additionalProperties: true }, render: (_a, v) => jsonRender(v) },
    async execute(args) {
      return asJson(await client().transcribe(String(args.file), typeof args.model === 'string' ? args.model : undefined));
    },
  }));

  return tools;
}
