# Olares-Deploy — Topologie, Zustand, Retry-Rezept

Stand: 2026-12-13, Olares 1.12.8, Cluster `olares` (amd64, k3s v1.33.3),
Chart + Image `0.1.0`.

## Topologie: wo das Image gebaut und wie es hinlangt

- Der Docker-Daemon läuft als **`docker-dind`-Sidecar im lares-Pod**
  (geteilte NetNS → `DOCKER_HOST=tcp://localhost:2375` aus dem lares-Container).
  Sein Image-Store liegt in der dind-Container-Datei — **nicht** im Node-Containerd.
- `docker build` im lares-Container erzeugt das Image also im dind-Store;
  `docker push` daraus nach ghcr ist der einzige Weg zum Node.
- **app-service zieht beim Install direkt vom Registry** (nicht aus dem
  dind-Store): Phase `downloading` → Resolve/Token/Pull über den Node.
  Ein lokales Image ohne Registry-Push wird beim Install nicht gefunden.
- Konsequenz: `imagePullPolicy: IfNotPresent` ändert nichts am Pull-Pfad —
  app-service resolved die Reference beim Install selbst.

## Zustand (2026-12-13)

| Artifact | Zustand |
|---|---|
| Image `ghcr.io/adnimaroma/augmentares:0.1.0` | gebaut (sha256:7323847d9538…, amd64, 327 MB), **nicht gepusht** |
| Chart `augmentares-0.1.0.tgz` | `market upload` ✓ (Source `upload`, Ingest ok) |
| App `augmentares` | `market install` → **`downloadFailed`** |

Fehlertext (2026-12-13T15:39:20Z):

```
download failed after 6 attempts: failed to resolve reference
"ghcr.io/adnimaroma/augmentares:0.1.0": failed to authorize: failed to fetch
anonymous token: unexpected status from GET request to
https://ghcr.io/token?scope=repository%3Aadnimaroma%2Faugmentares%3Apull&service=ghcr.io:
403 Forbidden
```

Anonym-token-403 = Paket existiert auf ghcr (noch) nicht bzw. ist privat.
Alles vor dem Pull ist verifiziert: Upload-Ingest, Install-Operation,
Reference-Resolve.

## Root Cause Push-Fehler (2026-12-13/21): Owner-Tippfehler

`docker push` scheiterte mit `not_found: owner not found`, weil das Chart
`ghcr.io/adnimaroma/augmentares` trug — der GitHub-Username `AdNiMaRo`
lowercased ist **`adnimaro`** (8 Zeichen, nicht 10). Mit dem korrekten
Owner pusht der PAT normal; Container-Pakete entstehen beim ersten Push
automatisch (kein „New package"-Button nötig). Das Paket ist danach
standardmäßig `private` → Sichtbarkeit auf public stellen (UI oder
`admin:package`-PAT), sonst pullt der Node anonym `unauthorized`.

## Boot-Race Modell-Auflösung (behoben in 0.1.2)

Beim Pod-Start schlug `resolve-model` sofort fehl (DNS/Egress noch nicht
bereit), Sekunden später klappte es manuell. Entrypoint hat jetzt einen
Retry-Loop (10× à 3 s), danach Fallback `default-chat`. Verifiziert:
`Modell auto-aufgelöst: Olares/AtomicChat/Qwen4-35B-A3B-Uncensored-GGUF:AD-IQ4_XS`.

## Retry-Rezept nach dem Push

```bash
# 1. Login (PAT mit packages:write; nie in argv — nur --password-stdin)
echo "$GITHUB_PAT" | docker login ghcr.io -u AdNiMaRo --password-stdin

# 2. Push
docker push ghcr.io/adnimaroma/augmentares:0.1.0

# 3. Anonymer Pull-Check (leere DOCKER_CONFIG, keine Credentials)
DOCKER_CONFIG=$(mktemp -d) docker pull ghcr.io/adnimaroma/augmentares:0.1.0

# 4. Install-Retry (Chart unverändert → gleiche Version reicht)
olares-cli market install augmentares -s upload --version 0.1.0 --watch -o json
#   wird install abgelehnt (App existiert in settled-ähnlichem Zustand):
#   olares-cli market upgrade augmentares -s upload --version 0.1.0 --watch -o json
#   (Upload-Source waive't die strict-newer-Gates; Retry ohne Chart-Edit ok)
#   notfalls: market uninstall + market install

# 5. GUI-Test
olares-cli settings apps list   # URL-Spalte ablesen, niemals rechnen
#   → https://<md5("augmentares")[:8]>.adnimaroma.olares.com
#   dsh-web-Token steht im Pod-Log (cluster pod logs) → ?token=…
```

## Aufräumen (nach dem GUI-Test)

- `docker rm -f aug-probe` — lokaler Probe-Container (Port 3097, Token-Login).
- Repo-Root-`augmentares-0.1.0.tgz` ist gitignored (Packaging-Artefakt).