# Netlify — host the control web UI (drag and drop)

This UI is **only the button panel** that starts GitHub Actions. It is **not** the site that gets sent to users in Redis.

## What to drag to Netlify

Drag **this entire folder**:

`automation/netlify-ui/`

It must include **`index.html`**, **`config.js`**, and **`app.js`**.

Upload the new workflow to GitHub once: **`.github/workflows/redirect-delete-render-site.yml`** (manual delete from the UI).

### Edit once before upload

Open **`config.js`** and set your real GitHub repos (replace `YOUR-USER/redirect-automation`).  
Do **not** put your GitHub PAT in `config.js` — use the page once to save the token in your browser.

**Netlify environment variables** do not reach a drag-and-drop static page in the browser. Use **`config.js`** for fixed settings; the PAT stays in **localStorage** only.

## Steps (Netlify drag and drop)

1. Open [https://app.netlify.com/drop](https://app.netlify.com/drop)
2. Drag the **`netlify-ui`** folder onto the page.
3. Netlify gives you a random URL like `https://something-random.netlify.app` — open it and confirm you see **“Render → Redis redirect control”**.

## Custom domain on Netlify

1. Netlify → your site → **Domain management** → **Add a domain**.
2. Enter your domain (example: `control.example.com` or `example.com`).
3. Netlify shows **DNS records** to add at your registrar (or Cloudflare):
   - **Subdomain** (`control.example.com`): usually **CNAME** → `your-site-name.netlify.app`
   - **Apex** (`example.com`): Netlify may give **A** records or ask you to use their nameservers — follow the exact rows Netlify shows.
4. Wait until Netlify shows **HTTPS** / certificate ready (often 5–30 minutes).
5. Open `https://your-domain/` and use the control page.

## Fill in on the control page

| Field | Value |
|--------|--------|
| **GitHub repo (owner/name)** | Repo Render builds (your landing HTML on GitHub) |
| **GitHub repo for automation** | Repo where `.github/workflows` lives (often `you/redirect-automation`) |
| **GitHub PAT** | Token with **Actions: write** on the automation repo → **Save token locally** |

Then use **One-time rotate** or **Save schedule**.

## Update the UI later

Edit `automation/netlify-ui/index.html`, drag the **`netlify-ui`** folder to Netlify Drop again (or connect Git later if you want).
