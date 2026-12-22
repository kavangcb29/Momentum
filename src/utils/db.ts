import type { DayLog, Habit, HabitNote, ReminderConfig, WinterArcSettings } from '../types';
import { DEFAULT_SETTINGS, readLegacyLocalStorage } from './storage';

const DB_NAME = 'momentum_db';
const DB_VERSION = 1;

export type OutboxEntity = 'habit' | 'log' | 'habitNote' | 'setting';

export interface OutboxEntry {
  id?: number;
  entity: OutboxEntity;
  key: string;
  payload: Habit | DayLog | HabitNote | Record<string, unknown>;
  updatedAt: string;
}

export interface LocalSnapshot {
  habits: Habit[];
  logs: Record<string, DayLog>;
  habitNotes: Record<string, HabitNote>;
  settings: WinterArcSettings;
  reminderConfig: ReminderConfig;
}

export const DEFAULT_REMINDER_CONFIG: ReminderConfig = {
  browserEnabled: false,
  webhookUrl: '',
  timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata',
};

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }

    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('habits')) {
        db.createObjectStore('habits', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('logs')) {
        db.createObjectStore('logs', { keyPath: 'date' });
      }
      if (!db.objectStoreNames.contains('habitNotes')) {
        db.createObjectStore('habitNotes', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('settings')) {
        db.createObjectStore('settings', { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains('outbox')) {
        db.createObjectStore('outbox', { keyPath: 'id', autoIncrement: true });
      }
      if (!db.objectStoreNames.contains('meta')) {
        db.createObjectStore('meta', { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open IndexedDB'));
  });

  return dbPromise;
}

function reqToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

function isNewerOrEqual(incomingIso?: string | null, existingIso?: string | null): boolean {
  if (!existingIso) return true;
  if (!incomingIso) return false;
  return incomingIso >= existingIso;
}

export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
      return await navigator.storage.persist();
    }
  } catch {
    // ignore
  }
  return false;
}

export async function getMeta(key: string): Promise<string | null> {
  const db = await openDb();
  const tx = db.transaction('meta', 'readonly');
  const row = await reqToPromise<{ key: string; value: string } | undefined>(tx.objectStore('meta').get(key));
  return row?.value ?? null;
}

export async function setMeta(key: string, value: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction('meta', 'readwrite');
  tx.objectStore('meta').put({ key, value });
  await txDone(tx);
}

/**
 * Loads all data from IndexedDB. Automatically migrates legacy localStorage data ONCE
 * without overwriting newer IndexedDB entries.
 */
export async function loadLocalSnapshot(): Promise<LocalSnapshot> {
  const db = await openDb();
  const migrated = await getMeta('migratedFromLocalStorage');

  if (!migrated) {
    const legacy = readLegacyLocalStorage();
    if (legacy.hasData) {
      const now = new Date().toISOString();
      const tx = db.transaction(['habits', 'logs', 'settings', 'outbox', 'meta'], 'readwrite');
      const habitStore = tx.objectStore('habits');
      const logStore = tx.objectStore('logs');
      const settingsStore = tx.objectStore('settings');
      const outboxStore = tx.objectStore('outbox');

      for (const h of legacy.habits) {
        const record: Habit = { ...h, updatedAt: h.updatedAt || now, deletedAt: h.deletedAt || null };
        habitStore.put(record);
        outboxStore.add({ entity: 'habit', key: record.id, payload: record, updatedAt: record.updatedAt || now } satisfies OutboxEntry);
      }
      for (const l of Object.values(legacy.logs)) {
        const record: DayLog = { ...l, updatedAt: l.updatedAt || now, deletedAt: l.deletedAt || null };
        logStore.put(record);
        outboxStore.add({ entity: 'log', key: record.date, payload: record, updatedAt: record.updatedAt || now } satisfies OutboxEntry);
      }
      if (legacy.settings) {
        const record: WinterArcSettings = { ...legacy.settings, updatedAt: legacy.settings.updatedAt || now };
        settingsStore.put({ key: 'app', ...record });
        outboxStore.add({ entity: 'setting', key: 'app', payload: record as unknown as Record<string, unknown>, updatedAt: record.updatedAt || now } satisfies OutboxEntry);
      }
      tx.objectStore('meta').put({ key: 'migratedFromLocalStorage', value: now });
      await txDone(tx);
    } else {
      await setMeta('migratedFromLocalStorage', new Date().toISOString());
    }
  }

  const tx = db.transaction(['habits', 'logs', 'habitNotes', 'settings'], 'readonly');
  const rawHabits = await reqToPromise<Habit[]>(tx.objectStore('habits').getAll());
  const rawLogs = await reqToPromise<DayLog[]>(tx.objectStore('logs').getAll());
  const rawNotes = await reqToPromise<HabitNote[]>(tx.objectStore('habitNotes').getAll());
  const appSetting = await reqToPromise<(WinterArcSettings & { key: string }) | undefined>(
    tx.objectStore('settings').get('app')
  );
  const reminderSetting = await reqToPromise<(ReminderConfig & { key: string }) | undefined>(
    tx.objectStore('settings').get('reminderConfig')
  );

  const logs: Record<string, DayLog> = {};
  for (const l of rawLogs) {
    if (!l.deletedAt) logs[l.date] = l;
  }

  const habitNotes: Record<string, HabitNote> = {};
  for (const n of rawNotes) {
    if (!n.deletedAt) habitNotes[n.id] = n;
  }

  const habits = rawHabits
    .filter((h) => !h.deletedAt)
    .sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));

  const settings: WinterArcSettings = appSetting
    ? {
        startDate: appSetting.startDate || DEFAULT_SETTINGS.startDate,
        endDate: appSetting.endDate || DEFAULT_SETTINGS.endDate,
        dailyTargetPoints: appSetting.dailyTargetPoints ?? DEFAULT_SETTINGS.dailyTargetPoints,
        streakThresholdPercent: appSetting.streakThresholdPercent ?? DEFAULT_SETTINGS.streakThresholdPercent,
        userName: appSetting.userName || DEFAULT_SETTINGS.userName,
        theme: appSetting.theme || DEFAULT_SETTINGS.theme,
        updatedAt: appSetting.updatedAt,
      }
    : DEFAULT_SETTINGS;

  const reminderConfig: ReminderConfig = reminderSetting
    ? {
        browserEnabled: Boolean(reminderSetting.browserEnabled),
        webhookUrl: reminderSetting.webhookUrl || '',
        timezone: reminderSetting.timezone || DEFAULT_REMINDER_CONFIG.timezone,
        updatedAt: reminderSetting.updatedAt,
      }
    : DEFAULT_REMINDER_CONFIG;

  return { habits, logs, habitNotes, settings, reminderConfig };
}

