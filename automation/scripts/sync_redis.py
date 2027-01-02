#!/usr/bin/env python3
"""Set branch2 Redis URL on all VPS hosts to the registry active_url (no new Render site)."""
from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from redis_update import set_redirect_url
from registry import load


def main() -> int:
    data = load()
    url = (data.get("active_url") or "").strip()
    if not url:
        print("No active_url in sites-registry.json", file=sys.stderr)
        return 1
    print(f"Syncing Redis on all servers → {url}")
    for line in set_redirect_url(url, server_names=None):
        print(line)
    print("Done.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())