# Vendor-Patches — Incidents, Fixes und Regressionstests

Augmentares patcht gepinnte npm-Dependencies aus dsh (`0.3.0-alpha.1`)
über `scripts/apply-vendor-patches.mjs` (läuft als `postinstall` bei
jedem `npm ci`). Jeder Patch ist marker-basiert: fehlt der Marker,
bricht der Build laut ab — stiller Drift ist unmöglich.

Dieses Dokument beschreibt die drei Incidents, die die Patches
`pi-ai-clamp-maxtokens-*` und `sidebar-augmentares-version` verursacht
haben. Regressionstests: `tests/vendor-patches.test.mjs`
(`npm run test:vendor-patches`).

## 1. Kontextfenster-400 beim Modellwechsel mitten in der Sitzung

**Symptom:** Session läuft mit Muse-Glimmer-1.5 (große Historie),
Modellwechsel auf Qwen4-35b → sofort

```
400: {"type":"invalid_request_error","message":"request exceeds the
context window: prompt (98334 tokens) + max tokens (32768) exceeds
the context (131072); requests are never truncated. Send a smaller
max_tokens (at most 32730 here), or start the server with
--fit-max-tokens ..."}
```

**Ursache:** `maxTokens` wurde aus der Modell-Entry (`maxOutputTokens` /
Router-`max_output_tokens`, hier 32768) oder dem Default (128.000)
übernommen und beim Stream-Start blind an `streamSimple` gesendet —
ohne den bereits gefüllten Prompt (gesamte Verlaufshistorie) zu
berücksichtigen. Es gab weder Clamp noch Retry auf den 400.

**Fix** (`@deepseek-ai/dsh-llm-pi-ai`):

- `pi-ai-clamp-maxtokens-to-context`: `maxTokens` in `resolveEntry`
  wird auf `contextWindow` gekappt (`Math.min(..., contextWindow)`).
- `pi-ai-clamp-maxtokens-to-remaining-context` +
  `pi-ai-send-clamped-maxtokens`: Vor dem Stream-Start wird
  `effectiveMaxTokens = min(baseMax, contextWindow − Prompt-Schätzung
  − 1024)` berechnet; Normalfälle (Prompt + maxTokens < Fenster)
  bleiben unverändert.

**Tests:** „resolveEntry: maxTokens nie über contextWindow“,
„Stream-Call sendet effectiveMaxTokens“, „Modellwechsel: lange
Text-Historie wird auf Rest-Fenster geklemmt“.

## 2. Version oben links zeigte nur die dsh-Build-Version

**Symptom:** Klick auf die Versionsanzeige oben links kopierte
`0.3.0-alpha.1-f7175e9` in die Zwischenablage — der Bezug zur
Augmentares-Chart-Version (z. B. `0.1.8`) fehlte.

**Ursache:** `localBuildVersion()` in
`@deepseek-ai/dsh-client-ui-sidebar/lib/client.js` ist hardcodiert
auf die dsh-Build-Version (Git-Hash der dsh-Installation).

**Fix:** Dynamischer Patch in `apply-vendor-patches.mjs` liest die
`version:` aus `chart/augmentares/Chart.yaml` (im Docker-Build wird
`chart/augmentares/Chart.yaml` deshalb vor `npm ci` kopiert) und
injiziert

```
0.1.9 (dsh 0.3.0-alpha.1-f7175e9)
```

Die Chart-Version ist die App-/Image-Version und zieht bei jedem
Chart-Bump automatisch mit; der dsh-String bleibt als Unterversion
erhalten. Klick kopiert den kombinierten String.

**Test:** „Sidebar zeigt Chart-Version vor dsh-Build-Version“.

## 3. Regression durch den Fix aus (1): Bilder → maxTokens = 1

**Symptom:** Session `a7622454` (8 hochauflösende Bilder + prompt.md,
Modell Muse-Glimmer-1.5, `contextWindow: 1000000`): Beide Turns
enden sofort mit `turn/end: {reason: {kind: "max-tokens"}}`, Modell-
Antwort nur `to`, `usage.outputTokens: 1`, `stopReason: "length"`.
Alle Nachbarsitzungen mit demselben Modell produzierten normal
386–3.992 Output-Tokens. Das Kontextfenster war kein Problem
(44.386 Input-Tokens bei 1 Mio. Fenster).

**Ursache:** Die erste Fassung des Clamps schätzte den Prompt über
`JSON.stringify(context).length / 3.5`. Bild-Blöcke
(`{type: "image", data: "<Base64>", mimeType}`) blähten die
Schätzung um Größenordnungen auf (8 Bilder ≈ 5,7 Mio. „Tokens“
statt ~44k) → `Math.max(1, …)` klemmte `maxTokens` auf 1. Der Fix
aus (1) erzeugte also genau den Fehler, den er verhindern sollte —
nur für Bild-Kontexte. (Hinweis: Lares selbst war nicht betroffen —
es läuft aus `/app/node_modules`, unpatcht; der Patch existiert nur
im Augmentares-Repo und im Image.)

**Fix:** Der Estimator (`_walkEst`) traversiert den Context
rekursiv: Text mit chars/3,5; Image-Blöcke als Fixum 4800 Zeichen
(gleiches Estimate wie pi-ais `estimateTextAndImageContentTokens`);
lange `data`-Strings defensiv ebenfalls als Bild behandelt.
Verifiziert: 8 Bilder + ~44k Tokens → Schätzung 54.974,
`maxTokens` bleibt 32.768; Qwen-Fall (131k-Fenster) klemmt
weiterhin korrekt.

**Tests:** „Regression 0.1.9: 8 Bilder klemmen maxTokens nicht auf 1“,
„Normalfall: kurze Sitzung bleibt unklemmt“,
„Ohne contextWindow bleibt maxTokens unverändert“,
„Ohne maxTokens irgendwo bleibt effectiveMaxTokens undefined“,
„Patch-Skript ist idempotent“.

## Re-Basing bei Upstream-Änderungen

Wenn `apply-vendor-patches.mjs` mit „MARKER FEHLT“ abbricht, hat
sich dsh bewegt. Den Marker im Patch-Eintrag an die neue
Quellform anpassen und die Tests neu laufen lassen. Das
`from`-Fragment darf **kein** Teil des `to`-Fragments sein, sonst
wird der Patch bei geändertem `to` doppelt eingefügt (geführter
Fehlerfall beim 0.1.9-Clamp, per `includes(r.to)`-Guard nur
abgefangen, wenn `to` unverändert ist).
