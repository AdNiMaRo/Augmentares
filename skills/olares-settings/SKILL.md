---
name: olares-settings
version: 0.1.0
description: "Olares Settings via olares-cli settings — users, apps, VPN, network, backup, integrations, GPU/compute, search-index directories, me/whoami. Use for system or post-install app configuration."
compatibility: Requires olares-cli on PATH and an active Olares profile.
---

# olares-settings

Mirrors the Settings SPA. Changes are system-wide — confirm before writing.

```bash
olares-cli settings me whoami -o json
olares-cli settings apps policy set <app> <entrance> --sub-policy "uri=/v1,policy=public"
olares-cli settings vpn devices list
olares-cli settings network …
olares-cli settings backup …
```

Note: the Router entrance `router-frontend` was set to
`uri=/v1,policy=public` so external clients (e.g. ACER1) can reach `/v1`
without SSO; the Router validates the `sk-*` key itself. Do not revert this
without checking who depends on it.
