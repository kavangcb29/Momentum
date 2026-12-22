import React, { useState, useEffect } from 'react';
import {
  Flame,
  Sparkles,
  Plus,
  BarChart2,
  CheckCircle2,
  ListChecks,
  Sun,
  Moon,
  Volume2,
  VolumeX,
  LayoutDashboard,
  Smartphone,
  Command,
  Cloud,
  CloudOff,
  RefreshCw,
  AlertCircle,
} from 'lucide-react';
import { syncEngine, type SyncStatus } from '../utils/syncEngine';
import { parseLocalDate } from '../utils/date';

export type AppTab = 'daily' | 'challenges' | 'progress';

interface HeaderProps {
  currentDate: string;
  selectedDate: string;
  streak: number;
  onOpenImport: () => void;
  onOpenAdd: () => void;
  activeTab: AppTab;
  setActiveTab: (tab: AppTab) => void;
  onSelectDate: (date: string) => void;
  isDarkMode: boolean;
  onToggleDarkMode: () => void;
  isMuted: boolean;
  onToggleSound: () => void;
  layoutMode: 'mobile' | 'dashboard';
  onToggleLayoutMode: () => void;
  onOpenShortcuts: () => void;
  onOpenAccountModal: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  currentDate,
  selectedDate,
  streak,
  onOpenImport,
  onOpenAdd,
  activeTab,
  setActiveTab,
  isDarkMode,
  onToggleDarkMode,
  isMuted,
  onToggleSound,
  layoutMode,
  onToggleLayoutMode,
  onOpenShortcuts,
  onOpenAccountModal,
}) => {
  const isToday = selectedDate === currentDate;
  const [syncStatus, setSyncStatus] = useState<SyncStatus>(() => syncEngine.getStatus());

  useEffect(() => {
    return syncEngine.onStatusChange(setSyncStatus);
  }, []);

  const formatDateLabel = (dateStr: string) => {
    const d = parseLocalDate(dateStr);
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', weekday: 'short' });
  };

  const tabs: { key: AppTab; label: string; icon: React.ReactNode }[] = [
    { key: 'daily', label: 'Daily', icon: <CheckCircle2 className="w-4 h-4" /> },
    { key: 'challenges', label: 'Challenges', icon: <ListChecks className="w-4 h-4" /> },
    { key: 'progress', label: 'Progress', icon: <BarChart2 className="w-4 h-4" /> },
  ];

  const pillClasses =
    syncStatus.state === 'synced'
      ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
      : syncStatus.state === 'syncing'
        ? 'bg-indigo-50 dark:bg-indigo-950/40 border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300'
        : syncStatus.state === 'pending'
          ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-700 dark:text-amber-300'
          : syncStatus.state === 'auth_error' || syncStatus.state === 'error'
            ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300'
            : 'bg-stone-100 dark:bg-stone-800 border-stone-200 dark:border-stone-700 text-stone-600 dark:text-stone-300';

  const pillTitle =
    syncStatus.state === 'synced'
      ? `Synced to ${syncStatus.engine === 'sqlite' ? 'SQLite' : 'Server'}${syncStatus.liveConnected ? ' (Live SSE)' : ''} • ${syncStatus.lastSyncedAt || ''}`
      : syncStatus.state === 'syncing'
        ? 'Syncing with server...'
        : syncStatus.state === 'pending'
          ? `${syncStatus.pendingCount} offline change(s) queued`
          : syncStatus.state === 'auth_error'
            ? 'API token required (tap to configure)'
            : syncStatus.errorMessage || 'Offline mode (saved in IndexedDB)';

  return (
    <header
      style={{
        paddingTop: 'max(calc(env(safe-area-inset-top, 0px) + 8px), 14px)',
        transform: 'translateZ(0)',
      }}
      className="sticky top-0 z-30 bg-[#F9F8F5] dark:bg-stone-900 border-b border-stone-200/80 dark:border-stone-800 px-4 pb-2.5 transition-colors select-none"
    >
      <div className={`mx-auto transition-all duration-300 ${layoutMode === 'dashboard' ? 'max-w-5xl' : 'max-w-md'}`}>
        <div className="flex items-center justify-between mb-3 gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={onOpenAccountModal}
              className="text-left group cursor-pointer focus:outline-none flex items-center gap-2 active-tactile min-w-0"
              title="Momentum • Sync, Reminders & Automation Settings"
            >
              <h1 className="text-lg font-black tracking-tight text-stone-900 dark:text-stone-100 flex items-center gap-1.5 select-none truncate">
                Momentum
                <span className="text-xs font-normal text-stone-400 dark:text-stone-500">
                  • {isToday ? 'Today' : formatDateLabel(selectedDate)}
                </span>
              </h1>
            </button>
          </div>

          <div className="flex items-center gap-1 sm:gap-2 flex-shrink-0">
            {/* Live Sync Status Pill */}
            <button
              type="button"
              onClick={onOpenAccountModal}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-xs font-bold transition-colors shadow-xs active-tactile ${pillClasses}`}
              title={pillTitle}
            >
              {syncStatus.state === 'syncing' ? (
                <>
                  <RefreshCw className="w-3 h-3 animate-spin" />
                  <span className="hidden sm:inline text-[11px]">Syncing</span>
                </>
              ) : syncStatus.state === 'synced' ? (
                <>
                  <span className={`w-2 h-2 rounded-full bg-emerald-500 ${syncStatus.liveConnected ? 'animate-pulse' : ''}`} />
                  <span className="hidden sm:inline text-[11px]">
                    {syncStatus.engine === 'sqlite' ? 'Synced' : 'Saved'}
                  </span>
                </>
              ) : syncStatus.state === 'pending' ? (
                <>
                  <Cloud className="w-3.5 h-3.5" />
                  <span className="text-[11px]">{syncStatus.pendingCount}</span>
                </>
              ) : syncStatus.state === 'auth_error' || syncStatus.state === 'error' ? (
                <>
                  <AlertCircle className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline text-[11px]">
                    {syncStatus.state === 'auth_error' ? 'Token' : 'Sync'}
                  </span>
                </>
              ) : (
                <>
                  <CloudOff className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline text-[11px]">Local</span>
                </>
              )}
            </button>

            {/* Streak Badge */}
            <div className="flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-900/60 text-amber-600 dark:text-amber-400 text-xs font-bold shadow-xs">
              <Flame className="w-3.5 h-3.5 fill-amber-500 text-amber-500" />
              <span>{streak}d</span>
            </div>

            {/* Sound Toggle */}
            <button
              onClick={onToggleSound}
              className={`p-2 rounded-full border transition-colors shadow-xs active-tactile ${
                isMuted
                  ? 'bg-stone-100 dark:bg-stone-800 border-stone-200 dark:border-stone-700 text-stone-400'
                  : 'bg-white dark:bg-stone-800 border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-200'
              }`}
              title={isMuted ? 'Unmute Audio Chimes (S)' : 'Mute Audio Chimes (S)'}
            >
              {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>

            {/* Dark / Light Mode Toggle */}
            <button
              onClick={onToggleDarkMode}
              className="p-2 rounded-full bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 text-stone-600 dark:text-stone-300 hover:bg-stone-50 dark:hover:bg-stone-700 transition-colors shadow-xs active-tactile"
              title={isDarkMode ? 'Switch to Warm Light Theme (D)' : 'Switch to Dark Theme (D)'}
            >
              {isDarkMode ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
            </button>

            {/* Desktop Dashboard / Mobile Phone view toggle */}
            <button
              onClick={onToggleLayoutMode}
              className="hidden sm:flex p-2 rounded-full bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 text-stone-600 dark:text-stone-300 hover:bg-stone-50 dark:hover:bg-stone-700 transition-colors shadow-xs active-tactile"
              title={layoutMode === 'dashboard' ? 'Switch to Compact Frame (V)' : 'Switch to Wide Dashboard (V)'}
            >
              {layoutMode === 'dashboard' ? <Smartphone className="w-4 h-4" /> : <LayoutDashboard className="w-4 h-4 text-stone-800 dark:text-stone-200" />}
            </button>

            {/* Keyboard Shortcuts Guide */}
            <button
              onClick={onOpenShortcuts}
              className="hidden md:flex p-2 rounded-full bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 text-stone-500 dark:text-stone-400 hover:text-stone-800 dark:hover:text-stone-200 transition-colors shadow-xs active-tactile"
              title="Keyboard Shortcuts (?)"
            >
              <Command className="w-4 h-4" />
            </button>

            {/* Import */}
            <button
              onClick={onOpenImport}
              className="hidden sm:flex p-2 rounded-full bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 text-stone-600 dark:text-stone-300 hover:bg-stone-50 dark:hover:bg-stone-700 transition-colors shadow-xs active-tactile"
              title="Import from Gemini Notebook (I)"
            >
              <Sparkles className="w-4 h-4 text-amber-500" />
            </button>

            {/* Add Habit */}
            <button
              onClick={onOpenAdd}
              className="p-2 rounded-full bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900 hover:bg-stone-800 dark:hover:bg-white transition-colors shadow-xs active-tactile"
              title="Add Habit (N)"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Three-Tab Navigation */}
        <div className="flex items-center bg-stone-100 dark:bg-stone-800/80 p-1 rounded-2xl text-sm">
          {tabs.map((tab) => (
            <button
              key={tab.key}
              onClick={() => setActiveTab(tab.key)}
              className={`flex-1 py-2 rounded-xl font-semibold flex items-center justify-center gap-1.5 transition-colors duration-150 active-tactile ${
                activeTab === tab.key
                  ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 shadow-sm'
                  : 'text-stone-400 dark:text-stone-500 hover:text-stone-700 dark:hover:text-stone-300'
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
            </button>
          ))}
        </div>
      </div>
    </header>
  );
};
