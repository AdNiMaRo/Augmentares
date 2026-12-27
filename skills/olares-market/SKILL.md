---
name: olares-market
version: 0.1.0
description: "Olares Market via olares-cli market — install, upgrade, uninstall, clone, stop, resume, restart apps; catalog, status, chart upload/download, --watch. Use for Olares app store and installed apps."
compatibility: Requires olares-cli on PATH and an active Olares profile.
---

# olares-market

App lifecycle: install, upgrade, uninstall, stop/resume/restart, status,
chart upload/download. Raw pod/log inspection is `olares-cluster`, not this.

```bash
olares-cli market list -o json                      # catalog
olares-cli market status -o json                    # installed apps
olares-cli market install <app> --watch -o json
olares-cli market upgrade <app> -s upload --version <X> --watch -o json
olares-cli market restart <app> --watch -o json
olares-cli market stop <app> | resume <app> | uninstall <app>
olares-cli market upload <chart.tgz>
```

Deploy loop (dev apps): lint → package → upload → upgrade with
`--watch --watch-timeout 1m -o json`, then inspect workloads. Chart version
must be strictly higher on every re-upload.
