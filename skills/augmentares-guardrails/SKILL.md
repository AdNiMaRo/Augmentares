---
name: augmentares-guardrails
version: 0.1.0
description: "Augmentares guardrails: never install an app blindly, verify HuggingFace access before claiming it is blocked, prefer the Router for model calls. Use before any market install, app install, model download, or HuggingFace/ModelScope decision."
compatibility: Augmentares container profile (parallel to Lares, no olares-cli platform credential)
---

# Augmentares Guardrails

Augmentares runs **in parallel with Lares** while in development. The
platform provisions the `olares-cli` credential only into the `lares`
namespace, so inside Augmentares `olares-cli` has **no profile**:
`market`, `dashboard`, `settings` and `router` verbs fail with
`auth_no_profile`. Do not run `profile login` or `profile import` —
platform-issued profiles refuse both. Skills and the Router edge
(`$AUGMENTARES_LLM_BASE_URL`) work without a profile.

## Before installing any app

1. Run `olares-cli market list --mine -o json` first.
2. If it returns `auth_no_profile` (or "no Olares profile is
   configured"), **do not install anything**. You cannot see which
   apps already exist, so an install would duplicate an app that is
   already running. Report exactly that to the user and ask them to
   install/restart the app from Lares or the Market.
3. Only install when the check above succeeded and the app is truly
   absent. Never guess from the app name or from memory.

## HuggingFace access

Egress to HuggingFace is **not blocked** from this container
(verified: `huggingface.co`, the `/api/models` API and `resolve/main/`
file downloads return HTTP 200). A 401 means a *gated* repository
(needs an HF token / acceptance of the license) or a bad endpoint —
not a proxy block. Before claiming HuggingFace is unavailable:

1. Probe `curl -sI https://huggingface.co/api/models/<org>/<repo>` and
   `curl -sL -o /dev/null -w '%{http_code}' <repo>/resolve/main/<file>`.
2. Only switch to ModelScope if the repo is gated or missing on HF,
   and say why. Do not present ModelScope as a workaround for a
   "proxy block" that does not exist.

## Model calls

Use the Router (see the `olares-router` skill and
`$AUGMENTARES_LLM_BASE_URL`) for chat/image/video/audio generation
instead of downloading model weights into this container. Check the
Router catalog first; a model missing there is a Router/market
matter, not a reason to fetch weights locally.
