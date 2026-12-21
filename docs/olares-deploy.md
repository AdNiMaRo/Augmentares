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

## Push-Blocker: „owner not found" beim ersten Paket (2026-12-13)

Mit gültigem PAT (`repo, write:packages`, Login ok, Token-Flow verifiziert)
scheitert `docker push ghcr.io/adnimaroma/augmentares:0.1.0` mit:

```
error from registry: not_found: owner not found
```

- Reproduziert mit Test-Image (`alpine:3.20` → `ghcr.io/adnimaroma/aug-push-test`)
  und per roher Registry-API (`POST /v2/.../blobs/uploads/` → 403
  `not_found: owner not found`) — also ghcr-seitig, nicht Docker/dind.
- Pull löst den Owner auf (`manifest unknown`); nur Push scheitert.
- Ursache (bekanntes ghcr-Verhalten): Das allererste Container-Paket eines
  Accounts muss zuerst in der GitHub-Web-UI angelegt werden; danach pusht
  der PAT normal.
- **Benötigte Einmal-Aktion (User, ~30 s):**
  https://github.com/users/AdNiMaRo/packages → **New package** →
  **Container** → Name **`augmentares`** → Create.
  Danach sofort: `docker push` + Install-Retry wie unten.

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