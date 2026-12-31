# @augmentares/dsh-remote-agent

Remote-Agent für Zielrechner (Linux, Node ≥ 18). Läuft auf dem Zielrechner und
meldet sich **aktiv** (Reverse-Verbindung) bei der Augmentares-Instanz an —
kein offener Port auf dem Ziel, kein WebSocket-Upgrade: Long-Polling über die
HTTP-Route `/remote-agent` der bestehenden App-Instanz.

## Start

```sh
node agent.mjs --host https://augmentares.<domain> --token <token> [--name <name>] [--cwd <dir>]
```

Die Download-UI in Augmentares generiert `install-remote-agent.sh`, das die
Agent-Quelle einbettet, Konfiguration schreibt und den Agent im Hintergrund
startet (optional als `systemd --user` Unit).

## Rechte-Modell

- Läuft mit den Rechten des Startusers; Befehle/Dateien/Bildschirm sind auf
  `--cwd` beschränkt.
- Privilegierte Ausführung nur mit `sudo -n` und nur, wenn der Host die
  Freigabe pro Job sendet. Braucht sudo ein Passwort, verweigert der Agent.
- Bildschirm: Screenshot per `scrot`/`import`, Eingabe per `xdotool` — nur
  mit gesetztem `DISPLAY`. Fehlt etwas, meldet der Agent die Fähigkeit als
  nicht verfügbar.
