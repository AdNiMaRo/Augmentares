// SPDX-License-Identifier: LicenseRef-Augmentares-MIT-Resale-1.0
// Router-Client für das @augmentares/router-Plugin. Spricht die Olares-Router-
// Data-Plane direkt an (gleiche Env-Verträge wie Lares, namespaced
// AUGMENTARES_ROUTER_*). Keine olares-cli-Abhängigkeit: Tokens liegen
// verschlüsselt im CLI-Store und werden nicht exportiert.
//
// Identität (Calling-Contract): sk-*-Bearer zuerst, dann x-caller-appid,
// dann X-BFL-USER. Die letzten beiden stempelt der Olares-Edge im Cluster;
// extern kommen sie aus der Konfiguration. Async-Arbeit (Bild/Video/Musik/3D/
// Speech) läuft über die Data-Plane-Basis und wird per Receipt gepollt
// (poll/result_url), mit stabiler Idempotency-Key.

export interface RouterConfig {
  /** Reguläre Basis (Katalog, Voice, sync-Operationen). */
  baseURL: string;
  /** Data-Plane-Basis (async-Generierung). Fallback: baseURL. */
  dataPlaneURL?: string;
  /** sk-*-Bearer-Key (optional; im Cluster stempelt der Edge). */
  apiKey?: string;
  /** x-caller-appid. Default: 'augmentares'. */
  appId?: string;
  /** X-BFL-USER (Olares-Username). */
  bflUser?: string;
  /** Injizierbar für Tests. Default: globalThis.fetch. */
  fetchImpl?: typeof fetch;
  /** Poll-Intervall (ms). Default: 1500. */
  pollIntervalMs?: number;
  /** Poll-Timeout (ms). Default: 15 min (Bild 5, Video 20 — hier einheitlich großzügig). */
  pollTimeoutMs?: number;
}

export class RouterError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly body?: string,
  ) {
    super(message);
    this.name = 'RouterError';
  }
}

export interface CatalogModel {
  id: string;
  mode?: string;
  object?: string;
  [key: string]: unknown;
}

export interface GenerationReceipt {
  id: string;
  status?: string;
  /** Poll-URL aus dem Receipt (sonst /v1/tasks/<id>). */
  poll?: string;
  /** Ergebnis-URL (Bytes oder JSON) aus dem Receipt. */
  result_url?: string;
  [key: string]: unknown;
}

const TERMINAL_OK = new Set(['completed', 'succeeded', 'success', 'done', 'ready']);
const TERMINAL_FAIL = new Set(['failed', 'error', 'cancelled', 'canceled']);

export class RouterClient {
  readonly baseURL: string;
  readonly dataPlaneURL: string;
  readonly apiKey?: string;
  readonly appId: string;
  readonly bflUser?: string;
  readonly pollIntervalMs: number;
  readonly pollTimeoutMs: number;
  private readonly doFetch: typeof fetch;

  constructor(config: RouterConfig) {
    if (!config.baseURL) throw new RouterError('Router baseURL fehlt (AUGMENTARES_ROUTER_BASE_URL)', 0);
    this.baseURL = config.baseURL.replace(/\/+$/, '');
    this.dataPlaneURL = (config.dataPlaneURL ?? config.baseURL).replace(/\/+$/, '');
    this.apiKey = config.apiKey || undefined;
    this.appId = config.appId || 'augmentares';
    this.bflUser = config.bflUser || undefined;
    this.doFetch = config.fetchImpl ?? globalThis.fetch.bind(globalThis);
    this.pollIntervalMs = config.pollIntervalMs ?? 1500;
    this.pollTimeoutMs = config.pollTimeoutMs ?? 15 * 60 * 1000;
  }

  private headers(extra: Record<string, string> = {}): Record<string, string> {
    const h: Record<string, string> = {
      'Content-Type': 'application/json',
      'x-caller-appid': this.appId,
      ...extra,
    };
    if (this.apiKey) h.Authorization = `Bearer ${this.apiKey}`;
    if (this.bflUser) h['x-bfl-user'] = this.bflUser;
    return h;
  }

  /** Header ohne Content-Type (fetch setzt ihn für FormData/Bytes selbst). */
  private headersNoContentType(extra: Record<string, string> = {}): Record<string, string> {
    const h = this.headers(extra);
    delete h['Content-Type'];
    return h;
  }

