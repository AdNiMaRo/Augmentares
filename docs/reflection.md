# Reflexion — Ende-der-Session-Verdichtung

**Status:** Struktur + Hook-Layer + LLM-Extraktion stehen.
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

- `createMarkerExtractor()` — deterministischer Stopgap (kein LLM). Erkennt
  `memory: <name> | <type> | <description> [| tags: …]` und `remember: <description>`.
  Damit ist die Pipeline end-to-end nachweisbar, ohne LLM.
- `createLlmExtractor(options)` (`llm-extract.ts`) — LLM-Extraktion über einen
  OpenAI-kompatiblen Endpoint (Env `AUGMENTARES_LLM_BASE_URL` / `_API_KEY` / `_MODEL`,
  Modell-Default `default-chat`). Der System-Prompt trennt deklaratives Wissen
  (fact/preference) von episodischem (experience/decision); die Antwort wird robust zu
  `ExtractedEntry[]` geparst (```-Fences, malformed JSON, unbekannte Typen → Default/Skip).
  `fetchImpl` ist injizierbar → deterministische Tests ohne echten LLM. Die Pipeline bleibt
  unverändert — nur die Extraktion wird ausgetauscht.

## Hook-Layer (dsh)

`registerReflection(ctx, config)` (in `packages/dsh-memory/src/reflection.ts`):

- **Opt-in** via Plugin-Config `reflection.enabled` (Default `false`).
- **Trigger** (`reflection.trigger`):
  - `session-end` (Default): `agent/disposed`, fire-and-forget. End-of-Session-Semantik; bei
    One-Shot-Headless hängt der Abschluss vom Shutdown-Verhalten ab (für langlebige Sessions korrekt).
  - `turn-end`: `agent/turn-stopping` (serial/awaitable) — Reflexion abgeschlossen vor Turn-Close
    (zuverlässig, auch headless).
- **Extraktor** (`reflection.extractor`): `marker` (Default, Stopgap) oder `llm`
  (`createLlmExtractor`). `reflection.model` überschreibt das Modell (Default: Env `AUGMENTARES_LLM_MODEL`).
- `collectTranscript(agent)` liest `agent.session.deriveMessages()` und projiziert auf
  `{role, content}` (Text aus String- oder Block-Content).
- Fire-and-forget (session-end): Reflexion crashet/blockiert den Agent-Lifecycle nie.

### Konfiguration (Beispiel)

```yaml
- insert:
    - id: augmentares-memory
      name: '@augmentares/dsh-memory'
      config:
        exposeAsSkills: true
        enableSearchTool: true
        reflection:
          enabled: true
          extractor: llm        # oder 'marker' (Stopgap)
          trigger: turn-end     # oder 'session-end' (Default)
          targetScope: project
```

## Tests

- `scripts/test-reflection.mjs` — **13/13 grün**: Marker-Extraktion, Pipeline (schreiben + Index +
  Suche), Custom-Extractor-Seam.
- `scripts/test-reflection-llm.mjs` — **17/17 grün**: LLM-Extraktor (gemocktes `fetch`):
  Parsing/Robustheit, Prompt-Aufbau, HTTP-Fehler, + Integration `reflect()` → schreibt + Index.
  Zusätzlich gegen den echten Proxy verifiziert (trennt preference vs. fact sauber).