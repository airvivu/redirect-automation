"""Vultr API helpers — list catalog, create instances, poll until main IP is set."""
from __future__ import annotations

import argparse
import json
import os
import sys
import time
from pathlib import Path
from typing import Any

import socket

import requests

try:
    import urllib3.util.connection as _urllib3_connection

    _urllib3_connection.allowed_gai_family = lambda: socket.AF_INET  # Vultr API IP allowlist is often IPv4-only
except Exception:
    pass

API = "https://api.vultr.com/v2"
_SCRIPT_DIR = Path(__file__).resolve().parent
_AUTOMATION_DIR = _SCRIPT_DIR.parent


def _load_local_env() -> None:
    """Load automation/.env for agent shells that lack exported secrets."""
    env_path = _AUTOMATION_DIR / ".env"
    if not env_path.is_file():
        return
    for raw in env_path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, _, val = line.partition("=")
        key = key.strip()
        val = val.strip().strip("'").strip('"')
        if key and key not in os.environ:
            os.environ[key] = val


_load_local_env()


def _headers() -> dict[str, str]:
    key = os.environ.get("VULTR_API_KEY", "").strip()
    if not key:
        raise RuntimeError(
            "VULTR_API_KEY is not set (Vultr Customer Portal → Account → API)"
        )
    return {"Authorization": f"Bearer {key}", "Content-Type": "application/json"}


def _get(path: str, params: dict[str, Any] | None = None) -> dict[str, Any]:
    r = requests.get(f"{API}{path}", headers=_headers(), params=params, timeout=60)
    if r.status_code >= 400:
        raise RuntimeError(f"GET {path} failed {r.status_code}: {r.text}")
    return r.json()


def _post(path: str, body: dict[str, Any]) -> dict[str, Any]:
    r = requests.post(f"{API}{path}", headers=_headers(), json=body, timeout=120)
    if r.status_code >= 400:
        raise RuntimeError(f"POST {path} failed {r.status_code}: {r.text}")
    return r.json()


def _delete(path: str) -> None:
    r = requests.delete(f"{API}{path}", headers=_headers(), timeout=120)
    if r.status_code >= 400:
        raise RuntimeError(f"DELETE {path} failed {r.status_code}: {r.text}")


def list_regions() -> list[dict[str, Any]]:
    data = _get("/regions")
    return data.get("regions") or []


def list_plans(*, type_filter: str | None = None, vcpu: int | None = None) -> list[dict[str, Any]]:
    params: dict[str, Any] = {"type": "vc2"}
    if type_filter:
        params["type"] = type_filter
    data = _get("/plans", params)
    plans = data.get("plans") or []
    if vcpu is not None:
        plans = [p for p in plans if p.get("vcpu_count") == vcpu]
    return plans


def list_os() -> list[dict[str, Any]]:
    data = _get("/os")
    return data.get("os") or []


def list_ssh_keys() -> list[dict[str, Any]]:
    data = _get("/ssh-keys")
    return data.get("ssh_keys") or []


def resolve_os_id(name_substring: str) -> int:
    needle = name_substring.lower()
    matches = [
        o
        for o in list_os()
        if needle in (o.get("name") or "").lower()
        and "snapshot" not in (o.get("name") or "").lower()
    ]
    if not matches:
        raise RuntimeError(f"No OS matching {name_substring!r}; run: vultr_api.py os")
    if len(matches) > 1:
        prefer = [m for m in matches if "ubuntu" in (m.get("name") or "").lower()]
        if len(prefer) == 1:
            return int(prefer[0]["id"])
        names = ", ".join(f"{m['id']}={m.get('name')}" for m in matches[:8])
        raise RuntimeError(f"Ambiguous OS {name_substring!r}: {names}")
    return int(matches[0]["id"])


_US_REGION_PREF = ("ewr", "atl", "ord", "dfw", "sea", "lax", "mia", "sjc", "hnl", "bos")


def pick_us_region_for_plan(plan_id: str) -> str:
    plan = next((p for p in list_plans() if p.get("id") == plan_id), None)
    if not plan:
        raise RuntimeError(f"Unknown plan {plan_id!r}")
    locs = set(plan.get("locations") or [])
    for rid in _US_REGION_PREF:
        if rid in locs:
            return rid
    for r in list_regions():
        if (r.get("country") or "").upper() == "US" and r.get("id") in locs:
            return str(r["id"])
    raise RuntimeError(f"No US region offers plan {plan_id!r}")


