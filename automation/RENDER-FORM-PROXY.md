# Form proxy on rotating Render static sites

VPS / OCU pages use **nginx + PHP** (`infra/form-submit/`) so the browser can `POST /form/submit` on the same origin. **Render static sites** have no nginx — you need a **rewrite rule** on each static service.

## How it fits together

```mermaid
sequenceDiagram
  participant B as Browser
  participant S as rs-xxxx.onrender.com
  participant F as formsubs.onrender.com

  B->>S: POST /form/submit JSON phone, site
  Note over S: Render rewrite (not a redirect)
  S->>F: POST /submit (proxied body)
  F-->>S: response
  S-->>B: same response
```

- **Frontend** (your landing repo): `fetch("/form/submit", { method: "POST", … })` — see `automation/index.html`.
- **iframe-opu (cloaker parent + Render child):** exit URL gets `fs_origin=https://cloaker-domain` from the VPS API; landing posts to that host’s `/form/submit`, or uses parent `postMessage` — see `infra/form-submit/iframe-opu-form.md`.
- **Rewrite** (per static site): `/form/submit` → `https://formsubs.onrender.com/submit` (host from `automation/config/form-submit-backend.json`).
- **Backend** (`formsubs` web service on Render): receives leads; not in this repo.

`rotate.py` now calls the Render API after each new static site is created and installs that rewrite (priority **before** any `/*` → `/index.html` rules you add later).

## What to upload on GitHub

### 1. Landing repo (the one you pass to **Redirect — rotate once**)

This is **not** necessarily `oct-front` — often a small repo with only the money page.

| File | Action |
|------|--------|
| `index.html` | Use the version with the contact form and `CONTACT_FORM_SUBMIT_URL = "/form/submit"`. Copy from `automation/index.html` (reference) or your OCU shell. |
| Images / CSS / JS assets | Same as today — everything under **publish path** (`.` or `frontend/`). |
| **Do not** add `form/submit` as a real file or folder | Render skips rewrites when a static file exists at that path. |

Optional (only if you add SPA routing later):

`render.yaml` at repo root — put the form rule **above** any catch-all:

```yaml
services:
  - type: web
    name: landing-placeholder
    runtime: static
    buildCommand: echo Static HTML — no build step
    staticPublishPath: .
    routes:
      - type: rewrite
        source: /form/submit
        destination: https://formsubs.onrender.com/submit
      - type: rewrite
        source: /*
        destination: /index.html
```

(API-created sites from `rotate.py` do **not** require `render.yaml`; the script sets the route via API.)

### 2. Automation repo (`oct-front` on GitHub)

Push so Actions use the updated rotate logic:

| Path | Purpose |
|------|---------|
| `automation/scripts/render_api.py` | `ensure_form_submit_rewrite()` |
| `automation/scripts/rotate.py` | Calls rewrite setup on each new static site |
| `automation/config/form-submit-backend.json` | Upstream host (`formsubs.onrender.com`) |
| `.github/workflows/redirect-rotate-*.yml` | Unchanged unless you edit workflow inputs |

Secrets (unchanged): `RENDER_API_KEY`, `RENDER_OWNER_ID`, `SSH_PRIVATE_KEY`.

### 3. Render dashboard (one-time / verify)

| Item | Check |
|------|--------|
| **formsubs** web service | Running at `https://formsubs.onrender.com`, accepts `POST /submit` with JSON `{ "phone", "site" }`. |
| **GitHub** connected | Landing repo readable by Render for deploys. |
| **Existing static sites** (optional) | Dashboard → site → **Redirects/Rewrites** → add **Rewrite** `/form/submit` → `https://formsubs.onrender.com/submit`, or re-run rotate to create a new site. |

## Frontend JSON contract

On submit (matches VPS nginx bridge behavior):

```json
{ "phone": "+81…", "site": "rs-abc123.onrender.com" }
```

- `site` prefers `?utm_site=`; if empty, use **`window.location.hostname`** (updated in `automation/index.html`).
- On VPS, PHP filled `site` from `Host` when empty; on Render static, the JS change covers that.

## Verify after deploy

```bash
curl -sS -o /dev/null -w "%{http_code}\n" -X POST \
  "https://YOUR-RS-SITE.onrender.com/form/submit" \
  -H "Content-Type: application/json" \
  -d '{"phone":"+81123456789","site":"test"}'
```

Expect **2xx** (whatever `formsubs` returns), not **404** from the static CDN.

## Manual fix for old static sites

Render → static site → **Redirects/Rewrites** → **Add rule**:

| Field | Value |
|-------|--------|
| Action | Rewrite |
| Source | `/form/submit` |
| Destination | `https://formsubs.onrender.com/submit` |

Or from Mac (with `RENDER_API_KEY`):

```bash
python3 -c "
import os, sys
sys.path.insert(0, 'automation/scripts')
from render_api import ensure_form_submit_rewrite
ensure_form_submit_rewrite('srv-XXXXXXXX')
"
```

## Different from VPS Redis redirect

| Piece | Role |
|-------|------|
| Redis branch-2 URL | Where **passed/cloaked** traffic is sent after the VPS funnel (`rotate.py` sets this). |
| `/form/submit` | **Phone callback** form only; proxied to **formsubs**, not to the Redis money URL. |

Those are independent: Redis can point to `https://newstatic.onrender.com` while forms still hit `formsubs`.