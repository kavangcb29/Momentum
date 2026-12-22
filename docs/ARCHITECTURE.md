# Momentum Architecture

Momentum is a **local-first, offline-capable Progressive Web App (PWA)** backed by a portable, zero-dependency **SQLite HTTP + SSE API** built into `scripts/serve.mjs`. It runs lightly on an Android phone via **HomeDroid** over **Tailscale HTTPS** today, and can migrate cleanly to **Cloudflare Workers + D1**, **PocketBase**, or a **VPS / Docker** server later.

---

## System Overview

```mermaid
flowchart LR
  subgraph Devices["Phones, Tablets, Laptops (PWA)"]
    UI["React 19 + Tailwind v4 UI"]
    SW["Service Worker (sw.js)\nApp Shell Cache"]
    IDB["IndexedDB (momentum_db)\nhabits / logs / habitNotes / settings / outbox"]
    SYNC["SyncEngine\nOutbox + LWW + Tombstones + SSE"]
    UI --> IDB
    UI --> SYNC
    SW -.-> UI
    SYNC <--> IDB
  end

  TS["Tailscale HTTPS (Serve)\nor Cloudflare Tunnel later"]

  subgraph Server["HomeDroid / Node.js Server (scripts/serve.mjs)"]
    HTTP["HTTP Static + REST API + SSE (/api/events)"]
    REM["Reminder Scheduler\n(60s tick -> ntfy / Discord / HTTP)"]
    DB["node:sqlite WAL\n(~/.momentum-data/momentum.db)"]
    HTTP --> DB
    REM --> DB
  end

  SYNC <-->|"GET/POST /api/sync\nGET /api/events (SSE)"| TS
  TS <--> HTTP
  AUTO["Tasker / iOS Shortcuts / curl"] -->|"POST /api/habits/:id/check"| TS
```

---

## Why Built-In SQLite API Instead of Firebase or PocketBase Right Now?

| Option | Pros | Trade-offs |
| :--- | :--- | :--- |
| **Built-in `node:sqlite` API** *(Current)* | Runs inside your single HomeDroid `node` deployment, zero extra services/ports, zero native npm builds, Alpine 3.25 ships Node 26 with `node:sqlite` built in, portable SQL schema matches Cloudflare D1 | Single-server by default (solved on clients by IndexedDB offline outbox) |
| **PocketBase** | Single Go binary with SQLite + Auth + Admin UI + SSE realtime | Not in HomeDroid's built-in module catalog; requires running a second service alongside the frontend |
| **Firebase (Spark)** | Free tier (50k reads / 20k writes / day, 1 GB), managed uptime even if phone is off | External Google project setup, config keys per device, vendor lock-in |

Because the frontend isolates all sync calls inside `src/utils/syncEngine.ts` using a minimal delta contract (`/api/sync` + `/api/events`), swapping the backend later never requires rewriting the UI.

---

## Data Persistence & Safety

### Client Storage (`src/utils/db.ts` — IndexedDB)
- Database: `momentum_db` (v1)
- Object stores:
  - `habits` (key: `id`)
  - `logs` (key: `date`, local `YYYY-MM-DD`)
  - `habitNotes` (key: `${date}__${habitId}`)
  - `settings` (key: `app` | `reminderConfig`)
  - `outbox` (auto-increment queue of unsynced local mutations)
  - `meta` (`migratedFromLocalStorage`, `defaultsSeeded`, `lastPullAt`)
- Requests `navigator.storage.persist()` so browsers avoid evicting stored habits.
- Automatically migrates legacy `localStorage` keys (`momentum_habits_v5`, `momentum_logs_v1`, `momentum_settings_v2`) once without clobbering newer IndexedDB records.

### Server Storage (`scripts/db.mjs` — SQLite WAL)
- Stored **outside** the Git checkout at **`~/.momentum-data/momentum.db`** (override via `DATA_DIR`).
  - Why? HomeDroid's Git redeploy runs `git clean -fdx -e node_modules -e .venv`, which would wipe anything inside `/srv/momentum/`.
- Uses Node's built-in `node:sqlite` (`DatabaseSync`) with `WAL` mode, `synchronous = NORMAL`, and `busy_timeout = 5000`.
- Automatically falls back to atomic JSON (`momentum.json`) only if run on an older Node binary without `node:sqlite`.

### SQLite Schema

```sql
CREATE TABLE IF NOT EXISTS habits (
  id TEXT PRIMARY KEY,
  data TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS day_logs (
  date TEXT PRIMARY KEY,
  data TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS habit_notes (
  id TEXT PRIMARY KEY,
  habit_id TEXT NOT NULL,
  date TEXT NOT NULL,
  note TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_habit_notes_date ON habit_notes(date);
CREATE INDEX IF NOT EXISTS idx_habit_notes_habit ON habit_notes(habit_id);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  data TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
```

