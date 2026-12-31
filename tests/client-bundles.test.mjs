import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

// Client-Bundles laden per window.__ModuleLoader__.load({id, factory, meta}).
// Hier mit Stubs ausführen und prüfen, dass apply/inject exportiert werden.
function loadBundle(path, expectedId) {
  const captured = [];
  const sandbox = {
    window: { __ModuleLoader__: { load: (entry) => captured.push(entry) } },
    URL: globalThis.URL, Blob: globalThis.Blob, AbortSignal: globalThis.AbortSignal,
    setTimeout, clearTimeout,
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  const reactStub = {
    createElement: (...args) => ({ args }),
    Fragment: Symbol('Fragment'),
    useCallback: (fn) => fn, useEffect: () => {}, useMemo: (fn) => fn(),
    useRef: (v) => ({ current: v }), useState: (v) => [v, () => {}],
  };
  vm.runInContext(readFileSync(path, 'utf8'), sandbox);
  assert.equal(captured.length, 1, `${path} muss genau ein Bundle melden`);
  assert.equal(captured[0].id, expectedId);
  const exports = captured[0].factory((name) => {
    assert.equal(name, 'react', 'Bundle darf nur react extern laden');
    return reactStub;
  });
  assert.equal(typeof exports.apply, 'function', `${path}: apply fehlt`);
  assert.ok(Array.isArray(exports.inject) && exports.inject.includes('slots'));
  return exports;
}

test('dsh-memory-ui client bundle: apply + inject', () => {
  const m = loadBundle('packages/dsh-memory-ui/src/client.js', '@augmentares/dsh-memory-ui');
  assert.ok(m.inject.includes('remote.augmentaresMemory'));
});

test('dsh-session-move client bundle: apply + inject', () => {
  const m = loadBundle('packages/dsh-session-move/src/client.js', '@augmentares/dsh-session-move');
  assert.ok(m.inject.includes('remote.augmentaresSessionMove'));
});

test('dsh-video-preview client bundle: apply + inject', () => {
  const m = loadBundle('packages/dsh-video-preview/src/client.js', '@augmentares/dsh-video-preview');
  assert.ok(m.inject.includes('documentPreviews'), 'Video-Preview braucht die Format-Registry');
});

test('dsh-remote-session client bundle: apply + inject', () => {
  const m = loadBundle('packages/dsh-remote-session/src/client.js', '@augmentares/dsh-remote-session');
  assert.ok(m.inject.includes('contextMenus'), 'Remote-Session braucht das Kontextmenü');
  assert.ok(m.inject.includes('remote.augmentaresRemote'));
  assert.ok(m.inject.includes('remote.session'));
});
