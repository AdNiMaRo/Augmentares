// SPDX-License-Identifier: LicenseRef-Augmentares-MIT-Resale-1.0
// Frontmatter-Parser + Validierung für Memory-Einträge (`---` YAML `---` Body).
// Fail-loud: malformed Dateien werfen eine `MemoryParseError` (Scan sammelt oder wirft).

import { parse as parseYaml } from 'yaml';
import { MEMORY_SCOPES, MEMORY_TYPES, type MemoryFrontmatter, type MemoryScope, type MemoryType } from './types.js';

const NAME_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Raised when a memory entry file is malformed. */
export class MemoryParseError extends Error {
  readonly path: string;
  constructor(message: string, path: string) {
    super(message);
    this.name = 'MemoryParseError';
    this.path = path;
  }
}

export interface ParseResult {
  frontmatter: MemoryFrontmatter;
  body: string;
}

interface Split {
  yaml: string;
  body: string;
}

/** `---`-Frontmatter von einem Rohfile trennen. Undefined, wenn kein Frontmatter. */
function splitFrontmatter(raw: string): Split | undefined {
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
  throw new MemoryParseError(message, path);
}

function requireString(fm: Record<string, unknown>, key: string, path: string): string {
  const value = fm[key];
  if (typeof value !== 'string') fail(`frontmatter field "${key}" is required (string)`, path);
  return value;
}

function optionalString(fm: Record<string, unknown>, key: string, path: string): string | undefined {
  const value = fm[key];
  if (value === undefined) return undefined;
  if (typeof value !== 'string') fail(`frontmatter field "${key}" must be a string`, path);
  return value.length > 0 ? value : undefined;
}

function requireEnum<T extends string>(fm: Record<string, unknown>, key: string, allowed: readonly T[], path: string): T {
  const value = fm[key];
  if (typeof value !== 'string') fail(`frontmatter field "${key}" is required`, path);
  if (!allowed.includes(value as T)) fail(`invalid "${key}" "${value}" (expected one of: ${allowed.join(', ')})`, path);
  return value as T;
}

function optionalEnum<T extends string>(fm: Record<string, unknown>, key: string, allowed: readonly T[], path: string): T | undefined {
  const value = fm[key];
  if (value === undefined) return undefined;
  if (typeof value !== 'string') fail(`frontmatter field "${key}" must be a string`, path);
  if (!allowed.includes(value as T)) fail(`invalid "${key}" "${value}" (expected one of: ${allowed.join(', ')})`, path);
  return value as T;
}

function optionalStringArray(fm: Record<string, unknown>, key: string, path: string): string[] | undefined {
  const value = fm[key];
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.some(item => typeof item !== 'string')) {
    fail(`frontmatter field "${key}" must be an array of strings`, path);
  }
  return value as string[];
}

function optionalBoolean(fm: Record<string, unknown>, key: string, path: string): boolean | undefined {
  const value = fm[key];
  if (value === undefined) return undefined;
  if (typeof value !== 'boolean') fail(`frontmatter field "${key}" must be a boolean`, path);
  return value;
}

function optionalNumber(fm: Record<string, unknown>, key: string, path: string): number | undefined {
  const value = fm[key];
  if (value === undefined) return undefined;
  if (typeof value !== 'number' || !Number.isFinite(value)) fail(`frontmatter field "${key}" must be a number`, path);
  return value;
}

/**
 * Eine Memory-Datei in validiertes Frontmatter + Body parsen.
 * Pflicht: `name` (kebab-case), `description` (nicht leer), `type`.
 * Optional: `scope`, `tags`, `created`, `promoted`, `globalId`, `version`, `whenToUse`.
 * @throws {MemoryParseError} bei malformedem Frontmatter oder fehlenden Pflichtfeldern.
 */
export function parseMemoryFile(raw: string, path: string): ParseResult {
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
  const type = requireEnum(fm, 'type', MEMORY_TYPES, path);
  const scope = optionalEnum(fm, 'scope', MEMORY_SCOPES, path);
  const tags = optionalStringArray(fm, 'tags', path);
  const created = optionalString(fm, 'created', path);
  const promoted = optionalBoolean(fm, 'promoted', path);
  const globalId = optionalString(fm, 'globalId', path);
  const version = optionalNumber(fm, 'version', path);
  const whenToUse = optionalString(fm, 'whenToUse', path);
  return {
    frontmatter: {
      name,
      description,
      type,
      ...(scope !== undefined ? { scope } : {}),
      ...(tags !== undefined ? { tags } : {}),
      ...(created !== undefined ? { created } : {}),
      ...(promoted !== undefined ? { promoted } : {}),
      ...(globalId !== undefined ? { globalId } : {}),
      ...(version !== undefined ? { version } : {}),
      ...(whenToUse !== undefined ? { whenToUse } : {}),
    },
    body: split.body.trim(),
  };
}