# Momentum • Local-First Personal Habit Tracker

A fast, ad-free, **local-first Progressive Web App (PWA)** with **IndexedDB offline storage**, a built-in **portable SQLite + SSE sync API**, **Loop-style Habit Strength scoring**, quantified habits (binary / counter / numeric), per-habit daily notes, reminders, and automation webhooks.

Built to run effortlessly on an Android home server (**HomeDroid**) over **Tailscale HTTPS** — and portable to **Cloudflare D1**, **VPS/Docker**, or **PocketBase** whenever you need.

---

## Key Features

- **Offline-first IndexedDB + Outbox Queue:** Instant check-ins even with zero internet; queued edits automatically sync when reconnected.
- **Built-in SQLite Sync API (`node:sqlite`):** Zero native npm dependencies, WAL mode, stored safely outside the Git tree at `~/.momentum-data/momentum.db`.
- **Live Multi-Device Sync (SSE + LWW + Tombstones):** Check off a habit on your phone and see open tablet/laptop tabs update instantly — without stale tabs overwriting newer check-ins or resurrecting deleted habits.
- **Installable PWA:** Manifest, icons, and offline app-shell Service Worker for phone, tablet, and desktop.
- **Strict Local-Time Dates:** Every streak, calendar dot, and 35-day heatmap stays locked to your local day (`YYYY-MM-DD`).
- **Better Habit Engine:**
  - **Binary, Counter, and Numeric habits** (e.g., Career Points `0/3 pts`, Protein `80 g`, Study `90 min`) with inline steppers & partial progress bars.
  - **Habit Editing** and **Schedule-Aware Days** (e.g., Mon/Tue/Thu/Fri Gym Split).
  - **Skip / Rest Days** to freeze momentum safely.
  - **Loop-style Habit Strength Score (0–100%)** alongside your streak counter.
- **Per-Habit Daily Notes:** Log weights/reps, SQL topics, or meal notes inside each habit card.
- **Reminders & Automation API:** Browser notifications, background server reminders via **ntfy / Discord / HTTP webhook**, and REST endpoints for Tasker / iOS Shortcuts / `curl`.

---

## Documentation

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — System diagram, SQLite schema, sync protocol, and Habit Strength math
- [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) — HomeDroid setup, Tailscale HTTPS, backups, and env vars
- [docs/API.md](docs/API.md) — Complete REST, SSE, and Automation API reference (`curl` examples)
- [docs/MIGRATION.md](docs/MIGRATION.md) — Moving to Cloudflare Workers + D1, VPS/Docker, or PocketBase

---

## Local Development

```bash
npm install
npm run dev        # Vite dev server
npm run lint       # oxlint check
npm run build      # TypeScript check + production dist/ build
npm start          # Run production server (dist/ + SQLite API on :4173)
```

---

## Quick Verification Endpoints

- `GET /api/health` — Engine (`sqlite` / `json`), record counts, uptime
- `GET /api/today` — Today's schedule, progress, and points summary
- `POST /api/habits/:id/check` — Toggle, increment, set, skip, or add a note
- `GET /api/export` — Full portable JSON backup
- `GET /api/backup/sqlite` — Safe live SQLite `.db` snapshot
