// SPDX-License-Identifier: LicenseRef-Augmentares-MIT-Resale-1.0
// Marker-basierte Vendor-Patches für gepinnte npm-Dependencies (D2).
// Incidents, Ursachen und Regressionstests: docs/vendor-patches.md
// (npm run test:vendor-patches).
//
// Mechanismus (Musteridee aus Lares, eigenständige Implementierung):
// Jeder Eintrag deklariert { name, file, marker, patch }.
//   - `marker`: Zeile/Fragment, das in `file` (relativ zum Repo-Root)存在 sein muss.
//   - `patch`:   Unified-Diff-Datei unter patches/.
// Ein Patch wird NUR applied, wenn der Marker existiert UND der Diff sauber
// anwendet. Fehlt der Marker (Upstream hat sich bewegt), bricht der Build LAUT
// ab — stiller Drift ist unmöglich. Das ist die eigentliche Funktion.
//
// Phase 0: keine Patches — die Liste ist leer, der Check läuft trotzdem (Smoke).

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** @type {{ name: string, file: string, marker: string, patch: string }[]} */
const PATCHES = [
  // Beispielstruktur (a的存在 nicht ausfüllen, bis ein Patch nötig ist):
  // {
  //   name: "dsh-router-default-effort",
  //   file: "node_modules/@deepseek-ai/dsh-llm/lib/index.js",
  //   marker: 'config.provider === "olares-router"',
  //   patch: "patches/dsh-router-default-effort.patch",
  // },
];

/**
 * Marker-geprüfte String-Replacements für Minified-Vendor-Code (Unified-Diffs
 * sind auf einer Zeile unbrauchbar). Jeder Eintrag:
 *   - `from` muss GENAU EINMAL in `file` vorkommen (sonst Build-Fehler).
 *   - `to` ersetzt die Stelle 1:1.
 * Debranding (2026-12-21): DeepSeek-Whale-Animation + Branding aus der
 * Web-GUI entfernen. Die Plugins bleiben installiert (Loader-IDs), nur
 * ihre sichtbare Markierung wird neutralisiert bzw. auf Augmentares umgestellt.
 */
