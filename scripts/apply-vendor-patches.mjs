// SPDX-License-Identifier: LicenseRef-Augmentares-MIT-Resale-1.0
// Marker-basierte Vendor-Patches für gepinnte npm-Dependencies (D2).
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

import { existsSync, readFileSync } from "node:fs";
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
console.log(`[vendor-patches] ok (${PATCHES.length} Patchesdeklarationen)`);