---
name: echo-params
description: Echoing test skill — gibt übergebene Parameter zurück, schreibt nichts. Dient als E2E-Fixture und als Minimalbeispiel für den Skill-Standard.
whenToUse: Wenn der Agent Parameter-Echo oder Skill-Laden testen soll.
metadata:
  augmentares:
    scope: project
    params:
      message: { type: string, required: true, description: Zu echoender Text }
    dryRun: none
---

## Was dieses Skill tut

Gibt `message` unverändert auf stdout aus. Ohne Nebenwirkung — safe für Tests.

## Aufruf

```sh
bash scripts/echo-params.sh --message "<text>"
```

## Nebenwirkung

Keine.