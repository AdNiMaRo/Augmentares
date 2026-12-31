// SPDX-License-Identifier: LicenseRef-Augmentares-MIT-Resale-1.0
// Unit-Tests für das Memory-Substrat der Audit-Nachbesserungen:
//   - writeTextAtomic (Temp + rename), Mutex (FIFO je Schlüssel)
//   - MemoryScanCache (inkrementell, invalidate, scanCacheFor, Dubletten)
//   - searchEntries (snippets: false dämpft nur den Auszug; limit 0 = leer)
//
//   npm run build && node --test tests/memory-substrate.test.mjs
//
// Deterministisch: Fixtures in mkdtemp, keine Modell-Aufrufe.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, readdir, writeFile, rm, stat, utimes } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';
import { stringify } from 'yaml';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const {
  writeTextAtomic,
  Mutex,
  fileLocks,
  MemoryScanCache,
  scanCacheFor,
  invalidateScanCaches,
  clearScanCaches,
  parseMemoryFile,
  searchEntries,
  resolveRoots,
} = await import(join(REPO, 'packages', 'memory', 'dist', 'index.js'));

/** Ein Eintrag als `*.md` (Frontmatter + Body). */
function entryFile(fm, body) {
  return `---\n${stringify(fm)}---\n\n${body.trim()}\n`;
}

async function tmpDir(prefix) {
  return mkdtemp(join(tmpdir(), prefix));
}

describe('writeTextAtomic', () => {
  it('schreibt Text und legt fehlende Verzeichnisse an', async () => {
    const root = await tmpDir('aug-atomic-');
    const target = join(root, 'deep', 'nested', 'queue.json');
    const returned = await writeTextAtomic(target, '{"version":1}\n');
    assert.equal(returned, target);
    assert.equal(await readFile(target, 'utf8'), '{"version":1}\n');
    assert.deepEqual((await readdir(dirname(target))).sort(), ['queue.json']);
    await rm(root, { recursive: true, force: true });
  });

  it('überschreibt ohne Temp-Reste im Zielverzeichnis', async () => {
    const root = await tmpDir('aug-atomic2-');
    const target = join(root, 'data.json');
    await writeTextAtomic(target, 'erste Fassung');
    await writeTextAtomic(target, 'zweite Fassung');
    assert.equal(await readFile(target, 'utf8'), 'zweite Fassung');
    assert.deepEqual((await readdir(root)).sort(), ['data.json']);
    await rm(root, { recursive: true, force: true });
  });

  it('akzeptiert Bytes', async () => {
    const root = await tmpDir('aug-atomic3-');
    const target = join(root, 'blob.bin');
    await writeTextAtomic(target, new Uint8Array([1, 2, 3]));
    const bytes = await readFile(target);
    assert.deepEqual([...bytes], [1, 2, 3]);
    await rm(root, { recursive: true, force: true });
  });

  it('parallel Writes auf dasselbe Ziel: letzte Fassung vollständig, keine Temp-Datei', async () => {
    const root = await tmpDir('aug-atomic4-');
    const target = join(root, 'racy.json');
    const filler = JSON.stringify({ pad: 'x'.repeat(4096) });
    // Gleiche Länge pro Fassung (padStart): bei parallelen Writes gewinnt
    // NICHT deterministisch der letzte gestartete — ohne Pad gewinnt z. B.
    // i=10 (filler+3) statt i=9 (filler+2) und der Length-Assert flake.
    await Promise.all(
      Array.from({ length: 12 }, (_unused, i) => writeTextAtomic(target, `${filler}-${String(i).padStart(2, '0')}`)),
    );
    const raw = await readFile(target, 'utf8');
    assert.equal(raw.length, filler.length + 3);
    assert.ok(raw.startsWith('{"pad"'), 'Ziel muss eine vollständige Fassung sein');
    assert.deepEqual((await readdir(root)).sort(), ['racy.json'], 'kein *.tmp zurückgelassen');
    await rm(root, { recursive: true, force: true });
  });
});

