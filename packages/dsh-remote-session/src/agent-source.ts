// SPDX-License-Identifier: LicenseRef-Augmentares-MIT-Resale-1.0
// Agent-Quelle und Installations-Template für den Download-Dialog.
//
// Die Dateien liegen im Paket (`packages/dsh-remote-agent`) und werden
// beim Build in `lib/` kopiert — der Host liest sie zur Laufzeit aus
// dem eigenen Build-Verzeichnis (kein Workspace-Pfad nötig).

import { readFile } from 'node:fs/promises';

const here = new URL('.', import.meta.url);

export async function loadAgentSource(): Promise<string> {
  return readFile(new URL('./agent.mjs', here), 'utf8');
}

export async function loadInstallTemplate(): Promise<string> {
  return readFile(new URL('./install.sh', here), 'utf8');
}
