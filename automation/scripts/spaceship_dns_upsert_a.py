#!/usr/bin/env python3
"""Upsert A records on Spaceship (dnsrecords:write). Reads automation/.env for keys."""
from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

import requests

ENV = Path(__file__).resolve().parents[1] / ".env"


def load_env() -> None:
    if not ENV.is_file():
        return
    for line in ENV.read_text().splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, _, v = line.partition("=")
        k, v = k.strip(), v.strip().strip("'\"")
        if k and k not in os.environ:
            os.environ[k] = v


def main() -> int:
    load_env()
    ap = argparse.ArgumentParser()
    ap.add_argument("domain")
    ap.add_argument("ipv4")
    ap.add_argument("--names", default="@,www", help="comma-separated record names")
    ap.add_argument("--ttl", type=int, default=3600)
    args = ap.parse_args()
    key = os.environ.get("SPACESHIP_API_KEY", "").strip()
    secret = os.environ.get("SPACESHIP_API_SECRET", "").strip()
    if not key or not secret:
        print("Set SPACESHIP_API_KEY and SPACESHIP_API_SECRET in automation/.env", file=sys.stderr)
        return 1
    items = []
    for name in [n.strip() for n in args.names.split(",") if n.strip()]:
        items.append({"type": "A", "name": name, "address": args.ipv4, "ttl": args.ttl})
    url = f"https://spaceship.dev/api/v1/dns/records/{args.domain}"
    r = requests.put(
        url,
        headers={
            "X-Api-Key": key,
            "X-Api-Secret": secret,
            "Content-Type": "application/json",
        },
        json={"force": True, "items": items},
        timeout=60,
    )
    if r.status_code >= 400:
        print(r.status_code, r.text, file=sys.stderr)
        return 1
    print(json.dumps({"domain": args.domain, "items": items, "status": r.status_code}))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())