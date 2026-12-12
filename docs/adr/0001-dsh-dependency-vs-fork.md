# ADR-0001: dsh als npm-Dependency + Vendor-Patches, kein Fork

Status: **angenommen** (2026-11-12)
Träger: adnimaroma · Ausarbeitung: Lares

## Kontext

Augmentares baut auf deepseek-harness (dsh, MIT) als Engine-Fundament. dsh ist ein großes Monorepo (486 MB, 250+ Pakete, tägliche Pushes, ★293k). Zwei Muster sind beobachtbar:

- **Lares-Modell:** dsh als exakt gepinnte npm-Dependency; Anpassungen an kompilierten Vendor-Dateien als marker-basierte `patches/*.patch`, applied bei `postinstall`.
- **Augmentor-Modell:** dsh als separat installierter, gepinnter Engine-Prozess; Integration über schmale Adapter-Plugins.

Beide nutzen npm-Releases; keiner forkt dsh.

## Entscheidung

1. dsh wird als **exakt gepinnte npm-Dependency** verwendet (keine `^`-Range), Linie 0.3.0-alpha (Q2).
2. Anpassungen an dsh erfolgen ausschließlich über **marker-basierte Vendor-Patches** (`patches/` + `scripts/apply-vendor-patches.mjs`). Ein Patch bricht laut ab, wenn sein Marker fehlt oder der Diff nicht mehr anwendet — stiller Drift ist unmöglich.
3. **Kein Fork.** Alpha-Upgrades nur bei vollständig grünem Testlauf; Patch-Liste wird bei jedem Upgrade re-verifiziert.

## Konsequenzen

- Upgrade-Pfad = Versions-Bump → Testlauf → Patch-Re-Verifikation. dokumentiert in `package-lock.json` + Patch-Liste.
- Wir können dsh-Kern nicht frei umbauen; für tiefere Eingriffe erst prüfen, ob ein upstream-issue/PR der richtige Weg ist.
- Ein Fork würde nur bei tiefen Kern-Änderungen (z. B. eigene Sandbox-/Session-Architektur) wieder relevant — dann explizit als neues ADR.