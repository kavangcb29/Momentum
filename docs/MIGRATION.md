# Migrating Momentum Off HomeDroid

Momentum stores all data in a **single portable SQLite database** (`~/.momentum-data/momentum.db`) and offers one-click JSON export/import (`/api/export`, `/api/import`). When you're ready to move to stronger hosting, pick any path below.

---

## Path 1: Cloudflare Workers + Cloudflare D1 (SQLite)

Cloudflare D1 is managed serverless SQLite — **your exact Momentum table schema transfers almost verbatim**:

1. Export your current data via **API & Backup → Export JSON** (or `GET /api/export`).
2. Create a D1 database:
   ```bash
   npx wrangler d1 create momentum-db
   ```
3. Apply the schema from `docs/ARCHITECTURE.md` (`habits`, `day_logs`, `habit_notes`, `settings`, `meta`).
4. Host `dist/` on **Cloudflare Pages** (or Workers Static Assets) and port the `/api/sync`, `/api/today`, `/api/habits/:id/check`, `/api/export`, and `/api/import` handlers from `scripts/serve.mjs` into a Worker bound to `env.DB`.
   - Protect the Worker with **Cloudflare Access** or `MOMENTUM_API_TOKEN` secret.
   - Replace SSE (`/api/events`) with either Durable Objects WebSockets or the client's existing 30s background poll (already built into `src/utils/syncEngine.ts`!).
5. On each device, POST your exported JSON to `/api/import` — or simply let the first online device sync its IndexedDB snapshot up.

---

## Path 2: Any Linux VPS / Docker / Raspberry Pi

1. Copy `~/.momentum-data/momentum.db` to the new server (e.g., `/data/momentum/momentum.db`).
2. Run Node 22.5+ (or Node 24/26):
   ```bash
   git clone https://github.com/kavangcb29/Momentum.git
   cd Momentum
   npm ci && npm run build
   DATA_DIR=/data/momentum PORT=3000 MOMENTUM_API_TOKEN=change-me node scripts/serve.mjs
   ```
3. Put Caddy, Nginx, Tailscale Serve, or Cloudflare Tunnel in front for HTTPS.
4. On any standalone APK clients, update **Sync → Server URL** to the new URL.

---

## Path 3: PocketBase

If you later want built-in multi-user auth, OAuth logins, and a web admin UI:

1. Create PocketBase collections matching the 4 logical tables: `habits`, `day_logs`, `habit_notes`, `settings` (with `updatedAt` and `deletedAt` fields).
2. Import your `GET /api/export` JSON into PocketBase via its REST API or admin UI.
3. Add a `PocketBaseAdapter` implementing the same pull/push/subscribe contract used by `src/utils/syncEngine.ts` (PocketBase Realtime SSE replaces `/api/events`).

---

## Zero-Data-Loss Checklist Before Switching Servers
1. Open Momentum on each active device while online and wait for the header pill to show **Synced** (`0` queued edits).
2. Download **both** `Export JSON` and `Download .db` from **API & Backup**.
3. Bring up the new server, import the backup, and verify `GET /api/health` counts match.