  private async request<T>(
    path: string,
    init: RequestInit & { json?: unknown } = {},
    opts: { dataPlane?: boolean } = {},
  ): Promise<T> {
    const base = opts.dataPlane ? this.dataPlaneURL : this.baseURL;
    const url = path.startsWith('http') ? path : joinPath(base, path);
    const res = await this.doFetch(url, {
      ...init,
      headers: { ...this.headers(), ...(init.headers as Record<string, string> | undefined) },
      ...(init.json !== undefined ? { body: JSON.stringify(init.json) } : {}),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new RouterError(`Router ${path} → HTTP ${res.status}: ${body.slice(0, 400)}`, res.status, body);
    }
    return (await res.json()) as T;
  }

  /** Katalog aller Modi (chat, rerank, embedding, image_generation, tts, search, …). */
  async models(): Promise<CatalogModel[]> {
    const res = await this.request<{ data: CatalogModel[] }>('/v1/models');
    return res.data ?? [];
  }

  async embed(model: string, input: string | string[]): Promise<unknown> {
    return this.request('/v1/embeddings', { method: 'POST', json: { model, input } });
  }

  async rerank(
    model: string,
    query: string,
    documents: string[],
    topK?: number,
  ): Promise<unknown> {
    return this.request('/v1/rerank', {
      method: 'POST',
      json: { model, query, documents, ...(topK !== undefined ? { top_k: topK } : {}) },
    });
  }

  async search(model: string, query: string): Promise<unknown> {
    return this.request('/v1/search', { method: 'POST', json: { model, query } });
  }

  async translate(text: string, opts: { to?: string; detect?: boolean } = {}): Promise<unknown> {
    return this.request('/v1/translate', {
      method: 'POST',
      json: { text, ...(opts.to ? { target_language: opts.to } : {}), ...(opts.detect ? { detect: true } : {}) },
    });
  }

  /**
   * Async-Generierung einreichen. Gibt das Receipt zurück (id + poll/result_url).
   * Inline-Antworten (b64_json / data) werden als Receipt mit status=completed
   * normalisiert, damit Aufrufer einen Pfad haben.
   */
  async submitGeneration(
    path: string,
    body: Record<string, unknown>,
    idempotencyKey: string,
  ): Promise<GenerationReceipt> {
    const res = await this.request<Record<string, unknown>>(path, {
      method: 'POST',
      json: body,
      headers: { 'Idempotency-Key': idempotencyKey },
    }, { dataPlane: true });
    const id = String(res.id ?? res.generation_id ?? res.task_id ?? '');
    if (res.data && Array.isArray(res.data) && (res.data as Array<Record<string, unknown>>)[0]?.b64_json) {
      return { ...res, id: id || 'inline', status: 'completed' };
    }
    if (!id) throw new RouterError(`Router ${path}: Antwort ohne Generierungs-ID: ${JSON.stringify(res).slice(0, 300)}`, 502);
    return {
      ...res,
      id,
      poll: typeof res.poll === 'string' ? res.poll : `/v1/tasks/${id}`,
      status: typeof res.status === 'string' ? res.status : 'pending',
    };
  }

  /** Receipt bis zum Terminal-Status pollen. */
  async pollUntilDone(receipt: GenerationReceipt): Promise<GenerationReceipt> {
    const deadline = Date.now() + this.pollTimeoutMs;
    let current = receipt;
    while (!TERMINAL_OK.has((current.status ?? '').toLowerCase())) {
      if (TERMINAL_FAIL.has((current.status ?? '').toLowerCase())) {
        throw new RouterError(`Generierung ${current.id} fehlgeschlagen: ${JSON.stringify(current).slice(0, 300)}`, 502);
      }
      if (Date.now() > deadline) {
        throw new RouterError(`Generierung ${current.id} nach ${this.pollTimeoutMs}ms nicht fertig (Receipt bleibt sammelbar)`, 504);
      }
      await new Promise((r) => setTimeout(r, this.pollIntervalMs));
      current = await this.request<GenerationReceipt>(current.poll ?? `/v1/tasks/${current.id}`);
    }
    return current;
  }

  /** Fertiges Ergebnis (Bytes) holen. */
  async fetchResultBytes(receipt: GenerationReceipt): Promise<ArrayBuffer> {
    const url = receipt.result_url ?? `/v1/tasks/${receipt.id}/result`;
    const res = await this.doFetch(url.startsWith('http') ? url : joinPath(this.dataPlaneURL, url), {
      headers: this.headersNoContentType(),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new RouterError(`Router result ${url} → HTTP ${res.status}: ${body.slice(0, 300)}`, res.status, body);
    }
    return res.arrayBuffer();
  }

  /** Bild über die OpenAI-Route einreichen. */
  async image(prompt: string, opts: { model?: string; size?: string; aspectRatio?: string; negative?: string; seed?: number } = {}): Promise<GenerationReceipt> {
    return this.submitGeneration('/v1/images/generations', {
      ...(opts.model ? { model: opts.model } : {}),
      prompt,
      ...(opts.size ? { size: opts.size } : {}),
      ...(opts.aspectRatio ? { aspect_ratio: opts.aspectRatio } : {}),
      ...(opts.negative ? { negative_prompt: opts.negative } : {}),
      ...(opts.seed !== undefined ? { seed: opts.seed } : {}),
    }, randomIdempotencyKey());
  }

  /** Unified-Generierung (Video/Musik/3D) über /v1/generations. */
  async generate(family: 'video' | 'music' | '3d', prompt: string, opts: { model?: string; inputs?: Record<string, unknown>; negative?: string; seed?: number } = {}): Promise<GenerationReceipt> {
    return this.submitGeneration('/v1/generations', {
      family,
      ...(opts.model ? { model: opts.model } : {}),
      ...(prompt ? { prompt } : {}),
      ...(opts.inputs ? { inputs: opts.inputs } : {}),
      ...(opts.negative ? { negative_prompt: opts.negative } : {}),
      ...(opts.seed !== undefined ? { seed: opts.seed } : {}),
    }, randomIdempotencyKey());
  }

  /** Speech einreichen (async, Voice-ID Pflicht für Pfad-Engines). */
  async speak(text: string, opts: { model?: string; voice?: string; format?: string } = {}): Promise<GenerationReceipt> {
    return this.submitGeneration('/v1/audio/speech', {
      ...(opts.model ? { model: opts.model } : {}),
      input: text,
      ...(opts.voice ? { voice: opts.voice } : {}),
      ...(opts.format ? { format: opts.format } : {}),
    }, randomIdempotencyKey());
  }

  async voices(): Promise<unknown> {
    return this.request('/v1/voices');
  }

  async voiceDesign(description: string, opts: { save?: string } = {}): Promise<unknown> {
    return this.request('/v1/voices/design', {
      method: 'POST',
      json: { description, ...(opts.save ? { save: opts.save } : {}) },
    }, { dataPlane: true });
  }

  /** Transkription (Multipart-Upload). */
  async transcribe(filePath: string, model?: string): Promise<unknown> {
    const { readFile } = await import('node:fs/promises');
    const { basename } = await import('node:path');
    const bytes = await readFile(filePath);
    const form = new FormData();
    form.append('file', new Blob([bytes]), basename(filePath));
    if (model) form.append('model', model);
    const res = await this.doFetch(joinPath(this.baseURL, '/v1/audio/transcriptions'), {
      method: 'POST',
      headers: this.headersNoContentType(),
      body: form,
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new RouterError(`Router /v1/audio/transcriptions → HTTP ${res.status}: ${body.slice(0, 300)}`, res.status, body);
    }
    return res.json();
  }
}

export function randomIdempotencyKey(): string {
  return `augmentares-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Basis + Pfad verketten ohne `/v1`-Doppelung: Die Basis endet typischerweise
 * auf `/v1`, Receipts liefern Pfade wie `/v1/tasks/<id>` — ohne Stripping
 * würde `…/v1/v1/tasks/…` entstehen.
 */
export function joinPath(base: string, path: string): string {
  const cleanBase = base.replace(/\/+$/, '');
  const cleanPath = path.replace(/^\/+/, '');
  if (cleanBase.endsWith('/v1') && cleanPath.startsWith('v1/')) return `${cleanBase}/${cleanPath.slice(3)}`;
  return `${cleanBase}/${cleanPath}`;
}

export function resolveRouterConfig(env: NodeJS.ProcessEnv): RouterConfig {
  const baseURL = env.AUGMENTARES_ROUTER_BASE_URL || env.AUGMENTARES_LLM_BASE_URL || '';
  return {
    baseURL,
    dataPlaneURL: env.AUGMENTARES_ROUTER_DATA_PLANE_URL || undefined,
    apiKey: env.AUGMENTARES_ROUTER_API_KEY || env.AUGMENTARES_LLM_API_KEY || undefined,
    appId: env.AUGMENTARES_ROUTER_APP_ID || env.AUGMENTARES_OLARES_APP_ID || 'augmentares',
    bflUser: env.AUGMENTARES_BFL_USER || undefined,
  };
}
