# Momentum REST, SSE & Automation API

Base URL:
- Local Wi-Fi: `http://192.168.0.17:3000`
- Tailscale HTTPS (recommended): `https://<your-phone>.ts.net:3000` (or served on port `443` via `tailscale serve`)

## Authentication

If the server env var `MOMENTUM_API_TOKEN` is **unset** (typical on a private Tailscale tailnet), all `/api/*` routes are open to callers that can reach the server.

If `MOMENTUM_API_TOKEN` is **set**, every `/api/*` route **except `GET /api/health`** requires the token via any of:
- Header: `Authorization: Bearer <token>`
- Header: `X-API-Key: <token>`
- Query param (for SSE / direct file downloads): `?token=<token>`

Unauthorized requests return `401 {"ok":false,"error":"Unauthorized: missing or invalid API token"}`.

---

## Endpoints

### `GET /api/health` *(public)*
Returns server health, active storage engine (`sqlite` or `json`), and record counts.

```json
{
  "ok": true,
  "service": "momentum",
  "engine": "sqlite",
  "counts": { "habits": 5, "logs": 12, "habitNotes": 4 },
  "authRequired": false,
  "remindersConfigured": false,
  "serverTime": "2026-12-22T09:50:00.000Z",
  "uptimeSec": 342
}
```

### `GET /api/sync?since=<iso>`
Returns changed and soft-deleted (`deletedAt != null`) records strictly newer than `since` (or all records if `since` is omitted).

### `POST /api/sync`
Applies a delta payload using per-record Last-Write-Wins (`updatedAt`) inside a SQLite transaction and broadcasts an SSE `sync` event to all connected devices.

```json
{
  "habits": [],
  "logs": [],
  "habitNotes": [],
  "settings": { "app": { "...": "..." } }
}
```

### `GET /api/events` *(Server-Sent Events)*
Emits:
- `event: ready` on connect (`{ serverTime, engine }`)
- `event: sync` whenever any device or automation updates data
- `event: ping` heartbeat every 25 seconds

### `GET /api/habits`
Returns all active (non-deleted, non-archived) habits.

### `GET /api/today?date=YYYY-MM-DD`
Returns today's (or specified local date's) points, target, completion state, scheduled status, and progress for every active habit.

### `POST /api/habits/:id/check`
Automation endpoint inspired by Beaver Habit Tracker. Updates a habit for today (or a specific `date`), optionally saves a per-habit note, recalculates daily totals, and broadcasts live SSE updates to every open device.

Body fields (all optional):
- `date`: `"YYYY-MM-DD"` (defaults to server's reminder timezone today)
- `mode`: `"toggle"` | `"inc"` | `"set"` | `"skip"` | `"unskip"`
- `delta`: number (used with `mode: "inc"`, defaults to habit's `step`)
- `value`: number (used with `mode: "set"`)
- `note`: string (writes/updates that day's per-habit note)

Examples:

```bash
# Check / toggle a binary habit
curl -X POST -H "Content-Type: application/json" \
  -d '{"mode":"toggle"}' \
  https://your-phone.ts.net/api/habits/h1_digital_sunset/check

# Add +1 career point and attach a note
curl -X POST -H "Content-Type: application/json" \
  -d '{"mode":"inc","delta":1,"note":"Sent referral DM on LinkedIn"}' \
  https://your-phone.ts.net/api/habits/h5_career_points/check

# Set study sprint to 60 minutes
curl -X POST -H "Content-Type: application/json" \
  -d '{"mode":"set","value":60}' \
  https://your-phone.ts.net/api/habits/h4_study_sprint/check

# Skip gym for today without lowering Habit Strength %
curl -X POST -H "Content-Type: application/json" \
  -d '{"mode":"skip"}' \
  https://your-phone.ts.net/api/habits/h2_gym_split/check
```

With `MOMENTUM_API_TOKEN`: add `-H "Authorization: Bearer YOUR_TOKEN"`.

### `GET /api/reminders/config` & `PUT /api/reminders/config`
Reads/updates reminder settings (`browserEnabled`, `webhookUrl`, `timezone`). `GET` masks the full webhook URL.

### `POST /api/reminders/test`
Sends a test notification to the configured `ntfy`, Discord, or generic HTTP webhook URL.

### `GET /api/export`
Downloads a full portable JSON snapshot (`habits`, `logs`, `habitNotes`, `settings`, `reminderConfig`).

### `POST /api/import`
Bulk-merges a JSON snapshot into SQLite using LWW (`updatedAt`) and broadcasts an SSE `sync` event.

### `GET /api/backup/sqlite`
Creates a safe, WAL-consistent live snapshot using SQLite `VACUUM INTO` and downloads `momentum-backup-YYYY-MM-DD.db` (or `.json` if running on the JSON fallback driver).

---

## Integration Ideas
- **Tasker (Android) / HTTP Shortcuts:** Trigger `POST /api/habits/h5_career_points/check` from a home-screen widget or Quick Settings tile.
- **iOS Shortcuts:** Use *Get Contents of URL* (`POST`, JSON body) against your Tailscale HTTPS URL.
- **ntfy reminders:** Subscribe to a private `https://ntfy.sh/<random-topic>` topic on your phone and set that URL in Momentum → **Sync → Reminders → Server Webhook URL**.
