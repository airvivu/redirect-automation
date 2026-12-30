# Redirect controller on Render (replaces GitHub Actions)

One **always-on Render web service** runs rotate, cleanup, and the **5-minute scheduler**. State (`schedule.json`, `sites-registry.json`) lives on a **persistent disk** at `/data`.

## 1. Push code to GitHub

From your Mac, commit and push `oct-front` (or whichever repo holds `automation/`):

- `automation/redirect-controller/` (Dockerfile, `server.js`, `render.yaml`)
- `automation/scripts/` (Python rotate/cleanup)
- `automation/config/servers.json` (VPS list + Redis keys)
- `automation/web/` (control UI — served from the controller)

You can **disable or ignore** `.github/workflows/redirect-*.yml` after the controller is live.

## 2. Create the Render web service

### Option A — Dashboard (manual)

1. [Render Dashboard](https://dashboard.render.com) → **New** → **Web Service**.
2. Connect the **same GitHub repo** as above.
3. Settings:

| Field | Value |
|-------|--------|
| **Name** | `redirect-controller` (or your choice) |
| **Region** | Closest to your VPS |
| **Branch** | `main` |
| **Root directory** | *(leave empty — repo root)* |
| **Runtime** | **Docker** |
| **Root directory** | *(empty — do not set `automation/redirect-controller`)* |
| **Dockerfile path** | `Dockerfile.redirect-controller` or `automation/redirect-controller/Dockerfile` |
| **Docker build context** | `.` (repository root) |
| **Health Check Grace Period** | **300** seconds (Settings → Health) — first boot can be slow |

4. **Instance type**: at least **Starter** (rotates can run 5–15 minutes; free tier may sleep).

5. **Disk** → Add disk:
   - **Mount path**: `/data`
   - **Size**: 1 GB

6. **Health check path**: `/health`

### Option B — Blueprint

If your repo root can include the blueprint, use `automation/redirect-controller/render.yaml` from the Render **Blueprint** flow (adjust `repo` connection as needed).

## 3. Environment variables

In the service → **Environment**:

| Key | Required | Notes |
|-----|----------|--------|
| `RENDER_API_KEY` | Yes | [Account API key](https://dashboard.render.com/u/settings#api-keys) |
| `RENDER_OWNER_ID` | If create fails without it | Workspace owner ID from Render |
| `SSH_PRIVATE_KEY` | Yes | Full `~/.ssh/id_ed25519` text (same key as VPS). Paste including `BEGIN`/`END` lines. |
| `ADMIN_TOKEN` | Yes | Long random secret; UI sends `Authorization: Bearer …` |
| `ROTATE_WEBHOOK_SECRET` | For VPS threshold | Random secret; VPS sends header `X-Rotate-Secret` |
| `REDIRECT_DATA_DIR` | Yes | `/data` |
| `OCT_FRONT` | Yes | `/app` (already in Dockerfile) |
| `TICK_INTERVAL_SECONDS` | Optional | `300` = check every **5 minutes** (cleanup every tick; rotate when due) |

Redeploy after changing env vars.

## 4. First deploy

1. Wait until deploy is **Live**.
2. Open `https://<your-service>.onrender.com/health` → should show `"ok": true`.
3. Open `https://<your-service>.onrender.com/` → control UI.
4. Edit `automation/web/config.js` → set `controllerUrl` to your service URL (or override in UI).
5. Paste **`ADMIN_TOKEN`** in the UI → **Save token**.
6. Set **source repo**, publish path, build command.
7. **Rotate now** once to verify Render + Redis SSH.

## 5. Auto rotation (every 5 minutes)

In the UI:

- **Create every**: `5 min`
- **Delete after**: `10 min` (default)
- **Scheduler**: **On**
- **Save schedule on controller**

That writes `schedule.json` on disk, runs cleanup + first rotate, then the background tick (every `TICK_INTERVAL_SECONDS`, default 300s) runs `scheduler_tick.py`:

- Always **cleanup** (delete inactive sites older than 10 min).
- **Rotate** when `next_create_at` is due.

## 6. Update VPS threshold rotate (optional)

If you use gclid view-count rotate, stop using GitHub `repository_dispatch`.

On each VPS, edit `/etc/redirect-rotate.env`:

```bash
CONTROLLER_URL=https://redirect-controller.onrender.com
ROTATE_WEBHOOK_SECRET=same-as-render-env
```

Point `branch2_dispatch_rotate_async` at `POST $CONTROLLER_URL/api/webhook/threshold` with header `X-Rotate-Secret` and JSON `{"server_name":"your-servers-json-name"}` — or keep using GitHub until you patch PHP (see `infra/redirect-rotate.env.example`).

## 7. `servers.json` on GitHub

When you add/remove VPS hosts, update `automation/config/servers.json` and **redeploy** the controller (or push to trigger auto-deploy) so the Docker image includes the new list.

Redis keys stay per-row in that file; no GitHub Actions needed.

## 8. GitHub — what you can turn off

| Before | After |
|--------|--------|
| Secrets: `RENDER_API_KEY`, `SSH_PRIVATE_KEY` on **GitHub** | Same secrets on **Render** only |
| Workflows: `redirect-scheduler.yml`, `redirect-rotate-once.yml`, etc. | Optional — disable in Actions or delete workflows |
| Registry/schedule commits from Actions | Data only on `/data` disk |

Keep GitHub for:

- **Landing HTML repo** (what ephemeral static sites build from).
- **This repo** as source for the controller Docker build.

## 9. Troubleshooting

| Symptom | Check |
|---------|--------|
| Rotate fails immediately | Render logs; `RENDER_API_KEY`; GitHub connected in Render for **landing** repo |
| Redis not updating | `SSH_PRIVATE_KEY`; VPS IP in `servers.json`; security groups |
| 401 on UI API | `ADMIN_TOKEN` matches Render env |
| Form 404 on static sites | `ensure_form_submit_rewrite` in `rotate.py` (unchanged) |
| Disk empty after redeploy | Disk mount must be `/data` and `REDIRECT_DATA_DIR=/data` |

## 10. Local test (Mac)

```bash
export REDIRECT_DATA_DIR="$(pwd)/automation/data"
export OCT_FRONT="$(pwd)"
export RENDER_API_KEY=...
export SSH_PRIVATE_KEY="$(cat ~/.ssh/id_ed25519)"
export ADMIN_TOKEN=test-local
mkdir -p automation/data
cd automation/redirect-controller && npm install && node server.js
```

Open http://localhost:10000