export async function putHabit(habit: Habit, queueSync = true): Promise<Habit> {
  const stamped: Habit = {
    ...habit,
    updatedAt: habit.updatedAt || new Date().toISOString(),
    deletedAt: habit.deletedAt ?? null,
  };
  const db = await openDb();
  const tx = db.transaction(queueSync ? ['habits', 'outbox'] : ['habits'], 'readwrite');
  tx.objectStore('habits').put(stamped);
  if (queueSync) {
    tx.objectStore('outbox').add({
      entity: 'habit',
      key: stamped.id,
      payload: stamped,
      updatedAt: stamped.updatedAt || new Date().toISOString(),
    } satisfies OutboxEntry);
  }
  await txDone(tx);
  return stamped;
}

export async function putLog(log: DayLog, queueSync = true): Promise<DayLog> {
  const stamped: DayLog = {
    ...log,
    updatedAt: log.updatedAt || new Date().toISOString(),
    deletedAt: log.deletedAt ?? null,
  };
  const db = await openDb();
  const tx = db.transaction(queueSync ? ['logs', 'outbox'] : ['logs'], 'readwrite');
  tx.objectStore('logs').put(stamped);
  if (queueSync) {
    tx.objectStore('outbox').add({
      entity: 'log',
      key: stamped.date,
      payload: stamped,
      updatedAt: stamped.updatedAt || new Date().toISOString(),
    } satisfies OutboxEntry);
  }
  await txDone(tx);
  return stamped;
}

export async function putHabitNote(note: HabitNote, queueSync = true): Promise<HabitNote> {
  const stamped: HabitNote = {
    ...note,
    id: note.id || `${note.date}__${note.habitId}`,
    updatedAt: note.updatedAt || new Date().toISOString(),
    deletedAt: note.deletedAt ?? null,
  };
  const db = await openDb();
  const tx = db.transaction(queueSync ? ['habitNotes', 'outbox'] : ['habitNotes'], 'readwrite');
  tx.objectStore('habitNotes').put(stamped);
  if (queueSync) {
    tx.objectStore('outbox').add({
      entity: 'habitNote',
      key: stamped.id,
      payload: stamped,
      updatedAt: stamped.updatedAt,
    } satisfies OutboxEntry);
  }
  await txDone(tx);
  return stamped;
}

