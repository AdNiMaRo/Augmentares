# Augmentares

Open agent harness built on [deepseek-harness](https://github.com/deepseek-ai/deepseek-harness) (dsh, MIT).

**Kernidee / core idea:** eine 2×2-Architektur aus Gedächtnis und Skills —
*Global vs. Projekt* × *deklarative Fakten/Tools vs. episodische Erfahrungen/Entscheidungen* —
mit progressive disclosure, Skript-Wiederverwendung statt Token-Ketten,
Promotion (Projekt → Global) mit Review, Reflexion am Session-Ende und
abgeleiteten (nie handgepflegten) Indizes.

Conceptual inspiration from: **Lares** (product model, Olares integration) and
**Augmentor Agent** (feature reference). No code or license text copied from
either — own implementation, own wording ([LICENSE](LICENSE)).

## Architecture (target)

```
Surfaces (Web · Headless · VS Code · Mobile · Olares · Embedded)
        │  thin adapters (IPC/contract, versioned)
        ▼
Engine layer: dsh (pinned npm dependency + marker-based vendor patches)
        +  packages/memory · packages/skills · packages/reflection
        +  packages/prompts · packages/platform/* (platform adapters)
```

Key decisions (full text in [`docs/adr/`](docs/adr/)):

| # | Decision |
|---|----------|
| ADR-0001 | dsh as pinned npm dependency + marker-based patches — **no fork** |
| ADR-0002 | **Engine-adapter architecture** (engine process + thin adapters), not embedded |
| ADR-0003 | Memory **local-first** (MD + YAML frontmatter, derived index, grep layer 1); optional vector layer 2 behind a clean adapter interface |

## Status

Phase 0 (scaffold) + Phase 1 (headless harness) — see [`PLAN.md`](PLAN.md) for the full roadmap, decision log, and phase checklist.

## Quickstart (headless harness)

```sh
npm install          # note: if your global npm config sets omit=dev, use: npm install --include=dev
node scripts/setup-profile.mjs   # installs the 'augmentares' profile into $DSH_HOME (default ~/.dsh)
# fill .env (created by setup): AUGMENTARES_LLM_BASE_URL + AUGMENTARES_LLM_API_KEY
DSH_HOME=$PWD/.dsh-home node node_modules/@deepseek-ai/dsh/lib/bin.js --profile augmentares "your task"
node scripts/e2e-headless.mjs    # end-to-end tests (needs a reachable gateway)
```

Model routing is env-driven and gateway-agnostic (any OpenAI-compatible endpoint —
Olares Router, vLLM, Ollama, DeepSeek). For gateways without auth, any non-empty
placeholder key works. Details: [`profiles/augmentares/cordis.patch.yml`](profiles/augmentares/cordis.patch.yml)
and [`docs/skill-standard.md`](docs/skill-standard.md).

## Development

```sh
npm install          # note: if your global npm config sets omit=dev, use: npm install --include=dev
npm run typecheck
npm run build
```

- Node ≥ 22, TypeScript, npm workspaces (`packages/core`).
- dsh is pinned exactly (`0.3.0-alpha.1`) — upgrades only on a fully green test run (see `scripts/apply-vendor-patches.mjs` for the patch contract).
- Working docs (plan, ADRs, idea backlog) are in German: `PLAN.md`, `docs/`.

## License

[Augmentares License — MIT with Resale Restriction, v1.0](LICENSE)
(`LicenseRef-Augmentares-MIT-Resale-1.0`). Personal and business use are free,
including in production and paid work; selling/reselling the Software itself
requires prior written permission.