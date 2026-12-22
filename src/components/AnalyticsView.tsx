import React, { useState, useMemo } from 'react';
import type { DayLog, Habit, WinterArcSettings } from '../types';
import { TrendingUp, Calendar, Download, Bookmark, BookOpen, ChevronRight, Activity } from 'lucide-react';
import { exportToExcelCSV } from '../utils/exportUtils';
import { getLocalDateRange, parseLocalDate } from '../utils/date';
import { calculateHabitStrength, calculateOverallStrength } from '../utils/scoring';

interface AnalyticsViewProps {
  logs: Record<string, DayLog>;
  habits: Habit[];
  settings: WinterArcSettings;
  streak: number;
  todayDate: string;
  onSelectDate: (date: string) => void;
  selectedDate: string;
}

export const AnalyticsView: React.FC<AnalyticsViewProps> = ({
  logs,
  habits,
  settings,
  streak,
  todayDate,
  onSelectDate,
  selectedDate,
}) => {
  const [subTab, setSubTab] = useState<'analytics' | 'journal'>('analytics');

  // Generate last 35 days calendar grid strictly in LOCAL time
  const days = useMemo(() => {
    return getLocalDateRange(todayDate, 35).map((dateStr) => {
      const d = parseLocalDate(dateStr);
      const log = logs[dateStr];
      const pts = log ? log.totalPoints : 0;
      const tgt = log && log.targetPoints > 0 ? log.targetPoints : settings.dailyTargetPoints;
      const pct = log?.isRestDay ? 100 : Math.min(100, Math.round((pts / Math.max(1, tgt)) * 100));

      return {
        dateStr,
        dayNum: d.getDate(),
        points: pts,
        percent: pct,
        isRestDay: Boolean(log?.isRestDay),
      };
    });
  }, [logs, todayDate, settings.dailyTargetPoints]);

  const { totalPointsAllTime, totalDaysLogged, bestDay } = useMemo(() => {
    const logValues = Object.values(logs);
    return {
      totalPointsAllTime: logValues.reduce((acc, l) => acc + l.totalPoints, 0),
      totalDaysLogged: logValues.filter((l) => l.totalPoints > 0 || l.isRestDay).length,
      bestDay: Math.max(0, ...logValues.map((l) => l.totalPoints)),
    };
  }, [logs]);

  const overallStrength = useMemo(
    () => calculateOverallStrength(habits, logs, todayDate),
    [habits, logs, todayDate]
  );

  const habitStrengths = useMemo(() => {
    return habits
      .map((h) => ({
        habit: h,
        strength: calculateHabitStrength(h, logs, todayDate),
      }))
      .sort((a, b) => b.strength - a.strength);
  }, [habits, logs, todayDate]);

  const memorableLogs = useMemo(() => {
    return Object.values(logs)
      .filter((l) => l.memorableMoment && l.memorableMoment.trim().length > 0)
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [logs]);

  return (
    <div className="space-y-4 tab-content-enter">
      {/* Subtab Toggle */}
      <div className="flex items-center justify-between bg-stone-100 dark:bg-stone-800/80 p-1 rounded-2xl transition-colors">
        <div className="flex items-center gap-1 flex-1">
          <button
            onClick={() => setSubTab('analytics')}
            className={`flex-1 py-2 rounded-xl text-xs font-bold transition-colors active-tactile flex items-center justify-center gap-1.5 ${
              subTab === 'analytics'
                ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 shadow-sm'
                : 'text-stone-400 dark:text-stone-500 hover:text-stone-700 dark:hover:text-stone-300'
            }`}
          >
            <TrendingUp className="w-3.5 h-3.5" />
            <span>Metrics & Heatmap</span>
          </button>

          <button
            onClick={() => setSubTab('journal')}
            className={`flex-1 py-2 rounded-xl text-xs font-bold transition-colors active-tactile flex items-center justify-center gap-1.5 ${
              subTab === 'journal'
                ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 shadow-sm'
                : 'text-stone-400 dark:text-stone-500 hover:text-stone-700 dark:hover:text-stone-300'
            }`}
          >
            <Bookmark className="w-3.5 h-3.5" />
            <span>Memories ({memorableLogs.length})</span>
          </button>
        </div>

        <button
          onClick={() => exportToExcelCSV(logs, habits, settings)}
          className="ml-2 px-3 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800 text-xs font-bold flex items-center gap-1 transition-colors active-tactile"
          title="Download Excel / CSV spreadsheet"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Export</span>
        </button>
      </div>

      {subTab === 'analytics' ? (
        <>
          {/* Hero Streak + Strength Card */}
          <section className="bg-streak-gradient rounded-3xl p-6 flex flex-col items-center text-center shadow-soft border border-stone-200/50 dark:border-stone-800">
            <div className="w-full flex items-center justify-center space-x-2 my-2 animate-float">
              <div className="w-11 h-9 -mb-3 scale-95 transition-transform hover:scale-105">
                <svg className="w-full h-full drop-shadow-sm" viewBox="0 0 44 36" fill="none" xmlns="http://www.w3.org/2000/svg">
                  <path d="M11 32C6.02944 32 2 27.9706 2 23C2 18.5 5.5 14.5 10 14.1C11.5 8.5 16.5 4 22.5 4C29.5 4 35 9.5 35 16.5C39 17.5 42 21 42 25.5C42 30 38.5 32 34 32H11Z" fill="#FBAA7A" />
                  <ellipse cx="17" cy="18" rx="1.5" ry="2" fill="#292524" />
                  <ellipse cx="27" cy="18" rx="1.5" ry="2" fill="#292524" />
                  <path d="M20 22C21 23.5 23 23.5 24 22" stroke="#292524" strokeLinecap="round" strokeWidth="1.5" />
                  <circle cx="14" cy="21" r="2" fill="#F472B6" fillOpacity="0.4" />
                  <circle cx="30" cy="21" r="2" fill="#F472B6" fillOpacity="0.4" />
                </svg>
              </div>
              <div className="w-16 h-16 z-10 transition-transform hover:scale-105">
                <svg className="w-full h-full drop-shadow-md" viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
                  <rect x="8" y="14" width="48" height="36" rx="18" fill="#F9A8D4" />
                  <rect x="14" y="8" width="36" height="48" rx="18" fill="#F9A8D4" />
                  <ellipse cx="26" cy="30" rx="2.5" ry="3.5" fill="#1C1917" />
                  <ellipse cx="38" cy="30" rx="2.5" ry="3.5" fill="#1C1917" />
                  <path d="M29.5 36C31 38 33 38 34.5 36" stroke="#1C1917" strokeLinecap="round" strokeWidth="2" />
                  <circle cx="21" cy="34" r="3.2" fill="#FB7185" fillOpacity="0.5" />
                  <circle cx="43" cy="34" r="3.2" fill="#FB7185" fillOpacity="0.5" />
                </svg>
              </div>
              <div className="w-10 h-10 -mb-2 scale-90 transition-transform hover:scale-105">
                <svg className="w-full h-full drop-shadow-sm" viewBox="0 0 40 46" fill="none" xmlns="http://www.w3.org/2000/svg">
                  <rect x="2" y="2" width="36" height="42" rx="18" fill="#A5B4FC" />
                  <ellipse cx="15" cy="22" rx="1.5" ry="2" fill="#1E1B4B" />
                  <ellipse cx="25" cy="22" rx="1.5" ry="2" fill="#1E1B4B" />
                  <path d="M18 26C19 27.5 21 27.5 22 26" stroke="#1E1B4B" strokeLinecap="round" strokeWidth="1.5" />
                  <circle cx="12" cy="25" r="2" fill="#818CF8" fillOpacity="0.6" />
                  <circle cx="28" cy="25" r="2" fill="#818CF8" fillOpacity="0.6" />
                </svg>
              </div>
            </div>

            <div className="mt-2 flex items-center gap-6">
              <div className="flex flex-col items-center">
                <span className="text-[48px] font-bold leading-none tracking-tight text-stone-900 dark:text-stone-100">
                  {streak}
                </span>
                <span className="text-xs font-semibold text-stone-700 dark:text-stone-300 mt-1">
                  day streak
                </span>
              </div>
              <div className="w-px h-12 bg-stone-900/10 dark:bg-white/10" />
              <div className="flex flex-col items-center">
                <span className="text-[48px] font-bold leading-none tracking-tight text-emerald-700 dark:text-emerald-400">
                  {overallStrength}%
                </span>
                <span className="text-xs font-semibold text-stone-700 dark:text-stone-300 mt-1">
                  habit strength
                </span>
              </div>
            </div>
            <p className="text-xs text-stone-600 dark:text-stone-400 mt-3 px-4 leading-relaxed max-w-sm">
              Habit strength uses exponential consistency decay (Loop-style) so occasional skipped or rest days preserve your long-term progress.
            </p>
          </section>

          {/* Overview Stat Cards */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <article className="bg-white dark:bg-stone-900 rounded-3xl p-5 shadow-card border border-stone-100 dark:border-stone-800 flex flex-col justify-between min-h-[96px]">
              <p className="text-3xl font-bold tracking-tight text-stone-900 dark:text-stone-100">{totalDaysLogged}</p>
              <p className="text-xs font-normal text-stone-500 dark:text-stone-400 mt-1">active days</p>
            </article>
            <article className="bg-white dark:bg-stone-900 rounded-3xl p-5 shadow-card border border-stone-100 dark:border-stone-800 flex flex-col justify-between min-h-[96px]">
              <p className="text-3xl font-bold tracking-tight text-stone-900 dark:text-stone-100">{totalPointsAllTime}</p>
              <p className="text-xs font-normal text-stone-500 dark:text-stone-400 mt-1">total points</p>
            </article>
            <article className="bg-white dark:bg-stone-900 rounded-3xl p-5 shadow-card border border-stone-100 dark:border-stone-800 flex flex-col justify-between min-h-[96px]">
              <p className="text-3xl font-bold tracking-tight text-stone-900 dark:text-stone-100">{habits.length}</p>
              <p className="text-xs font-normal text-stone-500 dark:text-stone-400 mt-1">active habits</p>
            </article>
            <article className="bg-white dark:bg-stone-900 rounded-3xl p-5 shadow-card border border-stone-100 dark:border-stone-800 flex flex-col justify-between min-h-[96px]">
              <p className="text-3xl font-bold tracking-tight text-stone-900 dark:text-stone-100">{bestDay}</p>
              <p className="text-xs font-normal text-stone-500 dark:text-stone-400 mt-1">best day score</p>
            </article>
          </div>

          {/* Per-Habit Strength Breakdown */}
          {habitStrengths.length > 0 && (
            <section className="bg-white dark:bg-stone-900 rounded-3xl p-5 shadow-card border border-stone-100 dark:border-stone-800 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-[15px] font-bold text-stone-900 dark:text-stone-100 flex items-center gap-1.5">
                  <Activity className="w-4 h-4 text-emerald-500" />
                  <span>Habit Strength</span>
                </h2>
                <span className="text-[10px] font-semibold text-stone-400 uppercase">60-day weighted</span>
              </div>
              <div className="space-y-2.5">
                {habitStrengths.map(({ habit, strength }) => (
                  <div key={habit.id} className="space-y-1">
                    <div className="flex items-center justify-between text-xs gap-2">
                      <span className="font-semibold text-stone-700 dark:text-stone-200 truncate">
                        {habit.icon || '⚡'} {habit.name}
                      </span>
                      <span className="font-bold tabular-nums text-stone-900 dark:text-stone-100 flex-shrink-0">
                        {strength}%
                      </span>
                    </div>
                    <div className="w-full h-2 bg-stone-100 dark:bg-stone-800 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-500 ${
                          strength >= 75
                            ? 'bg-emerald-500'
                            : strength >= 40
                              ? 'bg-amber-400'
                              : 'bg-stone-400 dark:bg-stone-600'
                        }`}
                        style={{ width: `${strength}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* 7-Day Dots Row */}
          <section className="bg-white dark:bg-stone-900 rounded-3xl p-5 shadow-card border border-stone-100 dark:border-stone-800 transition-colors">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-[15px] font-bold text-stone-900 dark:text-stone-100">Last 7 days</h2>
              <span className="text-xs font-semibold text-stone-500 dark:text-stone-400">
                {days.slice(-7).filter((d) => d.percent >= 70).length} of 7
              </span>
            </div>
            <div className="grid grid-cols-7 gap-2 items-center text-center">
              {days.slice(-7).map((item) => {
                const d = parseLocalDate(item.dateStr);
                const dayLetter = ['S', 'M', 'T', 'W', 'T', 'F', 'S'][d.getDay()];
                const isSelected = item.dateStr === selectedDate;
                const met = item.percent >= 70;

                return (
                  <div key={item.dateStr} className="flex flex-col items-center space-y-2">
                    <span className={`text-[11px] font-medium ${isSelected ? 'text-stone-900 dark:text-stone-100 font-bold' : 'text-stone-400'}`}>
                      {dayLetter}
                    </span>
                    <button
                      onClick={() => onSelectDate(item.dateStr)}
                      className={`w-8 h-8 rounded-full flex items-center justify-center transition-all ${
                        met
                          ? 'bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900 shadow-xs'
                          : 'bg-stone-200/80 dark:bg-stone-800 text-stone-400'
                      } ${isSelected ? 'ring-2 ring-stone-400 dark:ring-stone-600 ring-offset-2' : ''}`}
                    >
                      {met && (
                        <svg className="w-4 h-4 stroke-[3]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path d="M5 13l4 4L19 7" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                      )}
                    </button>
                  </div>
                );
              })}
            </div>
          </section>

          {/* 35-Day Heatmap */}
          <div className="bg-white dark:bg-stone-900 rounded-3xl p-5 shadow-card border border-stone-100 dark:border-stone-800 transition-colors">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-1.5 text-sm font-bold text-stone-800 dark:text-stone-200">
                <Calendar className="w-4 h-4 text-stone-500" />
                <span>Monthly Consistency Heatmap</span>
              </div>
              <span className="text-[10px] font-medium text-stone-400">
                {totalDaysLogged} Active Days
              </span>
            </div>

            <div className="grid grid-cols-7 gap-1.5 text-center">
              {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, idx) => (
                <div key={idx} className="text-[10px] font-bold text-stone-400 pb-1">
                  {d}
                </div>
              ))}

              {days.map((item) => {
                const isSelected = item.dateStr === selectedDate;
                let bgClass = 'bg-stone-100 dark:bg-stone-800/80 text-stone-400 dark:text-stone-500';
                if (item.isRestDay) bgClass = 'bg-sky-100 dark:bg-sky-900/50 text-sky-700 dark:text-sky-300 font-semibold';
                else if (item.percent >= 80) bgClass = 'bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900 font-bold';
                else if (item.percent >= 50) bgClass = 'bg-stone-500 dark:bg-stone-400 text-white dark:text-stone-900 font-medium';
                else if (item.percent > 0) bgClass = 'bg-stone-300 dark:bg-stone-700 text-stone-700 dark:text-stone-200';

                return (
                  <button
                    key={item.dateStr}
                    onClick={() => onSelectDate(item.dateStr)}
                    className={`h-9 rounded-xl flex flex-col items-center justify-center transition-all ${bgClass} ${
                      isSelected ? 'ring-2 ring-rose-400 ring-offset-2 scale-105' : 'hover:opacity-80'
                    }`}
                    title={`${item.dateStr}: ${item.isRestDay ? 'Rest Day' : `${item.points} pts (${item.percent}%)`}`}
                  >
                    <span className="text-[11px] leading-none">{item.dayNum}</span>
                    {item.points > 0 && !item.isRestDay && (
                      <span className="text-[8px] leading-none mt-0.5 opacity-80">
                        {item.points}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center justify-between text-[10px] text-stone-400 mt-3 pt-2 border-t border-stone-100 dark:border-stone-800">
              <span>Tap any date to inspect</span>
              <div className="flex items-center gap-1">
                <span>Less</span>
                <span className="w-2.5 h-2.5 rounded-sm bg-stone-100 dark:bg-stone-800" />
                <span className="w-2.5 h-2.5 rounded-sm bg-stone-300 dark:bg-stone-700" />
                <span className="w-2.5 h-2.5 rounded-sm bg-stone-500 dark:bg-stone-400" />
                <span className="w-2.5 h-2.5 rounded-sm bg-stone-900 dark:bg-stone-100" />
                <span>More</span>
              </div>
            </div>
          </div>
        </>
      ) : (
        <div className="space-y-3">
          {memorableLogs.length === 0 ? (
            <div className="bg-white dark:bg-stone-900 rounded-3xl p-8 text-center border border-dashed border-stone-200 dark:border-stone-800 space-y-2">
              <BookOpen className="w-8 h-8 text-stone-300 mx-auto" />
              <p className="text-xs font-semibold text-stone-600 dark:text-stone-300">No memorable moments yet</p>
              <p className="text-[11px] text-stone-400">
                Write a reflection in the Daily tab to build your personal journal.
              </p>
            </div>
          ) : (
            memorableLogs.map((entry) => (
              <button
                key={entry.date}
                type="button"
                onClick={() => onSelectDate(entry.date)}
                className="w-full text-left bg-white dark:bg-stone-900 rounded-3xl p-4 border border-stone-200/80 dark:border-stone-800 shadow-card hover:shadow-soft transition-all flex items-start justify-between gap-3"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2 text-[11px] text-stone-400 font-semibold">
                    <span>{entry.date}</span>
                    <span>•</span>
                    <span>{entry.totalPoints} pts</span>
                  </div>
                  <p className="text-xs text-stone-700 dark:text-stone-200 leading-relaxed whitespace-pre-line">
                    {entry.memorableMoment}
                  </p>
                </div>
                <ChevronRight className="w-4 h-4 text-stone-300 flex-shrink-0 mt-1" />
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
};
