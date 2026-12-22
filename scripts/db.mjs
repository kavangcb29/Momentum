import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * Portable database layer for Momentum.
 * Uses Node.js built-in `node:sqlite` (Node 22.5+ / Alpine 3.25 Node 26) with zero native npm deps.
 * Falls back cleanly to atomic JSON storage on older Node versions lacking `node:sqlite`.
 *
 * IMPORTANT: DATA_DIR defaults outside the git checkout (`~/.momentum-data`) so HomeDroid's
 * `git clean -fdx` on every redeploy NEVER wipes user data.
 */
export function resolveDataDir() {
  if (process.env.DATA_DIR && process.env.DATA_DIR.trim()) {
    return path.resolve(process.env.DATA_DIR.trim());
  }
  return path.join(os.homedir(), '.momentum-data');
}

function isNewerOrEqual(incomingIso, existingIso) {
  if (!existingIso) return true;
  if (!incomingIso) return false;
  return String(incomingIso) >= String(existingIso);
}

function safeJsonParse(raw, fallback) {
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export async function openMomentumDb() {
  const dataDir = resolveDataDir();
  fs.mkdirSync(dataDir, { recursive: true });

  // Attempt built-in node:sqlite first.
  try {
    const sqlite = await import('node:sqlite');
    if (typeof sqlite.DatabaseSync === 'function') {
      const dbPath = path.join(dataDir, 'momentum.db');
      const db = new sqlite.DatabaseSync(dbPath);
      db.exec('PRAGMA journal_mode = WAL;');
      db.exec('PRAGMA synchronous = NORMAL;');
      db.exec('PRAGMA busy_timeout = 5000;');
      db.exec(`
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
      `);
      return createSqliteAdapter(db, dbPath, dataDir);
    }
  } catch (err) {
    console.warn('[momentum-db] node:sqlite unavailable, falling back to atomic JSON store:', err?.message || err);
  }

  return createJsonAdapter(path.join(dataDir, 'momentum.json'), dataDir);
}

function createSqliteAdapter(db, dbPath, dataDir) {
  const stmts = {
    getHabit: db.prepare('SELECT id, data, updated_at, deleted_at FROM habits WHERE id = ?'),
    upsertHabit: db.prepare(`
      INSERT INTO habits (id, data, updated_at, deleted_at)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        data = excluded.data,
        updated_at = excluded.updated_at,
        deleted_at = excluded.deleted_at
    `),
    allHabits: db.prepare('SELECT id, data, updated_at, deleted_at FROM habits'),
    sinceHabits: db.prepare('SELECT id, data, updated_at, deleted_at FROM habits WHERE updated_at > ?'),

    getLog: db.prepare('SELECT date, data, updated_at, deleted_at FROM day_logs WHERE date = ?'),
    upsertLog: db.prepare(`
      INSERT INTO day_logs (date, data, updated_at, deleted_at)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(date) DO UPDATE SET
        data = excluded.data,
        updated_at = excluded.updated_at,
        deleted_at = excluded.deleted_at
    `),
    allLogs: db.prepare('SELECT date, data, updated_at, deleted_at FROM day_logs'),
    sinceLogs: db.prepare('SELECT date, data, updated_at, deleted_at FROM day_logs WHERE updated_at > ?'),

    getNote: db.prepare('SELECT id, habit_id, date, note, updated_at, deleted_at FROM habit_notes WHERE id = ?'),
    upsertNote: db.prepare(`
      INSERT INTO habit_notes (id, habit_id, date, note, updated_at, deleted_at)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        habit_id = excluded.habit_id,
        date = excluded.date,
        note = excluded.note,
        updated_at = excluded.updated_at,
        deleted_at = excluded.deleted_at
    `),
    allNotes: db.prepare('SELECT id, habit_id, date, note, updated_at, deleted_at FROM habit_notes'),
    sinceNotes: db.prepare('SELECT id, habit_id, date, note, updated_at, deleted_at FROM habit_notes WHERE updated_at > ?'),

    getSetting: db.prepare('SELECT key, data, updated_at FROM settings WHERE key = ?'),
    upsertSetting: db.prepare(`
      INSERT INTO settings (key, data, updated_at)
      VALUES (?, ?, ?)
      ON CONFLICT(key) DO UPDATE SET
        data = excluded.data,
        updated_at = excluded.updated_at
    `),
    allSettings: db.prepare('SELECT key, data, updated_at FROM settings'),
    sinceSettings: db.prepare('SELECT key, data, updated_at FROM settings WHERE updated_at > ?'),

    getMeta: db.prepare('SELECT value FROM meta WHERE key = ?'),
    setMeta: db.prepare(`
      INSERT INTO meta (key, value) VALUES (?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value
    `),

    countActiveHabits: db.prepare('SELECT COUNT(*) AS c FROM habits WHERE deleted_at IS NULL'),
    countActiveLogs: db.prepare('SELECT COUNT(*) AS c FROM day_logs WHERE deleted_at IS NULL'),
    countActiveNotes: db.prepare('SELECT COUNT(*) AS c FROM habit_notes WHERE deleted_at IS NULL'),
  };

  function rowToHabit(r) {
    const parsed = safeJsonParse(r.data, {});
    return {
      ...parsed,
      id: r.id,
      updatedAt: r.updated_at,
      deletedAt: r.deleted_at || null,
    };
  }

  function rowToLog(r) {
    const parsed = safeJsonParse(r.data, {});
    return {
      ...parsed,
      date: r.date,
      updatedAt: r.updated_at,
      deletedAt: r.deleted_at || null,
    };
  }

  function rowToNote(r) {
    return {
      id: r.id,
      habitId: r.habit_id,
      date: r.date,
      note: r.note,
      updatedAt: r.updated_at,
      deletedAt: r.deleted_at || null,
    };
  }

  return {
    engine: 'sqlite',
    dataDir,
    dbPath,

    getHealth() {
      return {
        engine: 'sqlite',
        dbPath,
        counts: {
          habits: Number(stmts.countActiveHabits.get().c),
          logs: Number(stmts.countActiveLogs.get().c),
          habitNotes: Number(stmts.countActiveNotes.get().c),
        },
      };
    },

    pullChanges(since) {
      const hasSince = typeof since === 'string' && since.trim().length > 0;
      const habits = (hasSince ? stmts.sinceHabits.all(since) : stmts.allHabits.all()).map(rowToHabit);
      const logs = (hasSince ? stmts.sinceLogs.all(since) : stmts.allLogs.all()).map(rowToLog);
      const habitNotes = (hasSince ? stmts.sinceNotes.all(since) : stmts.allNotes.all()).map(rowToNote);
      const settingsRows = hasSince ? stmts.sinceSettings.all(since) : stmts.allSettings.all();
      const settings = {};
      for (const row of settingsRows) {
        settings[row.key] = { ...safeJsonParse(row.data, {}), updatedAt: row.updated_at };
      }
      return { habits, logs, habitNotes, settings };
    },

    pushChanges(payload) {
      const now = new Date().toISOString();
      let applied = 0;

      db.exec('BEGIN IMMEDIATE;');
      try {
        if (Array.isArray(payload.habits)) {
          for (const h of payload.habits) {
            if (!h || typeof h.id !== 'string' || !h.id) continue;
            const incomingAt = h.updatedAt || now;
            const existing = stmts.getHabit.get(h.id);
            if (!existing || isNewerOrEqual(incomingAt, existing.updated_at)) {
              const normalized = { ...h, updatedAt: incomingAt, deletedAt: h.deletedAt || null };
              stmts.upsertHabit.run(h.id, JSON.stringify(normalized), incomingAt, normalized.deletedAt);
              applied++;
            }
          }
        }

        if (Array.isArray(payload.logs)) {
          for (const l of payload.logs) {
            if (!l || typeof l.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(l.date)) continue;
            const incomingAt = l.updatedAt || now;
            const existing = stmts.getLog.get(l.date);
            if (!existing || isNewerOrEqual(incomingAt, existing.updated_at)) {
              const normalized = { ...l, updatedAt: incomingAt, deletedAt: l.deletedAt || null };
              stmts.upsertLog.run(l.date, JSON.stringify(normalized), incomingAt, normalized.deletedAt);
              applied++;
            }
          }
        }

        if (Array.isArray(payload.habitNotes)) {
          for (const n of payload.habitNotes) {
            if (!n || typeof n.habitId !== 'string' || typeof n.date !== 'string') continue;
            const id = n.id || `${n.date}__${n.habitId}`;
            const incomingAt = n.updatedAt || now;
            const existing = stmts.getNote.get(id);
            if (!existing || isNewerOrEqual(incomingAt, existing.updated_at)) {
              stmts.upsertNote.run(
                id,
                n.habitId,
                n.date,
                typeof n.note === 'string' ? n.note : '',
                incomingAt,
                n.deletedAt || null
              );
              applied++;
            }
          }
        }

        if (payload.settings && typeof payload.settings === 'object') {
          for (const [key, value] of Object.entries(payload.settings)) {
            if (!value || typeof value !== 'object') continue;
            const incomingAt = value.updatedAt || now;
            const existing = stmts.getSetting.get(key);
            if (!existing || isNewerOrEqual(incomingAt, existing.updated_at)) {
              const normalized = { ...value, updatedAt: incomingAt };
              stmts.upsertSetting.run(key, JSON.stringify(normalized), incomingAt);
              applied++;
            }
          }
        }

        db.exec('COMMIT;');
      } catch (err) {
        db.exec('ROLLBACK;');
        throw err;
      }

      return { applied, serverTime: now };
    },

    getSetting(key) {
      const row = stmts.getSetting.get(key);
      if (!row) return null;
      return { ...safeJsonParse(row.data, {}), updatedAt: row.updated_at };
    },

    setSetting(key, value) {
      const now = value?.updatedAt || new Date().toISOString();
      const normalized = { ...value, updatedAt: now };
      stmts.upsertSetting.run(key, JSON.stringify(normalized), now);
      return normalized;
    },

    getMeta(key) {
      return stmts.getMeta.get(key)?.value ?? null;
    },

    setMeta(key, value) {
      stmts.setMeta.run(key, String(value));
    },

    getActiveHabits() {
      return stmts.allHabits.all().map(rowToHabit).filter((h) => !h.deletedAt && !h.archived);
    },

    getLog(date) {
      const row = stmts.getLog.get(date);
      return row ? rowToLog(row) : null;
    },

    getFullSnapshot() {
      const all = this.pullChanges();
      const logsMap = {};
      for (const l of all.logs) {
        if (!l.deletedAt) logsMap[l.date] = l;
      }
      return {
        version: 2,
        exportedAt: new Date().toISOString(),
        engine: 'sqlite',
        habits: all.habits.filter((h) => !h.deletedAt),
        logs: logsMap,
        habitNotes: all.habitNotes.filter((n) => !n.deletedAt),
        settings: all.settings.app || null,
        reminderConfig: all.settings.reminderConfig || null,
      };
    },

    createBackupFile() {
      const tmpBackup = path.join(dataDir, `momentum-backup-${Date.now()}.db`);
      const escaped = tmpBackup.replace(/'/g, "''");
      db.exec(`VACUUM INTO '${escaped}';`);
      return tmpBackup;
    },

    close() {
      db.close();
    },
  };
}

function createJsonAdapter(filePath, dataDir) {
  let state = {
    habits: {},
    logs: {},
    habitNotes: {},
    settings: {},
    meta: {},
  };

  if (fs.existsSync(filePath)) {
    const parsed = safeJsonParse(fs.readFileSync(filePath, 'utf8'), null);
    if (parsed && typeof parsed === 'object') {
      state = { ...state, ...parsed };
    }
  }

  function flush() {
    const tmp = `${filePath}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf8');
    fs.renameSync(tmp, filePath);
  }

  return {
    engine: 'json',
    dataDir,
    dbPath: filePath,

    getHealth() {
      return {
        engine: 'json',
        dbPath: filePath,
        counts: {
          habits: Object.values(state.habits).filter((h) => !h.deletedAt).length,
          logs: Object.values(state.logs).filter((l) => !l.deletedAt).length,
          habitNotes: Object.values(state.habitNotes).filter((n) => !n.deletedAt).length,
        },
      };
    },

    pullChanges(since) {
      const after = (item) => !since || String(item.updatedAt || '') > since;
      const settings = {};
      for (const [k, v] of Object.entries(state.settings)) {
        if (after(v)) settings[k] = v;
      }
      return {
        habits: Object.values(state.habits).filter(after),
        logs: Object.values(state.logs).filter(after),
        habitNotes: Object.values(state.habitNotes).filter(after),
        settings,
      };
    },

    pushChanges(payload) {
      const now = new Date().toISOString();
      let applied = 0;

      if (Array.isArray(payload.habits)) {
        for (const h of payload.habits) {
          if (!h?.id) continue;
          const incomingAt = h.updatedAt || now;
          const cur = state.habits[h.id];
          if (!cur || isNewerOrEqual(incomingAt, cur.updatedAt)) {
            state.habits[h.id] = { ...h, updatedAt: incomingAt, deletedAt: h.deletedAt || null };
            applied++;
          }
        }
      }

      if (Array.isArray(payload.logs)) {
        for (const l of payload.logs) {
          if (!l?.date || !/^\d{4}-\d{2}-\d{2}$/.test(l.date)) continue;
          const incomingAt = l.updatedAt || now;
          const cur = state.logs[l.date];
          if (!cur || isNewerOrEqual(incomingAt, cur.updatedAt)) {
            state.logs[l.date] = { ...l, updatedAt: incomingAt, deletedAt: l.deletedAt || null };
            applied++;
          }
        }
      }

      if (Array.isArray(payload.habitNotes)) {
        for (const n of payload.habitNotes) {
          if (!n?.habitId || !n?.date) continue;
          const id = n.id || `${n.date}__${n.habitId}`;
          const incomingAt = n.updatedAt || now;
          const cur = state.habitNotes[id];
          if (!cur || isNewerOrEqual(incomingAt, cur.updatedAt)) {
            state.habitNotes[id] = {
              id,
              habitId: n.habitId,
              date: n.date,
              note: typeof n.note === 'string' ? n.note : '',
              updatedAt: incomingAt,
              deletedAt: n.deletedAt || null,
            };
            applied++;
          }
        }
      }

      if (payload.settings && typeof payload.settings === 'object') {
        for (const [key, value] of Object.entries(payload.settings)) {
          if (!value || typeof value !== 'object') continue;
          const incomingAt = value.updatedAt || now;
          const cur = state.settings[key];
          if (!cur || isNewerOrEqual(incomingAt, cur.updatedAt)) {
            state.settings[key] = { ...value, updatedAt: incomingAt };
            applied++;
          }
        }
      }

      if (applied > 0) flush();
      return { applied, serverTime: now };
    },

    getSetting(key) {
      return state.settings[key] || null;
    },

    setSetting(key, value) {
      const normalized = { ...value, updatedAt: value?.updatedAt || new Date().toISOString() };
      state.settings[key] = normalized;
      flush();
      return normalized;
    },

    getMeta(key) {
      return state.meta[key] ?? null;
    },

    setMeta(key, value) {
      state.meta[key] = String(value);
      flush();
    },

    getActiveHabits() {
      return Object.values(state.habits).filter((h) => !h.deletedAt && !h.archived);
    },

    getLog(date) {
      return state.logs[date] || null;
    },

    getFullSnapshot() {
      return {
        version: 2,
        exportedAt: new Date().toISOString(),
        engine: 'json',
        habits: Object.values(state.habits).filter((h) => !h.deletedAt),
        logs: Object.fromEntries(Object.entries(state.logs).filter(([, l]) => !l.deletedAt)),
        habitNotes: Object.values(state.habitNotes).filter((n) => !n.deletedAt),
        settings: state.settings.app || null,
        reminderConfig: state.settings.reminderConfig || null,
      };
    },

    createBackupFile() {
      flush();
      const tmpBackup = path.join(dataDir, `momentum-backup-${Date.now()}.json`);
      fs.copyFileSync(filePath, tmpBackup);
      return tmpBackup;
    },

    close() {},
  };
}