const REPLACEMENTS = [
  {
    name: "debrand-boot-wordmark",
    file: "node_modules/@deepseek-ai/dsh-web-frontend/dist/assets/index-DhwETCdw.js",
    from: 'this.wordmark=$e(he.wordmark,"HARNESS")',
    to: 'this.wordmark=$e(he.wordmark,"AUGMENTARES")',
  },
  {
    name: "debrand-index-title",
    file: "node_modules/@deepseek-ai/dsh-web-frontend/dist/index.html",
    from: "<title>DeepSeek Harness</title>",
    to: "<title>Augmentares</title>",
  },
  {
    name: "debrand-product-title",
    file: "node_modules/@deepseek-ai/dsh-client-ui-layout/lib/client.js",
    from: "const productTitle=`DeepSeek Harness`;",
    to: "const productTitle=`Augmentares`;",
  },
  {
    name: "debrand-localbuild-label",
    file: "node_modules/@deepseek-ai/dsh-client-locale/lib/client.js",
    // Alle Locales: Fallback-Label der Sidebar-Branding auf Augmentares.
    regex: /"brand\.localBuild":`[^`]*`/g,
    to: '"brand.localBuild":`Augmentares`',
    minCount: 1,
  },
  {
    // Login-/Onboarding-Modal: "DeepSeek-Konto" in allen Locales neutralisieren.
    name: "debrand-account-locales-lib",
    file: "node_modules/@deepseek-ai/dsh-client-ui-settings-account/lib/client.js",
    regex: /DeepSeek/g,
    to: "Augmentares",
    absent: "DeepSeek",
    minCount: 1,
  },
  {
    // Modell-Discovery: nur Chat-Modelle listen. Der Router meldet je Eintrag
    // ein `mode` (chat/rerank/embedding/image_generation/…); ohne Filter
    // tauchten unchatbare Modelle (Embedding, TTS, Search …) im Picker auf.
    // Einträge ohne `mode` (andere Gateways) bleiben gelistet.
    name: "router-discovery-chat-mode-only",
    file: "node_modules/@deepseek-ai/dsh-llm-pi-ai/lib/index.js",
    from: "\t\tconst id = label(key, entry?.id);\n\t\tif (id === void 0) continue;",
    to: "\t\tconst id = label(key, entry?.id);\n\t\tif (id === void 0) continue;\n\t\tif (typeof entry?.mode === \"string\" && entry.mode.length > 0 && entry.mode !== \"chat\") continue;",
  },
  {
    // Modell-Discovery: Router-Einträge tragen `modalities.input` (text/image)
    // — ohne Mapping zeigte die GUI "unterstützt keine Bilder" bei Vision-
    // Modellen. Als inputModalities durchreichen (discoverModels → Settings).
    name: "router-discovery-input-modalities",
    file: "node_modules/@deepseek-ai/dsh-llm-pi-ai/lib/index.js",
    from: "\t\tmodels.push({\n\t\t\tid,\n\t\t\tname,\n\t\t\t...contextWindow === void 0 ? {} : { contextWindow },\n\t\t\t...maxTokens === void 0 ? {} : { maxTokens }\n\t\t});",
    to: "\t\tmodels.push({\n\t\t\tid,\n\t\t\tname,\n\t\t\t...contextWindow === void 0 ? {} : { contextWindow },\n\t\t\t...maxTokens === void 0 ? {} : { maxTokens },\n\t\t\t...Array.isArray(entry?.modalities?.input) && entry.modalities.input.length > 0 ? { inputModalities: entry.modalities.input } : {}\n\t\t});",
  },
  {
    // WelcomeNotice ("Vorschauhinweis" / DeepSeek Harness 0.2): wird bei jedem
    // ersten Start gezeigt, bis `welcomeNoticeVersion` im Settings-Dokument
    // gesetzt ist. Augmentares ist keine DeepSeek-Vorschau → als
    // acknowledged behandeln, Modal nie zeigen.
    name: "debrand-no-welcome-notice",
    file: "node_modules/@deepseek-ai/dsh-client-ui-settings-models/lib/client.js",
    from: "case`ready`:{const acknowledged=scope.value?.[WELCOME_NOTICE_ACK_FIELD]===WELCOME_NOTICE_VERSION;",
    to: "case`ready`:{const acknowledged=true;",
  },
  {
    // Rechtsklick: dsh hat kein eigenes Context-Menü (kein `contextmenu` im
    // Bundle) → Browser-Menü im App-Kontext unterdrücken, Rechtsklick wird
    // ignoriert statt das Browser-Menü zu zeigen.
    name: "suppress-browser-context-menu",
    file: "node_modules/@deepseek-ai/dsh-web-frontend/dist/index.html",
    from: '<script type="module" crossorigin src="./assets/index-DhwETCdw.js"></script>',
    to: '<script>document.addEventListener("contextmenu",function(e){e.preventDefault()})</script>\n    <script type="module" crossorigin src="./assets/index-DhwETCdw.js"></script>',
  },
  {
    // maxTokens nie über dem Kontextfenster (Discovery-/Default-Werte
    // ignorieren das Fenster sonst).
    name: "pi-ai-clamp-maxtokens-to-context",
    file: "node_modules/@deepseek-ai/dsh-llm-pi-ai/lib/index.js",
    from: "\t\tconst maxTokens = entry.maxTokens ?? base?.maxTokens ?? request.defaultMaxTokens;",
    to: "\t\tconst maxTokens = Math.min(entry.maxTokens ?? base?.maxTokens ?? request.defaultMaxTokens, contextWindow);",
  },
  {
    // Modellwechsel mitten in einer Sitzung: der Prompt (gesamte
    // Verlaufshistorie) füllt das Kontextfenster des neuen Modells schon
    // fast — maxTokens (z. B. 32768) wurde blind gesendet → 400
    // "request exceeds the context window". Vor dem Stream-Start clampen:
    // maxTokens ≤ contextWindow − Prompt-Schätzung − 1024 Reserve.
    // WICHTIG: Schätzung NICHT über JSON.stringify(context) — Base64 von
    // Bild-Blöcken bläht sie um Größenordnungen auf und klemmte
    // maxTokens fälschlich auf 1 (outputTokens: 1, stopReason length).
    // Bilder zählen als Fixum (4800 Zeichen ≈ pi-ai-Estimate), Text
    // mit chars/3. Normalfälle (Prompt + maxTokens < Fenster)
    // unverändert.
    //
    // Kalibrierung (zwei Live-Reports):
    //  1. chars/3.5 → chars/3: der Server zählt ~3 Zeichen/Token,
    //     nicht 3,5 (prompt 107718 + maxTokens 32768 → 400).
    //  2. Tool-Schemas mitzählen: piContext() (lib/index.js:1345) legt
    //     die Tools INS den Kontext — { systemPrompt, messages, tools }.
    //     Wer nur messages + systemPrompt walkt, übersieht die
    //     Deklarationen aller Werkzeuge (bash/read/edit/browser/
    //     memory/…) und rechnet systematisch zu little heraus: Report
    //     0.1.16 schätzte 105040, der Server zählte 108345 (−3305
    //     Tokens ≈ 10k Zeichen Werkzeug-Schemas) → 400 trotz Clamp.
    //     context.tools ist der richtige Ort (nicht options.tools):
    //     piContext liefert bereits die projizierte Form { name,
    //     description, parameters } ohne Defer-Marker.
    //     ASCII-JSON tokenisiert dichter als /3 → die Toolschätzung
    //     ist leicht zu hoch, was in die sichere Richtung geht.
    // Diagnostics: sobald der Clamp greift, est/base/effective ins
    // Pod-Log schreiben — der nächste Report liefert die Zahlen statt
    // einer Ratelei.
    //
    //  3. Report 0.1.17: identische maxTokens (23984) bei wachsendem
    //     Prompt, kein einziger Diagnostic-Report → der Clamp hatte nie
    //     eingegriffen, weil model.contextWindow der pi-ai-Default
    //     DEFAULT_CONTEXT_WINDOW = 1e6 war (resolveEntry, lib/index.js:736).
    //     1000000 − 108621 − 2048 > 23984 → keine Reduktion. Der Fix
    //     liegt nicht hier, sondern im Profil: defaultContextWindow muss
    //     das echte Fenster des Backends deklarieren (0.1.18), sonst
    //     clamped dieser Clamp gegen eine Million — und compaction-basic
    //     rechnet gegen dieselbe erfundene Zahl.
    name: "pi-ai-clamp-maxtokens-to-remaining-context",
    file: "node_modules/@deepseek-ai/dsh-llm-pi-ai/lib/index.js",
    from: "\t\t\t\tlet lastResponse;",
    to: "\t\t\t\tconst _walkEst = (v) => { if (typeof v === \"string\") return v.length / 3; if (Array.isArray(v)) return v.reduce((a, x) => a + _walkEst(x), 0); if (v && typeof v === \"object\") { if (v.type === \"image\" || (typeof v.data === \"string\" && v.data.length > 1000)) return 4800 / 3; return Object.values(v).reduce((a, x) => a + _walkEst(x), 0); } return 0; };\n\t\t\t\tconst _promptEst = Math.ceil(_walkEst(context.messages ?? context) + (typeof context.systemPrompt === \"string\" ? context.systemPrompt.length / 3 : 0) + _walkEst(context.tools ?? []));\n\t\t\t\tconst _baseMax = options.maxTokens ?? model.maxTokens;\n\t\t\t\tconst effectiveMaxTokens = _baseMax !== void 0 && model.contextWindow !== void 0 ? Math.max(1, Math.min(_baseMax, model.contextWindow - _promptEst - 2048)) : _baseMax;\n\t\t\t\tif (effectiveMaxTokens !== _baseMax) console.error(`[augmentares/prompt-clamp] est=${_promptEst} base=${_baseMax} window=${model.contextWindow} effective=${effectiveMaxTokens}`);\n\t\t\t\tlet lastResponse;",
  },
  {
    name: "pi-ai-send-clamped-maxtokens",
    file: "node_modules/@deepseek-ai/dsh-llm-pi-ai/lib/index.js",
    from: "...options.maxTokens === void 0 ? {} : { maxTokens: options.maxTokens },",
    to: "...effectiveMaxTokens === void 0 ? {} : { maxTokens: effectiveMaxTokens },",
  },
  {
    // Retry-Button nach Fehlern: `classifyPiAiError` fällt bei nicht
    // klassifizierbaren Fehlern (z. B. Gateway-/Fetch-Fehler ohne Status)
    // auf PI_AI_ERROR zurück, und nicht-LlmError-Fehler werden UNKNOWN.
    // Beide fehlten in CONTINUABLE_FAILURES → der Composer blieb nach
    // einem Turn-Fehler ausgegraut, bis Text eingegeben wurde, statt
    // den Resend-Button zu zeigen. Manuelles Resenden ist sicher
    // (nur per Klick); CONTEXT_WINDOW_EXCEEDED bleibt bewusst draußen,
    // weil ein Resend dort ohne Kompaktion erneut scheitern würde.
    name: "continuation-retry-pi-ai-error-unknown",
    file: "node_modules/@deepseek-ai/dsh-api-session-controller/lib/index.js",
    from: '\t"INVALID_TOOL_ARGUMENTS"\n]);',
    to: '\t"INVALID_TOOL_ARGUMENTS",\n\t"PI_AI_ERROR",\n\t"UNKNOWN",\n\t"MALFORMED_RESPONSE",\n\t"QUOTA"\n]);',
  },
  {
    // Gleiche Erweiterung für die unverpackte Kopie unter lib/types/.
    name: "continuation-retry-pi-ai-error-unknown-types",
    file: "node_modules/@deepseek-ai/dsh-api-session-controller/lib/types/continuation.js",
    from: "'RATE_LIMIT', 'SERVER', 'TIMEOUT', 'TRANSPORT', 'EMPTY_RESPONSE', 'STREAM_CLOSED', 'INVALID_TOOL_ARGUMENTS',",
    to: "'RATE_LIMIT', 'SERVER', 'TIMEOUT', 'TRANSPORT', 'EMPTY_RESPONSE', 'STREAM_CLOSED', 'INVALID_TOOL_ARGUMENTS', 'PI_AI_ERROR', 'UNKNOWN', 'MALFORMED_RESPONSE', 'QUOTA',",
  },
  {
    // Retry-Button: statt Dreieck-„Continue"-Icon ein Kreispfeil-„Nochmal"-
    // Symbol (zwei Bögen mit Pfeilspitzen im Uhrzeigersinn).
    name: "composer-retry-icon-circular-arrows",
    file: "node_modules/@deepseek-ai/dsh-client-ui-conversation/lib/client.js",
    from: "primaryRetries?(0,react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.IconTriangleRightFillRegular,{size:16,className:InputBar_module_css_default.continueIcon})",
    to: "primaryRetries?(0,react_jsx_runtime.jsxs)(`svg`,{viewBox:`0 0 16 16`,width:`16`,height:`16`,\"aria-hidden\":true,children:[(0,react_jsx_runtime.jsx)(`path`,{d:`M13.9 5.3A5.5 5.5 0 0 0 6 3.2`,fill:`none`,stroke:`currentColor`,strokeWidth:`1.6`,strokeLinecap:`round`}),(0,react_jsx_runtime.jsx)(`path`,{d:`M13.9 2.3v3h-3`,fill:`none`,stroke:`currentColor`,strokeWidth:`1.6`,strokeLinecap:`round`,strokeLinejoin:`round`}),(0,react_jsx_runtime.jsx)(`path`,{d:`M2.1 10.7A5.5 5.5 0 0 0 10 12.8`,fill:`none`,stroke:`currentColor`,strokeWidth:`1.6`,strokeLinecap:`round`}),(0,react_jsx_runtime.jsx)(`path`,{d:`M2.1 13.7v-3h3`,fill:`none`,stroke:`currentColor`,strokeWidth:`1.6`,strokeLinecap:`round`,strokeLinejoin:`round`})]})",
  },
  {
    // Tooltip/Aria-Label des Retry-Buttons: „Erneut versuchen" statt „Fortsetzen".
    name: "composer-retry-label-de",
    file: "node_modules/@deepseek-ai/dsh-client-ui-conversation/lib/client.js",
    from: "input.continue\":`Generierung fortsetzen`",
    to: "input.continue\":`Erneut versuchen`",
  },
  {
    name: "composer-retry-label-en",
    file: "node_modules/@deepseek-ai/dsh-client-ui-conversation/lib/client.js",
    from: "input.continue\":`Continue generating`",
    to: "input.continue\":`Retry`",
  },
];

/**
 * Einträge (Plugin-Blöcke) aus einer Vendor-YAML entfernen. Die Cordis-
 * Patch-Schicht kann Einträge nur überschreiben/einfügen, nicht löschen —
 * daher hier die Entfernung aus `dsh-base/cordis.patch.yml` (wird bei jedem
 * `npm install` neu ausgeliefert). Jeder Eintrag: { name, file, ids }.
 * Ein Block = die `- id:`-Zeile + alle Folgezeilen mit größerer Einrückung.
 * Idempotent: fehlt eine id, gilt der Patch als angewendet.
 */
const REMOVE_ENTRIES = [
  {
    name: "debrand-remove-deepseek-providers",
    file: "node_modules/@deepseek-ai/dsh-base/cordis.patch.yml",
    // deepseek-auth bleibt: speech/web-search-Plugins injizieren es.
    // Entfernt werden nur die Nutzer-sichtbaren DeepSeek-Provider + Konto-UI:
    // "DeepSeek API" (nicht löschbar), DeepSeek-Konto-Login, DeepSeek-Web-API.
    ids: ["llm-deepseek", "llm-deepseek-account", "deepseek-account", "web-deepseek-api"],
  },
];

/**
 * Dateien vollständig ersetzen (Favicon: DeepSeek-Whale-SVGs → Augmentares-A).
 * Idempotent: Inhalt gleich → überspringen.
 */
const OVERWRITE_FILES = [
  {
    name: "debrand-favicon",
    file: "node_modules/@deepseek-ai/dsh-web-frontend/dist/favicon.svg",
    content: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 50 50"><rect width="50" height="50" rx="10" fill="#1a1a1a"/><text x="25" y="36" font-family="sans-serif" font-size="32" font-weight="700" fill="#fff" text-anchor="middle">A</text></svg>
`,
  },
  {
    name: "debrand-favicon-dark",
    file: "node_modules/@deepseek-ai/dsh-web-frontend/dist/favicon-dark.svg",
    content: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 50 50"><rect width="50" height="50" rx="10" fill="#f5f5f5"/><text x="25" y="36" font-family="sans-serif" font-size="32" font-weight="700" fill="#1a1a1a" text-anchor="middle">A</text></svg>
`,
  },
];
/**
 * Neutralisiert die Funktion `fnName` in `file` auf `{}` (Body-Replace per
 * Klammer-Zählung). Marker: Funktionsdefinition muss genau einmal vorkommen.
 */
const NEUTRALIZE = [
  {
    name: "debrand-brand-official-apply",
    file: "node_modules/@deepseek-ai/dsh-client-ui-brand-official/lib/client.js",
    fn: "apply",
  },
  {
    name: "debrand-fishlogo",
    file: "node_modules/@deepseek-ai/dsh-client-ui-primitives/lib/client.js",
    fn: "FishLogo",
    replacement:
      "function FishLogo({size=24,className}){return(0,react_jsx_runtime.jsx)(`span`,{className,style:{display:`inline-flex`,alignItems:`center`,justifyContent:`center`,width:size,height:size,fontSize:size*.75,fontWeight:700,lineHeight:1},children:`A`})}",
  },
  {
    name: "debrand-brandwordmark",
    file: "node_modules/@deepseek-ai/dsh-client-ui-primitives/lib/client.js",
    fn: "BrandWordmark",
    replacement:
      "function BrandWordmark({size=24,className,includeMark=true}){return(0,react_jsx_runtime.jsx)(`span`,{className,style:{fontSize:size*.75,fontWeight:600,letterSpacing:`.02em`,whiteSpace:`nowrap`},children:`Augmentares`})}",
  },
  {
    // Hero-Wal: Fallback `HeroFish` im Conversation-Paket, wenn kein
    // Plugin den Slot `conversation.hero.brand.mark` füllt.
    name: "debrand-herofish",
    file: "node_modules/@deepseek-ai/dsh-client-ui-conversation/lib/client.js",
    fn: "HeroFish",
    replacement:
      "function HeroFish({hovering}){return(0,react_jsx_runtime.jsx)(`span`,{style:{display:`inline-flex`,alignItems:`center`,justifyContent:`center`,width:34,height:34,fontSize:24,fontWeight:700,lineHeight:1},children:`A`})}",
  },
];

let failed = false;

for (const p of PATCHES) {
  const target = path.join(REPO_ROOT, p.file);
  const patchPath = path.join(REPO_ROOT, p.patch);

  if (!existsSync(target)) {
    console.error(`[vendor-patches] ZIEL FEHLT: ${p.file} — Dependency nicht installiert?`);
    failed = true;
    continue;
  }
  if (!readFileSync(target, "utf8").includes(p.marker)) {
    console.error(`[vendor-patches] MARKER FEHLT in ${p.file} — Upstream hat sich bewegt, Patch "${p.name}" muss re-based werden.`);
    failed = true;
    continue;
  }
  const check = spawnSync("patch", ["--dry-run", "-p1", "--forward", "-i", patchPath], { cwd: REPO_ROOT, encoding: "utf8" });
  if (check.status !== 0) {
    console.error(`[vendor-patches] PATCH ANWENDBAR FEHLER: "${p.name}"\n${check.stderr || check.stdout}`);
    failed = true;
    continue;
  }
  const apply = spawnSync("patch", ["-p1", "--forward", "--no-backup-if-mismatch", "-i", patchPath], { cwd: REPO_ROOT, encoding: "utf8" });
  if (apply.status !== 0) {
    console.error(`[vendor-patches] ANWENDUNG FEHLGESCHLAGEN: "${p.name}"\n${apply.stderr || apply.stdout}`);
    failed = true;
    continue;
  }

  console.log(`[vendor-patches] applied: ${p.name}`);
}

if (failed) {
  console.error("[vendor-patches] FEHLER — Build stoppt hier. Patches prüfen/re-basen.");
  process.exit(1);
}

for (const r of REPLACEMENTS) {
  const target = path.join(REPO_ROOT, r.file);
  if (!existsSync(target)) {
    console.error(`[vendor-patches] ZIEL FEHLT: ${r.file}`);
    failed = true;
    continue;
  }
  const content = readFileSync(target, "utf8");
  if (r.regex) {
    // Idempotenz: mit `absent` (z. B. DeepSeek→Augmentares) gilt der Patch
    // als erledigt, wenn der Quellwert weg ist; ohne `absent` (Regex matched
    // auch die Zielausgabe, z. B. brand.localBuild) gilt er als erledigt,
    // wenn der exakte Zielwert schon steht.
    if (r.absent ? !content.includes(r.absent) : content.includes(r.to)) {
      console.log(`[vendor-patches] bereits angewendet: ${r.name}`);
      continue;
    }
    const matches = content.match(r.regex);
    if (!matches || matches.length < (r.minCount ?? 1)) {
      console.error(`[vendor-patches] MARKER FEHLT in ${r.file} — Regex für "${r.name}"`);
      failed = true;
      continue;
    }
    writeFileSync(target, content.replace(r.regex, r.to));
    console.log(`[vendor-patches] replaced (${matches.length}x): ${r.name}`);
    continue;
  }
  const count = content.split(r.from).length - 1;
  // Idempotenz zuerst: `to` ⊃ `from` ist möglich (Einfüge-Patches) — dann
  // matcht `from` auch nach dem Anwenden noch einmal.
  if (content.includes(r.to)) {
    console.log(`[vendor-patches] bereits angewendet: ${r.name}`);
    continue;
  }
  if (count !== 1) {
    console.error(`[vendor-patches] MARKER NICHT EINDEUTIG in ${r.file} — "${r.name}" (${count}x)`);
    failed = true;
    continue;
  }
  writeFileSync(target, content.replace(r.from, r.to));

  console.log(`[vendor-patches] replaced: ${r.name}`);
}

for (const n of NEUTRALIZE) {
  const target = path.join(REPO_ROOT, n.file);
  if (!existsSync(target)) {
    console.error(`[vendor-patches] ZIEL FEHLT: ${n.file}`);
    failed = true;
    continue;
  }
  const content = readFileSync(target, "utf8");
  // Idempotent: bereits angewendet → überspringen (install.sh ruft das
  // Skript nach jedem npm install auf, auch ohne Reinstall).
  if (n.replacement ? content.includes(n.replacement) : content.includes(`function ${n.fn}(){}`)) {
    console.log(`[vendor-patches] bereits angewendet: ${n.name}`);
    continue;
  }
  const sig = `function ${n.fn}(`;
  const start = content.indexOf(sig);
  if (start === -1 || content.indexOf(sig, start + 1) !== -1) {
    console.error(`[vendor-patches] FUNKTION NICHT EINDEUTIG in ${n.file} — "${n.name}"`);
    failed = true;
    continue;
  }
  // Parameter-Liste überspringen (Klammer-Tiefe), dann Body-{ finden.
  let parenDepth = 0;
  let open = -1;
  for (let i = start + sig.length - 1; i < content.length; i++) {
    if (content[i] === "(") parenDepth++;
    else if (content[i] === ")") {
      parenDepth--;
      if (parenDepth === 0) { open = content.indexOf("{", i); break; }
    }
  }
  if (open === -1) {
    console.error(`[vendor-patches] BODY NICHT GEFUNDEN in ${n.file} — "${n.name}"`);
    failed = true;
    continue;
  }
  let depth = 0;
  let end = -1;
  for (let i = open; i < content.length; i++) {
    if (content[i] === "{") depth++;
    else if (content[i] === "}") {
      depth--;
      if (depth === 0) { end = i; break; }
    }
  }
  if (end === -1) {
    console.error(`[vendor-patches] Klammer-Zählung fehlgeschlagen in ${n.file} — "${n.name}"`);
    failed = true;
    continue;
  }
  const replacement = n.replacement ?? `function ${n.fn}(){}`;
  writeFileSync(target, content.slice(0, start) + replacement + content.slice(end + 1));

  // .ts/.tsx (src-Patches): node --check versteht JSX/TS nicht — der
  // Rebuild prüft die Syntax. Nur .js/.mjs syntax-checken.
  if (!/\.(ts|tsx)$/.test(n.file)) {
    const check = spawnSync("node", ["--check", target], { encoding: "utf8" });
    if (check.status !== 0) {
      console.error(`[vendor-patches] SYNTAX FEHLER nach "${n.name}" in ${n.file}\n${check.stderr}`);
      failed = true;
      continue;
    }
  }
  console.log(`[vendor-patches] neutralized: ${n.name}`);
}

// Augmentares-Version in der Sidebar-Brandzeile: die hardcodierte
// dsh-Build-Version ("0.3.0-alpha.1-<git>") bleibt als Unterversion
// erhalten, vorangestellt wird die Chart-Version (== App-/Image-Version).
// Dynamisch aus chart/augmentares/Chart.yaml — bei jedem Chart-Bump
// wird die Anzeige automatisch mitgezogen (Regex normalisiert Alt- und
// Neuform). Fehlt der Marker, bricht der Build laut ab.
{
  const chartYaml = readFileSync(path.join(REPO_ROOT, "chart/augmentares/Chart.yaml"), "utf8");
  const versionMatch = chartYaml.match(/^version:\s*(\S+)\s*$/m);
  if (!versionMatch) {
    console.error("[vendor-patches] Chart.yaml: keine version gefunden");
    failed = true;
  } else {
    const target = path.join(REPO_ROOT, "node_modules/@deepseek-ai/dsh-client-ui-sidebar/lib/client.js");
    const content = readFileSync(target, "utf8");
    const desired = "function localBuildVersion(){return`" + versionMatch[1] + " (dsh 0.3.0-alpha.1-f7175e9)`+";
    if (content.includes(desired)) {
      console.log("[vendor-patches] bereits angewendet: sidebar-augmentares-version");
    } else {
      const re = /function localBuildVersion\(\)\{return`[^`]*`\+/;
      if (!re.test(content)) {
        console.error("[vendor-patches] MARKER FEHLT: localBuildVersion in dsh-client-ui-sidebar — Upstream hat sich bewegt?");
        failed = true;
      } else {
        writeFileSync(target, content.replace(re, desired));
        console.log(`[vendor-patches] replaced: sidebar-augmentares-version (${versionMatch[1]})`);
      }
    }
  }
}

