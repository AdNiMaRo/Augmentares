// SPDX-License-Identifier: LicenseRef-Augmentares-MIT-Resale-1.0
// Frontmatter-Parser + Validierung für Prompts (`---` YAML `---` Body).
// Fail-loud: malformed Dateien werfen eine `PromptParseError`.

import { parse as parseYaml } from 'yaml';
import type { PromptFrontmatter, PromptRevision } from './types.js';

const NAME_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Raised when a prompt file is malformed. */
export class PromptParseError extends Error {
  readonly path: string;
  constructor(message: string, path: string) {
    super(message);
    this.name = 'PromptParseError';
    this.path = path;
  }
}

export interface PromptParseResult {
  frontmatter: PromptFrontmatter;
  body: string;
}

/** `---`-Frontmatter von einem Rohfile trennen. Undefined, wenn kein Frontmatter. */
function splitFrontmatter(raw: string): { yaml: string; body: string } | undefined {
  const firstEnd = raw.indexOf('\n');
  if (firstEnd < 0) return undefined;
  const firstLine = raw.slice(0, firstEnd).replace(/\r$/, '');
  if (firstLine !== '---') return undefined;
  const start = firstEnd + 1;
  let lineStart = start;
  while (lineStart <= raw.length) {
    const next = raw.indexOf('\n', lineStart);
    const lineEnd = next < 0 ? raw.length : next;
    const line = raw.slice(lineStart, lineEnd).replace(/\r$/, '');
    if (line === '---') {
      return { yaml: raw.slice(start, lineStart), body: next < 0 ? '' : raw.slice(next + 1) };
    }
    if (next < 0) return undefined;
    lineStart = next + 1;
  }
  return undefined;
}

function fail(message: string, path: string): never {
  throw new PromptParseError(message, path);
}

function requireString(fm: Record<string, unknown>, key: string, path: string): string {
  const value = fm[key];
  if (typeof value !== 'string') fail(`frontmatter field "${key}" is required (string)`, path);
  return value;
}

function requireNumber(fm: Record<string, unknown>, key: string, path: string): number {
  const value = fm[key];
  if (typeof value !== 'number' || !Number.isFinite(value)) fail(`frontmatter field "${key}" is required (number)`, path);
  return value;
}

function optionalStringArray(fm: Record<string, unknown>, key: string, path: string): string[] | undefined {
  const value = fm[key];
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.some(item => typeof item !== 'string')) {
    fail(`frontmatter field "${key}" must be an array of strings`, path);
  }
  return value as string[];
}

function optionalRevisions(fm: Record<string, unknown>, key: string, path: string): PromptRevision[] | undefined {
  const value = fm[key];
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) fail(`frontmatter field "${key}" must be an array`, path);
  return value.map((item, index) => {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) {
      fail(`frontmatter field "${key}[${index}]" must be an object`, path);
    }
    const rev = item as Record<string, unknown>;
    if (typeof rev.version !== 'number') fail(`"${key}[${index}].version" must be a number`, path);
    if (typeof rev.date !== 'string') fail(`"${key}[${index}].date" must be a string`, path);
    if (typeof rev.note !== 'string') fail(`"${key}[${index}].note" must be a string`, path);
    return { version: rev.version, date: rev.date, note: rev.note };
  });
}

/**
 * Eine Prompt-Datei in validiertes Frontmatter + Body parsen.
 * Pflicht: `name` (kebab-case), `description`, `version`.
 * Optional: `tags`, `variables`, `revisions`.
 * @throws {PromptParseError} bei malformedem Frontmatter oder fehlenden Pflichtfeldern.
 */
export function parsePromptFile(raw: string, path: string): PromptParseResult {
  const split = splitFrontmatter(raw);
  if (split === undefined) fail('missing YAML frontmatter (file must start with ---)', path);
  let data: unknown;
  try {
    data = parseYaml(split.yaml);
  } catch (error) {
    fail(`invalid YAML frontmatter: ${(error as Error).message}`, path);
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    fail('frontmatter must be a mapping', path);
  }
  const fm = data as Record<string, unknown>;
  const name = requireString(fm, 'name', path);
  if (!NAME_RE.test(name)) fail(`invalid name "${name}" (must be kebab-case: a-z0-9, hyphen-separated)`, path);
  const description = requireString(fm, 'description', path);
  if (description.trim().length === 0) fail('description must not be empty', path);
  const version = requireNumber(fm, 'version', path);
  const tags = optionalStringArray(fm, 'tags', path);
  const variables = optionalStringArray(fm, 'variables', path);
  const revisions = optionalRevisions(fm, 'revisions', path);
  return {
    frontmatter: {
      name,
      description,
      version,
      ...(tags !== undefined ? { tags } : {}),
      ...(variables !== undefined ? { variables } : {}),
      ...(revisions !== undefined ? { revisions } : {}),
    },
    body: split.body.trim(),
  };
}