from __future__ import annotations

import json
from datetime import datetime, timezone
from typing import Any

from lib_paths import REGISTRY_PATH


def _now() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def load() -> dict[str, Any]:
    if not REGISTRY_PATH.exists():
        return {"active_url": None, "active_service_id": None, "sites": []}
    return json.loads(REGISTRY_PATH.read_text())


def save(data: dict[str, Any]) -> None:
    REGISTRY_PATH.write_text(json.dumps(data, indent=2) + "\n")


def add_site(service_id: str, name: str, url: str) -> dict[str, Any]:
    data = load()
    prev_active = data.get("active_service_id")
    now = _now()
    for site in data.get("sites", []):
        if prev_active and site.get("service_id") == prev_active:
            site["inactive_at"] = now
    entry = {"service_id": service_id, "name": name, "url": url, "created_at": now}
    data["sites"].append(entry)
    data["active_url"] = url
    data["active_service_id"] = service_id
    save(data)
    return data


def _parse_utc(iso: str) -> datetime:
    dt = datetime.fromisoformat(iso.replace("Z", "+00:00"))
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt


def backfill_inactive_at(data: dict[str, Any]) -> bool:
    """Set inactive_at from the next site's created_at for legacy registry rows."""
    changed = False
    sites = data.get("sites", [])
    active_id = data.get("active_service_id")
    for i, site in enumerate(sites):
        if site.get("inactive_at"):
            continue
        if site.get("service_id") == active_id:
            continue
        if i + 1 < len(sites):
            nxt = sites[i + 1].get("created_at")
            if nxt:
                site["inactive_at"] = nxt
                changed = True
    return changed


def sites_to_delete(delete_lifetime_minutes: int) -> list[dict]:
    """Inactive sites past delete_lifetime since inactive_at (fallback: created_at)."""
    data = load()
    active_id = data.get("active_service_id")
    now_ts = datetime.now(timezone.utc).timestamp()
    lifetime_s = delete_lifetime_minutes * 60
    doomed: list[dict] = []
    for site in data.get("sites", []):
        if site["service_id"] == active_id:
            continue
        base_iso = site.get("inactive_at") or site.get("created_at")
        if not base_iso:
            continue
        base_ts = _parse_utc(base_iso).timestamp()
        if now_ts >= base_ts + lifetime_s:
            doomed.append(site)
    return doomed
