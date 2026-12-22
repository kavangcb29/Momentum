import type { DayLog, Habit, HabitNote, SyncDeltaPayload } from '../types';
import {
  applyRemoteDelta,
  getMeta,
  getOutboxEntries,
  removeOutboxIds,
  setMeta,
  type OutboxEntry,
} from './db';

export type SyncState = 'synced' | 'syncing' | 'pending' | 'offline' | 'auth_error' | 'error';

export interface SyncStatus {
  state: SyncState;
  engine: 'sqlite' | 'json' | null;
  pendingCount: number;
  lastSyncedAt: string | null;
  liveConnected: boolean;
  errorMessage: string | null;
  serverUrl: string;
  authRequired: boolean;
}

export interface ServerConfig {
  /** Leave empty to use same origin (recommended on HomeDroid / Tailscale HTTPS). */
  serverUrl: string;
  /** Optional bearer token matching MOMENTUM_API_TOKEN env var on the server. */
  apiToken: string;
}

const SERVER_CONFIG_KEY = 'momentum_server_config';

export function getServerConfig(): ServerConfig {
  try {
    const raw = localStorage.getItem(SERVER_CONFIG_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        serverUrl: typeof parsed.serverUrl === 'string' ? parsed.serverUrl.trim().replace(/\/+$/, '') : '',
        apiToken: typeof parsed.apiToken === 'string' ? parsed.apiToken.trim() : '',
      };
    }
  } catch {
    // ignore
  }
  return { serverUrl: '', apiToken: '' };
}

export function saveServerConfig(cfg: ServerConfig): void {
  try {
    localStorage.setItem(
      SERVER_CONFIG_KEY,
      JSON.stringify({
        serverUrl: cfg.serverUrl.trim().replace(/\/+$/, ''),
        apiToken: cfg.apiToken.trim(),
      })
    );
  } catch {
    // ignore
  }
}

function coalesceOutbox(entries: OutboxEntry[]): { payload: SyncDeltaPayload; ids: number[] } {
  const habits = new Map<string, Habit>();
  const logs = new Map<string, DayLog>();
  const habitNotes = new Map<string, HabitNote>();
  const settings: Record<string, unknown> = {};
  const ids: number[] = [];

  for (const e of entries) {
    if (typeof e.id === 'number') ids.push(e.id);
    if (e.entity === 'habit') habits.set(e.key, e.payload as unknown as Habit);
    else if (e.entity === 'log') logs.set(e.key, e.payload as unknown as DayLog);
    else if (e.entity === 'habitNote') habitNotes.set(e.key, e.payload as unknown as HabitNote);
    else if (e.entity === 'setting') settings[e.key] = e.payload;
  }

  return {
    ids,
    payload: {
      habits: Array.from(habits.values()),
      logs: Array.from(logs.values()),
      habitNotes: Array.from(habitNotes.values()),
      settings,
    },
  };
}

class SyncEngine {
  private status: SyncStatus = {
    state: 'offline',
    engine: null,
    pendingCount: 0,
    lastSyncedAt: null,
    liveConnected: false,
    errorMessage: null,
    serverUrl: getServerConfig().serverUrl,
    authRequired: false,
  };
  private listeners = new Set<(status: SyncStatus) => void>();
  private dataChangeListeners = new Set<() => void>();
  private eventSource: EventSource | null = null;
  private syncInFlight: Promise<boolean> | null = null;
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private started = false;

  public getStatus(): SyncStatus {
    return { ...this.status };
  }

  public onStatusChange(cb: (status: SyncStatus) => void): () => void {
    this.listeners.add(cb);
    cb(this.getStatus());
    return () => this.listeners.delete(cb);
  }

  public onRemoteDataChanged(cb: () => void): () => void {
    this.dataChangeListeners.add(cb);
    return () => this.dataChangeListeners.delete(cb);
  }

  private emitStatus(patch: Partial<SyncStatus>) {
    this.status = { ...this.status, ...patch };
    const snap = this.getStatus();
    for (const cb of this.listeners) {
      try {
        cb(snap);
      } catch (e) {
        console.error(e);
      }
    }
  }

  private emitRemoteDataChanged() {
    for (const cb of this.dataChangeListeners) {
      try {
        cb();
      } catch (e) {
        console.error(e);
      }
    }
  }

