# Augmentares Desktop (Neutralino)

Lokal, nativ: Die Web-GUI läuft in einem Desktop-Fenster statt im Browser.
`augmentares-app.sh` startet den `dsh`-Web-Server aus der Shell
(`127.0.0.1:3080`, Profil `augmentares-web`) und baut das Neutralino-
Release-Binary (`dist/augmentares`), das den Login-Token aus
`~/.dsh/augmentares-desktop.log` liest und zur GUI navigiert. Beim
Beenden wird der Server mitbeendet.

## Voraussetzungen

- Repo installiert: `bash install.sh` und `.env` gefüllt:
  - `AUGMENTARES_LLM_BASE_URL` — z. B. `https://router.<zone>/v1`
  - `AUGMENTARES_LLM_API_KEY` — **siehe unten (Router-Key)**
  - `AUGMENTARES_BFL_USER` — Olares-Username (z. B. `adnimaroma`)
- Neutralino CLI: `npm install -g @neutralinojs/neu` (das Binary
  lädt das Skript bei Bedarf selbst herunter)

## Router-Key (wichtig!)

Der Olares-Router-Edge stempelt `x-caller-appid`/`x-bfl-user` selbst
und leitet externe Aufrufer (LAN-Rechner wie die ACER1) auf die
SSO-Anmeldung um (303 → `auth.<zone>.olares.com`, GUI zeigt 400).
Die Header allein reichen also nicht — externe Clients brauchen
einen `sk-*`-Bearer-Key:

1. Router-App in der Olares-Market/Dashboard öffnen (Model Console).
2. Keys → Key ausstellen, Name z. B. `augmentares-desktop`
   (keine Modell-Einschränkung, damit alle Modalitäten gehen).
3. Key einmalig kopieren und in `~/Work/Augmentares/.env` eintragen:
   `AUGMENTARES_LLM_API_KEY=sk-…`
4. `bash update.sh && ./augmentares-app.sh`

Der Chat und „Verfügbare Modelle abrufen" gehen dann direkt durch.

## Router-Eingang auf der Olares-Seite (wichtig!)

Der Router-Eingang (`router-frontend`) steht standardmäßig auf
Auth-Level `internal` — nur Intra-Cluster-Verkehr wird durchgelassen.
Externe Clients (LAN-Rechner wie die ACER1) bekommen sonst 303/400
auf die SSO-Seite, egal mit welchem Key. Einmalig setzen:

```bash
olares-cli settings apps policy set router router-frontend \
  --sub-policy "uri=/v1,policy=public"
```

Der Edge lässt dann `/v1`-Calls ohne SSO durch; der Router prüft
den `sk-*`-Key selbst. Greift nach kurzer Propagierungszeit.

## Start

```bash
./augmentares-app.sh            # Fenster öffnen (Release-Binary)
./augmentares-app.sh --build    # nur bauen
```

## Dateien

- `neutralino.config.json` — Fenster/CLI-Konfiguration
- `resources/index.html` — Startbildschirm (wartet auf den Token)
- `resources/js/main.js` — pollt die Server-Logdatei, navigiert zur GUI