for (const r of REMOVE_ENTRIES) {
  const target = path.join(REPO_ROOT, r.file);
  if (!existsSync(target)) {
    console.error(`[vendor-patches] ZIEL FEHLT: ${r.file}`);
    failed = true;
    continue;
  }
  const lines = readFileSync(target, "utf8").split("\n");
  const kept = [];
  let removed = 0;
  let missing = [];
  for (const id of r.ids) missing.push(id);
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^(\s*)- id: (\S+)\s*$/);
    if (m && missing.includes(m[2])) {
      missing = missing.filter((x) => x !== m[2]);
      removed++;
      // Folgezeilen mit größerer Einrückung gehören zum Block (name/config).
      const indent = m[1].length;
      while (i + 1 < lines.length && lines[i + 1].trim() !== "" && (lines[i + 1].match(/^\s*/)[0].length > indent)) i++;
      continue;
    }
    kept.push(lines[i]);
  }
  if (missing.length === r.ids.length) {
    console.log(`[vendor-patches] bereits angewendet: ${r.name}`);
    continue;
  }
  if (missing.length > 0) {
    console.error(`[vendor-patches] MARKER FEHLT in ${r.file} — ids ${missing.join(", ")} nicht gefunden (Upstream hat sich bewegt?)`);
    failed = true;
    continue;
  }
  writeFileSync(target, kept.join("\n"));
  console.log(`[vendor-patches] removed (${removed} Einträge): ${r.name}`);
}

for (const o of OVERWRITE_FILES) {
  const target = path.join(REPO_ROOT, o.file);
  if (!existsSync(target)) {
    console.error(`[vendor-patches] ZIEL FEHLT: ${o.file}`);
    failed = true;
    continue;
  }
  if (readFileSync(target, "utf8") === o.content) {
    console.log(`[vendor-patches] bereits angewendet: ${o.name}`);
    continue;
  }
  writeFileSync(target, o.content);
  console.log(`[vendor-patches] overwritten: ${o.name}`);
}

if (failed) {
  console.error("[vendor-patches] FEHLER — Build stoppt hier. Patches prüfen/re-basen.");
  process.exit(1);
}
console.log(`[vendor-patches] ok (${PATCHES.length} Diffs, ${REPLACEMENTS.length} Replacements, ${NEUTRALIZE.length} Neutralisierungen, ${REMOVE_ENTRIES.length} Entry-Removals, ${OVERWRITE_FILES.length} Overwrites)`);