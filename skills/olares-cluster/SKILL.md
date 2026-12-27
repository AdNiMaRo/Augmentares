---
name: olares-cluster
version: 0.1.0
description: "Olares ControlHub K8s runtime view via olares-cli cluster — pods, containers, workloads, logs, jobs, cronjobs, namespaces, nodes, middleware; exec, scale, restart, delete. Use for raw runtime objects and logs, not app lifecycle (market)."
compatibility: Requires olares-cli on PATH and an active Olares profile.
---

# olares-cluster

Read-only by default; mutations (exec/scale/restart/delete) need an explicit
user request and a named target.

```bash
olares-cli cluster pods -o json
olares-cli cluster pods <name> --logs --tail 100
olares-cli cluster workloads -o json
olares-cli cluster nodes -o json
olares-cli cluster exec <pod> -- <command>
olares-cli cluster restart <pod>
```

Direct pod-IP access fails through the service mesh (503/504) — use the
entrance URL or the CLI instead.
