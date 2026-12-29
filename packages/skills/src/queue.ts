// SPDX-License-Identifier: LicenseRef-Augmentares-MIT-Resale-1.0
// Promotions-Queue (Phase 3): Projekt→Global mit Diff, Freigabe (Mensch oder
// Reviewer-Agent), globaler Skill-ID, Projekt-Pointer und Versionierung.
//
// Modell: Ein Projekt-Eintrag wird als Vorschlag (Proposal) in die Queue gestellt.
// Ein Reviewer sichtet den Diff und gibt ihn frei (`approved`) oder lehnt ihn ab
// (`rejected`). Bei Freigabe wird der Global-Eintrag geschrieben (kanonische
// Fassung, `version` erhöht) und die Projektkopie zum Pointer (promoted + globalId).

import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  augmentaresHome,
  fileLocks,
  parseMemoryFile,
  writeEntry,
  writeTextAtomic,
  type MemoryEntry,
  type MemoryFrontmatter,
  type MemoryRoots,
} from '@augmentares/memory';
import type { PromotionProposal, PromotionQueue, PromotionStatus } from './types.js';

/** Standard-Queue-Pfad: `<augmentaresHome>/promotion-queue.json`. */
export function defaultQueuePath(): string {
  return join(augmentaresHome(), 'promotion-queue.json');
}