export async function putSettingRecord(key: string, value: Record<string, unknown>, queueSync = true): Promise<void> {
  const stamped = { ...value, updatedAt: (value.updatedAt as string) || new Date().toISOString() };
  const db = await openDb();
  const tx = db.transaction(queueSync ? ['settings', 'outbox'] : ['settings'], 'readwrite');
  tx.objectStore('settings').put({ key, ...stamped });
  if (queueSync) {
    tx.objectStore('outbox').add({
      entity: 'setting',
      key,
      payload: stamped,
      updatedAt: stamped.updatedAt,
    } as OutboxEntry);
  }
  await txDone(tx);
}

export async function getOutboxEntries(): Promise<OutboxEntry[]> {
  const db = await openDb();
  const tx = db.transaction('outbox', 'readonly');
  return reqToPromise<OutboxEntry[]>(tx.objectStore('outbox').getAll());
}

export async function removeOutboxIds(ids: number[]): Promise<void> {
  if (ids.length === 0) return;
  const db = await openDb();
  const tx = db.transaction('outbox', 'readwrite');
  const store = tx.objectStore('outbox');
  for (const id of ids) {
    store.delete(id);
  }
  await txDone(tx);
}

/** Merges server delta records into IndexedDB using per-record LWW (`updatedAt`) + soft-delete tombstones. */
export async function applyRemoteDelta(delta: {
  habits?: Habit[];
  logs?: DayLog[];
  habitNotes?: HabitNote[];
  settings?: Record<string, Record<string, unknown>>;
}): Promise<number> {
  const db = await openDb();
  const tx = db.transaction(['habits', 'logs', 'habitNotes', 'settings'], 'readwrite');
  let merged = 0;

  if (Array.isArray(delta.habits)) {
    const store = tx.objectStore('habits');
    for (const h of delta.habits) {
      if (!h?.id) continue;
      const cur = await reqToPromise<Habit | undefined>(store.get(h.id));
      if (!cur || isNewerOrEqual(h.updatedAt, cur.updatedAt)) {
        store.put(h);
        merged++;
      }
    }
  }

  if (Array.isArray(delta.logs)) {
    const store = tx.objectStore('logs');
    for (const l of delta.logs) {
      if (!l?.date) continue;
      const cur = await reqToPromise<DayLog | undefined>(store.get(l.date));
      if (!cur || isNewerOrEqual(l.updatedAt, cur.updatedAt)) {
        store.put(l);
        merged++;
      }
    }
  }

  if (Array.isArray(delta.habitNotes)) {
    const store = tx.objectStore('habitNotes');
    for (const n of delta.habitNotes) {
      if (!n?.id) continue;
      const cur = await reqToPromise<HabitNote | undefined>(store.get(n.id));
      if (!cur || isNewerOrEqual(n.updatedAt, cur.updatedAt)) {
        store.put(n);
        merged++;
      }
    }
  }

  if (delta.settings && typeof delta.settings === 'object') {
    const store = tx.objectStore('settings');
    for (const [key, value] of Object.entries(delta.settings)) {
      if (!value || typeof value !== 'object') continue;
      const cur = await reqToPromise<{ updatedAt?: string } | undefined>(store.get(key));
      if (!cur || isNewerOrEqual(value.updatedAt as string | undefined, cur.updatedAt)) {
        store.put({ key, ...value });
        merged++;
      }
    }
  }

  await txDone(tx);
  return merged;
}

export async function clearAllLocalData(): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(['habits', 'logs', 'habitNotes', 'settings', 'outbox', 'meta'], 'readwrite');
  tx.objectStore('habits').clear();
  tx.objectStore('logs').clear();
  tx.objectStore('habitNotes').clear();
  tx.objectStore('settings').clear();
  tx.objectStore('outbox').clear();
  tx.objectStore('meta').clear();
  await txDone(tx);
}

export async function countAllRecords(): Promise<number> {
  const db = await openDb();
  const tx = db.transaction(['habits', 'logs'], 'readonly');
  const h = await reqToPromise<number>(tx.objectStore('habits').count());
  const l = await reqToPromise<number>(tx.objectStore('logs').count());
  return h + l;
}
