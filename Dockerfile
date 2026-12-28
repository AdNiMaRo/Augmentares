# syntax=docker/dockerfile:1
# Augmentares — Olares-App-Image.
#
# Build:   docker build --network host --platform linux/amd64 \
#            -t ghcr.io/adnimaro/augmentares:0.1.0 .
#          && docker push ghcr.io/adnimaro/augmentares:0.1.0
#
# Netz:    Der Bridge-Netzwerk-Pfad der Build-Maschine bricht TLS zu
#          registry.npmjs.org ab (npm ci → ECONNRESET, reproduzierbar mit
#          `docker run --rm node:24-bookworm-slim` gegen denselben Host;
#          dasselbe Image mit --network host geht). Builds brauchen
#          deshalb --network host.
# Runtime: Entry-Point seedet .env + Profil, löst das Modell auf, startet
#          dsh-web auf der Pod-IP (Service-Port 8080).
#
# uid 1000 durchgehend: Chart securityContext 1000/1000 + fsGroup 1000,
# Manifest spec.runAsUser: true, Root-Init chown non-rekursiv.

# ---- Build-Stage: npm ci + Workspace-Build (tsc) ----------------------------
# node 24: dsh deklariert engines ^24.22.3 (22 ging empirisch, 24 ist Support).
FROM node:24-bookworm-slim AS build
WORKDIR /opt/augmentares

# Lockfile + alle Workspace-package.json vor npm ci (Workspaces-Auflösung);
# postinstall (apply-vendor-patches.mjs) läuft schon hier.
COPY package.json package-lock.json ./
COPY tsconfig.base.json ./
COPY packages ./packages
COPY scripts ./scripts
COPY chart ./chart
RUN npm ci

# Quellenbaum komplett (profiles/ wird zur Laufzeit von setup-profile.mjs
# gebraucht; skills/ vom Entrypoint nach $DSH_HOME/skills) + Build.
COPY profiles ./profiles
COPY skills ./skills
RUN npm run build

# ---- Runtime-Stage -------------------------------------------------------------
FROM node:24-bookworm-slim
WORKDIR /opt/augmentares

# bookworm-slim enthält kein curl (auch kein wget/python3/ffmpeg/git) —
# Agents/Skills im Container erwarten es für HTTP-Checks/Downloads.
# Der Build-Container hat kein Netz (apt scheitert), daher wird ein
# statisch kompiliertes curl 8.24.0 aus dem Build-Kontext gestaged
# (vendor/curl, gitignored — auf der Build-Maschine aus der Quelle
# bauen: CFLAGS="-std=gnu11" LDFLAGS="-static" ./configure
# --disable-shared --enable-static --with-ssl=<statisches openssl>
# --with-zlib --disable-ldap --without-brotli --without-zstd
# --without-libpsl --disable-http2 --disable-manual --disable-verbose;
# -std=gnu11 vermeidet __isoc23_*-Symbole, die glibc 2.38 brauchen).
# Das node-Image enthält KEIN CA-Bundle (/etc/ssl/certs/ leer) —
# cacert.pem von curl.se wird mitgestaged (vendor/cacert.pem).
COPY vendor/curl /usr/local/bin/curl
COPY vendor/cacert.pem /etc/ssl/certs/ca-certificates.crt
RUN chmod 0755 /usr/local/bin/curl

COPY --from=build --chown=1000:1000 /opt/augmentares /opt/augmentares
# Legacy-Builder behält den Owner des Zielverzeichnisses (WORKDIR = root);
# der .env-Scaffold im Entry-Point braucht aber schreibbares /opt/augmentares.
RUN chown 1000:1000 /opt/augmentares
COPY --chown=1000:1000 docker-entrypoint.sh /usr/local/bin/augmentares-entrypoint
RUN chmod 0755 /usr/local/bin/augmentares-entrypoint

# olares-cli (statisches Go-Binary, versionssynchron zu Olares 1.12.8) —
# Runtime für die olares-*-Skills (`olares-cli skills install` im
# Entrypoint, Verben market/cluster/router/...). Binary wird aus dem
# Build-Kontext gestaged (vendor/olares-cli, gitignored — aus der
# @olares/cli-NPM-Installation der Build-Maschine kopieren).
COPY vendor/olares-cli /usr/local/bin/olares-cli
RUN chmod 0755 /usr/local/bin/olares-cli

ENV HOME=/data \
    DSH_HOME=/data/dsh-home \
    PORT=8080

USER 1000:1000
EXPOSE 8080

ENTRYPOINT ["/usr/local/bin/augmentares-entrypoint"]