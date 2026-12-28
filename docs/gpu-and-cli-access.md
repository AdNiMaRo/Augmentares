# GPU-Zugriff und olares-cli-Rechte — Befund und Bewertung

Stand: 28.12.2026, Olares 1.12.8, Host `olares` (amd64).

## Befund: Warum die App keine GPU und kein CLI-Profil sieht

### 1. Keine GPU im Pod — by Design

Die Chart (`chart/augmentares/OlaresManifest.yaml`) deklariert
**kein `spec.accelerator`** → die Plattform scheduled den Pod als
CPU-only (kein `nvidia.com/gpumem`, kein `/dev/nvidia*`, kein
`nvidia-smi`). Das ist korrekt: Augmentares ist eine UI-/Agent-
Hülle, keine Inferenz. Modelle laufen in eigenen Modell-Apps,
die `spec.accelerator: [{mode: nvidia}]` deklarieren und über
**HAMi Time-Slicing** die Karte teilen.

Live-Befund (aus Lares, `olares-cli dashboard overview gpu`):

- NVIDIA GeForce RTX 5090 Laptop GPU, 24 GiB VRAM, `hami-core`,
  `shareMode: 2` (Time slicing), 87,8 % VRAM belegt
- 3 vGPU-Tasks: `basalt` (Muse-Glimmer-1.5, 19,4 GiB, 99,3 %),
  zwei `comfyui`-Studio-Apps (544 MiB / 254 MiB)

GPU-Sharing existiert also bereits — auf Modell-App-Ebene, nicht
im Agent-Container. Ein `spec.accelerator` für Augmentares würde
nur eine VRAM-Quote reservieren, die kein CUDA-Prozess nutzt.

### 2. `auth_no_profile` — Plattform provisioniert nur für Lares

Das Secret `olares-cli-credential` wird vom System nur in den
`lares`-Namespace geschrieben:

- Lares-Pod: `/olares/credentials/credential.json` vorhanden
- Augmentares-Pod: Mount leer (`..data`, kein `credential.json`),
  `olares-cli profile list` → `[]`

Die Chart montiert das Secret bereits (`optional: true`), aber
es gibt keine dokumentierte Chart-/Manifest-Option, um es für
eine Fremd-App zu erhalten. `profile login` / `profile import`
sind für plattformausgegebene Profile verboten (das CLI verweigert
beide). Der Entrypoint loggt jetzt den Zustand beim Start
(Credential vorhanden / CLI-Verben deaktiviert).

## Bewertung: „Gleiche Rechte wie Lares“?

**Nein — und das ist eine Sicherheitsgrenze, kein Chart-Bug.**

Lares ist die eigene Admin-Agenten-App der Plattform. Volle
Rechte für eine Fremd-App hieße: beliebige Apps installieren,
deinstallieren, stoppen; Settings/GPU-Bindings ändern; als
`adnimaroma` (Owner) agieren. Das wäre ein Privilege-Escalation-
Pfad über eine App, die per Market hochgeladen werden kann.

### Was sinnvoll wäre (gestaffelt)

| Fähigkeit | Sinnvoll? | Hebel | Voraussetzung |
|---|---|---|---|
| GPU-Status lesen | ✅ ja | `dashboard overview gpu` | gescopte, read-only Anmeldung |
| Modell-App stoppen/wieder aufnehmen (VRAM freigeben) | ✅ ja, mit Bestätigung | `market stop/resume <app>` | gescopte Anmeldung; Stop betrifft alle Router-Konsumenten |
| Engine-Prozess neu starten (ohne App-Stop) | ✅ ja | `router model restart <model>` | gescopte Anmeldung |
| Device-Bindung lösen | ⚠️ nur mit Vorsicht | `settings compute unbind <app>` | stoppt die App — gleiche Wirkung wie `market stop` |
| Beliebige Apps installieren/deinstallieren, Settings | ❌ nein | — | Lares-Vorbehalt |
| GPU-Quote im UI-Container | ❌ nein | `spec.accelerator` | reserviert VRAM ohne Nutzen |

### Was fehlt (Plattformseite)

Eine **service-scoped Anmeldung** für Apps — z. B. ein
schreibgeschütztes / modell-app-limitiertes Credential, das die
Plattform beim Install in den App-Namespace legt (analog zum
`lares`-Secret, aber mit enger Berechtigung). Solange das nicht
existiert, bleibt `auth_no_profile` der korrekte Zustand; die
12 gebündelten Skills funktionieren lokal weiter (kein Profil
nötig).

**Nächster Schritt, falls gewünscht:** Anfrage an die Olares-
Entwicklung (beclab) nach einem App-Service-Identity-Mechanismus
mit `dashboard`-Read + `market stop/resume` auf Modell-Apps —
oder eine explizite Owner-Entscheidung, das Secret auch für
Augmentares zu provisionieren (mit den oben genannten Risiken).
Bis dahin: kein Workaround (kein Login, kein Token-Sharing aus
dem Lares-Namespace — das wäre Credential-Diebstahl).

## App-Sichtbarkeit & Egress (verifiziert 2026-12-28)

**Augmentares sieht keine anderen Apps** — nicht aus einem
Konfigurationsfehler, sondern weil `market list --mine` (und
`dashboard overview`) ohne Profil mit `auth_no_profile` fehlschlagen.
Es gibt keinen alternativen Weg: der Pod hat keinen automounteten
K8s-Service-Account-Token (`/var/run/secrets/kubernetes.io/
serviceaccount/` enthält nur `ca.crt`), also auch keine K8s-API.
Solange das so ist, installiert ein Agent blind — z. B. ComfyUI,
obwohl es bereits läuft. Gegenmaßnahme (0.1.15):
`skills/augmentares-guardrails/SKILL.md` wird vom Entrypoint nach
jeder Skill-Installation kopiert und verbietet Installs bei
`auth_no_profile` (stattdessen Meldung an den Nutzer, Install über
Lares/Market). Augmentares läuft parallel zu Lares; ein
Credential-Sharing ist nicht vorgesehen.

**HuggingFace ist nicht gesperrt.** Aus dem Pod gemessen:
`huggingface.co`, `huggingface.co/api/models/<repo>` und echte
`resolve/main/<datei>`-Downloads liefern HTTP 200 (z. B.
`Wan-AI/Wan2.1-T2V-14B-Diffusers/model_index.json`, 400 B). Ein
401 bedeutet ein *gated* Repository (HF-Token/Lizenz nötig) oder
einen falschen Endpunkt — keine Proxy-Sperre. Der Guardrail-Skill
verlangt vor jeder „HF gesperrt"-Aussage eine Probe mit `curl`.
ModelScope ist nur für gated/fehlende Repos die Alternative.
Modellgewichte gehören ohnehin in den Router, nicht in den
Container.