describe('Mutex', () => {
  it('serialisiert denselben Schlüssel in FIFO-Reihenfolge', async () => {
    const mutex = new Mutex();
    const order = [];
    const work = (id) =>
      mutex.run('k', async () => {
        order.push(`start:${id}`);
        await new Promise((r) => setTimeout(r, 5 - Number(id)));
        order.push(`ende:${id}`);
      });
    await Promise.all([work('1'), work('2'), work('3')]);
    assert.deepEqual(order, ['start:1', 'ende:1', 'start:2', 'ende:2', 'start:3', 'ende:3']);
  });

  it('verschiedene Schlüssel laufen parallel', async () => {
    const mutex = new Mutex();
    let running = 0;
    let peak = 0;
    await Promise.all(
      ['a', 'b', 'c'].map(async (key) =>
        mutex.run(key, async () => {
          running += 1;
          peak = Math.max(peak, running);
          await new Promise((r) => setTimeout(r, 10));
          running -= 1;
        }),
      ),
    );
    assert.equal(peak, 3);
  });

  it('gibt die Lock bei einem geworfenen Fehler wieder frei', async () => {
    const mutex = new Mutex();
    await assert.rejects(
      () => mutex.run('k', async () => {
        await new Promise((r) => setTimeout(r, 5));
        throw new Error('kaputt');
      }),
      /kaputt/,
    );
    const value = await mutex.run('k', async () => 'frei');
    assert.equal(value, 'frei');
  });

  it('fileLocks serialisiert denselben Pfad über Aufrufer hinweg', async () => {
    const path = '/tmp/augmentares-filelocks-test.json';
    const order = [];
    await Promise.all(
      ['x', 'y', 'z'].map(async (id) =>
        fileLocks.run(path, async () => {
          order.push(id);
          await new Promise((r) => setTimeout(r, 5 - Number.parseInt(id, 36)));
        }),
      ),
    );
    assert.deepEqual(order, ['x', 'y', 'z']);
  });
});

