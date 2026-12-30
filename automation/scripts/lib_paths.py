import json
import os
import shutil
from pathlib import Path

AUTOMATION_ROOT = Path(__file__).resolve().parents[1]
CONFIG_DIR = AUTOMATION_ROOT / "config"
SERVERS_PATH = CONFIG_DIR / "servers.json"

_data_dir = os.environ.get("REDIRECT_DATA_DIR", "").strip()
if _data_dir:
    _DATA_ROOT = Path(_data_dir)
    _DATA_ROOT.mkdir(parents=True, exist_ok=True)
    SCHEDULE_PATH = _DATA_ROOT / "schedule.json"
    REGISTRY_PATH = _DATA_ROOT / "sites-registry.json"
    _DEFAULT_SCHEDULE = AUTOMATION_ROOT / "schedule.json"
    _DEFAULT_REGISTRY = AUTOMATION_ROOT / "sites-registry.json"
    if not SCHEDULE_PATH.is_file() and _DEFAULT_SCHEDULE.is_file():
        shutil.copy2(_DEFAULT_SCHEDULE, SCHEDULE_PATH)
    elif not SCHEDULE_PATH.is_file():
        SCHEDULE_PATH.write_text(
            json.dumps(
                {
                    "enabled": False,
                    "github_repo": "",
                    "branch": "main",
                    "build_command": "echo Static HTML — no build step",
                    "publish_path": ".",
                    "create_interval_minutes": 5,
                    "delete_lifetime_minutes": 10,
                    "last_create_at": None,
                    "next_create_at": None,
                },
                indent=2,
            )
            + "\n"
        )
    if not REGISTRY_PATH.is_file():
        if _DEFAULT_REGISTRY.is_file():
            shutil.copy2(_DEFAULT_REGISTRY, REGISTRY_PATH)
        else:
            REGISTRY_PATH.write_text(
                json.dumps(
                    {"active_url": None, "active_service_id": None, "sites": []},
                    indent=2,
                )
                + "\n"
            )
else:
    SCHEDULE_PATH = AUTOMATION_ROOT / "schedule.json"
    REGISTRY_PATH = AUTOMATION_ROOT / "sites-registry.json"
