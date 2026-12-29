// SPDX-License-Identifier: LicenseRef-Augmentares-MIT-Resale-1.0
// Augmentares dsh plugin — verdrahtet das Memory-Substrat (@augmentares/memory) in den
// dsh-Harness:
//   1. `search_memory`-Tool (Layer-1-Suche, deterministisch) für das Modell.
//   2. Memory-as-skills-Provider — memory-Einträge werden über ctx.skills gemeldet und sind
//      damit über das vorhandene `skill`-Tool (load_skill) ladbar. Kein fork, Wiederverwendung.
//
// Das Substrat selbst bleibt dsh-agnostisch; dieses Paket ist der einzige dsh-Adapter.

import { readFile } from 'node:fs/promises';
import type { Context } from '@deepseek-ai/cordis';
import z from '@deepseek-ai/schemastery';
import { defineTool } from '@deepseek-ai/dsh-tools';
import type { SkillCandidate, SkillDefinition } from '@deepseek-ai/dsh-skill';
import {
  resolveRoots,
  scanCacheFor,
  invalidateScanCaches,
  searchEntries,
  parseMemoryFile,
  type MemoryEntry,
  type MemoryScope,
  type MemoryType,
} from '@augmentares/memory';
import { registerReflection } from './reflection.js';
import { AugmentaresMemoryRemote } from './remote.js';

export const name = 'augmentares-memory';
export const inject = ['tools', 'skills', 'workingDirectory'];

/** Provider-Name im ctx.skills-Registry. */
const PROVIDER_NAME = 'augmentares-memory';
/** Skill-Source-Label (dsh-SkillSource akzeptiert Custom-Strings). */
const SKILL_SOURCE = 'augmentares';
/**
 * Rank für Memory-Kandidaten. Lower wins bei Namensdubletten. Memory ist additives Wissen und
 * soll keine dsh-internen Skills überschlagen, daher ein Range hinter den Projekt-Roots
 * (project-dsh 100 … user-agents 500) aber vor bundled (600): 550.
 */
const MEMORY_SKILL_RANK = 550;

export interface Config {
  /** Memory-Einträge als Skills melden (load_skill). Default: true. */
  exposeAsSkills?: boolean;
  /** Das search_memory-Tool registrieren. Default: true. */
  enableSearchTool?: boolean;
  /** End-of-Session-Reflexions-Hook (opt-in). */
  reflection?: {
    enabled?: boolean;
    targetScope?: string;
    indexOut?: string;
    cwd?: string;
    extractor?: string;
    model?: string;
    trigger?: string;
  };
}

export const Config: z<Config> = z.object({
  exposeAsSkills: z.boolean().default(true),
  enableSearchTool: z.boolean().default(true),
  reflection: z.object({
    enabled: z.boolean().default(false),
    targetScope: z.string(),
    indexOut: z.string(),
    cwd: z.string(),
    extractor: z.string(),
    model: z.string(),
    trigger: z.string(),
  }),
});