describe('MemoryScanCache', () => {
  /** Projekt + Home-Fixture mit drei Einträgen. */
  async function fixture() {
    const root = await tmpDir('aug-cache-');
    const home = join(root, 'home');
    const project = join(root, 'proj');
    await mkdir(join(home, 'global'), { recursive: true });
    await mkdir(join(home, 'user'), { recursive: true });
    await mkdir(join(project, '.git'), { recursive: true });
    await mkdir(join(project, '.augmentares'), { recursive: true });
    process.env.AUGMENTARES_HOME = home;
    await writeFile(join(home, 'global', 'git-convention.md'), entryFile(
      { name: 'git-convention', description: 'Commit-Konvention', type: 'fact', scope: 'global', tags: ['git'] },
      'Conventional Commits.',
    ));
    await writeFile(join(home, 'user', 'editor-preference.md'), entryFile(
      { name: 'editor-preference', description: 'Editor-Präferenz', type: 'preference', scope: 'user' },
      'Ich nutze neovim.',
    ));
    await writeFile(join(project, '.augmentares', 'deploy-rollback.md'), entryFile(
      { name: 'deploy-rollback', description: 'Deploy zurückrollen', type: 'decision', scope: 'project', tags: ['deploy'] },
      'Rollback via helm rollback.',
    ));
    return { roots: resolveRoots(project), root };
  }

  it('erste Runde liest alles, zweite nur was sich geändert hat', async () => {
    const { roots, root } = await fixture();
    const cache = new MemoryScanCache();
    const first = await cache.scan(roots);
    assert.equal(first.entries.length, 3);
    assert.equal(first.rescanned, 3, 'erster Scan liest alle Dateien');

    const second = await cache.scan(roots);
    assert.equal(second.rescanned, 0, 'zweiter Scan liest nichts');
    assert.deepEqual(
      second.entries.map((e) => e.frontmatter.name),
      first.entries.map((e) => e.frontmatter.name),
      'gleiche Reihenfolge wie der platte Scan',
    );
    await rm(root, { recursive: true, force: true });
  });

  it('neue Datei und geänderte Datei werden erkannt, gelöschte fallen raus', async () => {
    const { roots, root } = await fixture();
    const cache = new MemoryScanCache();
    await cache.scan(roots);

    const projectDir = roots.byScope.project;
    await writeFile(join(projectDir, 'extra-fact.md'), entryFile(
      { name: 'extra-fact', description: 'Neu dazugekommen', type: 'fact', scope: 'project' },
      'Zusatz.',
    ));
    const withExtra = await cache.scan(roots);
    assert.equal(withExtra.rescanned, 1);
    assert.ok(withExtra.entries.some((e) => e.frontmatter.name === 'extra-fact'));

    // Inhalt ändern bei gleichem Namen: size ändert sich → Neulesen.
    const target = join(projectDir, 'deploy-rollback.md');
    await writeFile(target, entryFile(
      { name: 'deploy-rollback', description: 'Deploy zurückrollen (v2)', type: 'decision', scope: 'project' },
      'Rollback via helm rollback --version 3.',
    ));
    const changed = await cache.scan(roots);
    assert.equal(changed.rescanned, 1);
    const hit = changed.entries.find((e) => e.frontmatter.name === 'deploy-rollback');
    assert.ok(hit?.body.includes('--version 3'), 'geänderter Body ist im Cache');

    await rm(join(projectDir, 'extra-fact.md'));
    const removed = await cache.scan(roots);
    assert.ok(!removed.entries.some((e) => e.frontmatter.name === 'extra-fact'));
    assert.equal(removed.entries.length, 3);
    await rm(root, { recursive: true, force: true });
  });

  it('Dubletten-Entscheidung ("first wins") überlebt das Caching', async () => {
    const { roots, root } = await fixture();
    const cache = new MemoryScanCache();
    const warnings = [];
    await writeFile(join(roots.byScope.project, 'aaa-dup.md'), entryFile(
      { name: 'dup', description: 'Erster gewinnt', type: 'fact', scope: 'project' },
      'A.',
    ));
    await writeFile(join(roots.byScope.project, 'zzz-dup.md'), entryFile(
      { name: 'dup', description: 'Zweiter verliert', type: 'fact', scope: 'project' },
      'B.',
    ));
    const first = await cache.scan(roots, { onWarning: (w) => warnings.push(w) });
    assert.ok(warnings.some((w) => w.includes('duplicate name')), 'Dublette gemeldet');
    assert.ok(first.entries.some((e) => e.frontmatter.description === 'Erster gewinnt'));

    // Zweite Runde: die Dublette ist nicht erneut gelesen worden, muss aber
    // noch immer dieselbe Fassung liefern (gemerkter seenNames-Stand).
    const second = await cache.scan(roots);
    assert.equal(second.rescanned, 0);
    const dup = second.entries.filter((e) => e.frontmatter.name === 'dup');
    assert.equal(dup.length, 1);
    assert.equal(dup[0].frontmatter.description, 'Erster gewinnt');
    await rm(root, { recursive: true, force: true });
  });

  it('invalidate(dir) verwirft nur die Roots dieses Verzeichnisses', async () => {
    const { roots, root } = await fixture();
    const cache = new MemoryScanCache();
    await cache.scan(roots);
    cache.invalidate(roots.byScope.project);
    const after = await cache.scan(roots);
    assert.equal(after.rescanned, 1, 'nur der invalidate-te Root wird neu gelesen');
    await rm(root, { recursive: true, force: true });
  });

  it('scanCacheFor teilt eine Instanz je Root-Set', async () => {
    clearScanCaches();
    const { roots, root } = await fixture();
    const a = scanCacheFor(roots);
    const b = scanCacheFor(roots);
    assert.equal(a, b);
    assert.notEqual(scanCacheFor(roots, ['project']), a, 'anderer Scope-Subset = anderer Cache');
    await rm(root, { recursive: true, force: true });
    clearScanCaches();
  });

  it('invalidateScanCaches erreicht den geteilten Cache', async () => {
    clearScanCaches();
    const { roots, root } = await fixture();
    const cache = scanCacheFor(roots);
    await cache.scan(roots);
    invalidateScanCaches(roots.byScope.project);
    const after = await cache.scan(roots);
    assert.equal(after.rescanned, 1);
    await rm(root, { recursive: true, force: true });
    clearScanCaches();
  });

  it('fehlender Root ist kein Fehler', async () => {
    const root = await tmpDir('aug-cache-empty-');
    const project = join(root, 'proj');
    await mkdir(join(project, '.git'), { recursive: true });
    process.env.AUGMENTARES_HOME = root;
    const cache = new MemoryScanCache();
    const result = await cache.scan(resolveRoots(project));
    assert.deepEqual(result.entries, []);
    assert.equal(result.rescanned, 0);
    await rm(root, { recursive: true, force: true });
  });
});

