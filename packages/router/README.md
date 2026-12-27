# @augmentares/router

dsh-Plugin: Olares-Router-Fähigkeiten als Agent-Tools — Katalog, Embeddings,
Rerank, Web-Suche, Übersetzung, Bild/Video/Musik/3D-Generierung, Speech und
Voice-Bibliothek, Transkription.

## Tools

| Tool | Operation |
|---|---|
| `router_models` | `GET /v1/models` (alle Modi, optional `mode`-Filter) |
| `router_embed` | `POST /v1/embeddings` |
| `router_rerank` | `POST /v1/rerank` |
| `router_search` | `POST /v1/search` |
| `router_translate` | `POST /v1/translate` (inkl. `detect`) |
| `router_image` | `POST /v1/images/generations`, async |
| `router_generate` | `POST /v1/generations` (video/music/3d), async |
| `router_speak` | `POST /v1/audio/speech`, async |
| `router_voices` | `GET /v1/voices` |
| `router_voice_design` | `POST /v1/voices/design` |
| `router_transcribe` | `POST /v1/audio/transcriptions` (Multipart) |

Async-Generierung speichert Request + Idempotency-Key in
`outputs/router-<ts>/request.json`, pollt den Receipt (`poll`/`result_url`)
und schreibt das Ergebnis als `result.<ext>` daneben.

## Konfiguration (Env)

| Variable | Bedeutung | Fallback |
|---|---|---|
| `AUGMENTARES_ROUTER_BASE_URL` | Reguläre Basis `/v1` | `AUGMENTARES_LLM_BASE_URL` |
| `AUGMENTARES_ROUTER_DATA_PLANE_URL` | Async-Data-Plane | Basis |
| `AUGMENTARES_ROUTER_API_KEY` | `sk-*`-Bearer | `AUGMENTARES_LLM_API_KEY` |
| `AUGMENTARES_ROUTER_APP_ID` | `x-caller-appid` | `augmentares` |
| `AUGMENTARES_BFL_USER` | `X-BFL-USER` | — |

Extern (z. B. ACER1) braucht der Router-Eingang eine Sub-Policy
`uri=/v1,policy=public` — siehe `../../desktop/README.md`.
