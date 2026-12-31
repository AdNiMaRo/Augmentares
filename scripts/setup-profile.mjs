#!/usr/bin/env node
// SPDX-License-Identifier: LicenseRef-Augmentares-MIT-Resale-1.0
// Installiert die Augmentares-Profile in $DSH_HOME:
//   - 'augmentares' (headless-Template) — für CLI/E2E
//   - 'augmentares-web' (web-Template) — für Browser-GUI
//
//   node scripts/setup-profile.mjs            # DSH_HOME = $DSH_HOME oder ~/.dsh
//   DSH_HOME=/pfad node scripts/setup-profile.mjs
//
// Idempotent: existiert das Profil schon, wird nur unser Patch-Layer
// (Repo = Quelle der Wahrheit) neu kopiert. Das .env-Gerüst wird einmalig
// angelegt; ein leerer AUGMENTARES_LLM_BASE_URL bricht laut ab (Fail-Loud,
// wie bei allen Vendor-Patches).

import { existsSync, mkdirSync, readFileSync, writeFileSync, rmSync, symlinkSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DSH_HOME = process.env.DSH_HOME ?? join(process.env.HOME ?? '', '.dsh');
const PROFILES = [
  { name: 'augmentares', template: 'headless' },
  { name: 'augmentares-web', template: 'web' },
];

function fail(msg) {
  console.error(`[setup-profile] ${msg}`);
  process.exit(1);
}

if (!DSH_HOME || DSH_HOME === join('', '.dsh')) fail('DSH_HOME nicht gesetzt und kein $HOME ermittelbar — DSH_HOME=<pfad> angeben.');
if (!existsSync(DSH_HOME)) mkdirSync(DSH_HOME, { recursive: true });

// Template-Bundle-Liste aus der installierten dsh-Version lesen (nicht raten).
let PROFILE_TEMPLATES;
let initProfile;
try {
  ({ PROFILE_TEMPLATES } = await import('@deepseek-ai/dsh-official-bundles'));
  ({ initProfile } = await import('@deepseek-ai/dsh-app-boot'));
} catch (err) {
  fail(`dsh-Pakete nicht auflösbar (npm install gelaufen?): ${err.message}`);
}

const templateKeys = Object.keys(PROFILE_TEMPLATES ?? {});

// Env-Auflösung: Prozess-Umgebung (Container-Chart) vor .env (lokal).
const envPath = join(REPO, '.env');
function readEnvValue(name) {
  if (!existsSync(envPath)) return undefined;
  const match = readFileSync(envPath, 'utf8').match(new RegExp(`^${name}=(.*)$`, 'm'));
  return match?.[1]?.trim();
}
function pick(name, fallback) {
  return process.env[name] || readEnvValue(name) || fallback;
}
for (const { name, template } of PROFILES) {
  const tpl = PROFILE_TEMPLATES?.[template];
  if (!tpl) fail(`Template '${template}' unbekannt — verfügbar: ${templateKeys.join(', ')}`);
  const profileDir = join(DSH_HOME, 'profiles', name);
  if (!existsSync(join(profileDir, 'package.json'))) {
    initProfile(profileDir, tpl.bundles);
    console.log(`[setup-profile] Profil '${name}' aus Template '${template}' angelegt: ${profileDir}`);
  } else {
    console.log(`[setup-profile] Profil '${name}' existiert bereits: ${profileDir}`);
  }

  // Unser Patch-Layer ist die Quelle der Wahrheit — überschreiben.
  // Placeholders (__AUGMENTARES_*) werden aus der Umgebung gerendert
  // (Container-Env hat Vorrang, sonst .env) — kein !!js, weil die
  // !!js-Auswertung im Web-Config-Store Objekte statt Strings lieferte.
  const patchSrc = join(REPO, 'profiles', name, 'cordis.patch.yml');
  const patchDst = join(profileDir, 'cordis.patch.yml');
  if (!existsSync(patchSrc)) fail(`Patch-Layer fehlt im Repo: ${patchSrc}`);
  const values = {
    __AUGMENTARES_LLM_BASE_URL__: pick('AUGMENTARES_LLM_BASE_URL', undefined),
    __AUGMENTARES_LLM_API_KEY__: pick('AUGMENTARES_LLM_API_KEY', undefined),
    __AUGMENTARES_LLM_MODEL__: pick('AUGMENTARES_LLM_MODEL', 'default-chat'),
    __AUGMENTARES_OLARES_APP_ID__: pick('AUGMENTARES_OLARES_APP_ID', 'augmentares'),
    __AUGMENTARES_BFL_USER__: pick('AUGMENTARES_BFL_USER', ''),
    // Echtes Kontextfenster des Backends. Der pi-ai-Adapter sonst auf
    // DEFAULT_CONTEXT_WINDOW = 1e6 → Clamp greift nie und compaction-basic
    // rechnet gegen eine Million. 131072 = Fenster von Qwen3-32B-Klasse,
    // das der Router-Backend (vLLM) für das Chat-Modell meldet.
    __AUGMENTARES_LLM_CONTEXT_WINDOW__: pick('AUGMENTARES_LLM_CONTEXT_WINDOW', '131072'),
  };
  if (!/^\d+$/.test(values.__AUGMENTARES_LLM_CONTEXT_WINDOW__)) {
    fail(`AUGMENTARES_LLM_CONTEXT_WINDOW muss eine positive Ganzzahl sein, ist aber: ${values.__AUGMENTARES_LLM_CONTEXT_WINDOW__}`);
  }
  if (!values.__AUGMENTARES_LLM_BASE_URL__) {
    fail('AUGMENTARES_LLM_BASE_URL ist weder in der Umgebung noch in .env gesetzt — Patch-Layer kann nicht gerendert werden.');
  }
  if (!values.__AUGMENTARES_BFL_USER__) {
    // Ohne x-bfl-user leitet der Router-Edge auf die Olares-Auth-Seite um
    // (400 Bad Request) statt die API zu bedienen. Nur Warnung: bei
    // Nicht-Router-Endpunkten (z. B. lokales Ollama) ist der Header egal.
    console.warn('[setup-profile] WARNUNG: AUGMENTARES_BFL_USER ist leer — Chat-Anfragen an den Router scheitern (400, Auth-Redirect). Trage in .env deinen Olares-Username ein, z. B. AUGMENTARES_BFL_USER=adnimaroma, und führe update.sh erneut aus.');
  }
  let rendered = readFileSync(patchSrc, 'utf8');
  for (const [placeholder, value] of Object.entries(values)) {
    if (value === undefined) continue;
    rendered = rendered.split(placeholder).join(value);
  }
  if (rendered.includes('__AUGMENTARES_')) fail(`Patch-Layer ${patchSrc} enthält ungerenderte Placeholders.`);
  writeFileSync(patchDst, rendered);
  console.log(`[setup-profile] Patch-Layer gerendert: ${patchDst} (baseURL=${values.__AUGMENTARES_LLM_BASE_URL__}, model=${values.__AUGMENTARES_LLM_MODEL__}, contextWindow=${values.__AUGMENTARES_LLM_CONTEXT_WINDOW__})`);

  // Plugin-Auflösung: der cordis-Loader löst Patch-Einträge am nächsten
  // package.json-Vorfahren des Profilverzeichnisses auf (d. h. am Profil
  // selbst). Liegt DSH_HOME außerhalb des Repos (Normalfall: ~/.dsh), ist
  // das Repo-node_modules unauffindbar → Augmentares-Plugins ins Profil
  // verlinken. Idempotent (Links werden ersetzt).
  // Die Plugin-Liste leitet sich aus dem Patch-Layer selbst ab (Quelle der
  // Wahrheit): jeder '@augmentares/…'-Eintrag im Patch ist ein Plugin, das
  // der Loader auflösen muss. Eine fixe Liste vergisst neue Pakete — genau
  // daran fehlten 0.1.20 dsh-memory-ui und dsh-session-move (Plugin blieb
  // ungeladen, Tab und Guide-Eintrag tauchten nirgends auf).
  const pluginNames = [...new Set(
    [...rendered.matchAll(/name:\s*['"]?@augmentares\/([A-Za-z0-9._-]+)/g)].map(match => match[1]),
  )];
  if (pluginNames.length === 0) fail(`Patch-Layer enthält keinen einzigen '@augmentares/…'-Plugin-Eintrag: ${patchSrc}`);
  for (const plugin of pluginNames) {
    const pluginSrc = join(REPO, 'node_modules', '@augmentares', plugin);
    if (!existsSync(pluginSrc)) fail(`@augmentares/${plugin} nicht in ${REPO}/node_modules — zuerst 'npm install' + 'npm run build' ausführen.`);
    const linkDst = join(profileDir, 'node_modules', '@augmentares', plugin);
    mkdirSync(dirname(linkDst), { recursive: true });
    rmSync(linkDst, { recursive: true, force: true });
    symlinkSync(pluginSrc, linkDst, 'dir');
    console.log(`[setup-profile] Plugin-Link: ${linkDst} → ${pluginSrc}`);
  }
}

// .env-Gerüst (Repo-Root, gitignoret). Leere Pflichtwerte = lauter Abbruch.
if (!existsSync(envPath)) {
  writeFileSync(envPath, [
    '# Augmentares model routing — konsumiert von profiles/augmentares/cordis.patch.yml',
    '# PFLICHT: OpenAI-kompatibler Endpoint, z. B. https://router.example.com/v1',
    'AUGMENTARES_LLM_BASE_URL=',
    '# PFLICHT (nicht leer): echter Key für auth-Pflicht-Gateways; für Gateways ohne Auth',
    '# (In-Cluster-Proxy, Ollama, lokales vLLM) genügt ein Platzhalter.',
    'AUGMENTARES_LLM_API_KEY=',
    '# optional — Modell- oder Route-Name (Default: default-chat; muss in der models-Liste stehen)',
    '# AUGMENTARES_LLM_MODEL=default-chat',
    '# optional — echtes Kontextfenster des Backends (Default: 131072). Ohne',
    '# echten Wert fällt der pi-ai-Adapter auf 1000000 zurück: der max-token-',
    '# Clamp greift nie und der Router antwortet 400 "exceeds the context window".',
    '# AUGMENTARES_LLM_CONTEXT_WINDOW=131072',
    '',
  ].join('\n'));
  console.log(`[setup-profile] .env-Gerüst angelegt: ${envPath} — BASE_URL + API_KEY eintragen!`);
} else {
  for (const name of ['AUGMENTARES_LLM_BASE_URL', 'AUGMENTARES_LLM_API_KEY']) {
    const value = readEnvValue(name);
    if (!value) fail(`${name} ist leer in ${envPath} — Wert eintragen (siehe Kommentar in der Datei).`);
  }
  console.log(`[setup-profile] .env ok: ${envPath}`);
}

console.log(`[setup-profile] fertig. Start: DSH_HOME=${DSH_HOME} node node_modules/@deepseek-ai/dsh/lib/bin.js --profile augmentares "dein Task"`);
console.log(`[setup-profile] GUI-Start:   DSH_HOME=${DSH_HOME} node node_modules/@deepseek-ai/dsh/lib/bin.js --profile augmentares-web`);