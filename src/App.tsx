import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  DEFAULT_HABITS,
  DEFAULT_SETTINGS,
  getTodayDateString,
  calculateStreak,
} from './utils/storage';
import {
  addLocalDays,
  getCurrentTimeHHMM,
  isHabitScheduledOnDate,
  parseLocalDate,
} from './utils/date';
import {
  calculateHabitStrength,
  calculateOverallStrength,
  computeLogTotals,
  getHabitStep,
  getHabitTarget,
  getHabitValueOnLog,
  isHabitCompletedOnLog,
  isHabitSkippedOnLog,
} from './utils/scoring';
import {
  DEFAULT_REMINDER_CONFIG,
  getMeta,
  loadLocalSnapshot,
  putHabit,
  putHabitNote,
  putLog,
  putSettingRecord,
  requestPersistentStorage,
  setMeta,
} from './utils/db';
import { syncEngine } from './utils/syncEngine';
import type { Habit, DayLog, HabitNote, ReminderConfig, WinterArcSettings } from './types';
import { Header, type AppTab } from './components/Header';
import { ScoreGauge } from './components/ScoreGauge';
import { HabitCard } from './components/HabitCard';
import { GeminiImportModal } from './components/GeminiImportModal';
import { AddHabitModal } from './components/AddHabitModal';
import { AnalyticsView } from './components/AnalyticsView';
import { ChallengesList } from './components/ChallengesList';
import { MemorableMomentCard } from './components/MemorableMomentCard';
import { ArcCountdownCard } from './components/ArcCountdownCard';
import { KeyboardShortcutsModal } from './components/KeyboardShortcutsModal';
import { AccountSyncModal } from './components/AccountSyncModal';
import { soundManager } from './utils/audio';
import { copyToClipboard } from './utils/clipboard';
import {
  ArrowLeft,
  ArrowRight,
  Share2,
  Check,
  Search,
  Shield,
} from 'lucide-react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export function App() {
  const [todayDate, setTodayDate] = useState<string>(() => getTodayDateString());
  const [selectedDate, setSelectedDate] = useState<string>(() => getTodayDateString());
  const [habits, setHabits] = useState<Habit[]>([]);
  const [logs, setLogs] = useState<Record<string, DayLog>>({});
  const [habitNotes, setHabitNotes] = useState<Record<string, HabitNote>>({});
  const [settings, setSettings] = useState<WinterArcSettings>(DEFAULT_SETTINGS);
  const [reminderConfig, setReminderConfig] = useState<ReminderConfig>(DEFAULT_REMINDER_CONFIG);
  const [isBooted, setIsBooted] = useState(false);
  const [activeTab, setActiveTab] = useState<AppTab>('daily');

  // Filter & Search states for daily checklist
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');

  // Theme & Sound & Layout states
  const [isDarkMode, setIsDarkMode] = useState<boolean>(() => {
    const saved = localStorage.getItem('momentum_dark_mode');
    if (saved !== null) return saved === 'true';
    if (typeof window !== 'undefined') {
      return window.matchMedia('(prefers-color-scheme: dark)').matches;
    }
    return false;
  });
  const [isMuted, setIsMuted] = useState<boolean>(() => soundManager.isSoundMuted());
  const [layoutMode, setLayoutMode] = useState<'mobile' | 'dashboard'>(() => {
    const saved = localStorage.getItem('momentum_layout_mode');
    if (saved === 'mobile' || saved === 'dashboard') return saved;
    return typeof window !== 'undefined' && window.innerWidth >= 768 ? 'dashboard' : 'mobile';
  });

  // Modal states
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [editingHabit, setEditingHabit] = useState<Habit | null>(null);
  const [isShortcutsOpen, setIsShortcutsOpen] = useState(false);
  const [isAccountModalOpen, setIsAccountModalOpen] = useState(false);
  const [copiedShare, setCopiedShare] = useState(false);

  // PWA install prompt
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);

  const firedBrowserRemindersRef = useRef<Set<string>>(new Set());

  const reloadFromDb = useCallback(async () => {
    const snap = await loadLocalSnapshot();
    setHabits(snap.habits);
    setLogs(snap.logs);
    setHabitNotes(snap.habitNotes);
    setSettings(snap.settings);
    setReminderConfig(snap.reminderConfig);
    return snap;
  }, []);

  // Boot: IndexedDB -> Sync with SQLite server -> seed defaults ONLY if completely new everywhere
  useEffect(() => {
    let active = true;
    requestPersistentStorage().catch(() => {});

    (async () => {
      try {
        await reloadFromDb();
        await syncEngine.syncNow();
        const afterSync = await loadLocalSnapshot();
        const alreadySeeded = await getMeta('defaultsSeeded');

        if (afterSync.habits.length === 0 && !alreadySeeded) {
          const now = new Date().toISOString();
          for (const h of DEFAULT_HABITS) {
            await putHabit({ ...h, createdAt: now, updatedAt: now, deletedAt: null }, true);
          }
          await putSettingRecord('app', { ...DEFAULT_SETTINGS, startDate: getTodayDateString(), endDate: addLocalDays(getTodayDateString(), 90), updatedAt: now }, true);
          await setMeta('defaultsSeeded', now);
          syncEngine.scheduleSync(100);
          if (active) await reloadFromDb();
        } else if (active) {
          if (afterSync.habits.length > 0 && !alreadySeeded) {
            await setMeta('defaultsSeeded', new Date().toISOString());
          }
          setHabits(afterSync.habits);
          setLogs(afterSync.logs);
          setHabitNotes(afterSync.habitNotes);
          setSettings(afterSync.settings);
          setReminderConfig(afterSync.reminderConfig);
        }
      } catch (err) {
        console.warn('[Momentum] IndexedDB boot note:', err);
      } finally {
        if (active) setIsBooted(true);
      }
    })();

    const unsubRemote = syncEngine.onRemoteDataChanged(() => {
      reloadFromDb().catch(() => {});
    });
    syncEngine.start();

    return () => {
      active = false;
      unsubRemote();
      syncEngine.stop();
    };
  }, [reloadFromDb]);

  // Keep todayDate fresh across midnight in local time
  useEffect(() => {
    const id = setInterval(() => {
      const next = getTodayDateString();
      setTodayDate((prev) => {
        if (prev !== next) {
          setSelectedDate((sel) => (sel === prev ? next : sel));
          return next;
        }
        return prev;
      });
    }, 60000);
    return () => clearInterval(id);
  }, []);

  // Capture PWA beforeinstallprompt
  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  // Browser notification reminder ticker (fires when tab is open & permission granted)
  useEffect(() => {
    if (!reminderConfig.browserEnabled || typeof Notification === 'undefined' || Notification.permission !== 'granted') {
      return;
    }
    const tick = () => {
      const today = getTodayDateString();
      const hhmm = getCurrentTimeHHMM();
      const todayLog = logs[today];
      if (todayLog?.isRestDay) return;

      for (const h of habits) {
        if (!h.reminderTime || h.reminderTime !== hhmm) continue;
        if (!isHabitScheduledOnDate(h, today)) continue;
        if (isHabitCompletedOnLog(h, todayLog) || isHabitSkippedOnLog(h.id, todayLog)) continue;

        const key = `${today}:${h.id}`;
        if (firedBrowserRemindersRef.current.has(key)) continue;
        firedBrowserRemindersRef.current.add(key);

        try {
          new Notification(`Momentum: ${h.icon || '⚡'} ${h.name}`, {
            body: h.minimum_resilient || `Worth +${h.points} pts today.`,
            icon: '/icons/icon-192.png',
          });
        } catch {
          // ignore notification errors
        }
      }
    };
    const id = setInterval(tick, 30000);
    tick();
    return () => clearInterval(id);
  }, [reminderConfig.browserEnabled, habits, logs]);

  // Sync dark mode class on document and body
  useEffect(() => {
    if (isDarkMode) {
      document.documentElement.classList.add('dark');
      document.body.classList.add('dark');
      const metaTheme = document.querySelector('meta[name="theme-color"]');
      if (metaTheme) metaTheme.setAttribute('content', '#0c0a09');
    } else {
      document.documentElement.classList.remove('dark');
      document.body.classList.remove('dark');
      const metaTheme = document.querySelector('meta[name="theme-color"]');
      if (metaTheme) metaTheme.setAttribute('content', '#F9F8F5');
    }
    localStorage.setItem('momentum_dark_mode', String(isDarkMode));
  }, [isDarkMode]);

  // Current selected day log (schedule-aware target)
  const currentLog = useMemo<DayLog>(() => {
    const existing = logs[selectedDate];
    if (existing) {
      const totals = computeLogTotals(habits, existing, selectedDate, settings.dailyTargetPoints);
      return { ...existing, ...totals };
    }
    const scheduledTarget = habits
      .filter((h) => isHabitScheduledOnDate(h, selectedDate))
      .reduce((sum, h) => sum + h.points, 0);
    return {
      date: selectedDate,
      completedHabitIds: [],
      progress: {},
      skippedHabitIds: [],
      totalPoints: 0,
      targetPoints: scheduledTarget > 0 ? scheduledTarget : settings.dailyTargetPoints,
      memorableMoment: '',
      isRestDay: false,
    };
  }, [logs, selectedDate, habits, settings.dailyTargetPoints]);

  const streak = useMemo(
    () => calculateStreak(logs, settings.dailyTargetPoints, settings.streakThresholdPercent),
    [logs, settings.dailyTargetPoints, settings.streakThresholdPercent]
  );

  const overallStrength = useMemo(
    () => calculateOverallStrength(habits, logs, todayDate),
    [habits, logs, todayDate]
  );

  const scheduledHabitCount = useMemo(() => {
    const skipped = new Set(currentLog.skippedHabitIds || []);
    return habits.filter((h) => isHabitScheduledOnDate(h, selectedDate) && !skipped.has(h.id)).length;
  }, [habits, selectedDate, currentLog.skippedHabitIds]);

  const persistDayLog = useCallback(
    (draft: Partial<DayLog>, dateStr: string, habitsList: Habit[] = habits) => {
      const now = new Date().toISOString();
      const base = logs[dateStr] || {
        date: dateStr,
        completedHabitIds: [],
        progress: {},
        skippedHabitIds: [],
        totalPoints: 0,
        targetPoints: settings.dailyTargetPoints,
        memorableMoment: '',
        isRestDay: false,
      };
      const merged: Partial<DayLog> = { ...base, ...draft, date: dateStr };
      const totals = computeLogTotals(habitsList, merged, dateStr, settings.dailyTargetPoints);
      const updatedLog: DayLog = {
        ...(merged as DayLog),
        ...totals,
        updatedAt: now,
        deletedAt: null,
      };
      setLogs((prev) => ({ ...prev, [dateStr]: updatedLog }));
      putLog(updatedLog, true)
        .then(() => syncEngine.scheduleSync())
        .catch(() => {});
      return updatedLog;
    },
    [habits, logs, settings.dailyTargetPoints]
  );

  const handleToggleHabit = useCallback(
    (habitId: string) => {
      const habit = habits.find((h) => h.id === habitId);
      if (!habit) return;
      const target = getHabitTarget(habit);
      const currentVal = getHabitValueOnLog(habit, currentLog);
      const nextProgress = { ...(currentLog.progress || {}) };
      nextProgress[habitId] = currentVal >= target ? 0 : target;
      const nextSkipped = (currentLog.skippedHabitIds || []).filter((id) => id !== habitId);
      persistDayLog({ progress: nextProgress, skippedHabitIds: nextSkipped }, selectedDate);
    },
    [habits, currentLog, persistDayLog, selectedDate]
  );

  const handleAdjustValue = useCallback(
    (habitId: string, delta: number) => {
      const habit = habits.find((h) => h.id === habitId);
      if (!habit) return;
      const currentVal = getHabitValueOnLog(habit, currentLog);
      const nextVal = Math.max(0, currentVal + delta);
      const nextProgress = { ...(currentLog.progress || {}), [habitId]: nextVal };
      const nextSkipped = (currentLog.skippedHabitIds || []).filter((id) => id !== habitId);
      persistDayLog({ progress: nextProgress, skippedHabitIds: nextSkipped }, selectedDate);
    },
    [habits, currentLog, persistDayLog, selectedDate]
  );

  const handleToggleSkip = useCallback(
    (habitId: string) => {
      const curSkipped = currentLog.skippedHabitIds || [];
      const isCurrentlySkipped = curSkipped.includes(habitId);
      const nextSkipped = isCurrentlySkipped
        ? curSkipped.filter((id) => id !== habitId)
        : [...curSkipped, habitId];
      persistDayLog({ skippedHabitIds: nextSkipped }, selectedDate);
    },
    [currentLog.skippedHabitIds, persistDayLog, selectedDate]
  );

  const handleSaveHabitNote = useCallback(
    (habitId: string, noteText: string) => {
      const id = `${selectedDate}__${habitId}`;
      const record: HabitNote = {
        id,
        habitId,
        date: selectedDate,
        note: noteText,
        updatedAt: new Date().toISOString(),
        deletedAt: noteText.trim() ? null : new Date().toISOString(),
      };
      setHabitNotes((prev) => {
        const next = { ...prev };
        if (record.deletedAt) delete next[id];
        else next[id] = record;
        return next;
      });
      putHabitNote(record, true)
        .then(() => syncEngine.scheduleSync())
        .catch(() => {});
    },
    [selectedDate]
  );

  const handleToggleRestDay = () => {
    persistDayLog({ isRestDay: !currentLog.isRestDay }, selectedDate);
  };

  const handleSaveMemorableMoment = (momentText: string) => {
    persistDayLog({ memorableMoment: momentText }, selectedDate);
  };

  // Create OR Edit habit cleanly with synced target recomputation
  const handleSaveHabit = (savedHabit: Habit, isEdit: boolean) => {
    const now = new Date().toISOString();
    const stamped: Habit = { ...savedHabit, updatedAt: now, deletedAt: null };
    const updatedHabits = isEdit
      ? habits.map((h) => (h.id === stamped.id ? stamped : h))
      : [stamped, ...habits];

    setHabits(updatedHabits);
    const newTarget = updatedHabits.reduce((sum, h) => sum + h.points, 0);
    const updatedSettings: WinterArcSettings = { ...settings, dailyTargetPoints: newTarget, updatedAt: now };
    setSettings(updatedSettings);

    Promise.all([
      putHabit(stamped, true),
      putSettingRecord('app', updatedSettings as unknown as Record<string, unknown>, true),
    ])
      .then(() => {
        persistDayLog({}, selectedDate, updatedHabits);
      })
      .catch(() => {});
    setEditingHabit(null);
  };

  // Fixed stale-state delete: soft-delete tombstone + atomic recomputation of daily log & targetPoints
  const handleDeleteHabit = (habitId: string) => {
    const targetHabit = habits.find((h) => h.id === habitId);
    if (!targetHabit) return;

    const now = new Date().toISOString();
    const tombstone: Habit = { ...targetHabit, updatedAt: now, deletedAt: now };
    const updatedHabits = habits.filter((h) => h.id !== habitId);

    setHabits(updatedHabits);
    const newTarget = updatedHabits.reduce((sum, h) => sum + h.points, 0);
    const updatedSettings: WinterArcSettings = { ...settings, dailyTargetPoints: newTarget, updatedAt: now };
    setSettings(updatedSettings);

    // Strip deleted habit from current day log cleanly without stale closures
    const nextProgress = { ...(currentLog.progress || {}) };
    delete nextProgress[habitId];
    const nextCompleted = currentLog.completedHabitIds.filter((id) => id !== habitId);
    const nextSkipped = (currentLog.skippedHabitIds || []).filter((id) => id !== habitId);
    persistDayLog(
      {
        progress: nextProgress,
        completedHabitIds: nextCompleted,
        skippedHabitIds: nextSkipped,
      },
      selectedDate,
      updatedHabits
    );

    Promise.all([
      putHabit(tombstone, true),
      putSettingRecord('app', updatedSettings as unknown as Record<string, unknown>, true),
    ])
      .then(() => syncEngine.scheduleSync())
      .catch(() => {});
  };

  const handleImportHabits = async (importedHabits: Habit[], importedLogs?: Record<string, DayLog>) => {
    const now = new Date().toISOString();
    const stampedHabits = importedHabits.map((h) => ({ ...h, updatedAt: now, deletedAt: null }));
    for (const h of stampedHabits) {
      await putHabit(h, true);
    }
    if (importedLogs) {
      for (const l of Object.values(importedLogs)) {
        await putLog({ ...l, updatedAt: now, deletedAt: null }, true);
      }
    }
    const totalPoints = stampedHabits.reduce((acc, h) => acc + h.points, 0);
    const updatedSettings: WinterArcSettings = { ...settings, dailyTargetPoints: totalPoints, updatedAt: now };
    await putSettingRecord('app', updatedSettings as unknown as Record<string, unknown>, true);
    await reloadFromDb();
    syncEngine.scheduleSync(100);
  };

  const handleSaveReminderConfig = (cfg: ReminderConfig) => {
    const stamped = { ...cfg, updatedAt: new Date().toISOString() };
    setReminderConfig(stamped);
    putSettingRecord('reminderConfig', stamped as unknown as Record<string, unknown>, true)
      .then(() => syncEngine.scheduleSync(150))
      .catch(() => {});
  };

  const handleImportSnapshot = async (snap: {
    habits?: Habit[];
    logs?: Record<string, DayLog>;
    habitNotes?: HabitNote[];
    settings?: WinterArcSettings;
  }) => {
    const now = new Date().toISOString();
    if (snap.habits) {
      for (const h of snap.habits) {
        await putHabit({ ...h, updatedAt: h.updatedAt || now, deletedAt: h.deletedAt ?? null }, true);
      }
    }
    if (snap.logs) {
      for (const l of Object.values(snap.logs)) {
        await putLog({ ...l, updatedAt: l.updatedAt || now, deletedAt: l.deletedAt ?? null }, true);
      }
    }
    if (snap.habitNotes) {
      for (const n of snap.habitNotes) {
        await putHabitNote({ ...n, updatedAt: n.updatedAt || now, deletedAt: n.deletedAt ?? null }, true);
      }
    }
    if (snap.settings) {
      await putSettingRecord('app', { ...snap.settings, updatedAt: snap.settings.updatedAt || now } as unknown as Record<string, unknown>, true);
    }
    await reloadFromDb();
    syncEngine.scheduleSync(100);
  };

  const handleInstallPwa = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    await installPrompt.userChoice;
    setInstallPrompt(null);
  };

  // Date shifting strictly in local time
  const shiftDate = useCallback(
    (deltaDays: number) => {
      setSelectedDate((cur) => addLocalDays(cur, deltaDays));
    },
    []
  );

  const isToday = selectedDate === todayDate;

  const handleToggleDarkMode = useCallback(() => {
    setIsDarkMode((prev) => !prev);
  }, []);

  const handleToggleSound = useCallback(() => {
    setIsMuted(soundManager.toggleMute());
  }, []);

  const handleToggleLayoutMode = useCallback(() => {
    setLayoutMode((prev) => {
      const next = prev === 'dashboard' ? 'mobile' : 'dashboard';
      localStorage.setItem('momentum_layout_mode', next);
      return next;
    });
  }, []);

  const categories = useMemo(() => {
    return ['All', ...Array.from(new Set(habits.map((h) => h.category)))];
  }, [habits]);

  const filteredDailyHabits = useMemo(() => {
    return habits
      .filter((h) => {
        const matchesCat = selectedCategory === 'All' || h.category === selectedCategory;
        const matchesSearch =
          searchQuery.trim() === '' ||
          h.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
          h.category.toLowerCase().includes(searchQuery.toLowerCase());
        return matchesCat && matchesSearch;
      })
      .sort((a, b) => {
        const sa = isHabitScheduledOnDate(a, selectedDate) ? 0 : 1;
        const sb = isHabitScheduledOnDate(b, selectedDate) ? 0 : 1;
        return sa - sb;
      });
  }, [habits, selectedCategory, searchQuery, selectedDate]);

  // Global Keyboard Shortcuts handler
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.shiftKey && (e.key === 'A' || e.key === 'a' || e.key === 'S' || e.key === 's')) {
        e.preventDefault();
        setIsAccountModalOpen((prev) => !prev);
        return;
      }

      const targetTag = (e.target as HTMLElement)?.tagName?.toLowerCase();
      if (targetTag === 'input' || targetTag === 'textarea' || targetTag === 'select') return;

      if (e.key === 'Escape') {
        setIsImportOpen(false);
        setIsAddOpen(false);
        setEditingHabit(null);
        setIsShortcutsOpen(false);
        setIsAccountModalOpen(false);
        return;
      }
      if (e.key === '?') { e.preventDefault(); setIsShortcutsOpen(true); return; }
      if (e.key === 's' || e.key === 'S') { e.preventDefault(); handleToggleSound(); return; }
      if (e.key === 'd' || e.key === 'D') { e.preventDefault(); handleToggleDarkMode(); return; }
      if (e.key === 'v' || e.key === 'V') { e.preventDefault(); handleToggleLayoutMode(); return; }
      if (e.key === 'n' || e.key === 'N') { e.preventDefault(); setEditingHabit(null); setIsAddOpen(true); return; }
      if (e.key === 'i' || e.key === 'I') { e.preventDefault(); setIsImportOpen(true); return; }
      if (e.key === 't' || e.key === 'T') { e.preventDefault(); setSelectedDate(todayDate); return; }
      if (e.key === 'ArrowLeft' || e.key === 'j' || e.key === 'J') { e.preventDefault(); shiftDate(-1); return; }
      if (e.key === 'ArrowRight' || e.key === 'k' || e.key === 'K') { e.preventDefault(); shiftDate(1); return; }

      if (/^[1-9]$/.test(e.key) && activeTab === 'daily') {
        const index = parseInt(e.key, 10) - 1;
        if (index < filteredDailyHabits.length) {
          e.preventDefault();
          const h = filteredDailyHabits[index];
          if (h.kind === 'counter' || h.kind === 'numeric') {
            handleAdjustValue(h.id, getHabitStep(h));
          } else {
            handleToggleHabit(h.id);
          }
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    todayDate,
    shiftDate,
    handleToggleSound,
    handleToggleDarkMode,
    handleToggleLayoutMode,
    filteredDailyHabits,
    handleToggleHabit,
    handleAdjustValue,
    activeTab,
  ]);

  // Last 7 days strictly in local time
  const past7Days = useMemo(() => {
    return Array.from({ length: 7 }, (_, i) => {
      const dStr = addLocalDays(todayDate, -(6 - i));
      const d = parseLocalDate(dStr);
      const log = logs[dStr];
      const completedCount = log?.completedHabitIds.length || 0;
      const target = log && log.targetPoints > 0 ? log.targetPoints : settings.dailyTargetPoints;
      const isTargetMet =
        Boolean(log?.isRestDay) ||
        (target > 0 && (log?.totalPoints || 0) >= target * (settings.streakThresholdPercent / 100));
      return {
        date: dStr,
        dayName: ['S', 'M', 'T', 'W', 'T', 'F', 'S'][d.getDay()],
        completedCount,
        isTargetMet,
        isRestDay: log?.isRestDay,
        isCurrentSelected: dStr === selectedDate,
      };
    });
  }, [todayDate, logs, selectedDate, settings.dailyTargetPoints, settings.streakThresholdPercent]);

  const handleShareStreak = () => {
    const shareText = `🔥 ${streak}-day streak • ${overallStrength}% habit strength • ${currentLog.totalPoints}/${currentLog.targetPoints} pts on Momentum!`;
    if (navigator.share) {
      navigator.share({ title: 'Momentum Streak', text: shareText }).catch(() => {});
    } else {
      copyToClipboard(shareText).then((copied) => {
        if (copied) {
          setCopiedShare(true);
          setTimeout(() => setCopiedShare(false), 2000);
        }
      });
    }
  };

  const isFullDashboard = layoutMode === 'dashboard';

  return (
    <div className="h-full w-full sm:min-h-screen bg-[#ECE7DF] dark:bg-stone-950 sm:p-4 flex items-center justify-center font-sans antialiased selection:bg-rose-200 dark:selection:bg-rose-900 transition-colors overflow-hidden">
      <div
        className={`w-full ${
          isFullDashboard ? 'max-w-5xl' : 'max-w-[440px]'
        } bg-[#F9F8F5] dark:bg-stone-900 h-full sm:h-auto sm:min-h-[890px] sm:rounded-[48px] sm:shadow-2xl overflow-hidden flex flex-col justify-between border border-stone-200/50 dark:border-stone-800 transition-colors`}
        style={{
          paddingBottom: 'max(calc(env(safe-area-inset-bottom, 0px) + 8px), 14px)',
        }}
      >
        <Header
          currentDate={todayDate}
          selectedDate={selectedDate}
          streak={streak}
          onOpenImport={() => setIsImportOpen(true)}
          onOpenAdd={() => {
            setEditingHabit(null);
            setIsAddOpen(true);
          }}
          activeTab={activeTab}
          setActiveTab={setActiveTab}
          onSelectDate={setSelectedDate}
          isDarkMode={isDarkMode}
          onToggleDarkMode={handleToggleDarkMode}
          isMuted={isMuted}
          onToggleSound={handleToggleSound}
          layoutMode={layoutMode}
          onToggleLayoutMode={handleToggleLayoutMode}
          onOpenShortcuts={() => setIsShortcutsOpen(true)}
          onOpenAccountModal={() => setIsAccountModalOpen(true)}
        />

        <main className="w-full px-4 sm:px-6 flex-1 space-y-4 pt-4 pb-4 overflow-y-auto smooth-momentum-scroll">
          {!isBooted ? (
            <div className="py-20 text-center text-xs font-semibold text-stone-400">
              Loading your habits from IndexedDB...
            </div>
          ) : (
            <>
              {activeTab === 'daily' && (
                <div className="space-y-4 tab-content-enter">
                  {/* Date Switcher Bar */}
                  <div className="flex items-center justify-between px-1 text-xs text-stone-500 dark:text-stone-400">
                    <button
                      onClick={() => shiftDate(-1)}
                      className="flex items-center gap-1 hover:text-stone-900 dark:hover:text-stone-100 p-1.5 rounded-xl hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors active-tactile"
                      title="Previous Day (← / J)"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      <span>Prev</span>
                    </button>

                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-stone-700 dark:text-stone-300">
                        {selectedDate}
                      </span>
                      {currentLog.isRestDay && (
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300 font-bold flex items-center gap-1">
                          <Shield className="w-3 h-3" /> Rest Day
                        </span>
                      )}
                      {!isToday && (
                        <button
                          onClick={() => setSelectedDate(todayDate)}
                          className="text-[10px] text-stone-900 dark:text-stone-100 underline font-bold"
                          title="Jump back to Today (T)"
                        >
                          (Today)
                        </button>
                      )}
                    </div>

                    <button
                      onClick={() => shiftDate(1)}
                      className="flex items-center gap-1 hover:text-stone-900 dark:hover:text-stone-100 p-1.5 rounded-xl hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors active-tactile"
                      title="Next Day (→ / K)"
                    >
                      <span>Next</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div
                    className={
                      isFullDashboard
                        ? 'grid grid-cols-1 lg:grid-cols-12 gap-5 items-start'
                        : 'space-y-4'
                    }
                  >
                    <div className={isFullDashboard ? 'lg:col-span-7 space-y-4' : 'space-y-4'}>
                      {habits.length > 4 && (
                        <div className="space-y-2">
                          <div className="relative">
                            <Search className="w-3.5 h-3.5 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                            <input
                              type="text"
                              value={searchQuery}
                              onChange={(e) => setSearchQuery(e.target.value)}
                              placeholder="Filter today's habits..."
                              className="w-full bg-white dark:bg-stone-850 border border-stone-200/80 dark:border-stone-700/80 rounded-2xl pl-8.5 pr-4 py-2 text-xs text-stone-800 dark:text-stone-200 placeholder-stone-400 focus:outline-none focus:border-stone-400 transition-colors shadow-xs"
                            />
                            {searchQuery && (
                              <button
                                onClick={() => setSearchQuery('')}
                                className="absolute right-3 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-600 text-xs"
                              >
                                ×
                              </button>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar px-0.5">
                            {categories.map((cat) => (
                              <button
                                key={cat}
                                onClick={() => setSelectedCategory(cat)}
                                className={`px-2.5 py-1 rounded-full text-[11px] font-semibold whitespace-nowrap transition-colors active-tactile ${
                                  selectedCategory === cat
                                    ? 'bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900 shadow-xs'
                                    : 'bg-white dark:bg-stone-800/80 text-stone-600 dark:text-stone-400 border border-stone-200/80 dark:border-stone-700 hover:bg-stone-50 dark:hover:bg-stone-700'
                                }`}
                              >
                                {cat}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      <div className="space-y-2.5">
                        {filteredDailyHabits.length === 0 ? (
                          <div className="p-8 rounded-3xl bg-white dark:bg-stone-900 border border-dashed border-stone-200 dark:border-stone-800 text-center space-y-2 shadow-card">
                            <p className="text-xs text-stone-500">
                              {habits.length === 0
                                ? 'No habits created yet. Tap + or Import to start your journey.'
                                : 'No habits match your active filter.'}
                            </p>
                          </div>
                        ) : (
                          filteredDailyHabits.map((habit, idx) => (
                            <HabitCard
                              key={habit.id}
                              habit={habit}
                              isDone={isHabitCompletedOnLog(habit, currentLog)}
                              isSkipped={isHabitSkippedOnLog(habit.id, currentLog)}
                              isScheduled={isHabitScheduledOnDate(habit, selectedDate)}
                              currentValue={getHabitValueOnLog(habit, currentLog)}
                              strength={calculateHabitStrength(habit, logs, todayDate)}
                              note={habitNotes[`${selectedDate}__${habit.id}`]?.note || ''}
                              onToggle={handleToggleHabit}
                              onAdjustValue={handleAdjustValue}
                              onToggleSkip={handleToggleSkip}
                              onSaveNote={handleSaveHabitNote}
                              onEdit={(h) => {
                                setEditingHabit(h);
                                setIsAddOpen(true);
                              }}
                              onDelete={handleDeleteHabit}
                              shortcutKey={idx + 1}
                            />
                          ))
                        )}
                      </div>

                      <MemorableMomentCard
                        key={selectedDate}
                        date={selectedDate}
                        isToday={isToday}
                        memorableMoment={currentLog.memorableMoment}
                        onSaveMoment={handleSaveMemorableMoment}
                      />
                    </div>

                    <div className={isFullDashboard ? 'lg:col-span-5 space-y-4' : 'space-y-4'}>
                      <ScoreGauge
                        earnedPoints={currentLog.totalPoints}
                        targetPoints={currentLog.targetPoints}
                        totalHabits={scheduledHabitCount}
                        completedHabits={currentLog.completedHabitIds.length}
                        overallStrength={overallStrength}
                      />

                      <section className="bg-white dark:bg-stone-900 rounded-3xl p-5 shadow-card border border-stone-200/80 dark:border-stone-800 transition-colors">
                        <div className="flex items-center justify-between mb-3">
                          <h3 className="text-[14px] font-bold text-stone-900 dark:text-stone-100">Last 7 Days Record</h3>
                          <span className="text-xs font-semibold text-stone-500 dark:text-stone-400">
                            {past7Days.filter((d) => d.isTargetMet).length} of 7 met
                          </span>
                        </div>
                        <div className="grid grid-cols-7 gap-2 items-center text-center">
                          {past7Days.map((dItem) => (
                            <div key={dItem.date} className="flex flex-col items-center space-y-1.5">
                              <span
                                className={`text-[11px] font-medium ${
                                  dItem.isCurrentSelected
                                    ? 'text-stone-900 dark:text-stone-100 font-bold'
                                    : 'text-stone-400'
                                }`}
                              >
                                {dItem.dayName}
                              </span>
                              <button
                                onClick={() => setSelectedDate(dItem.date)}
                                className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors active-tactile ${
                                  dItem.isRestDay
                                    ? 'bg-sky-100 dark:bg-sky-900/50 text-sky-700 dark:text-sky-300'
                                    : dItem.isTargetMet
                                      ? 'bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900 shadow-xs'
                                      : 'bg-stone-200/80 dark:bg-stone-800 text-stone-400'
                                } ${
                                  dItem.isCurrentSelected
                                    ? 'ring-2 ring-stone-900 dark:ring-stone-100 ring-offset-2'
                                    : ''
                                }`}
                                title={`${dItem.date}: ${dItem.completedCount} habits${dItem.isRestDay ? ' (Rest Day)' : ''}`}
                              >
                                {dItem.isTargetMet ? (
                                  <svg className="w-3.5 h-3.5 stroke-[3]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path d="M5 13l4 4L19 7" strokeLinecap="round" strokeLinejoin="round" />
                                  </svg>
                                ) : null}
                              </button>
                            </div>
                          ))}
                        </div>
                      </section>

                      <ArcCountdownCard
                        selectedDate={selectedDate}
                        settings={settings}
                        isRestDay={currentLog.isRestDay}
                        onToggleRestDay={handleToggleRestDay}
                      />

                      <div className="pt-1">
                        <button
                          onClick={handleShareStreak}
                          className="w-full bg-[#18181B] dark:bg-stone-100 dark:text-stone-900 hover:bg-black dark:hover:bg-white active-tactile text-white font-medium py-3.5 px-6 rounded-full flex items-center justify-center space-x-2 shadow-lg"
                          type="button"
                        >
                          <span className="text-sm font-semibold tracking-wide">
                            {copiedShare ? 'Copied Streak Text!' : 'Share your streak'}
                          </span>
                          {copiedShare ? (
                            <Check className="w-4 h-4 text-emerald-400 dark:text-emerald-600" />
                          ) : (
                            <Share2 className="w-4 h-4 text-stone-300 dark:text-stone-600" />
                          )}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {activeTab === 'challenges' && (
                <ChallengesList
                  habits={habits}
                  logs={logs}
                  todayDate={todayDate}
                  onOpenAdd={() => {
                    setEditingHabit(null);
                    setIsAddOpen(true);
                  }}
                  onEditHabit={(h) => {
                    setEditingHabit(h);
                    setIsAddOpen(true);
                  }}
                  onDeleteHabit={handleDeleteHabit}
                />
              )}

              {activeTab === 'progress' && (
                <AnalyticsView
                  logs={logs}
                  habits={habits}
                  settings={settings}
                  streak={streak}
                  todayDate={todayDate}
                  onSelectDate={(d) => {
                    setSelectedDate(d);
                    setActiveTab('daily');
                  }}
                  selectedDate={selectedDate}
                />
              )}
            </>
          )}
        </main>

        {/* Modals */}
        <GeminiImportModal
          isOpen={isImportOpen}
          onClose={() => setIsImportOpen(false)}
          onImportHabits={handleImportHabits}
        />

        <AddHabitModal
          isOpen={isAddOpen}
          onClose={() => {
            setIsAddOpen(false);
            setEditingHabit(null);
          }}
          onSaveHabit={handleSaveHabit}
          editingHabit={editingHabit}
        />

        <KeyboardShortcutsModal
          isOpen={isShortcutsOpen}
          onClose={() => setIsShortcutsOpen(false)}
        />

        <AccountSyncModal
          isOpen={isAccountModalOpen}
          onClose={() => setIsAccountModalOpen(false)}
          habits={habits}
          logs={logs}
          habitNotes={habitNotes}
          settings={settings}
          reminderConfig={reminderConfig}
          canInstallPwa={Boolean(installPrompt)}
          onInstallPwa={handleInstallPwa}
          onSaveReminderConfig={handleSaveReminderConfig}
          onImportSnapshot={handleImportSnapshot}
          onReloadFromDb={async () => { await reloadFromDb(); }}
        />
      </div>
    </div>
  );
}

export default App;
