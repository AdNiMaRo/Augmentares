// SPDX-License-Identifier: LicenseRef-Augmentares-MIT-Resale-1.0
// Remote-Namespace `augmentaresMemory` — Datenkanal für die Memory-Graph-UI
// (rechtes Sidebar-Panel). Minimaler Index zuerst (keine Bodies); Details
// werden lazy pro Knoten bzw. per Load-all nachgeladen.

import { readFile } from 'node:fs/promises';
import type { Context } from '@deepseek-ai/cordis';
import { Remote, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol';
import {
  resolveRoots,
  scanCacheFor,
  type MemoryEntry,
  type MemoryScope,
  type MemoryType,
} from '@augmentares/memory';

/** Knoten des minimalen Index — bewusst ohne Body. */
export interface MemoryGraphNode {
  id: string;
  scope: MemoryScope;
  name: string;
  type: MemoryType;
  description: string;
  tags: string[];
}

/** Kante zwischen zwei Knoten (Promotion, Gleichnamigkeit, gemeinsames Tag). */
export interface MemoryGraphEdge {
  from: string;
  to: string;
  kind: 'promotion' | 'same-name' | 'shared-tag';
}

export interface MemoryGraphIndex {
  generated: string;
  nodes: MemoryGraphNode[];
  edges: MemoryGraphEdge[];
}

/** Detail-Ansicht eines Knotens inkl. Body und Roh-`.md` für den Doppelklick-Export. */
export interface MemoryGraphDetail extends MemoryGraphNode {
  body: string;
  raw: string;
  path: string;
}

const MAX_TAG_EDGES = 200;

/** Host-Remote für die Memory-Graph-UI. */
export class AugmentaresMemoryRemote extends TypertRemoteService {
  static inject = ['sessions'];

  constructor(ctx: Context) {
    super(ctx, 'augmentaresMemory');
  }

  /** Minimaler Index: alle Einträge ohne Bodies, plus abgeleitete Kanten. */
  @Remote
  async index(sessionId: string | undefined, signal: AbortSignal): Promise<MemoryGraphIndex> {
    signal.throwIfAborted();
    const entries = await this.scan(sessionId, signal);
    return { generated: new Date().toISOString(), nodes: entries.map(toNode), edges: buildEdges(entries) };
  }

  /** Lazy-Load eines einzelnen Knotens (Body + Rohdatei). */
  @Remote
  async load(sessionId: string | undefined, scope: MemoryScope, name: string, signal: AbortSignal): Promise<MemoryGraphDetail | undefined> {
    signal.throwIfAborted();
    const entries = await this.scan(sessionId, signal);
    const entry = entries.find((e) => e.scope === scope && e.frontmatter.name === name);
    if (entry === undefined) return undefined;
    return { ...toNode(entry), body: entry.body, raw: await readFile(entry.path, 'utf8'), path: entry.path };
  }

  /** Alle Einträge inkl. Bodies (Load-all aus der UI). */
  @Remote
  async loadAll(sessionId: string | undefined, signal: AbortSignal): Promise<MemoryGraphDetail[]> {
    signal.throwIfAborted();
    const entries = await this.scan(sessionId, signal);
    return Promise.all(
      entries.map(async (entry) => ({
        ...toNode(entry),
        body: entry.body,
        raw: await readFile(entry.path, 'utf8'),
        path: entry.path,
      })),
    );
  }

  private async scan(sessionId: string | undefined, signal: AbortSignal): Promise<MemoryEntry[]> {
    signal.throwIfAborted();
    const cwd = this.cwdOf(sessionId) ?? process.cwd();
    const roots = resolveRoots(cwd);
    const { entries } = await scanCacheFor(roots).scan(roots, { onWarning: () => {} });
    return entries;
  }

  private cwdOf(sessionId: string | undefined): string | undefined {
    if (sessionId === undefined || sessionId === '') return undefined;
    try {
      const session = (this.ctx as unknown as { sessions?: { get(id: string): { header?: { cwd?: string } } | undefined } }).sessions?.get(sessionId);
      return session?.header?.cwd;
    } catch {
      return undefined;
    }
  }
}

function toNode(entry: MemoryEntry): MemoryGraphNode {
  return {
    id: `${entry.scope}:${entry.frontmatter.name}`,
    scope: entry.scope,
    name: entry.frontmatter.name,
    type: entry.frontmatter.type,
    description: entry.frontmatter.description,
    tags: entry.frontmatter.tags ?? [],
  };
}

/** Kanten: Promotion-Pointer, Gleichnamigkeit über Scopes, gemeinsame Tags (gedeckelt). */
function buildEdges(entries: MemoryEntry[]): MemoryGraphEdge[] {
  const edges: MemoryGraphEdge[] = [];
  const seen = new Set<string>();
  const add = (from: string, to: string, kind: MemoryGraphEdge['kind']): void => {
    if (from === to) return;
    const key = `${kind}|${from}|${to}`;
    if (seen.has(key)) return;
    seen.add(key);
    edges.push({ from, to, kind });
  };
  const byName = new Map<string, MemoryEntry[]>();
  for (const entry of entries) {
    const list = byName.get(entry.frontmatter.name) ?? [];
    list.push(entry);
    byName.set(entry.frontmatter.name, list);
  }
  for (const entry of entries) {
    const id = `${entry.scope}:${entry.frontmatter.name}`;
    if (entry.frontmatter.globalId !== undefined && entry.frontmatter.globalId !== '') {
      add(id, `global:${entry.frontmatter.globalId}`, 'promotion');
    }
    for (const other of byName.get(entry.frontmatter.name) ?? []) {
      if (other.scope !== entry.scope) add(id, `${other.scope}:${other.frontmatter.name}`, 'same-name');
    }
  }
  const byTag = new Map<string, MemoryEntry[]>();
  for (const entry of entries) {
    for (const tag of entry.frontmatter.tags ?? []) {
      const list = byTag.get(tag) ?? [];
      list.push(entry);
      byTag.set(tag, list);
    }
  }
  let tagEdges = 0;
  for (const list of byTag.values()) {
    for (let i = 0; i < list.length && tagEdges < MAX_TAG_EDGES; i++) {
      for (let j = i + 1; j < list.length && tagEdges < MAX_TAG_EDGES; j++) {
        add(`${list[i].scope}:${list[i].frontmatter.name}`, `${list[j].scope}:${list[j].frontmatter.name}`, 'shared-tag');
        tagEdges++;
      }
    }
  }
  return edges;
}

export default AugmentaresMemoryRemote;
