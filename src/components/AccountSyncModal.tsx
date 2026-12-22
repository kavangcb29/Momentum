import React, { useEffect, useState } from 'react';
import {
  X,
  Database,
  RefreshCw,
  Check,
  AlertCircle,
  Bell,
  Download,
  Upload,
  RotateCcw,
  Terminal,
  Copy,
  Smartphone,
  Send,
  ShieldCheck,
} from 'lucide-react';
import type { DayLog, Habit, HabitNote, ReminderConfig, WinterArcSettings } from '../types';
import {
  getServerConfig,
  syncEngine,
  type SyncStatus,
} from '../utils/syncEngine';
import { copyToClipboard } from '../utils/clipboard';
import { getTodayDateString } from '../utils/date';
import { clearAllLocalData } from '../utils/db';

interface AccountSyncModalProps {
  isOpen: boolean;
  onClose: () => void;
  habits: Habit[];
  logs: Record<string, DayLog>;
  habitNotes: Record<string, HabitNote>;
  settings: WinterArcSettings;
  reminderConfig: ReminderConfig;
  canInstallPwa: boolean;
  onInstallPwa: () => void;
  onSaveReminderConfig: (cfg: ReminderConfig) => void;
  onImportSnapshot: (snap: {
    habits?: Habit[];
    logs?: Record<string, DayLog>;
    habitNotes?: HabitNote[];
    settings?: WinterArcSettings;
  }) => void;
  onReloadFromDb: () => Promise<void>;
}

const COMMON_TIMEZONES = [
  'Asia/Kolkata',
  'UTC',
  'Asia/Dubai',
  'Asia/Singapore',
  'Europe/London',
  'America/New_York',
  'America/Los_Angeles',
];

