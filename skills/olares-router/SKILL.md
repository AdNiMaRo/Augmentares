---
name: olares-router
version: 0.1.0
description: "Olares Router via olares-cli router — catalog, model apps, keys/quotas, and calling models: chat, embed, rerank, search, translate, image, video, music, 3D, transcribe, speak, voices. Use for AI models on Olares, not for chat itself."
compatibility: Requires olares-cli on PATH and an active Olares profile.
---

# olares-router

Router is the AI gateway: it holds providers, models, keys and quotas, and
calls them. It runs no model itself — local models run in model apps.

## Rules

- `router call` needs no key inside a cluster; the edge stamps the caller.
  Outside, `olares-cli` keeps a key in the OS keychain. Never `profile login` /
  `profile import`.
- In Augmentares sessions prefer the `router_*` tools (same endpoints,
  data-plane for async). Use `olares-cli` only for administration.
- Async generations (image/video/music/3d/speech): submit with `--no-wait`,
  keep the generation id, collect with `--id`. Save request + a stable
  `--idempotency-key` before submitting; retry with the same key.

## Verbs

```bash
olares-cli router call models                      # callable models, mode, readiness
olares-cli router model list                       # management-plane list
olares-cli router call chat "…" --model default-chat
olares-cli router call embed "…" --model <embedding>
olares-cli router call rerank "query" --model <rerank>
olares-cli router call search "query"
olares-cli router call translate "hello" --to zh
olares-cli router call image "a red bicycle" --out bike.png
olares-cli router call video "…" --out clip.mp4
olares-cli router call music "…" --model FlowStudio/<workflow> --out waltz.mp3
olares-cli router call 3d --model FlowStudio/<workflow> --image lantern.png --out lantern.glb
olares-cli router call transcribe meeting.flac --model default-stt
olares-cli router call speak "hello" --voice <voice-id> --out hello.mp3
olares-cli router call voice list                   # reusable voices
olares-cli router call voice design "a night-shift host" --out preview.mp3
olares-cli router usage list --limit 5              # after a failure: what Router recorded
```

Modes: `chat`, `rerank`, `embedding`, `image_generation`, `tts`, `search`.
`music` and `3d` require `--model` (no default category).
