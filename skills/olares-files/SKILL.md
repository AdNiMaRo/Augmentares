---
name: olares-files
version: 0.1.0
description: "Olares Files via olares-cli files — browse known paths; upload or download file bytes; edit, share, mount SMB/NFS, compress/extract archives, manage Seafile sync. Use for Olares Files and LarePass Files operations."
compatibility: Requires olares-cli on PATH and an active Olares profile.
---

# olares-files

Paths: `drive/…`, `sync/…`, `cache/…`, `external/…`, cloud accounts.
`drive/Home` includes Documents, Pictures, Music, Movies, Downloads, Code.

```bash
olares-cli files list drive/Home -o json
olares-cli files download drive/Home/Documents/file.pdf --out ./file.pdf
olares-cli files upload ./local.bin drive/Home/Downloads/
```

Downloads from URLs (yt-dlp, torrent, HuggingFace, Wise) are `olares-knowledge`,
not this skill. Previewable files should be surfaced, not just linked.
