# ADR-0002: Engine-Adapter-Architektur (Engine-Prozess + schmale Adapter)

Status: **angenommen** (2026-11-12)
Träger: adnimaroma · Ausarbeitung: Lares

## Kontext

Ziel-Surfaces: Olares-Integration, Standalone (Web/Headless), später Android/Windows/macOS/VS Code/Embedded. Zwei Integrationsmodelle für dsh existieren in der Praxis:

- **Embedded (Lares):** dsh als Dependency direkt in der App — dick, aber einfach; jede Oberfläche erbt die App-Schicht.
- **Engine-Adapter (Augmentor):** Engine als eigener (gepinnter) Prozess; Oberflächen und Features binden über schmale Adapter (`adapters/dsh-*`: memory, steering, prompt-library, context-budget, execution, …).

## Entscheidung

Augmentares folgt dem **Engine-Adapter-Modell**: Der Harness-Kern (dsh + eigene Adapter-Pakete) ist ein logischer Engine-Layer; jedes Surface (Web, Headless, VS Code, Mobil, Embedded) bindet darüber. Plattform-Spezifisches (Olares-Auth, Files, Identität) lebt ausschließlich in `packages/platform/*`-Adaptern hinter Interfaces.

## Konsequenzen

- **Pro:** Surfaces sind austauschbar/ergänzbar ohne Kern-Fork; Embedded-tauglich (headless-Kern); Multi-Surface von Tag 1 möglich; Kern bleibt plattformagnostisch testbar.
- **Contra:** Wir besitzen und pflegen den Adapter-/IPC-Vertrag selbst — er wird versioniert und mit Tests abgesichert (Phase 1/4).
- Die Olares-Integration (Phase 4) ist ein Adapter unter vielen, kein Sonderfall.
- Lares bleibt Referenz dafür, *wie* ein Olares-Adapter gebaut wird (Chart, Entrance, Router-Auth) — nicht dafür, wie der Kern eingebettet wird.