  private buildUrl(pathname: string, params?: Record<string, string>): string {
    const cfg = getServerConfig();
    const base = cfg.serverUrl || (typeof window !== 'undefined' ? window.location.origin : '');
    const url = new URL(pathname, base || 'http://localhost');
    if (params) {
      for (const [k, v] of Object.entries(params)) {
        if (v) url.searchParams.set(k, v);
      }
    }
    return url.toString();
  }

  private authHeaders(extra: Record<string, string> = {}): Record<string, string> {
    const cfg = getServerConfig();
    const headers: Record<string, string> = { ...extra };
    if (cfg.apiToken) {
      headers.Authorization = `Bearer ${cfg.apiToken}`;
    }
    return headers;
  }

  public start(): void {
    if (this.started || typeof window === 'undefined') return;
    this.started = true;

    window.addEventListener('online', this.handleOnline);
    window.addEventListener('offline', this.handleOffline);
    document.addEventListener('visibilitychange', this.handleVisibility);

    this.connectEvents();
    this.pollTimer = setInterval(() => {
      if (document.visibilityState === 'visible' && navigator.onLine) {
        this.syncNow().catch(() => {});
      }
    }, 30000);
  }

  public stop(): void {
    if (!this.started || typeof window === 'undefined') return;
    this.started = false;
    window.removeEventListener('online', this.handleOnline);
    window.removeEventListener('offline', this.handleOffline);
    document.removeEventListener('visibilitychange', this.handleVisibility);
    if (this.pollTimer) clearInterval(this.pollTimer);
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    this.disconnectEvents();
  }

  public reconfigure(cfg: ServerConfig): void {
    saveServerConfig(cfg);
    this.emitStatus({ serverUrl: cfg.serverUrl.trim().replace(/\/+$/, ''), errorMessage: null });
    this.disconnectEvents();
    this.connectEvents();
    this.syncNow().catch(() => {});
  }

  public scheduleSync(delayMs = 450): void {
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    this.refreshPendingCount().catch(() => {});
    this.debounceTimer = setTimeout(() => {
      this.syncNow().catch(() => {});
    }, delayMs);
  }

  private handleOnline = () => {
    this.connectEvents();
    this.syncNow().catch(() => {});
  };

  private handleOffline = () => {
    this.disconnectEvents();
    this.emitStatus({ state: 'offline', liveConnected: false });
  };

  private handleVisibility = () => {
    if (document.visibilityState === 'visible' && navigator.onLine) {
      if (!this.eventSource) this.connectEvents();
      this.syncNow().catch(() => {});
    }
  };

  private disconnectEvents(): void {
    if (this.eventSource) {
      this.eventSource.close();
      this.eventSource = null;
    }
    this.emitStatus({ liveConnected: false });
  }

  private connectEvents(): void {
    if (typeof EventSource === 'undefined' || typeof navigator === 'undefined' || !navigator.onLine) return;
    this.disconnectEvents();

    const cfg = getServerConfig();
    const url = this.buildUrl('/api/events', cfg.apiToken ? { token: cfg.apiToken } : undefined);

    try {
      const es = new EventSource(url);
      es.addEventListener('ready', (ev) => {
        let engine: SyncStatus['engine'] = this.status.engine;
        try {
          const parsed = JSON.parse((ev as MessageEvent).data);
          if (parsed.engine === 'sqlite' || parsed.engine === 'json') engine = parsed.engine;
        } catch {
          // ignore
        }
        this.emitStatus({ liveConnected: true, engine });
      });
      es.addEventListener('sync', () => {
        this.syncNow(true).catch(() => {});
      });
      es.onerror = () => {
        this.emitStatus({ liveConnected: false });
      };
      this.eventSource = es;
    } catch {
      this.emitStatus({ liveConnected: false });
    }
  }

  private async refreshPendingCount(): Promise<number> {
    try {
      const entries = await getOutboxEntries();
      const count = entries.length;
      if (count !== this.status.pendingCount) {
        this.emitStatus({
          pendingCount: count,
          state: this.status.state === 'syncing' ? 'syncing' : count > 0 ? 'pending' : this.status.state,
        });
      }
      return count;
    } catch {
      return 0;
    }
  }