export const AccountSyncModal: React.FC<AccountSyncModalProps> = ({
  isOpen,
  onClose,
  habits,
  logs,
  habitNotes,
  settings,
  reminderConfig,
  canInstallPwa,
  onInstallPwa,
  onSaveReminderConfig,
  onImportSnapshot,
  onReloadFromDb,
}) => {
  const [activeTab, setActiveTab] = useState<'sync' | 'reminders' | 'automation'>('sync');
  const [syncStatus, setSyncStatus] = useState<SyncStatus>(() => syncEngine.getStatus());

  const initialServer = getServerConfig();
  const [serverUrl, setServerUrl] = useState(initialServer.serverUrl);
  const [apiToken, setApiToken] = useState(initialServer.apiToken);

  const [browserNotifs, setBrowserNotifs] = useState(reminderConfig.browserEnabled);
  const [webhookUrl, setWebhookUrl] = useState(reminderConfig.webhookUrl || '');
  const [timezone, setTimezone] = useState(reminderConfig.timezone || 'Asia/Kolkata');

  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [copiedCmd, setCopiedCmd] = useState<string | null>(null);

  useEffect(() => {
    return syncEngine.onStatusChange(setSyncStatus);
  }, []);

  const [prevOpen, setPrevOpen] = useState(isOpen);
  if (isOpen !== prevOpen) {
    setPrevOpen(isOpen);
    if (isOpen) {
      const cfg = getServerConfig();
      setServerUrl(cfg.serverUrl);
      setApiToken(cfg.apiToken);
      setBrowserNotifs(reminderConfig.browserEnabled);
      setWebhookUrl(reminderConfig.webhookUrl || '');
      setTimezone(reminderConfig.timezone || 'Asia/Kolkata');
      setErrorMsg('');
      setFeedback('');
    }
  }

  if (!isOpen) return null;

  const flash = (msg: string) => {
    setFeedback(msg);
    setErrorMsg('');
    setTimeout(() => setFeedback(''), 3500);
  };

  const handleManualSync = async () => {
    setBusy(true);
    setErrorMsg('');
    try {
      await syncEngine.syncNow(true);
      await onReloadFromDb();
      flash('Sync complete!');
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSaveServer = () => {
    syncEngine.reconfigure({ serverUrl, apiToken });
    flash('Server settings saved. Reconnecting...');
  };

  const handleToggleBrowserNotifs = async () => {
    if (!browserNotifs) {
      if (typeof Notification === 'undefined') {
        setErrorMsg('This browser does not support Notifications.');
        return;
      }
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') {
        setErrorMsg('Notification permission was denied.');
        return;
      }
      setBrowserNotifs(true);
      flash('Browser reminders enabled while app is open.');
    } else {
      setBrowserNotifs(false);
    }
  };

  const handleSaveReminders = () => {
    if (webhookUrl.trim() && !/^https?:\/\//i.test(webhookUrl.trim())) {
      setErrorMsg('Webhook URL must start with http:// or https://');
      return;
    }
    onSaveReminderConfig({
      browserEnabled: browserNotifs,
      webhookUrl: webhookUrl.trim(),
      timezone,
      updatedAt: new Date().toISOString(),
    });
    flash('Reminder settings saved & queued for sync.');
  };

  const handleTestWebhook = async () => {
    setBusy(true);
    setErrorMsg('');
    onSaveReminderConfig({
      browserEnabled: browserNotifs,
      webhookUrl: webhookUrl.trim(),
      timezone,
      updatedAt: new Date().toISOString(),
    });
    await syncEngine.syncNow();
    const res = await syncEngine.testWebhookReminder();
    setBusy(false);
    if (res.ok) {
      flash('Test notification sent!');
    } else {
      setErrorMsg(res.error || 'Could not send test notification.');
    }
  };

  const handleExportJson = () => {
    const payload = {
      version: 2,
      exportedAt: new Date().toISOString(),
      habits,
      logs,
      habitNotes: Object.values(habitNotes),
      settings,
      reminderConfig,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `Momentum_Backup_${getTodayDateString()}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    flash('JSON backup downloaded.');
  };

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || '{}'));
        onImportSnapshot({
          habits: Array.isArray(parsed.habits) ? parsed.habits : undefined,
          logs: parsed.logs && typeof parsed.logs === 'object' ? parsed.logs : undefined,
          habitNotes: Array.isArray(parsed.habitNotes) ? parsed.habitNotes : undefined,
          settings: parsed.settings && typeof parsed.settings === 'object' ? parsed.settings : undefined,
        });
        flash('Backup imported & synced!');
      } catch {
        setErrorMsg('Invalid backup JSON file.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleResetLocal = async () => {
    if (!window.confirm('Clear local IndexedDB cache on this device? (Server SQLite data stays safe.)')) {
      return;
    }
    await clearAllLocalData();
    window.location.reload();
  };

  const origin =
    serverUrl.trim().replace(/\/+$/, '') ||
    (typeof window !== 'undefined' ? window.location.origin : 'https://your-phone.ts.net:3000');
  const sampleHabitId = habits[0]?.id || 'h5_career_points';
  const authFlag = apiToken.trim() ? ` -H "Authorization: Bearer ${apiToken.trim()}"` : '';

  const cmdToday = `curl${authFlag} ${origin}/api/today`;
  const cmdCheck = `curl -X POST${authFlag} -H "Content-Type: application/json" -d '{"mode":"inc","delta":1}' ${origin}/api/habits/${sampleHabitId}/check`;

  const copySnippet = async (id: string, text: string) => {
    const ok = await copyToClipboard(text);
    if (ok) {
      setCopiedCmd(id);
      setTimeout(() => setCopiedCmd(null), 1800);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-stone-900/50 backdrop-blur-sm animate-fadeIn">
      <div className="w-full max-w-lg bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-3xl p-6 shadow-2xl max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-stone-100 dark:border-stone-800">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-900/40">
              <Database className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-stone-900 dark:text-stone-100 text-base">
                Sync, Reminders & API
              </h3>
              <p className="text-xs text-stone-400">
                IndexedDB offline cache + HomeDroid SQLite sync
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 rounded-full hover:bg-stone-100 dark:hover:bg-stone-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tabs */}
        <div className="grid grid-cols-3 gap-1 bg-stone-100 dark:bg-stone-800 p-1 rounded-2xl my-3 text-xs">
          {([
            ['sync', 'Sync & Server', <Database key="s" className="w-3.5 h-3.5" />],
            ['reminders', 'Reminders', <Bell key="r" className="w-3.5 h-3.5" />],
            ['automation', 'API & Backup', <Terminal key="a" className="w-3.5 h-3.5" />],
          ] as const).map(([key, label, icon]) => (
            <button
              key={key}
              type="button"
              onClick={() => setActiveTab(key)}
              className={`py-2 rounded-xl font-bold flex items-center justify-center gap-1.5 transition-colors ${
                activeTab === key
                  ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 shadow-xs'
                  : 'text-stone-500 hover:text-stone-800 dark:hover:text-stone-200'
              }`}
            >
              {icon}
              <span>{label}</span>
            </button>
          ))}
        </div>

        {/* Feedback / Error banners */}
        {feedback && (
          <div className="mb-3 px-3 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-xs font-semibold flex items-center gap-2">
            <Check className="w-4 h-4 flex-shrink-0" />
            <span>{feedback}</span>
          </div>
        )}
        {errorMsg && (
          <div className="mb-3 px-3 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-semibold flex items-center gap-2">
            <AlertCircle className="w-4 h-4 flex-shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Body */}
        <div className="overflow-y-auto flex-1 pr-1 space-y-4 smooth-momentum-scroll">
          {activeTab === 'sync' && (
            <>
              {/* Live Status Card */}
              <div className="p-4 rounded-2xl bg-stone-50 dark:bg-stone-800/60 border border-stone-200 dark:border-stone-700 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold text-stone-900 dark:text-stone-100 flex items-center gap-2">
                      <span
                        className={`w-2.5 h-2.5 rounded-full ${
                          syncStatus.state === 'synced'
                            ? 'bg-emerald-500'
                            : syncStatus.state === 'pending'
                              ? 'bg-amber-500'
                              : syncStatus.state === 'syncing'
                                ? 'bg-indigo-500 animate-pulse'
                                : 'bg-stone-400'
                        }`}
                      />
                      <span className="capitalize">{syncStatus.state.replace('_', ' ')}</span>
                      {syncStatus.engine && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-700 uppercase">
                          {syncStatus.engine}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-stone-500 dark:text-stone-400 mt-1">
                      Live updates: {syncStatus.liveConnected ? 'Connected (SSE)' : 'Polling / Offline'} •
                      Queued edits: {syncStatus.pendingCount}
                      {syncStatus.lastSyncedAt ? ` • Last: ${syncStatus.lastSyncedAt}` : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleManualSync}
                    className="px-3.5 py-2 rounded-xl bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900 text-xs font-bold flex items-center gap-1.5 disabled:opacity-50 active-tactile"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${busy || syncStatus.state === 'syncing' ? 'animate-spin' : ''}`} />
                    <span>Sync</span>
                  </button>
                </div>

                {canInstallPwa && (
                  <button
                    type="button"
                    onClick={onInstallPwa}
                    className="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center justify-center gap-2 transition-colors"
                  >
                    <Smartphone className="w-4 h-4" />
                    <span>Install Momentum as an App (PWA)</span>
                  </button>
                )}
              </div>

              {/* Optional Server Override */}
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1">
                    Server URL (Optional)
                  </label>
                  <input
                    type="url"
                    value={serverUrl}
                    onChange={(e) => setServerUrl(e.target.value)}
                    placeholder="Leave blank for current origin (recommended)"
                    className="w-full bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-2xl px-3.5 py-2 text-xs text-stone-800 dark:text-stone-100"
                  />
                  <p className="text-[10px] text-stone-400 mt-1">
                    Only set this if running the standalone Android APK pointed at your Tailscale HTTPS URL.
                  </p>
                </div>

                <div>
                  <label className="flex items-center gap-1.5 text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1">
                    <ShieldCheck className="w-3.5 h-3.5 text-stone-400" />
                    <span>API Token (Optional)</span>
                  </label>
                  <input
                    type="password"
                    value={apiToken}
                    onChange={(e) => setApiToken(e.target.value)}
                    placeholder="Matches MOMENTUM_API_TOKEN env var on HomeDroid"
                    className="w-full bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-2xl px-3.5 py-2 text-xs text-stone-800 dark:text-stone-100"
                  />
                </div>

                <button
                  type="button"
                  onClick={handleSaveServer}
                  className="w-full py-2.5 rounded-2xl bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900 text-xs font-bold active-tactile"
                >
                  Save Connection Settings
                </button>
              </div>
            </>
          )}

          {activeTab === 'reminders' && (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-stone-50 dark:bg-stone-800/60 border border-stone-200 dark:border-stone-700 flex items-center justify-between gap-3">
                <div>
                  <h4 className="text-xs font-bold text-stone-900 dark:text-stone-100">Browser Notifications</h4>
                  <p className="text-[11px] text-stone-500 dark:text-stone-400 mt-0.5">
                    Alerts you at each habit's reminder time while Momentum is open.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleToggleBrowserNotifs}
                  className={`px-3 py-1.5 rounded-full text-xs font-bold border transition-colors ${
                    browserNotifs
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-white dark:bg-stone-900 text-stone-600 dark:text-stone-300 border-stone-300 dark:border-stone-600'
                  }`}
                >
                  {browserNotifs ? 'Enabled' : 'Enable'}
                </button>
              </div>

              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1">
                    Server Webhook URL (ntfy / Discord / HTTP)
                  </label>
                  <input
                    type="url"
                    value={webhookUrl}
                    onChange={(e) => setWebhookUrl(e.target.value)}
                    placeholder="https://ntfy.sh/your-private-topic"
                    className="w-full bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-2xl px-3.5 py-2 text-xs text-stone-800 dark:text-stone-100"
                  />
                  <p className="text-[10px] text-stone-400 mt-1">
                    HomeDroid sends push reminders in the background even when all browsers are closed.
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1">
                    Local Timezone
                  </label>
                  <select
                    value={timezone}
                    onChange={(e) => setTimezone(e.target.value)}
                    className="w-full bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-2xl px-3.5 py-2 text-xs text-stone-800 dark:text-stone-100"
                  >
                    {(COMMON_TIMEZONES.includes(timezone) ? COMMON_TIMEZONES : [timezone, ...COMMON_TIMEZONES]).map((tz) => (
                      <option key={tz} value={tz} className="dark:bg-stone-800">
                        {tz}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleSaveReminders}
                    className="flex-1 py-2.5 rounded-2xl bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900 text-xs font-bold active-tactile"
                  >
                    Save Reminders
                  </button>
                  <button
                    type="button"
                    disabled={busy || !webhookUrl.trim()}
                    onClick={handleTestWebhook}
                    className="px-4 py-2.5 rounded-2xl bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 text-xs font-bold flex items-center gap-1.5 disabled:opacity-40"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Test</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'automation' && (
            <div className="space-y-4">
              {/* Automation Endpoints */}
              <div className="space-y-2">
                <h4 className="text-xs font-bold text-stone-800 dark:text-stone-200">
                  Automation API (Tasker / iOS Shortcuts / curl)
                </h4>
                <div className="p-3 rounded-2xl bg-stone-900 text-stone-100 font-mono text-[10px] space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <span className="break-all">{cmdToday}</span>
                    <button
                      type="button"
                      onClick={() => copySnippet('today', cmdToday)}
                      className="text-stone-400 hover:text-white flex-shrink-0"
                      title="Copy command"
                    >
                      {copiedCmd === 'today' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                  <div className="border-t border-stone-700 pt-2 flex items-start justify-between gap-2">
                    <span className="break-all">{cmdCheck}</span>
                    <button
                      type="button"
                      onClick={() => copySnippet('check', cmdCheck)}
                      className="text-stone-400 hover:text-white flex-shrink-0"
                      title="Copy command"
                    >
                      {copiedCmd === 'check' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>
                <p className="text-[10px] text-stone-400">
                  Full spec in <code className="font-mono">docs/API.md</code> (supports <code className="font-mono">toggle</code>, <code className="font-mono">inc</code>, <code className="font-mono">set</code>, <code className="font-mono">skip</code>, and <code className="font-mono">note</code>).
                </p>
              </div>

              {/* Portable Backups */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={handleExportJson}
                  className="py-2.5 px-3 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-xs font-bold flex items-center justify-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export JSON</span>
                </button>
                <a
                  href={syncEngine.getDownloadUrl('/api/backup/sqlite')}
                  className="py-2.5 px-3 rounded-2xl bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 text-xs font-bold flex items-center justify-center gap-1.5"
                >
                  <Database className="w-3.5 h-3.5" />
                  <span>Download .db</span>
                </a>
                <label className="cursor-pointer py-2.5 px-3 rounded-2xl bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-200 border border-stone-200 dark:border-stone-700 text-xs font-bold flex items-center justify-center gap-1.5">
                  <Upload className="w-3.5 h-3.5" />
                  <span>Import JSON</span>
                  <input type="file" accept="application/json,.json" onChange={handleImportFile} className="hidden" />
                </label>
                <button
                  type="button"
                  onClick={handleResetLocal}
                  className="py-2.5 px-3 rounded-2xl bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-800 text-xs font-bold flex items-center justify-center gap-1.5"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset Cache</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
