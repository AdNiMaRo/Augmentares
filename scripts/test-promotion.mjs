// SPDX-License-Identifier: LicenseRef-Augmentares-MIT-Resale-1.0
// E2E-Test: Promotions-Queue (Phase 3) — Vorschlag → Diff → Freigabe/Ablehnung
// → Global-Eintrag + Projekt-Pointer + Versionierung (Re-Promotion).

import { mkdtemp, readFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { writeEntry, scanRoots, parseMemoryFile } from '@augmentares/memory';
import { proposePromotion, reviewPromotion, loadQueue, listPending, scoreCandidate } from '@augmentares/skills';

let passed = 0;
function ok(cond, msg) { assert.ok(cond, msg); passed += 1; console.log('  ✓', msg); }
function eq(actual, expected, msg) { assert.equal(actual, expected, msg); passed += 1; console.log('  ✓', msg); }

const tmp = await mkdtemp(join(tmpdir(), 'promo-test-'));
const home = join(tmp, 'home');
const projRoot = join(tmp, 'proj');
const globalDir = join(home, 'global');
const userDir = join(home, 'user');
const projectDir = join(projRoot, '.augmentares');
const roots = {
  global: globalDir,
  user: userDir,
  project: projectDir,
  projectRoot: projRoot,
  byScope: { global: globalDir, user: userDir, project: projectDir },
};
const queuePath = join(home, 'promotion-queue.json');

async function writeProjectEntry(name, type, description, body, tags) {
  await writeEntry(projectDir, {
    name, description, type, scope: 'project',
    ...(tags !== undefined ? { tags } : {}),
    created: '2026-01-01',
  }, body);
}

// --- Test 1: Vorschlag anlegen (pending, Diff, Version 1) ---
console.log('Test 1: proposePromotion');
const longBody = 'Deploy staging: run `make deploy-staging`. '.repeat(10);
await writeProjectEntry('deploy-staging', 'experience', 'Staging-Deploy-Kommando.', longBody, ['deploy', 'staging']);
const scanned = await scanRoots(roots);
const candidates = scanned.entries.filter(e => e.scope === 'project' && e.frontmatter.promoted !== true);
eq(candidates.length, 1, 'ein Promotions-Kandidat');
const proposal = await proposePromotion(candidates[0], roots, { queuePath });
eq(proposal.status, 'pending', 'Vorschlag ist pending');
eq(proposal.version, 1, 'Vorschlags-Version 1');
eq(proposal.id, 'promo-deploy-staging', 'Vorschlags-ID');
eq(proposal.sourceName, 'deploy-staging', 'Quell-Name');
ok(proposal.diff.includes('Neuer Global-Eintrag'), 'Diff: neuer Global-Eintrag');
ok(scoreCandidate(candidates[0]) >= 2, 'Score für experience+tags+ langer Body');
const queue1 = await loadQueue(queuePath);
eq(queue1.proposals.length, 1, 'Queue hat 1 Vorschlag');
eq(listPending(queue1).length, 1, '1 pending');

// --- Test 2: Freigeben → Global-Eintrag + Projekt-Pointer ---
console.log('Test 2: reviewPromotion (approved)');
const approved = await reviewPromotion(proposal.id, 'approved', 'adam', roots, queuePath);
eq(approved.status, 'approved', 'Status approved');
eq(approved.reviewedBy, 'adam', 'Reviewer gespeichert');
ok(approved.reviewedAt !== undefined, 'reviewedAt gesetzt');
const globalParsed = parseMemoryFile(
  await readFile(join(globalDir, 'deploy-staging.md'), 'utf8'),
  join(globalDir, 'deploy-staging.md'),
);
eq(globalParsed.frontmatter.scope, 'global', 'Global-Eintrag scope=global');
eq(globalParsed.frontmatter.version, 1, 'Global-Version 1');
eq(globalParsed.body, longBody.trim(), 'Global-Body = Projekt-Body (getrimmt)');
const projParsed = parseMemoryFile(
  await readFile(join(projectDir, 'deploy-staging.md'), 'utf8'),
  join(projectDir, 'deploy-staging.md'),
);
eq(projParsed.frontmatter.promoted, true, 'Projekt-Eintrag promoted=true');
eq(projParsed.frontmatter.globalId, 'deploy-staging', 'Projekt-Pointer globalId');
eq(projParsed.frontmatter.version, 1, 'Projekt-Pointer Version');
ok(projParsed.body.includes('Promoted to global'), 'Projekt-Body ist Pointer-Notiz');

// --- Test 3: Ablehnen → kein Global-Eintrag ---
console.log('Test 3: reviewPromotion (rejected)');
await writeProjectEntry('nope-entry', 'fact', 'Soll abgelehnt werden.', 'Kurzer Fakt.');
const scanned2 = await scanRoots(roots);
const cand2 = scanned2.entries.find(e => e.frontmatter.name === 'nope-entry' && e.scope === 'project');
const proposal2 = await proposePromotion(cand2, roots, { queuePath });
const rejected = await reviewPromotion(proposal2.id, 'rejected', 'adam', roots, queuePath);
eq(rejected.status, 'rejected', 'Status rejected');
let globalNopeExists = true;
try { await readFile(join(globalDir, 'nope-entry.md'), 'utf8'); } catch { globalNopeExists = false; }
eq(globalNopeExists, false, 'abgelehnt → kein Global-Eintrag');

// --- Test 4: Re-Promotion → Version hoch + Diff zeigt Änderung ---
console.log('Test 4: re-promotion (Version-Bump)');
const projB = join(tmp, 'projB');
const projectDirB = join(projB, '.augmentares');
const rootsB = {
  global: globalDir,
  user: userDir,
  project: projectDirB,
  projectRoot: projB,
  byScope: { global: globalDir, user: userDir, project: projectDirB },
};
await writeEntry(projectDirB, {
  name: 'deploy-staging', description: 'Staging-Deploy-Kommando (aktualisiert).', type: 'experience',
  scope: 'project', tags: ['deploy'], created: '2026-02-01',
}, 'Deploy staging: run `make deploy-staging-v2`. Jetzt mit V2.');
const scannedB = await scanRoots(rootsB);
const candB = scannedB.entries.find(e => e.frontmatter.name === 'deploy-staging' && e.scope === 'project');
const proposalB = await proposePromotion(candB, rootsB, { queuePath });
eq(proposalB.version, 2, 'Re-Promotion: Vorschlags-Version 2');
ok(proposalB.diff.includes('V2'), 'Diff zeigt Body-Änderung');
const approvedB = await reviewPromotion(proposalB.id, 'approved', 'reviewer-agent', rootsB, queuePath);
eq(approvedB.version, 2, 'angewandte Version 2');
eq(approvedB.reviewedBy, 'reviewer-agent', 'Reviewer-Agent als Reviewer');
const globalParsed2 = parseMemoryFile(
  await readFile(join(globalDir, 'deploy-staging.md'), 'utf8'),
  join(globalDir, 'deploy-staging.md'),
);
eq(globalParsed2.frontmatter.version, 2, 'Global-Version auf 2 erhöht');
ok(globalParsed2.body.includes('V2'), 'Global-Body aktualisiert');


// --- Test: parallele Vorschläge verlieren nichts (Queue-Lock + Atomic-Write) ---
console.log('Test: parallele proposePromotion');
{
  const parallelQueue = join(home, 'promotion-queue-parallel.json');
  const candidates = [];
  for (let i = 0; i < 8; i++) {
    const name = `parallel-entry-${i}`;
    await writeProjectEntry(name, 'fact', `Parallel-Eintrag ${i}`, `Body ${i}.`);
    candidates.push((await scanRoots(roots)).entries.find((e) => e.frontmatter.name === name));
  }
  await Promise.all(candidates.map((c) => proposePromotion(c, roots, { queuePath: parallelQueue })));
  const queue = await loadQueue(parallelQueue);
  eq(queue.proposals.length, 8, 'alle 8 parallelen Vorschläge in der Queue (kein Lost Update)');
  eq(new Set(queue.proposals.map((p) => p.id)).size, 8, 'Vorschlags-IDs eindeutig');
  const files = await readdir(home);
  eq(files.filter((f) => f.includes('.tmp')).length, 0, 'keine Temp-Reste nach saveQueue');
}
console.log(`\n[Promotion] ${passed} Asserts — ALLES GRÜN`);