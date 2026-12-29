// SPDX-License-Identifier: LicenseRef-Augmentares-MIT-Resale-1.0
// @augmentares/router — dsh-Plugin: Olares-Router-Fähigkeiten als Tools.
//
// Verdrahtung (Profile): insert in cordis.patch.yml wie @augmentares/dsh-memory.
// Env (siehe docs/lares-capability-gap.md):
//   AUGMENTARES_ROUTER_BASE_URL        reguläre Basis (/v1) — Fallback: AUGMENTARES_LLM_BASE_URL
//   AUGMENTARES_ROUTER_DATA_PLANE_URL  async-Generierung (Fallback: Basis)
//   AUGMENTARES_ROUTER_API_KEY         sk-*-Bearer (Fallback: AUGMENTARES_LLM_API_KEY)
//   AUGMENTARES_ROUTER_APP_ID          x-caller-appid (Default: augmentares)
//   AUGMENTARES_BFL_USER               X-BFL-USER

import type { Context } from '@deepseek-ai/cordis';
import z from '@deepseek-ai/schemastery';
import { buildRouterTools } from './tools.js';

export interface RouterPluginConfig {
  enabled?: boolean;
  outDir?: string;
}

export const inject = ['tools'];

export const Config: z<RouterPluginConfig> = z.object({
  enabled: z.boolean().default(true),
  outDir: z.string().default('outputs'),
});

export function apply(ctx: Context, config: RouterPluginConfig = {}): void {
  if (config.enabled === false) return;
  for (const tool of buildRouterTools({ outDir: config.outDir ?? 'outputs' })) {
    ctx.tools.register(tool);
  }
}

export { RouterClient, resolveRouterConfig, randomIdempotencyKey, RouterError, joinPath, isRetryableStatus } from './client.js';
export type { RouterConfig, CatalogModel, GenerationReceipt } from './client.js';
export { buildRouterTools } from './tools.js';
export type { RouterToolOptions } from './tools.js';
