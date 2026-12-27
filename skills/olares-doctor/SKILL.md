---
name: olares-doctor
version: 0.1.0
description: "Runtime diagnosis for Olares apps and the system via olares-cli — root cause when an app won't install or start, crashes, cannot pull an image, is running but unreachable, or is slow. Use for diagnosing failures, not for authoring charts."
compatibility: Requires olares-cli on PATH and an active Olares profile.
---

# olares-doctor

Diagnosis first, change second. Report the concrete layer (image pull,
entrance/auth, readiness, resource) before proposing a fix.

```bash
olares-cli doctor app <app> -o json
olares-cli doctor system -o json
```

Known pattern: an app `running` but unreachable from outside usually means
the entrance auth-level is `internal` — check `olares-settings` sub-policies
before touching the chart.
