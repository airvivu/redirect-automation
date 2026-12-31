#!/usr/bin/env python3
"""Create Render static site + update Redis on all servers."""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from lib_paths import SCHEDULE_PATH
from redis_update import load_servers, reset_gclid_view_count, set_redirect_url
from registry import add_site
from render_api import (
    create_static_site,
    ensure_form_submit_rewrite,
    random_service_name,
    service_id,
    service_public_url,
    trigger_deploy,
    wait_for_live_url,
)


def load_schedule() -> dict:
    return json.loads(SCHEDULE_PATH.read_text())


def main() -> int:
    p = argparse.ArgumentParser()
    p.add_argument("--repo", help="owner/repo or full GitHub URL")
    p.add_argument("--branch", default=None)
    p.add_argument("--build-command", default=None)
    p.add_argument("--publish-path", default=None)
    p.add_argument(
        "--server-name",
        action="append",
        dest="server_names",
        metavar="NAME",
        help="Only update Redis on these servers (automation/config/servers.json name)",
    )
    args = p.parse_args()

    sched = load_schedule()
    repo = args.repo or sched.get("github_repo")
    if not repo:
        print("Missing github repo (arg or schedule.json)", file=sys.stderr)
        return 1

    branch = args.branch or sched.get("branch") or "main"
    build = args.build_command or sched.get("build_command") or "npm ci && npm run build"
    publish = args.publish_path or sched.get("publish_path") or "dist"
    name = random_service_name()

    print(f"Creating Render static site: {name} from {repo}")
    created = create_static_site(
        name=name,
        repo=repo,
        branch=branch,
        build_command=build,
        publish_path=publish,
        auto_deploy="no",
    )
    sid = service_id(created)
    url = service_public_url(created)
    print(f"Service id={sid} url={url}")

    print("Setting /form/submit rewrite → formsubs…")
    ensure_form_submit_rewrite(sid)

    print("Triggering deploy…")
    trigger_deploy(sid)
    print("Waiting for URL to respond (may take several minutes)…")
    wait_for_live_url(url)

    # Redis targets come only from --server-name (manual API / scheduler). No schedule.json fallback.
    targets = args.server_names if args.server_names else None
    label = ", ".join(targets) if targets else "all servers with redis_key"
    print(f"Updating Redis on {label}…")
    for line in set_redirect_url(url, server_names=targets):
        print(line)
    reset_names = targets
    if not reset_names:
        reset_names = [
            s["name"] for s in load_servers() if s.get("redis_key") and s.get("name")
        ]
    if reset_names:
        for line in reset_gclid_view_count(reset_names):
            print(line)

    add_site(sid, name, url)
    print(f"Done. Active redirect: {url}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
