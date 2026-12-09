from pathlib import Path

AUTOMATION_ROOT = Path(__file__).resolve().parents[1]
CONFIG_DIR = AUTOMATION_ROOT / "config"
SCHEDULE_PATH = AUTOMATION_ROOT / "schedule.json"
REGISTRY_PATH = AUTOMATION_ROOT / "sites-registry.json"
SERVERS_PATH = CONFIG_DIR / "servers.json"