def all_ssh_key_ids() -> list[str]:
    keys = list_ssh_keys()
    if not keys:
        raise RuntimeError("No SSH keys in Vultr account; add one in the portal first")
    return [str(k["id"]) for k in keys]


def create_instance(
    *,
    region: str,
    plan: str,
    os_id: int | None = None,
    os_name: str | None = None,
    label: str | None = None,
    hostname: str | None = None,
    sshkey_ids: list[str] | None = None,
    enable_ipv6: bool = False,
    user_data: str | None = None,
    backups: str = "disabled",
) -> dict[str, Any]:
    if os_id is None:
        if not os_name:
            os_name = "Ubuntu 22.04"
        os_id = resolve_os_id(os_name)
    body: dict[str, Any] = {
        "region": region,
        "plan": plan,
        "os_id": os_id,
        "enable_ipv6": enable_ipv6,
        "backups": backups,
    }
    if label:
        body["label"] = label
    if hostname:
        body["hostname"] = hostname
    if sshkey_ids:
        body["sshkey_id"] = sshkey_ids
    if user_data:
        body["user_data"] = user_data
    return _post("/instances", body)


def provision_site(
    *,
    site: str,
    plan: str = "vc2-1c-1gb",
    os_name: str = "26.10",
    region: str | None = None,
    wait: bool = True,
) -> dict[str, Any]:
    """US region, all account SSH keys, backups off, label/hostname = site name."""
    rid = region or pick_us_region_for_plan(plan)
    os_id = resolve_os_id(os_name)
    created = create_instance(
        region=rid,
        plan=plan,
        os_id=os_id,
        label=site,
        hostname=site,
        sshkey_ids=all_ssh_key_ids(),
        backups="disabled",
    )
    inst = created.get("instance") or created
    iid = inst.get("id")
    if wait and iid:
        inst = wait_instance_ready(str(iid))
    return inst


def list_instances() -> list[dict[str, Any]]:
    data = _get("/instances")
    return data.get("instances") or []


def find_instance_by_label(label: str) -> dict[str, Any]:
    needle = label.strip().lower()
    matches = [
        i
        for i in list_instances()
        if (i.get("label") or "").strip().lower() == needle
        or (i.get("hostname") or "").strip().lower() == needle
    ]
    if not matches:
        raise RuntimeError(f"No instance with label/hostname {label!r}")
    if len(matches) > 1:
        raise RuntimeError(f"Multiple instances match {label!r}; use delete --id")
    return matches[0]


def delete_instance(instance_id: str) -> None:
    _delete(f"/instances/{instance_id}")


def delete_site(site: str) -> None:
    inst = find_instance_by_label(site)
    delete_instance(str(inst["id"]))


def get_instance(instance_id: str) -> dict[str, Any]:
    data = _get(f"/instances/{instance_id}")
    return data.get("instance") or data


def wait_instance_ready(instance_id: str, timeout_sec: int = 600, interval: int = 10) -> dict[str, Any]:
    deadline = time.time() + timeout_sec
    while time.time() < deadline:
        inst = get_instance(instance_id)
        status = (inst.get("status") or "").lower()
        ip = (inst.get("main_ip") or "").strip()
        if ip and ip not in ("0.0.0.0", "") and status in ("active", "running", ""):
            return inst
        if status == "error":
            raise RuntimeError(f"Instance {instance_id} entered error: {inst}")
        time.sleep(interval)
    raise RuntimeError(f"Timed out waiting for instance {instance_id}")


def _print_json(obj: Any) -> None:
    print(json.dumps(obj, indent=2, sort_keys=True))