---

## Synchronization Protocol (LWW + Tombstones + Outbox + SSE)

1. **Instant local writes:** Every edit (toggle, stepper increment, skip, note, habit create/edit/delete, rest day, reflection) writes immediately to IndexedDB and appends a mutation record to `outbox`.
2. **Coalesced push (`POST /api/sync`):** When online, `SyncEngine` collapses duplicate outbox mutations per entity key and sends only changed records.
3. **Per-record conflict resolution:** Both server and client accept an incoming record if `incoming.updatedAt >= existing.updatedAt` (Last-Write-Wins at the record level, never overwriting the entire database).
4. **Soft deletes (`deletedAt`):** Deleting a habit writes a tombstone (`deletedAt = ISO timestamp`) so other devices remove it on sync instead of resurrecting it.
5. **Delta pull (`GET /api/sync?since=<serverTime>`):** Clients fetch only records changed since `lastPullAt`.
6. **Live push (`GET /api/events`):** Server broadcasts an SSE `sync` event after any write or automation check-in; every open phone/tablet/laptop tab immediately pulls the delta.
7. **Calendar dates vs sync timestamps:**
   - All user-facing calendar days (`date`, `startDate`, `endDate`, streaks, 7-day dots, 35-day heatmap) strictly use **local time** (`src/utils/date.ts` → `YYYY-MM-DD`).
   - Only machine ordering timestamps (`updatedAt`, `deletedAt`, `serverTime`) use ISO-8601 UTC strings.

---

## Habit Engine & Scoring (`src/utils/scoring.ts`)

### Tracking Modes
- **`binary`** — Standard yes/no completion checkbox.
- **`counter`** — Discrete daily count (e.g., Career Points `0/3 pts`, `+1` / `-1`).
- **`numeric`** — Measured daily quantity (e.g., Protein `80 g` in `+10` steps, Study `90 min` in `+15` steps). Partial progress awards proportional rounded points; hitting `>= target` marks the habit complete.

### Schedule & Skip Semantics
- Habits with `scheduled_days` (e.g., `["Mon", "Tue", "Thu", "Fri"]`) are highlighted as **"Off today"** on other weekdays and excluded from that day's required `targetPoints`.
- Marking a habit **Skipped** (or turning on a full **Rest Day**) freezes your Habit Strength Score and protects your streak instead of penalizing you.

### Habit Strength Score (0–100%, Loop-inspired)
Inspired by Loop Habit Tracker (`iSoron/uhabits`), each habit computes an exponentially smoothed score over the past 60 local days:

$$k = 0.5^{1 / 13} \approx 0.9481$$

$$S_t = S_{t-1} \cdot k + r_t \cdot (1 - k)$$

where $r_t \in [0, 1]$ is the habit's completion ratio on day $t$.
- Half-life ≈ **13 days**: ~14 consistent days ≈ `52%`, ~30 days ≈ `80%`, ~60 days ≈ `96%`.
- One missed day after a strong run drops strength by only ~`5%` instead of wiping progress to `0`.
- Rest days, skipped days, unscheduled weekdays, and an untouched *today* leave $S_t$ frozen ($S_t = S_{t-1}$).
- **Overall Momentum Strength %** is the points-weighted average across all active habits.

---

## File Map

| Path | Responsibility |
| :--- | :--- |
| `scripts/db.mjs` | Portable SQLite (`node:sqlite`) + atomic JSON fallback storage adapter |
| `scripts/serve.mjs` | Production HTTP server: static `dist/`, REST API, SSE stream, reminder scheduler |
| `public/manifest.webmanifest` | Installable PWA metadata & icons |
| `public/sw.js` | Offline-first app-shell Service Worker (skips `/api/*`) |
| `src/types.ts` | Shared TypeScript interfaces (`Habit`, `DayLog`, `HabitNote`, `ReminderConfig`) |
| `src/utils/date.ts` | Strict local-time `YYYY-MM-DD` & weekday utilities |
| `src/utils/scoring.ts` | Quantified totals, Loop-style Habit Strength %, local streak calculation |
| `src/utils/db.ts` | IndexedDB store, one-time `localStorage` migration, outbox queue, LWW merge |
| `src/utils/syncEngine.ts` | Background push/pull sync manager + live SSE `EventSource` client |
| `src/utils/clipboard.ts` | Safe clipboard copy on HTTPS and plain HTTP LAN origins |
| `src/components/AccountSyncModal.tsx` | Sync status, server override/token, PWA install, reminders, API snippets, backups |
