# Render → Redis redirect automation

Creates ephemeral **Render static sites** from a GitHub repo, sets **`https://….onrender.com`** on all VPS Redis branch-2 keys via **SSH**, and deletes old Render services after a lifetime.

## Flow

1. **redirect-controller** (Render web service) runs `rotate.py` → new random static site → **SSH** `redis-cli SET` on each row in `config/servers.json`.
2. **Cleanup** deletes inactive Render sites older than `delete_lifetime_minutes` (default **10**; never deletes the **active** site).
3. **Scheduler** ticks every **5 minutes** (`TICK_INTERVAL_SECONDS=300`): cleanup every tick, rotate when `schedule.json` says due (default create every **5** min).

**Setup:** `automation/redirect-controller/SETUP.md` (step-by-step Render + GitHub).

Legacy **GitHub Actions** workflows under `.github/workflows/redirect-*.yml` still work if you prefer them; the control UI now talks to the Render controller instead of Actions.

## One-time setup (Render controller)

| Where | What |
|-------|------|
| Render env | `RENDER_API_KEY`, `RENDER_OWNER_ID`, `SSH_PRIVATE_KEY`, `ADMIN_TOKEN`, `REDIRECT_DATA_DIR=/data` |
| Render disk | 1 GB at `/data` (schedule + registry) |
| GitHub repo | This tree for Docker build; **landing repo** for HTML static deploys |
| `servers.json` | VPS IPs + Redis keys (baked into image — redeploy after edits) |

Control UI: `https://<controller>.onrender.com/` (or `automation/web/` + `config.js`).

### Render (landing sites)

- Connect GitHub in Render so **ephemeral static sites** can clone your **landing** repo.
- Build command / publish path match what you save in the controller schedule.

## Manual CLI (from Mac)

```bash
export RENDER_API_KEY=...
pip install -r automation/scripts/requirements.txt
python automation/scripts/rotate.py --repo owner/my-landing
python automation/scripts/cleanup.py --lifetime-minutes 15
```

Requires SSH agent with your VPS key (see `config/servers.json` for current hosts).

## Vultr (manual VPS create)

Create compute instances via [Vultr API v2](https://www.vultr.com/api/). Set **`VULTR_API_KEY`** from the customer portal (Account → API).

For Cursor Agent terminals, prefer **`automation/.env`** (`cp automation/.env.example automation/.env`) — the script loads it automatically. You can still `export` in a local shell.

```bash
export VULTR_API_KEY=...
pip install -r automation/scripts/requirements.txt
python automation/scripts/vultr_api.py regions
python automation/scripts/vultr_api.py plans --vcpu 1
python automation/scripts/vultr_api.py ssh-keys
python automation/scripts/vultr_api.py create --region nrt --plan vc2-1c-1gb \
  --label my-test --sshkey-id <uuid> --wait
```

Use `--dry-run` on `create` to resolve `os_id` without billing. After you have the IP, add a row to `automation/config/servers.json` and `~/.ssh/config` (same as existing VPS hosts).

## Notes

- **Random names** — two words + suffix + 6 alnum from `config/render-name-words.json` (e.g. `lightwolfweb6t4jdu` → `https://lightwolfweb6t4jdu.onrender.com`); tracked in `sites-registry.json`.
- **Multiple servers** — one SSH key; different **Redis keys** per row in `servers.json`.
- **First deploy** can take several minutes; script waits for HTTP < 500 on the `.onrender.com` URL.
- Render **free tier limits** apply; cleanup avoids pile-up of old static sites.