def main() -> None:
    parser = argparse.ArgumentParser(description="Vultr instance API (requires VULTR_API_KEY)")
    sub = parser.add_subparsers(dest="cmd", required=True)

    sub.add_parser("regions", help="List regions (region id for --region)")
    p_plans = sub.add_parser("plans", help="List compute plans")
    p_plans.add_argument("--type", default="vc2", help="Plan type (default vc2)")
    p_plans.add_argument("--vcpu", type=int, default=None)
    sub.add_parser("os", help="List OS images (os_id)")
    sub.add_parser("ssh-keys", help="List account SSH keys")

    p_create = sub.add_parser("create", help="Create instance (POST /instances)")
    p_create.add_argument("--region", required=True, help="e.g. nrt, ewr, blr")
    p_create.add_argument("--plan", required=True, help="e.g. vc2-1c-1gb")
    p_create.add_argument("--os-id", type=int, default=None)
    p_create.add_argument("--os-name", default="Ubuntu 22.04", help="Used if --os-id omitted")
    p_create.add_argument("--label", default=None)
    p_create.add_argument("--hostname", default=None)
    p_create.add_argument("--sshkey-id", action="append", default=None, dest="sshkey_ids")
    p_create.add_argument("--ipv6", action="store_true")
    p_create.add_argument(
        "--backups",
        choices=("enabled", "disabled"),
        default="disabled",
        help="Automatic backups (default disabled)",
    )
    p_create.add_argument("--wait", action="store_true", help="Poll until main_ip is assigned")
    p_create.add_argument("--dry-run", action="store_true")

    p_prov = sub.add_parser(
        "provision-site",
        help="Create VPS for a site: US region, all SSH keys, backups off",
    )
    p_prov.add_argument("site", help="label and hostname (e.g. yogaculture)")
    p_prov.add_argument("--plan", default="vc2-1c-1gb")
    p_prov.add_argument("--os-name", default="26.10", help="Ubuntu 26.10 x64 substring match")
    p_prov.add_argument("--region", default=None, help="Override auto US region pick")
    p_prov.add_argument("--no-wait", action="store_true")

    p_get = sub.add_parser("get", help="Get instance by id")
    p_get.add_argument("instance_id")

    p_del = sub.add_parser("delete", help="Delete instance by label/site or --id")
    p_del.add_argument("site", nargs="?", default=None, help="label or hostname")
    p_del.add_argument("--id", dest="instance_id", default=None)

    p_ls = sub.add_parser("list", help="List instances (label, id, ip, region)")
    p_ls.add_argument("--json", action="store_true")

    args = parser.parse_args()
    try:
        if args.cmd == "regions":
            for r in sorted(list_regions(), key=lambda x: x.get("id", "")):
                print(f"{r.get('id')}\t{r.get('city')}, {r.get('country')}\t{r.get('options', [])}")
        elif args.cmd == "plans":
            for p in list_plans(type_filter=args.type, vcpu=args.vcpu):
                print(
                    f"{p.get('id')}\tvCPU={p.get('vcpu_count')} "
                    f"RAM={p.get('ram')}MB disk={p.get('disk')} "
                    f"${p.get('monthly_cost')}/mo"
                )
        elif args.cmd == "os":
            for o in list_os():
                print(f"{o.get('id')}\t{o.get('name')}")
        elif args.cmd == "ssh-keys":
            for k in list_ssh_keys():
                print(f"{k.get('id')}\t{k.get('name')}")
        elif args.cmd == "create":
            if args.dry_run:
                os_id = args.os_id or resolve_os_id(args.os_name)
                _print_json(
                    {
                        "region": args.region,
                        "plan": args.plan,
                        "os_id": os_id,
                        "label": args.label,
                        "hostname": args.hostname,
                        "sshkey_id": args.sshkey_ids,
                        "enable_ipv6": args.ipv6,
                        "backups": args.backups,
                    }
                )
                return
            ssh_ids = args.sshkey_ids if args.sshkey_ids else all_ssh_key_ids()
            created = create_instance(
                region=args.region,
                plan=args.plan,
                os_id=args.os_id,
                os_name=args.os_name if args.os_id is None else None,
                label=args.label,
                hostname=args.hostname,
                sshkey_ids=ssh_ids,
                enable_ipv6=args.ipv6,
                backups=args.backups,
            )
            inst = created.get("instance") or created
            iid = inst.get("id")
            _print_json(inst)
            if args.wait and iid:
                print("Waiting for active + main_ip...", file=sys.stderr)
                inst = wait_instance_ready(str(iid))
                _print_json(inst)
        elif args.cmd == "provision-site":
            inst = provision_site(
                site=args.site,
                plan=args.plan,
                os_name=args.os_name,
                region=args.region,
                wait=not args.no_wait,
            )
            _print_json(inst)
        elif args.cmd == "get":
            _print_json(get_instance(args.instance_id))
        elif args.cmd == "delete":
            if args.instance_id:
                delete_instance(args.instance_id)
                print(f"deleted {args.instance_id}")
            elif args.site:
                inst = find_instance_by_label(args.site)
                iid = str(inst["id"])
                delete_instance(iid)
                print(f"deleted {args.site} ({iid})")
            else:
                raise RuntimeError("delete requires site name or --id")
        elif args.cmd == "list":
            rows = list_instances()
            if args.json:
                _print_json(rows)
            else:
                for i in rows:
                    print(
                        f"{i.get('label') or i.get('hostname')}\t"
                        f"{i.get('id')}\t{i.get('main_ip')}\t{i.get('region')}"
                    )
    except RuntimeError as e:
        print(f"Error: {e}", file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()