/** Queue laden; fehlende Datei = leere Queue. Malformed JSON wirft. */
export async function loadQueue(queuePath: string): Promise<PromotionQueue> {
  let raw: string;
  try {
    raw = await readFile(queuePath, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { version: 1, proposals: [] };
    throw error;
  }
  const data = JSON.parse(raw) as Partial<PromotionQueue>;
  if (!Array.isArray(data.proposals)) throw new Error(`promotion queue ${queuePath}: "proposals" must be an array`);
  return { version: 1, proposals: data.proposals as PromotionProposal[] };
}

/**
 * Queue schreiben (verzeichnisse anlegend, atomar).
 *
 * Temp-Datei + rename: ein Abbruch mitten im Write lässt die alte oder die neue
 * Queue zurück, niemals eine halbe — sonst ist die Queue JSON-captut und alle
 * Vorschläge sind fortan unlesbar.
 */
export async function saveQueue(queuePath: string, queue: PromotionQueue): Promise<void> {
  await writeTextAtomic(queuePath, JSON.stringify(queue, null, 2));
}

/** Noch nicht entschiedene Vorschläge. */
export function listPending(queue: PromotionQueue): PromotionProposal[] {
  return queue.proposals.filter(proposal => proposal.status === 'pending');
}

/**
 * Heuristischer Promotions-Score: wie wertvoll ist ein Projekt-Eintrag für global?
 * Deklarative Typen (fact/preference) sind breiter wiederverwendbar als
 * episodische; Tags + Substanz + Routing-Hinweis erhöhen den Score.
 */
export function scoreCandidate(entry: MemoryEntry): number {
  let score = 0;
  const type = entry.frontmatter.type;
  if (type === 'fact' || type === 'preference') score += 2;
  else if (type === 'decision') score += 1;
  score += Math.min(entry.frontmatter.tags?.length ?? 0, 3);
  if (entry.body.length > 200) score += 1;
  if (entry.frontmatter.whenToUse !== undefined) score += 1;
  return score;
}

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

/** Ein Eintrag-Datei lesen + parsen; null wenn nicht vorhanden. */
async function readEntryIfExists(path: string): Promise<{ frontmatter: MemoryFrontmatter; body: string } | null> {
  try {
    const raw = await readFile(path, 'utf8');
    return parseMemoryFile(raw, path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

/**
 * Lesbarer Diff zweier Eintrags-Zustände (Frontmatter-Feldänderungen + Body-Zeilen).
 * `before === null` = neuer Eintrag (existiert noch nicht global).
 */
export function diffEntries(
  before: { frontmatter: MemoryFrontmatter; body: string } | null,
  after: { frontmatter: MemoryFrontmatter; body: string },
): string {
  if (before === null) {
    return `Neuer Global-Eintrag "${after.frontmatter.name}" (existiert in global noch nicht).`;
  }
  const lines: string[] = [];
  const fields: Array<keyof MemoryFrontmatter> = [
    'name', 'description', 'type', 'scope', 'tags', 'created', 'promoted', 'globalId', 'version', 'whenToUse',
  ];
  for (const field of fields) {
    const a = before.frontmatter[field];
    const b = after.frontmatter[field];
    const aStr = a === undefined ? '—' : JSON.stringify(a);
    const bStr = b === undefined ? '—' : JSON.stringify(b);
    if (aStr !== bStr) lines.push(`~ ${field}: ${aStr} → ${bStr}`);
  }
  const bodyDiff = lineDiff(before.body, after.body);
  if (bodyDiff.length > 0) {
    lines.push('body:');
    lines.push(...bodyDiff);
  }
  return lines.length > 0 ? lines.join('\n') : 'Keine Änderungen.';
}

/** Zeilen-Diff über gemeinsame Präfix-/Suffix-Kürzung (einfach, review-tauglich). */
function lineDiff(oldText: string, newText: string): string[] {
  const oldLines = oldText.split('\n');
  const newLines = newText.split('\n');
  let start = 0;
  while (start < oldLines.length && start < newLines.length && oldLines[start] === newLines[start]) start += 1;
  let oldEnd = oldLines.length;
  let newEnd = newLines.length;
  while (oldEnd > start && newEnd > start && oldLines[oldEnd - 1] === newLines[newEnd - 1]) {
    oldEnd -= 1;
    newEnd -= 1;
  }
  const out: string[] = [];
  for (const line of oldLines.slice(start, oldEnd)) out.push(`- ${line}`);
  for (const line of newLines.slice(start, newEnd)) out.push(`+ ${line}`);
  return out;
}

export interface ProposeOptions {
  /** Queue-Pfad (Default: `defaultQueuePath()`). */
  queuePath?: string;
}

/**
 * Projekt-Eintrag als Promotions-Vorschlag in die Queue stellen. Ersetzt einen
 * vorhandenen Vorschlag derselben Quelle (Re-Promotion nach Änderungen).
 * @throws wenn der Eintrag nicht im Projekt-Scope liegt.
 */
export async function proposePromotion(
  entry: MemoryEntry,
  roots: MemoryRoots,
  options: ProposeOptions = {},
): Promise<PromotionProposal> {
  if (entry.scope !== 'project') {
    throw new Error(`only project entries can be promoted (got scope "${entry.scope}")`);
  }
  const queuePath = options.queuePath ?? defaultQueuePath();
  const name = entry.frontmatter.name;
  const globalPath = join(roots.byScope.global, `${name}.md`);
  const existingGlobal = await readEntryIfExists(globalPath);
  const version = (existingGlobal?.frontmatter.version ?? 0) + 1;
  const proposedFrontmatter: MemoryFrontmatter = {
    name,
    description: entry.frontmatter.description,
    type: entry.frontmatter.type,
    scope: 'global',
    ...(entry.frontmatter.tags !== undefined ? { tags: entry.frontmatter.tags } : {}),
    ...(entry.frontmatter.whenToUse !== undefined ? { whenToUse: entry.frontmatter.whenToUse } : {}),
    created: entry.frontmatter.created ?? today(),
  };
  const proposal: PromotionProposal = {
    id: `promo-${name}`,
    sourceName: name,
    sourcePath: entry.path,
    proposed: { frontmatter: proposedFrontmatter, body: entry.body },
    status: 'pending',
    diff: diffEntries(existingGlobal, { frontmatter: proposedFrontmatter, body: entry.body }),
    version,
    createdAt: new Date().toISOString(),
  };
  // Load-Modify-Save der Queue unter der Pfad-Lock: zwei parallele Vorschläge
  // dürfen einander nicht die ganze Queue überschreiben.
  return fileLocks.run(queuePath, async () => {
    const queue = await loadQueue(queuePath);
    queue.proposals = queue.proposals.filter(existing => existing.sourceName !== name);
    queue.proposals.push(proposal);
    await saveQueue(queuePath, queue);
    return proposal;
  });
}

/**
 * Freigabe-Anwenden: Global-Eintrag schreiben (version erhöht) + Projektkopie zum
 * Pointer machen (promoted + globalId + version). Gibt die angewandte Version zurück.
 */
async function applyPromotion(proposal: PromotionProposal, roots: MemoryRoots): Promise<number> {
  const globalPath = join(roots.byScope.global, `${proposal.sourceName}.md`);
  const existing = await readEntryIfExists(globalPath);
  const version = (existing?.frontmatter.version ?? 0) + 1;
  const globalFrontmatter: MemoryFrontmatter = {
    ...proposal.proposed.frontmatter,
    scope: 'global',
    version,
  };
  await writeEntry(roots.byScope.global, globalFrontmatter, proposal.proposed.body);
  const projectRaw = await readFile(proposal.sourcePath, 'utf8');
  const projectParsed = parseMemoryFile(projectRaw, proposal.sourcePath);
  const pointerFrontmatter: MemoryFrontmatter = {
    ...projectParsed.frontmatter,
    scope: 'project',
    promoted: true,
    globalId: proposal.sourceName,
    version,
  };
  const pointerBody =
    `Promoted to global as \`${proposal.sourceName}\` (v${version}). ` +
    `Die kanonische Fassung liegt im globalen Scope — dort editieren, nicht hier.`;
  await writeEntry(roots.byScope.project, pointerFrontmatter, pointerBody);
  return version;
}

/**
 * Promotions-Vorschlag freigeben (`approved`) oder ablehnen (`rejected`).
 * Bei Freigabe wird der Global-Eintrag angewandt + die Version im Vorschlag
 * geführt. `reviewer` ist ein Mensch-Name oder eine Reviewer-Agent-ID.
 */
export async function reviewPromotion(
  proposalId: string,
  decision: Exclude<PromotionStatus, 'pending'>,
  reviewer: string,
  roots: MemoryRoots,
  queuePath?: string,
): Promise<PromotionProposal> {
  const path = queuePath ?? defaultQueuePath();
  // Dieselbe Lock wie in proposePromotion — sonst kann eine Freigabe einen
  // zwischenzeitlichen Vorschlag wieder aus der Queue werfen.
  return fileLocks.run(path, async () => {
    const queue = await loadQueue(path);
    const proposal = queue.proposals.find(candidate => candidate.id === proposalId);
    if (proposal === undefined) throw new Error(`promotion proposal not found: ${proposalId}`);
    proposal.status = decision;
    proposal.reviewedAt = new Date().toISOString();
    proposal.reviewedBy = reviewer;
    if (decision === 'approved') {
      proposal.version = await applyPromotion(proposal, roots);
    }
    await saveQueue(path, queue);
    return proposal;
  });
}