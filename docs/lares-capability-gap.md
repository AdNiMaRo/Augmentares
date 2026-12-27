# Lares-Fähigkeiten → Augmentares: Gap-Analyse

Stand: 2026-12-22. Quelle: `olares-router`-Skill (Calling-Contract, Media, Audio,
Voice), `olares-shared` (Profile/Auth), Augmentares-Code (`packages/*`,
`profiles/*/cordis.patch.yml`, `scripts/resolve-model.mjs`).

## Was Lares kann, Augmentares nicht

| Fähigkeit | Lares | Augmentares | Port |
|---|---|---|---|
| Chat (OpenAI `/v1/chat/completions`) | `router call chat` | ✅ pi-ai-Provider `augmentares` | — |
| Katalog aller Modi (`GET /v1/models`) | `router call models` | ⚠️ nur erster Chat-Model wird gewählt (`resolve-model.mjs`) | `router_models`-Tool |
| Embeddings `/v1/embeddings` | `router call embed` | ❌ | `router_embed` |
| Rerank `/v1/rerank` | `router call rerank` | ❌ | `router_rerank` |
| Web-Suche `/v1/search` | `router call search` | ❌ | `router_search` |
| Übersetzung | `router call translate` | ❌ | `router_translate` |
| Bilder `/v1/images/generations` | async, `--no-wait`/`--id` | ❌ | `router_image` |
| Video / Musik / 3D | async, unified Route | ❌ | `router_generate` |
| Speech `/v1/audio/speech` (async Tasks) | `--idempotency-key`, Voice-IDs | ❌ | `router_speak` |
| Voice-Bibliothek (list/get/design) | `router call voice …` | ❌ | `router_voices`, `router_voice_design` |
| Transkription | `router call transcribe` | ❌ | `router_transcribe` |
| Idempotency-Key + Poll/Collect | durchgehend | ❌ | im Router-Client zentral |
| olares-CLI-Skills (market/cluster/…) | Skills im Katalog | ❌ (Agent im GUI kennt sie nicht) | `skills/olares-*/SKILL.md` → `$DSH_HOME/skills/` |
| Keys/Quotas/Usage, Model-Console | Admin-Verben | ❌ (bewusst: Agent darf nicht verwalten) | — |
| Preview/Publish, ffmpeg-Encode | Lares-UI-Tools | ❌ (dsh hat Shell; kein dsh-Tool) | später, falls nötig |

## Entscheidungen

- **Kein `olares-cli`-Shell-Out** aus Tools: Tokens liegen verschlüsselt im
  CLI-Store, und ein Shell-Out umginge die dsh-Tool-Schicht. Der Router-Client
  spricht die Data-Plane direkt an (gleiche Env-Verträge wie Lares, aber
  namespaced: `AUGMENTARES_ROUTER_*`).
- **Zwei Basen wie in Lares**: reguläre Proxy-Basis für Katalog/Voice/sync,
  Data-Plane-Basis für async-Generierung (`AUGMENTARES_ROUTER_DATA_PLANE_URL`,
  Fallback: Basis). Im Cluster-Container zeigen beide auf die Router-Zone;
  lokal auf die ACER1 braucht `/v1` die Sub-Policy `policy=public`
  (siehe `desktop/README.md`).
- **Async-Pattern wie Lares**: Submission speichert Request + stabile
  Idempotency-Key in `outputs/router-<ts>/request.json`, Poll via Receipt
  (`poll`/`result_url`), Ergebnis wird nach `outputs/` geschrieben.
- **Skills**: Die `olares-*`-Skills werden als verdichtete `SKILL.md` unter
  `skills/` ausgeliefert und von `install.sh` nach `$DSH_HOME/skills/`
  kopiert (dsh-skill-filesystem liest `.dsh/skills`). Keine CLI-Aufrufe
  mit Secrets; `profile login`/`import` bleibt verboten.

## Umgesetzt

- `packages/router` (`@augmentares/router`): Router-Client + Tools
  `router_models`, `router_embed`, `router_rerank`, `router_search`,
  `router_translate`, `router_image`, `router_generate`, `router_speak`,
  `router_voices`, `router_voice_design`, `router_transcribe`.
  Tests: `npm run test:router` (fetch-Stub, kein Netz).
- `skills/olares-{router,market,cluster,settings,files,dashboard,search,doctor}/SKILL.md`.
- Profile `augmentares` + `augmentares-web` verdrahten das Plugin.
