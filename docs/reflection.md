# Reflexion — Ende-der-Session-Verdichtung

**Status:** Struktur + Hook-Layer stehen; LLM-Extraktion ist der nächste Schritt.
**Substrat:** `packages/reflection` (dsh-agnostisch). **dsh-Adapter:** `packages/dsh-memory` (`registerReflection`).

## Ziel

Am Ende einer Session wird das Transkript zu Memory-Einträgen verdichtet und lokal abgelegt
(`~/.augmentares/{global,user}/` bzw. `<projekt>/.augmentares/`, s. `docs/memory-standard.md`).
Der abgeleitete Index wird danach regeneriert (Build-Artefakt, nie Hand-Pflege).

## Pipeline

```
TranscriptMessage[]  →  Extractor  →  ExtractedEntry[]  →  writeEntry (Scope-Root)  →  Index-Regeneration
```

- `reflect(transcript, options)` (`reflect.ts`) orchestriert: Extraktion → Schreiben → Index.
- Ziel-Scope pro Eintrag (`entry.scope` überschreibt `targetScope`, Default `project`).
- Doppelte Names im selben Scope werden übersprungen (Warning).

## Extractor-Interface (die Nahtstelle)

```ts
type Extractor = (transcript: TranscriptMessage[], options?: ExtractorOptions) => Promise<ExtractedEntry[]>;
```

- **Aktuell:** `createMarkerExtractor()` — deterministischer Stopgap (kein LLM). Erkennt
  `memory: <name> | <type> | <description> [| tags: …]` und `remember: <description>`.
  Damit ist die Pipeline end-to-end nachweisbar, ohne LLM.
- **Nächster Schritt:** LLM-Extraktor implementiert dasselbe Interface und ersetzt den
  Marker-Extraktor (trennt Fakten/Skripte von Entscheidungen/Erfahrungen). Pipeline bleibt unverändert.

## Hook-Layer (dsh)

`registerReflection(ctx, config)` (in `packages/dsh-memory/src/reflection.ts`):

- Trigger: `agent/disposed` (Session-Ende). **Opt-in** via Plugin-Config `reflection.enabled`
  (Default `false`).
- `collectTranscript(agent)` liest `agent.session.deriveMessages()` und projiziert auf
  `{role, content}` (Text aus String- oder Block-Content).
- Fire-and-forget: Reflexion crashet/blockiert den Agent-Lifecycle nie.
  **Caveat:** bei One-Shot-Headless-Läufen hängt der Abschluss vom dsh-Shutdown-Verhalten ab;
  für langlebige Sessions (Real-Fall) ist der Trigger korrekt.

## Tests

`scripts/test-reflection.mjs` — **13/13 grün**: Marker-Extraktion, Pipeline (schreiben + Index +
Suche), Custom-Extractor-Seam (die LLM-Nahtstelle).