export function apply(ctx: Context, config: Config = {}): void {
  // Datenkanal für die Memory-Graph-UI (rechter Sidebar-Tab).
  ctx.plugin(AugmentaresMemoryRemote);
  const exposeAsSkills = config.exposeAsSkills ?? true;
  const enableSearchTool = config.enableSearchTool ?? true;
  // Ein Cache je Root-Set (Fassade `scanCacheFor` unten), geteilt von Tool und
  // Skills-Provider: dieselben roots kosten sonst zwei komplette Reads +
  // YAML-Parses pro Runde. Nach einem Reflexions-Write wird er verworfen.
  const cacheFor = (roots: ReturnType<typeof resolveRoots>) => scanCacheFor(roots);
  const invalidateCaches = (roots: ReturnType<typeof resolveRoots>): void => invalidateScanCaches(roots.byScope.project);

  if (enableSearchTool) {
    const searchTool = defineTool({
      name: 'search_memory',
      host: 'independent',
      description:
        'Search Augmentares memory (global/user/project scopes) for facts, preferences, experiences, and decisions. Deterministic filesystem search over name/description/tags/body. Empty query lists all entries.',
      parameters: {
        query: { type: 'string', required: true, description: 'Search term; empty string lists all entries.' },
        scope: { type: 'string', description: 'Comma-separated scopes filter: global,user,project.' },
        type: { type: 'string', description: 'Comma-separated types filter: fact,preference,experience,decision.' },
        limit: { type: 'number', description: 'Maximum hits (default 20).' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            hits: {
              type: 'array',
              items: {
                type: 'object',
                additionalProperties: false,
                properties: {
                  name: { type: 'string', required: true },
                  scope: { type: 'string', required: true },
                  type: { type: 'string', required: true },
                  description: { type: 'string', required: true },
                  snippet: { type: 'string' },
                },
              },
            },
          },
        },
        render: (_args, value) => [{ type: 'text', text: JSON.stringify(value, null, 2) }],
      },
      async execute(args, exec) {
        const cwd = (await resolveCwd(ctx, exec)) ?? process.cwd();
        const roots = resolveRoots(cwd);
        const { entries } = await cacheFor(roots).scan(roots, { onWarning: () => {} });
        const hits = await searchEntries(entries, {
          query: typeof args.query === 'string' ? args.query : '',
          limit: typeof args.limit === 'number' ? args.limit : 20,
          ...(typeof args.scope === 'string' && args.scope !== ''
            ? { scopes: args.scope.split(',').map((s) => s.trim()) as MemoryScope[] }
            : {}),
          ...(typeof args.type === 'string' && args.type !== ''
            ? { types: args.type.split(',').map((t) => t.trim()) as MemoryType[] }
            : {}),
        });
        return {
          hits: hits.map((h) => ({
            name: h.entry.name,
            scope: h.entry.scope,
            type: h.entry.type,
            description: h.entry.description,
            ...(h.snippet ? { snippet: h.snippet } : {}),
          })),
        };
      },
    });
    ctx.tools.register(searchTool);
  }

  if (exposeAsSkills) {
    ctx.skills.registerProvider((_control) => ({
      name: PROVIDER_NAME,
      list: async (options) => {
        const roots = resolveRoots(options.cwd);
        const { entries } = await cacheFor(roots).scan(roots, { onWarning: () => {} });
        options.signal?.throwIfAborted();
        return entries.map(entryToCandidate);
      },
      get: async (candidate) => {
        const path = candidate.locator;
        if (typeof path !== 'string') return undefined;
        try {
          const raw = await readFile(path, 'utf8');
          const { frontmatter, body } = parseMemoryFile(raw, path);
          const scope = (candidate.metadata?.scope as MemoryScope | undefined) ?? 'project';
          return entryToDefinition({ frontmatter, body, path, scope });
        } catch {
          return undefined;
        }
      },
    }));
  }

  const reflection = config.reflection;
  if (reflection?.enabled === true) {
    // Reflexion schreibt Einträge; danach wäre der Scan-Cache stale. Hooks setzen
    // hier nur den Trigger — die Verwerfung passiert im reflect-Wrapper.
    const reflectCwd = reflection.cwd;
    registerReflection(ctx, {
      enabled: true,
      ...(reflection.targetScope !== undefined ? { targetScope: reflection.targetScope as MemoryScope } : {}),
      ...(reflection.indexOut !== undefined ? { indexOut: reflection.indexOut } : {}),
      ...(reflectCwd !== undefined ? { cwd: reflectCwd } : {}),
      ...(reflection.extractor !== undefined ? { extractor: reflection.extractor === 'llm' ? 'llm' : 'marker' } : {}),
      ...(reflection.model !== undefined ? { model: reflection.model } : {}),
      ...(reflection.trigger !== undefined ? { trigger: reflection.trigger === 'turn-end' ? 'turn-end' : 'session-end' } : {}),
      onReflect: async () => {
        invalidateCaches(resolveRoots(reflectCwd ?? process.cwd()));
      },
    });
  }
}

/** cwd-Auflösung für das Tool — wie dsh-tool-skill: Host-Cwd oder Arbeitsverzeichnis sicherstellen. */
async function resolveCwd(ctx: Context, exec: { agent?: unknown; signal?: AbortSignal }): Promise<string | undefined> {
  try {
    const agent = exec.agent as { session?: unknown } | undefined;
    if (agent === undefined || agent.session === undefined) return undefined;
    const wd = (ctx as unknown as { workingDirectory?: { host(s: unknown): { cwd?: string } | undefined; ensure(a: unknown, sig?: AbortSignal): Promise<string> } }).workingDirectory;
    if (wd === undefined) return undefined;
    const host = wd.host(agent.session);
    if (host !== undefined && typeof host.cwd === 'string') return host.cwd;
    return await wd.ensure(agent, exec.signal);
  } catch {
    return undefined;
  }
}

function entryToCandidate(entry: MemoryEntry): SkillCandidate {
  return {
    name: entry.frontmatter.name,
    description: entry.frontmatter.description,
    ...(entry.frontmatter.whenToUse ? { whenToUse: entry.frontmatter.whenToUse } : {}),
    invocation: { modelInvocable: true, userInvocable: true },
    provider: PROVIDER_NAME,
    source: SKILL_SOURCE,
    rank: MEMORY_SKILL_RANK,
    locator: entry.path,
    path: entry.path,
    metadata: { scope: entry.scope, type: entry.frontmatter.type, tags: entry.frontmatter.tags ?? [] },
  };
}

function entryToDefinition(entry: MemoryEntry): SkillDefinition {
  return {
    name: entry.frontmatter.name,
    description: entry.frontmatter.description,
    ...(entry.frontmatter.whenToUse ? { whenToUse: entry.frontmatter.whenToUse } : {}),
    invocation: { modelInvocable: true, userInvocable: true },
    provider: PROVIDER_NAME,
    source: SKILL_SOURCE,
    path: entry.path,
    metadata: { scope: entry.scope, type: entry.frontmatter.type, tags: entry.frontmatter.tags ?? [] },
    content: entry.body,
  };
}