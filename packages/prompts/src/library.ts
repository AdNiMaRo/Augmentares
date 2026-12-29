// SPDX-License-Identifier: LicenseRef-Augmentares-MIT-Resale-1.0
// Prompt-Bibliotheks-Operationen: listen, holen, anlegen, revidieren, rendern.
// Ein Prompt = eine `*.md` im Prompt-Root (caller entscheidet global/projekt).

import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { stringify } from 'yaml';
import { fileLocks, writeTextAtomic } from '@augmentares/memory';
import { parsePromptFile, PromptParseError } from './parse.js';
import type { Prompt, PromptFrontmatter } from './types.js';

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

/** Prompt-Frontmatter + Body serialisieren (nur gesetzte Felder). */
function serializePrompt(frontmatter: PromptFrontmatter, body: string): string {
  const fm: Record<string, unknown> = {
    name: frontmatter.name,
    description: frontmatter.description,
    version: frontmatter.version,
  };
  if (frontmatter.tags !== undefined) fm.tags = frontmatter.tags;
  if (frontmatter.variables !== undefined) fm.variables = frontmatter.variables;
  if (frontmatter.revisions !== undefined) fm.revisions = frontmatter.revisions;
  return `---\n${stringify(fm)}---\n\n${body.trim()}\n`;
}

export interface ListPromptsResult {
  prompts: Prompt[];
  /** Warnungen für malformed Dateien (Scan läuft weiter). */
  warnings: string[];
}

/** Alle `*.md`-Prompts eines Verzeichnisses listen (malformed → warnings). */
export async function listPrompts(dir: string): Promise<ListPromptsResult> {
  let files: string[];
  try {
    files = await readdir(dir);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { prompts: [], warnings: [] };
    throw error;
  }
  // Ein einzelnes Verzeichnis, wenige Dateien: Parallelität trägt hier nichts,
  // der serielle Pfad gibt die ersten Fehler in Dateireihenfolge zurück.
  if (files.filter(file => file.endsWith('.md')).length < 4) {
    const prompts: Prompt[] = [];
    const warnings: string[] = [];
    for (const file of files.sort()) {
      if (!file.endsWith('.md')) continue;
      const path = join(dir, file);
      try {
        const raw = await readFile(path, 'utf8');
        const { frontmatter, body } = parsePromptFile(raw, path);
        prompts.push({ frontmatter, body, path });
      } catch (error) {
        if (error instanceof PromptParseError) warnings.push(error.message);
        else throw error;
      }
    }
    return { prompts, warnings };
  }
  return listPromptsParallel(dir);
}

/**
 * Alle `*.md`-Prompts parallel lesen: erst alle Bytes holen, dann nacheinander
 * parsen (Parse ist synchron, das Lesen nicht). Gereiht wie der serielle Pfad,
 * damit `prompts` deterministisch sortiert bleibt.
 */
async function listPromptsParallel(dir: string): Promise<{ prompts: Prompt[]; warnings: string[] }> {
  const names = (await readdir(dir)).filter(file => file.endsWith('.md')).sort();
  const raws = await Promise.all(names.map(async (file): Promise<{ file: string; raw?: string; error?: Error }> => {
    try {
      return { file, raw: await readFile(join(dir, file), 'utf8') };
    } catch (error) {
      return { file, error: error as Error };
    }
  }));
  const prompts: Prompt[] = [];
  const warnings: string[] = [];
  for (const item of raws) {
    const path = join(dir, item.file);
    if (item.raw === undefined) {
      // Lesefehler: PromptParseError-artige Behandlung nur für Parse, Rest werfen.
      if ((item.error as NodeJS.ErrnoException).code === 'ENOENT') continue;
      throw item.error;
    }
    try {
      const { frontmatter, body } = parsePromptFile(item.raw, path);
      prompts.push({ frontmatter, body, path });
    } catch (error) {
      if (error instanceof PromptParseError) warnings.push(error.message);
      else throw error;
    }
  }
  return { prompts, warnings };
}

/** Prompt per stabiler ID (name) holen; null wenn nicht vorhanden. */
export async function getPrompt(dir: string, name: string): Promise<Prompt | null> {
  const path = join(dir, `${name}.md`);
  try {
    const raw = await readFile(path, 'utf8');
    const { frontmatter, body } = parsePromptFile(raw, path);
    return { frontmatter, body, path };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

export interface CreatePromptInput {
  name: string;
  description: string;
  /** Template-Body mit [Variable]-Platzhaltern. */
  body: string;
  tags?: string[];
  variables?: string[];
}

/**
 * Neuen Prompt anlegen (version 1). Wirft, wenn die ID schon existiert.
 *
 * Existenzprüfung + Schreiben liegen unter derselben Pfad-Lock: zwei parallele
 * `createPrompt('x')` dürfen nicht beide durchkommen und die eine Datei
 * gegeneinander überschreiben. Geschieht atomar (temp + rename), ein Abbruch
 * mitten im Write lässt also immer die alte oder die neue Fassung, nie zwei.
 */
export async function createPrompt(dir: string, input: CreatePromptInput): Promise<Prompt> {
  return fileLocks.run(join(dir, `${input.name}.md`), async () => {
    const path = join(dir, `${input.name}.md`);
    try {
      await readFile(path, 'utf8');
      throw new Error(`prompt already exists: ${input.name}`);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    const frontmatter: PromptFrontmatter = {
      name: input.name,
      description: input.description,
      version: 1,
      ...(input.tags !== undefined ? { tags: input.tags } : {}),
      ...(input.variables !== undefined ? { variables: input.variables } : {}),
      revisions: [{ version: 1, date: today(), note: 'Erstfassung.' }],
    };
    await writeTextAtomic(path, serializePrompt(frontmatter, input.body));
    return { frontmatter, body: input.body.trim(), path };
  });
}

/**
 * Prompt revidieren: `version` +1, Changelog-Note vorne dran, Body ersetzt.
 * Gibt den neuen Prompt-Zustand zurück.
 *
 * Read-Modify-Write unter der Pfad-Lock: ohne sie verloren zwei parallele
 * Revisonen dieselbe `version` und die zweite überschrieb die erste.
 */
export async function revisePrompt(dir: string, name: string, newBody: string, note: string): Promise<Prompt> {
  return fileLocks.run(join(dir, `${name}.md`), async () => {
    const existing = await getPrompt(dir, name);
    if (existing === null) throw new Error(`prompt not found: ${name}`);
    const version = existing.frontmatter.version + 1;
    const revisions = [{ version, date: today(), note }, ...(existing.frontmatter.revisions ?? [])];
    const frontmatter: PromptFrontmatter = { ...existing.frontmatter, version, revisions };
    await writeTextAtomic(existing.path, serializePrompt(frontmatter, newBody));
    return { frontmatter, body: newBody.trim(), path: existing.path };
  });
}

/**
 * Prompt rendern: `[Variable]`-Platzhalter durch Werte aus `vars` ersetzen.
 * Platzhalter ohne Wert bleiben unverändert (Aufrufer kann nachprüfen).
 * Konvention: `[clipboard]` ist ein normaler Variable-Name (Augmentor-Muster).
 */
export function renderPrompt(prompt: Prompt, vars: Record<string, string>): string {
  return prompt.body.replace(/\[([A-Za-z0-9_]+)\]/g, (match, varName: string) =>
    Object.prototype.hasOwnProperty.call(vars, varName) ? vars[varName] : match,
  );
}