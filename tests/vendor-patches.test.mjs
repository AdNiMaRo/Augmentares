// Regression-Tests für die Vendor-Patches in
// scripts/apply-vendor-patches.mjs — drei Incidents:
//
// 1. Kontextfenster-400 beim Modellwechsel (0.1.9-Fix):
//    Prompt-Historie + maxTokens (32768) > Fenster (131072) → der
//    Router lehnte den Request ab. `maxTokens` muss auf
//    Fenster − Prompt-Schätzung geklemmt werden.
// 2. Version oben links (0.1.9-Fix): Die Sidebar zeigte nur die
//    hardcodierte dsh-Build-Version; die Chart-Version muss
//    vorangestellt sein, der dsh-String bleibt Unterversion.
// 3. Regression DURCH den 0.1.9-Clamp (0.1.10-Fix, Session
//    a7622454): Die Schätzung über JSON.stringify(context) wurde
//    durch Base64-Bilder um Größenordnungen aufgebläht → maxTokens
//    fälschlich auf 1 geklemmt → outputTokens: 1, stopReason
//    "length". Bilder zählen jetzt als Fixum.
//
// Die Tests extrahieren den gepatchten Code aus
// node_modules/@deepseek-ai/dsh-llm-pi-ai/lib/index.js (der Patch
// wird idempotent nachgefahren) und prüfen das Verhalten direkt.
// Lauf: npm run test:vendor-patches

import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
const PATCH_SCRIPT = join(REPO, 'scripts', 'apply-vendor-patches.mjs');
const PI_AI = join(REPO, 'node_modules', '@deepseek-ai', 'dsh-llm-pi-ai', 'lib', 'index.js');
const SIDEBAR = join(REPO, 'node_modules', '@deepseek-ai', 'dsh-client-ui-sidebar', 'lib', 'client.js');
const CHART_YAML = join(REPO, 'chart', 'augmentares', 'Chart.yaml');

before(() => {
  // Patch idempotent nachziehen, damit die Tests auch auf frischem
  // `npm ci` laufen (postinstall macht das normalerweise).
  const res = spawnSync('node', [PATCH_SCRIPT], { encoding: 'utf8' });
  assert.equal(res.status, 0, `apply-vendor-patches fehlgeschlagen:\n${res.stderr}\n${res.stdout}`);
});

// Extrahiert den eingefügten Clamp-Block (von `const _walkEst` bis
// vor `let lastResponse;`) und gibt eine Funktion
// (context, options, model) => effectiveMaxTokens zurück.
function loadClamp() {
  const src = readFileSync(PI_AI, 'utf8');
  const start = src.indexOf('const _walkEst');
  const end = src.indexOf('let lastResponse;', start);
  assert.ok(start !== -1 && end > start, 'Clamp-Block nicht gefunden — Patch angewendet?');
  const block = src.slice(start, end);
  return new Function('context', 'options', 'model', `${block}\nreturn effectiveMaxTokens;`);
}

const clamp = loadClamp();

function imageBlock(bytes) {
  return { type: 'image', data: 'A'.repeat(bytes), mimeType: 'image/png' };
}

function textContext(chars, systemChars = 0) {
  return {
    ...(systemChars ? { systemPrompt: 's'.repeat(systemChars) } : {}),
    messages: [{ role: 'user', content: [{ type: 'text', text: 'x'.repeat(chars) }] }],
  };
}

test('resolveEntry: maxTokens nie über contextWindow', () => {
  const src = readFileSync(PI_AI, 'utf8');
  assert.ok(
    src.includes('const maxTokens = Math.min(entry.maxTokens ?? base?.maxTokens ?? request.defaultMaxTokens, contextWindow);'),
    'resolveEntry-Clamp fehlt',
  );
});

test('Stream-Call sendet effectiveMaxTokens statt rohem options.maxTokens', () => {
  const src = readFileSync(PI_AI, 'utf8');
  assert.ok(
    src.includes('...effectiveMaxTokens === void 0 ? {} : { maxTokens: effectiveMaxTokens },'),
    'Send-Clamp fehlt',
  );
});

test('Regression 0.1.9: 8 Bilder klemmen maxTokens nicht auf 1', () => {
  // Report-Szenario (Session a7622454): 8 hochauflösende Bilder +
  // ~44k Input-Tokens, Fenster 1 Mio. — vorher: Schätzung >5 Mio.
  // durch Base64 → maxTokens 1 → outputTokens: 1, stopReason length.
  const context = {
    systemPrompt: 's'.repeat(20_000),
    messages: [{
      role: 'user',
      content: [...Array(8).fill(imageBlock(2_500_000)), { type: 'text', text: 'x'.repeat(134_000) }],
    }],
  };
  const effective = clamp(context, { maxTokens: 32_768 }, { contextWindow: 1_000_000, maxTokens: 32_768 });
  assert.equal(effective, 32_768, `maxTokens wurde fälschlich geklemmt (war: ${effective})`);
});