  /** Flushes local IndexedDB outbox to server and pulls remote delta changes. Returns true if remote changed local DB. */
  public async syncNow(forceNotify = false): Promise<boolean> {
    if (this.syncInFlight) return this.syncInFlight;

    this.syncInFlight = (async () => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        const pendingCount = await this.refreshPendingCount();
        this.emitStatus({ state: 'offline', pendingCount, liveConnected: false });
        return false;
      }

      this.emitStatus({ state: 'syncing', errorMessage: null });

      try {
        // 1. Check health first (detects whether API is available, e.g., static-only preview or Capacitor offline).
        const healthRes = await fetch(this.buildUrl('/api/health'), {
          method: 'GET',
          headers: this.authHeaders(),
        });
        if (!healthRes.ok) {
          throw new Error(`Health check HTTP ${healthRes.status}`);
        }
        const health = await healthRes.json();
        const engine = health.engine === 'sqlite' || health.engine === 'json' ? health.engine : null;
        const authRequired = Boolean(health.authRequired);

        // 2. Flush queued local mutations to server.
        const pending = await getOutboxEntries();
        if (pending.length > 0) {
          const { payload, ids } = coalesceOutbox(pending);
          const pushRes = await fetch(this.buildUrl('/api/sync'), {
            method: 'POST',
            headers: this.authHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify(payload),
          });
          if (pushRes.status === 401) {
            this.emitStatus({
              state: 'auth_error',
              engine,
              authRequired: true,
              pendingCount: pending.length,
              errorMessage: 'API token required or invalid.',
            });
            return false;
          }
          if (!pushRes.ok) {
            throw new Error(`Push failed (HTTP ${pushRes.status})`);
          }
          await removeOutboxIds(ids);
        }

        // 3. Pull remote changes since last pull cursor.
        const lastPull = (await getMeta('lastPullAt')) || '';
        const pullRes = await fetch(
          this.buildUrl('/api/sync', lastPull ? { since: lastPull } : undefined),
          {
            method: 'GET',
            headers: this.authHeaders(),
          }
        );
        if (pullRes.status === 401) {
          const rem = await this.refreshPendingCount();
          this.emitStatus({
            state: 'auth_error',
            engine,
            authRequired: true,
            pendingCount: rem,
            errorMessage: 'API token required or invalid.',
          });
          return false;
        }
        if (!pullRes.ok) {
          throw new Error(`Pull failed (HTTP ${pullRes.status})`);
        }
        const remote = await pullRes.json();
        const merged = await applyRemoteDelta({
          habits: remote.habits,
          logs: remote.logs,
          habitNotes: remote.habitNotes,
          settings: remote.settings,
        });

        if (remote.serverTime) {
          await setMeta('lastPullAt', remote.serverTime);
        }

        const remainingPending = await this.refreshPendingCount();
        this.emitStatus({
          state: remainingPending > 0 ? 'pending' : 'synced',
          engine,
          authRequired,
          pendingCount: remainingPending,
          lastSyncedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          errorMessage: null,
        });

        if (merged > 0 || forceNotify) {
          this.emitRemoteDataChanged();
        }
        return merged > 0;
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        const pendingCount = await this.refreshPendingCount();
        const isOfflineError = /failed to fetch|networkerror|load failed/i.test(msg);
        this.emitStatus({
          state: isOfflineError ? (pendingCount > 0 ? 'pending' : 'offline') : 'error',
          pendingCount,
          errorMessage: isOfflineError ? 'Offline — changes saved safely in IndexedDB.' : msg,
        });
        return false;
      } finally {
        this.syncInFlight = null;
      }
    })();

    return this.syncInFlight;
  }

  public getDownloadUrl(pathname: string): string {
    const cfg = getServerConfig();
    return this.buildUrl(pathname, cfg.apiToken ? { token: cfg.apiToken } : undefined);
  }

  public async testWebhookReminder(): Promise<{ ok: boolean; error?: string }> {
    try {
      const res = await fetch(this.buildUrl('/api/reminders/test'), {
        method: 'POST',
        headers: this.authHeaders({ 'Content-Type': 'application/json' }),
      });
      const data = await res.json();
      if (!res.ok) return { ok: false, error: data.error || `HTTP ${res.status}` };
      return { ok: true };
    } catch (err: unknown) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }
}

export const syncEngine = new SyncEngine();
