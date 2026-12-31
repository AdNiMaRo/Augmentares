// SPDX-License-Identifier: LicenseRef-Augmentares-MIT-Resale-1.0
// Sidecar-Registry für Remote-Sessions.
//
// Der Session-Header kennt keine erweiterbare Klassifizierung (`origin`
// ist auf subagent/side/rewind beschränkt und attachSession validiert das
// lokale cwd), daher trägt die Remote-Bindung (Agent-ID, Transport,
// remotees Arbeitsverzeichnis) in einer atomar geschriebenen JSON-Datei
// unterhalb des Host-Homes. Die UI liest sie über den Remote-Service.

import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { writeTextAtomic } from '@augmentares/memory';
import type { RemoteSessionMeta } from './types.js';

type Store = Record<string, RemoteSessionMeta>;

export class RemoteSessionRegistry {
  private readonly file: string;
  private store: Store | undefined;
  private loadPromise: Promise<void> | undefined;

  constructor(baseDir: string) {
    this.file = join(baseDir, 'sessions.json');
  }

  private async load(): Promise<Store> {
    if (this.store !== undefined) return this.store;
    if (this.loadPromise === undefined) {
      this.loadPromise = (async () => {
        try {
          const raw = await readFile(this.file, 'utf8');
          this.store = JSON.parse(raw) as Store;
        } catch {
          this.store = {};
        }
      })();
    }
    await this.loadPromise;
    return this.store ?? {};
  }

  private async save(store: Store): Promise<void> {
    await mkdir(join(this.file, '..'), { recursive: true });
    await writeTextAtomic(this.file, `${JSON.stringify(store, null, 2)}\n`);
  }

  async get(sessionId: string): Promise<RemoteSessionMeta | undefined> {
    const store = await this.load();
    return store[sessionId];
  }

  async all(): Promise<RemoteSessionMeta[]> {
    const store = await this.load();
    return Object.values(store).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async mark(sessionId: string, meta: Omit<RemoteSessionMeta, 'sessionId' | 'createdAt' | 'updatedAt'> & { createdAt?: string }): Promise<RemoteSessionMeta> {
    const store = await this.load();
    const previous = store[sessionId];
    const now = new Date().toISOString();
    const entry: RemoteSessionMeta = {
      ...meta,
      sessionId,
      createdAt: previous?.createdAt ?? meta.createdAt ?? now,
      updatedAt: now,
    };
    store[sessionId] = entry;
    await this.save(store);
    return entry;
  }

  async remove(sessionId: string): Promise<void> {
    const store = await this.load();
    if (store[sessionId] === undefined) return;
    delete store[sessionId];
    await this.save(store);
  }
}
