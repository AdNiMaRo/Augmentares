---
name: olares-dashboard
version: 0.1.0
description: "Olares Dashboard via olares-cli dashboard — CPU, memory, disk, network, pod counts, fan, GPU, application/resource rankings, JSON envelopes, --watch. Use for Dashboard metrics and overview."
compatibility: Requires olares-cli on PATH and an active Olares profile.
---

# olares-dashboard

Metrics only — pod logs are `olares-cluster`, app lifecycle `olares-market`.

```bash
olares-cli dashboard overview -o json
olares-cli dashboard --watch -o json
```
