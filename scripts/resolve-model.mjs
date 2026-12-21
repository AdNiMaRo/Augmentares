#!/usr/bin/env node
// SPDX-License-Identifier: LicenseRef-Augmentares-MIT-Resale-1.0
// Auto-Resolve: erstes Chat-Modell vom konfigurierten Gateway holen.
//
// Aufruf (Container-Entry-Point), wenn AUGMENTARES_LLM_MODEL leer ist:
//   GET $AUGMENTARES_LLM_BASE_URL/models  (OpenAI-kompatibel, Router-Header)
//
// stdout = Modell-ID, sonst Exit != 0. Der Entry-Point fällt dann auf
// 'default-chat' zurück — ein kaputtes Gateway wird erst im GUI sichtbar.
// Bewusst: der Boot soll nicht an der Modellauflösung scheitern.

const base = (process.env.AUGMENTARES_LLM_BASE_URL || '').replace(/\/+$/, '');
if (!base) {
  console.error('resolve-model: AUGMENTARES_LLM_BASE_URL fehlt');
  process.exit(1);
}

const headers = {
  'x-caller-appid': process.env.AUGMENTARES_OLARES_APP_ID || 'augmentares',
};
const bflUser = process.env.AUGMENTARES_BFL_USER || '';
if (bflUser) headers['x-bfl-user'] = bflUser;

try {
  const res = await fetch(`${base}/models`, {
    headers,
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    console.error(`resolve-model: GET ${base}/models → HTTP ${res.status}`);
    process.exit(1);
  }
  const body = await res.json();
  const models = Array.isArray(body?.data) ? body.data : [];
  const chat = models.find((m) => (m?.mode ?? 'chat') === 'chat') ?? models[0];
  if (!chat?.id) {
    console.error('resolve-model: /models lieferte keine Modelle');
    process.exit(1);
  }
  // Katalog-Cache (best effort, nicht fatal): alle Modi (chat/tts/stt/
  // image_generation/video/3d/embedding/rerank/search …) für GUI/Plugins.
  try {
    const { mkdirSync, writeFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const dir = join(process.env.DSH_HOME || '/data/dsh-home', '.augmentares');
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, 'router-catalog.json'),
      JSON.stringify(
        { fetchedAt: new Date().toISOString(), baseURL: base, models },
        null,
        2,
      ),
    );
  } catch {
    /* Cache ist optional — Modell-ID hat Vorrang. */
  }
  process.stdout.write(String(chat.id));
} catch (err) {
  console.error(`resolve-model: ${err?.message ?? err}`);
  process.exit(1);
}