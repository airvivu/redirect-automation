# Render — plain HTML repo (no npm)

Render **always pulls from GitHub**. Netlify drag-and-drop does **not** feed Render. Your landing files must be on **GitHub** (upload in the browser if you do not use git on Mac).

## One publish folder only

Render serves **one** directory. You cannot publish two folders at once.

| Where `index.html` lives on GitHub | **Publish path** in workflow | **Build command** |
|-----------------------------------|------------------------------|-------------------|
| Repo root: `index.html` | `.` | `echo Static HTML — no build step` |
| Subfolder: `frontend/index.html` | `frontend` | `echo Static HTML — no build step` |

If you have **both** `index.html` and `frontend/index.html`, pick **one** for Render and ignore the other (or delete/move extras so you are not confused).

## “Rotate once” workflow fields

Use these for **plain HTML**:

- **github_repo**: `YOUR-USER/redirect-automation` (or whatever repo holds the landing on GitHub)
- **branch**: `main` (or `master` if that is what GitHub shows)
- **build_command**: `echo Static HTML — no build step`
- **publish_path**: `.` **or** `frontend` (see table above)

Default workflow values were changed to `.` and the echo build — re-upload workflow YAML to GitHub if your repo still shows `npm ci` / `dist`.

## Why deploy fails (common)

1. **build_command** was `npm ci && npm run build` but there is no `package.json` → build fails on Render.
2. **publish_path** was `dist` but files are at repo root → “publish directory empty”.
3. **publish_path** is `.` but `index.html` is only under `frontend/` → use `frontend`.
4. **branch** wrong (`main` vs `master`).
5. **Render** not connected to GitHub, or repo is private and Render has no access.
6. **github_repo** points at the wrong repo (automation repo vs landing repo — can be the same repo if landing files are there).

## Check the failure

1. [Render dashboard](https://dashboard.render.com) → open the `rs-…` static site → **Logs** / latest **Deploy**.
2. GitHub → **Actions** → failed run → read the Python/Render error line.

Redis can update even if deploy fails (Actions may still set URL). Fix Render so the `.onrender.com` URL actually loads your page.
