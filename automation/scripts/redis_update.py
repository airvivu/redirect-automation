"""Push branch-2 URL to all VPS Redis keys over SSH."""
from __future__ import annotations

import json
import subprocess
from pathlib import Path

import os

from lib_paths import SERVERS_PATH


REDIS_CLI = "/usr/bin/redis-cli"


def _ssh_base_cmd() -> list[str]:
    cmd = [
        "ssh",
        "-o",
        "BatchMode=yes",
        "-o",
        "StrictHostKeyChecking=accept-new",
    ]
    key = (os.environ.get("REDIRECT_SSH_KEY") or "").strip()
    if key:
        cmd.extend(["-i", key])
    return cmd


def load_servers() -> list[dict]:
    data = json.loads(SERVERS_PATH.read_text())
    return data["servers"]


def set_redirect_url(url: str, server_names: list[str] | None = None) -> list[str]:
    logs: list[str] = []
    servers = load_servers()
    if server_names:
        allow = set(server_names)
        servers = [s for s in servers if s.get("name") in allow]
        if not servers:
            raise RuntimeError(f"No servers matched: {server_names}")
    failures: list[str] = []
    for s in servers:
        key = s.get("redis_key")
        if not key:
            continue
        host = s["host"]
        user = s.get("ssh_user", "root")
        name = s.get("name", host)
        safe = url.replace("'", "'\"'\"'")
        cmd = _ssh_base_cmd() + [
            f"{user}@{host}",
            f"{REDIS_CLI} SET {key} '{safe}'",
        ]
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=60)
        if proc.returncode != 0:
            failures.append(f"{name}: ssh/redis failed: {(proc.stderr or proc.stdout or '').strip()}")
            continue
        logs.append(f"{name}: SET {key} OK")
    if failures:
        detail = "\n".join(failures)
        ok = len(logs)
        raise RuntimeError(
            f"Redis update failed on {len(failures)} host(s) ({ok} OK).\n{detail}"
        )
    return logs


def reset_gclid_view_count(server_names: list[str]) -> list[str]:
    """Zero branch2 gclid view counter after a successful rotate."""
    logs: list[str] = []
    allow = set(server_names)
    for s in load_servers():
        name = s.get("name", s["host"])
        if name not in allow:
            continue
        key = s["redis_key"].replace(":url", ":gclid_views")
        host = s["host"]
        user = s.get("ssh_user", "root")
        lock_key = key.replace(":gclid_views", ":rotate_lock")
        remote = f"{REDIS_CLI} SET {key} 0 && {REDIS_CLI} DEL {lock_key}"
        cmd = _ssh_base_cmd() + [f"{user}@{host}", remote]
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=60)
        if proc.returncode != 0:
            raise RuntimeError(f"{name}: reset gclid_views failed: {proc.stderr or proc.stdout}")
        logs.append(f"{name}: SET {key} 0 OK")
    return logs