test('Modellwechsel: lange Text-Historie wird auf Rest-Fenster geklemmt', () => {
  // Report-Szenario: 98.334 Prompt-Tokens (~393k Zeichen),
  // maxTokens 32768, Fenster 131072 → Server-Limit war 32.730.
  const effective = clamp(textContext(393_000), { maxTokens: 32_768 }, { contextWindow: 131_072, maxTokens: 32_768 });
  assert.ok(effective > 0, 'maxTokens darf nicht 0/negativ sein');
  assert.ok(effective <= 32_730, `maxTokens ${effective} überschreitet das Server-Limit 32.730`);
});

test('Regression 0.1.16: Tool-Schemas zählen in die Prompt-Schätzung', () => {
  // piContext() legt die projizierten Werkzeuge INS den Kontext
  // ({ systemPrompt, messages, tools }). Wird context.tools nicht
  // mitgewalkt, fehlt die Deklaration aller Werkzeuge in der
  // Schätzung: Live-Report schätzte 105040, der Server zählte
  // 108345 → 400 "request exceeds the context window" trotz Clamp
  // (Lücke 3305 Tokens ≈ 10k Zeichen Werkzeug-Schemas).
  const toolSchema = Array.from({ length: 24 }, (_, i) => ({
    name: `tool_${i}`,
    description: 'd'.repeat(400),
    parameters: { type: 'object', properties: { a: { type: 'string', description: 'p'.repeat(200) } } },
  }));
  // 300k Zeichen Text (~100k Tokens bei 3 Zeichen/Token) + 13,3k
  // Zeichen Werkzeug-Schemas (~4,4k Tokens) → Fenster muss BEIDES
  // sehen: ohne Toolschätzung bliebe ~4,4k Token ungebucht.
  const context = {
    ...textContext(300_000),
    tools: toolSchema,
  };
  const withTools = clamp(context, { maxTokens: 32_768 }, { contextWindow: 131_072, maxTokens: 32_768 });
  const withoutTools = clamp(textContext(300_000), { maxTokens: 32_768 }, { contextWindow: 131_072, maxTokens: 32_768 });
  assert.ok(withTools < withoutTools, `context.tools wurde nicht gezählt (mit ${withTools}, ohne ${withoutTools})`);
  assert.ok(withTools > 0, 'maxTokens darf nicht 0/negativ sein');
  // Server-Limit im Szenario: 131072 − 108345 − Reserve.
  const effective = clamp(textContext(325_035), { maxTokens: 32_768 }, { contextWindow: 131_072, maxTokens: 32_768 });
  assert.ok(325_035 / 3 + effective + 2048 <= 131_072, `prompt+max+Reserve sprengen das Fenster (effective ${effective})`);
});

test('Diagnostics: Clamp meldet est/base/effective nur beim Eingriff', () => {
  const src = readFileSync(PI_AI, 'utf8');
  assert.ok(
    src.includes('if (effectiveMaxTokens !== _baseMax) console.error(`[augmentares/prompt-clamp]'),
    'Clamp-Diagnostic fehlt',
  );
  assert.ok(src.includes('+ _walkEst(context.tools ?? [])'), 'Tool-Schätzung fehlt im Clamp-Block');
});

test('Normalfall: kurze Sitzung bleibt unklemmt', () => {
  const effective = clamp(textContext(20_000), { maxTokens: 32_768 }, { contextWindow: 131_072, maxTokens: 32_768 });
  assert.equal(effective, 32_768);
});

test('Ohne contextWindow bleibt maxTokens unverändert', () => {
  const effective = clamp(textContext(500_000), { maxTokens: 32_768 }, { maxTokens: 32_768 });
  assert.equal(effective, 32_768);
});

test('Ohne maxTokens irgendwo bleibt effectiveMaxTokens undefined', () => {
  const effective = clamp(textContext(1_000), {}, { contextWindow: 131_072 });
  assert.equal(effective, undefined);
});

test('Sidebar zeigt Chart-Version vor dsh-Build-Version', () => {
  const chartVersion = readFileSync(CHART_YAML, 'utf8').match(/^version:\s*(\S+)\s*$/m)?.[1];
  assert.ok(chartVersion, 'Chart.yaml: keine version gefunden');
  const src = readFileSync(SIDEBAR, 'utf8');
  const expected = `function localBuildVersion(){return\`${chartVersion} (dsh 0.3.0-alpha.1-f7175e9)\``;
  assert.ok(src.includes(expected), `localBuildVersion enthält nicht "${expected}"`);
});

test('Patch-Skript ist idempotent (doppelt lauffähig)', () => {
  for (let i = 0; i < 2; i++) {
    const res = spawnSync('node', [PATCH_SCRIPT], { encoding: 'utf8' });
    assert.equal(res.status, 0, `Lauf ${i + 1} fehlgeschlagen:\n${res.stderr}`);
  }
  const src = readFileSync(SIDEBAR, 'utf8');
  assert.equal((src.match(/\(dsh 0\.3\.0-alpha\.1-f7175e9\)/g) ?? []).length, 1, 'Version-String doppelt eingefügt');
  assert.equal(readFileSync(PI_AI, 'utf8').split('const _walkEst').length - 1, 1, 'Clamp-Block doppelt eingefügt');
});