describe('searchEntries (Audit-Fixes)', () => {
  const entry = {
    frontmatter: { name: 'deploy-rollback', description: 'Deploy zurückrollen', type: 'decision' },
    body: 'Rollback läuft über helm rollback --version 3.',
    path: '/x/deploy-rollback.md',
    scope: 'project',
  };
  const entries = [entry];

  it('snippets: false dämpft nur den Auszug, nicht den Body-Treffer', async () => {
    const hits = await searchEntries(entries, { query: 'helm rollback', snippets: false });
    assert.equal(hits.length, 1);
    assert.ok(hits[0].matched.includes('body'));
    assert.equal(hits[0].snippet, undefined, 'kein Snippet bei snippets: false');
  });

  it('snippets: true liefert den Auszug', async () => {
    const hits = await searchEntries(entries, { query: 'helm rollback' });
    assert.ok(hits[0].snippet?.includes('helm rollback'));
  });

  it('limit: 0 ist eine Anfrage, kein Default', async () => {
    assert.deepEqual(await searchEntries(entries, { query: '', limit: 0 }), []);
    assert.deepEqual(await searchEntries(entries, { query: 'helm', limit: 0 }), []);
  });

  it('limit ohne Angabe bleibt 20', async () => {
    const many = Array.from({ length: 30 }, (_unused, i) => ({
      ...entry,
      path: `/x/e${i}.md`,
      frontmatter: { name: `e${i}`, description: 'x', type: 'fact' },
    }));
    const hits = await searchEntries(many, { query: '' });
    assert.equal(hits.length, 20);
  });
});

describe('writeEntry + parseMemoryFile (atomarer Eintrags-Write)', () => {
  it('Eintrags-Datei ist vollständig lesbar und parst zurück', async () => {
    const { writeEntry } = await import(join(REPO, 'packages', 'memory', 'dist', 'index.js'));
    const root = await tmpDir('aug-atomic-entry-');
    const path = await writeEntry(root, { name: 'atomar-eintrag', description: 'Test', type: 'fact', scope: 'project' }, 'Body.');
    assert.ok(path.endsWith('atomar-eintrag.md'));
    const raw = await readFile(path, 'utf8');
    assert.deepEqual((await readdir(root)).sort(), ['atomar-eintrag.md']);
    const parsed = parseMemoryFile(raw, path);
    assert.equal(parsed.frontmatter.name, 'atomar-eintrag');
    assert.equal(parsed.body, 'Body.');
    await rm(root, { recursive: true, force: true });
  });
});

describe('mtime-Invalidierung (Zeitstempel allein)', () => {
  it('gleiche Größe, neuer mtime → Neulesen', async () => {
    const root = await tmpDir('aug-mtime-');
    const dir = join(root, 'proj', '.augmentares');
    await mkdir(join(root, 'proj', '.git'), { recursive: true });
    await mkdir(dir, { recursive: true });
    process.env.AUGMENTARES_HOME = root;
    const file = join(dir, 'flip.md');
    await writeFile(file, entryFile({ name: 'flip', description: 'A', type: 'fact' }, 'AAAA'));
    const roots = resolveRoots(join(root, 'proj'));
    const cache = new MemoryScanCache();
    const first = await cache.scan(roots);
    assert.equal(first.rescanned, 1);

    // Gleiche Länge, anderer Inhalt: size bleibt, mtime geht vor.
    const before = (await stat(file)).mtimeMs;
    await writeFile(file, entryFile({ name: 'flip', description: 'A', type: 'fact' }, 'BBBB'));
    await utimes(file, new Date(before / 1000), new Date((before + 2000) / 1000));
    const second = await cache.scan(roots);
    assert.equal(second.rescanned, 1, 'mtime-Änderung erkannt');
    assert.ok(second.entries[0].body.includes('BBBB'));
    await rm(root, { recursive: true, force: true });
  });
});