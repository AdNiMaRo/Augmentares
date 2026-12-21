# Augmentares Desktop (Neutralino)

Lokal, nativ: Die Web-GUI läuft in einem Desktop-Fenster statt im Browser.
Neutralino startet beim Öffnen den `dsh`-Web-Server lokal
(`127.0.0.1:3080`, Profil `augmentares-web`), parst den Login-Token aus
seiner Ausgabe und navigiert das Fenster zur GUI. Beim Schließen wird der
Server-Prozess beendet.

## Voraussetzungen

- Repo installiert: `bash install.sh` (oder `npm install` + `npm run build`
  aus dem Repo-Root) und `.env` mit `AUGMENTARES_LLM_BASE_URL` +
  `AUGMENTARES_LLM_API_KEY` gefüllt.
- Neutralino CLI: `npm install -g @neutralinojs/neu`

## Entwicklung

```bash
cd desktop
neu run           # lädt @neutralinojs/lib + resources/js/neutralino.js beim ersten Start
neu run             # Fenster öffnen
```

## Build (Binary)

```bash
neu build
# → desktop/bin/augmentares (Linux), .exe (Windows) bzw. .app (macOS)
```

Hinweis: Das Binary allein reicht nicht — es braucht das installierte Repo
(inkl. `node_modules`) im selben Verzeichnisbaum, weil der Server aus dem
Repo gestartet wird. `neu run`/`neu build` werden deshalb aus dem Repo
aufgerufen.

## Dateien

- `neutralino.config.json` — Fenster/CLI-Konfiguration
- `resources/index.html` — Startbildschirm (lädt bis der Token da ist)
- `resources/js/main.js` — Server-Start, Token-Parsing, Cleanup
