// SPDX-License-Identifier: LicenseRef-Augmentares-MIT-Resale-1.0
// Atomare Dateischriften + Prozess-Mutex.
//
// Ein `writeFile` auf das Ziel ist zwei Dinge kaputt:
//   1. Crash mitten im Write = halbiertes File (korruptes JSON / Frontmatter), weil
//      der Writer das Ziel direkt überlappt.
//   2. Zwei Writer zur selben Zeit = letzter gewinnt, der andere merkt es nicht.
//
// Gegenmittel hier: write-then-rename (rename(2) ist atomar pro Verzeichnis) für
// Persistenz, und ein Mutex je Pfad für Read-Modify-Write-Kriterien (Promotions-Queue,
// Prompt-Revisionen). Der Mutex ist prozesslokal — wie der Rest des Substrats.

import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { dirname } from 'node:path';

/**
 * Schreiben über Temp-Datei + `rename`. Das Ziel sieht entweder den alten oder den
 * neuen Zustand — nie einen halben.
 *
 * Der Temp-Name trägt eine UUID: zwei parallele Writer überschreiben sich nicht in
 * der Zwischenablage, auch wenn der Mutex (prozesslokal) nicht der einzige Wachter ist.
 *
 * @param path - Ziel-Datei.
 * @param data - Inhalt (Text oder Bytes).
 * @returns der geschriebene Pfad.
 */
export async function writeTextAtomic(path: string, data: string | Uint8Array): Promise<string> {
  await mkdir(dirname(path), { recursive: true });
  const tmp = `${path}.${randomUUID()}.tmp`;
  try {
    await writeFile(tmp, data);
    await rename(tmp, path);
  } catch (error) {
    await rm(tmp, { force: true });
    throw error;
  }
  return path;
}

/** Mutex je Schlüssel (Pfad) — serialisiert Read-Modify-Write-Kriterien. */
export class Mutex {
  private readonly tails = new Map<string, Promise<void>>();

  /**
   * `work` unter dem Mutex für `key` laufen lassen. Wartet auf den laufenden
   * Vorgänger derselben Schlüssel, damit die Reihenfolge FIFO bleibt.
   */
  async run<T>(key: string, work: () => Promise<T>): Promise<T> {
    while (this.tails.has(key)) {
      await this.tails.get(key);
    }
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    this.tails.set(key, gate);
    try {
      return await work();
    } finally {
      this.tails.delete(key);
      release();
    }
  }
}

/** Der prozessweite Standard-Mutex (Schlüssel = Dateipfad). */
export const fileLocks = new Mutex();