#!/usr/bin/env node
// SPDX-License-Identifier: LicenseRef-Augmentares-MIT-Resale-1.0
// Abgeleiteter Skill-Index (Phase 1): scannt die Skill-Roots, parst
// Frontmatter, schreibt einen kompakten Index als JSON.
//
//   node scripts/build-skill-index.mjs [--out <datei>] [--json]
//
// Build-Artefakt — niemals Hand-Pflege (Plan-Regel 2). Ab Phase 2 regeneriert
// den Index der Reflexions-Hook; dieses Skript ist die manuelle Quelle.

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// --- Minimal-Frontmatter-Parser (nur für Indexzwecke; keine YAML-Lib nötig) ---
function parseFrontmatter(content) {
  if (!content.startsWith('---')) return null;
  const end = content.indexOf('\n---', 3);
  if (end === -1) return null;
  const block = content.slice(3, end);
  const out = {};
  let currentKey = null;
  for (const line of block.split('\n')) {
    const topLevel = line.match(/^([A-Za-z_][\w-]*):\s*(.*)$/);
    const nested = line.match(/^\s{2,}([A-Za-z_][\w-]*):\s*(.*)$/);
    if (topLevel) {
      const [, key, value] = topLevel;
      currentKey = key;
      out[key] = value.replace(/^["']|["']$/g, '');
    } else if (nested && currentKey) {
      const [, key, value] = nested;
      if (key === 'scope') out.scope = value.replace(/^["']|["']$/g, '');
    }
  }
  return out;
}

function scanRoot(root, source) {
  const skills = [];
  if (!existsSync(root)) return skills;
  let entries;
  try { entries = readdirSync(root, { withFileTypes: true }); } catch { return skills; }
  for (const entry of entries) {
    let file = null;
    if (entry.isDirectory()) {
      const candidate = join(root, entry.name, 'SKILL.md');
      if (existsSync(candidate)) file = candidate;
    } else if (entry.isFile() && entry.name.endsWith('.md')) {
      file = join(root, entry.name);
    }
    if (!file) continue;
    let content;
    try { content = readFileSync(file, 'utf8'); } catch { continue; }
    const fm = parseFrontmatter(content);
    if (!fm?.name || !fm?.description) continue; // ungültig → übersprungen wie bei dsh
    skills.push({
      name: fm.name,
      description: fm.description,
      whenToUse: fm.whenToUse || undefined,
      scope: fm.scope || 'project',
      source,
      path: file,
    });
  }
  return skills;
}

// --- Roots auflösen (Projekt über nächstem .git-Ahnen; global über DSH_HOME) ---
function findProjectRoot(start) {
  let dir = resolve(start);
  for (;;) {
    if (existsSync(join(dir, '.git'))) return dir;
    const parent = dirname(dir);
    if (parent === dir) return resolve(start); // kein .git → cwd-Fallback wie dsh
    dir = parent;
  }
}

const projectRoot = findProjectRoot(process.cwd());
const dshHome = process.env.DSH_HOME ?? join(process.env.HOME ?? '', '.dsh');

const roots = [
  { dir: join(projectRoot, '.dsh', 'skills'), source: 'project-dsh' },
  { dir: join(projectRoot, '.agents', 'skills'), source: 'project-agents' },
  { dir: join(dshHome, 'skills'), source: 'user-dsh' },
  { dir: join(process.env.HOME ?? '', '.agents', 'skills'), source: 'user-agents' },
];

const skills = roots.flatMap(({ dir, source }) => scanRoot(dir, source));
skills.sort((a, b) => a.name.localeCompare(b.name));

const index = {
  generated: new Date().toISOString(),
  projectRoot,
  dshHome,
  roots: roots.map(({ dir, source }) => ({ source, dir, exists: existsSync(dir) })),
  count: skills.length,
  skills,
};

const json = JSON.stringify(index, null, 2);
const outFlag = process.argv.indexOf('--out');
if (outFlag !== -1 && process.argv[outFlag + 1]) {
  const { writeFileSync } = await import('node:fs');
  writeFileSync(resolve(process.argv[outFlag + 1]), json + '\n');
  console.error(`[skill-index] ${skills.length} Skills → ${process.argv[outFlag + 1]}`);
} else {
  console.log(json);
}