# Redirect control server (Node on Render)

Replaces slow GitHub Actions for rotate / delete / schedule.  
UI is served from the same service (`/`). State still syncs to **`automation/sites-registry.json`** and **`automation/schedule.json`** in your GitHub repo (no Actions needed).

## Repo layout (upload to GitHub)

```
automation/control-server/
  server.js
  package.json
  config/servers.json
  lib/
  public/
```

Keep using the same repo (`redirect-automation`). You can **disable** GitHub Actions workflows when this is live.

## Create Render **Web Service**

1. [Render Dashboard](https://dashboard.render.com) → **New +** → **Web Service**.
2. Connect **GitHub** → repo **`redirect-automation`**.
3. Settings:

| Field | Value |
|--------|--------|
| **Root Directory** | `automation/control-server` |
| **Runtime** | Node |
| **Build Command** | `npm install` |
| **Start Command** | `npm start` |
| **Instance type** | Starter (or free if available) |

4. **Environment** (Environment Variables):

| Key | Value |
|-----|--------|
| `ADMIN_SECRET` | Long random password (for UI + API) |
| `RENDER_API_KEY` | From Render account settings |
| `RENDER_OWNER_ID` | Optional, if create API requires it |
| `GITHUB_TOKEN` | Fine-grained PAT: **Contents R/W** on this repo |
| `GITHUB_REPO` | `your-user/redirect-automation` |
| `GITHUB_BRANCH` | `main` |
| `DEFAULT_SOURCE_REPO` | Same repo if landing HTML is there |
| `SSH_PRIVATE_KEY` | Full private key (paste multiline; Render supports `\n` or real newlines) |

5. Deploy. Open `https://YOUR-SERVICE.onrender.com`.

6. In the UI: **Save admin secret** (same as `ADMIN_SECRET`).

## Optional: custom domain

Render → your service → **Settings** → **Custom Domains** (same as any Render app).

## VPS list

Edit **`config/servers.json`** in the repo (Redis keys + IPs), redeploy Render.

Or set env **`SERVERS_JSON`** to the full JSON string of `servers.json`.

## Local test

```bash
cd automation/control-server
cp .env.example .env   # fill in
npm install
npm start
```

Open http://localhost:8787

## Cron

Runs **every 1 minute**: cleanup + auto rotate when `schedule.enabled` and `next_create_at` is due.

## Disable GitHub Actions

In GitHub → **Actions** → disable workflows **Redirect —** * or delete `.github/workflows/redirect-*.yml` when you are happy with the Node server.
