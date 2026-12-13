// SPDX-License-Identifier: LicenseRef-Augmentares-MIT-Resale-1.0
// Prompt-Bibliotheks-Operationen: listen, holen, anlegen, revidieren, rendern.
// Ein Prompt = eine `*.md` im Prompt-Root (caller entscheidet global/projekt).

import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { stringify } from 'yaml';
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
  const prompts: Prompt[] = [];
  const warnings: string[] = [];
  let files: string[];
  try {
    files = await readdir(dir);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { prompts, warnings };
    throw error;
  }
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

/** Neuen Prompt anlegen (version 1). Wirft, wenn die ID schon existiert. */
export async function createPrompt(dir: string, input: CreatePromptInput): Promise<Prompt> {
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
  await mkdir(dir, { recursive: true });
  await writeFile(path, serializePrompt(frontmatter, input.body), 'utf8');
  return { frontmatter, body: input.body.trim(), path };
}

/**
 * Prompt revidieren: `version` +1, Changelog-Note vorne dran, Body ersetzt.
 * Gibt den neuen Prompt-Zustand zurück.
 */
export async function revisePrompt(dir: string, name: string, newBody: string, note: string): Promise<Prompt> {
  const existing = await getPrompt(dir, name);
  if (existing === null) throw new Error(`prompt not found: ${name}`);
  const version = existing.frontmatter.version + 1;
  const revisions = [{ version, date: today(), note }, ...(existing.frontmatter.revisions ?? [])];
  const frontmatter: PromptFrontmatter = { ...existing.frontmatter, version, revisions };
  await writeFile(existing.path, serializePrompt(frontmatter, newBody), 'utf8');
  return { frontmatter, body: newBody.trim(), path: existing.path };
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