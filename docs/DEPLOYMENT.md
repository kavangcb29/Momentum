# Deploying Momentum on HomeDroid + Tailscale HTTPS

## 1. Create / Update the HomeDroid Deployment

Open your HomeDroid dashboard (`http://<phone-ip>:8800`) → **Deployments** → **New deployment** → **From Git**:

| Field | Value |
| :--- | :--- |
| **Name** | `momentum` |
| **Port** | `3000` *(avoid reserved ports: `2019, 2283, 5432, 6379, 8022, 8080, 8081, 8090, 8091, 8096, 8123, 8800, 8801`)* |
| **Repository URL** | `https://github.com/kavangcb29/Momentum.git` |
| **Branch** | `main` |
| **Runtime** | `node` *(or `auto`)* |
| **Build command** | *(blank — defaults to `npm run build --if-present`)* |
| **Start command** | *(blank — defaults to `npm start`, which runs `node scripts/serve.mjs`)* |

### Environment Variables (All Optional)

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `PORT` | *(injected by HomeDroid)* | Port the server listens on |
| `HOST` | `0.0.0.0` | Network interface to bind |
| `DATA_DIR` | `~/.momentum-data` | Persistent directory for `momentum.db` (**keep outside `/srv/momentum`!**) |
| `MOMENTUM_API_TOKEN` | *(empty = open)* | Require Bearer / `X-API-Key` token on `/api/*` (recommended if ever exposed publicly) |
| `REMINDER_WEBHOOK_URL` | *(empty)* | Default server-side webhook URL (`ntfy`, Discord, or custom JSON) |
| `REMINDER_TZ` | `Asia/Kolkata` | Timezone used by the background reminder scheduler & `/api/today` |
| `MOMENTUM_CORS_ORIGIN` | *(empty)* | Optional CORS origin if calling API from another domain |

> **Why `~/.momentum-data` matters:** HomeDroid's Git redeploy runs `git clean -fdx -e node_modules -e .venv` inside `/srv/momentum`. Storing `momentum.db` in `~/.momentum-data` (inside Alpine's `/root` home directory) guarantees your database survives every update and redeploy.

---

## 2. Access From Anywhere Using Tailscale HTTPS

1. Install and sign in to **Tailscale** on:
   - Your **HomeDroid server phone** (via HomeDroid's Tailscale module)
   - Your **daily phone**, **tablet**, and **laptop**
2. In Tailscale admin console → **DNS**, make sure **MagicDNS** and **HTTPS Certificates** are enabled.
3. On your HomeDroid server phone (or via HomeDroid's Tailscale Serve UI), expose local port `3000` over HTTPS:
   ```sh
   tailscale serve --bg 3000
   ```
   *(Or map it to a custom HTTPS path/port as desired.)*
4. Open the resulting `https://<phone-name>.<tailnet>.ts.net` URL on your phone, tablet, or laptop!
5. Because it's served over **HTTPS**, Chrome / Edge / Safari will allow **full PWA installation** (*Add to Home Screen* / *Install App*), offline Service Worker caching, and browser notifications.

---

## 3. Auto-Redeploy on Push to `main`

Choose whichever fits your setup:
- **No public exposure (simplest):** Enable **Redeploy when branch changes** in HomeDroid (`v2.0.2+`). HomeDroid polls `main` every ~5 minutes.
- **Instant via GitHub Actions:** Add these secrets in GitHub → **Settings → Secrets and variables → Actions** for [`.github/workflows/deploy-homedroid.yml`](../.github/workflows/deploy-homedroid.yml):
  - `HOMEDROID_URL` — Reachable dashboard URL (no trailing slash)
  - `HOMEDROID_DEPLOY_ID` — `momentum`
  - `HOMEDROID_TOKEN` — One-time deploy token shown by HomeDroid
  - *(Optional variable)* `HOMEDROID_DEPLOY_MODE`: `git` (default) or `artifact` (builds in CI & uploads `dist.tar.gz` — works even on 32-bit ARM phones).

---

## 4. Backups
- In the app: **Sync pill → API & Backup → Export JSON** or **Download .db** (safe live `VACUUM INTO` SQLite snapshot).
- From CLI:
  ```bash
  curl -o momentum-backup.db https://<phone>.ts.net/api/backup/sqlite
  ```
- You can also copy `/root/.momentum-data/momentum.db` directly via HomeDroid's scheduled backups or SFTP.
