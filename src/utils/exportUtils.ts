import type { DayLog, Habit, WinterArcSettings } from '../types';
import { getTodayDateString, parseLocalDate } from './date';
import { getHabitTarget, getHabitValueOnLog, isQuantifiedHabit } from './scoring';

export function exportToExcelCSV(
  logs: Record<string, DayLog>,
  habits: Habit[],
  settings: WinterArcSettings
): void {
  const habitMap = new Map<string, Habit>();
  habits.forEach((h) => habitMap.set(h.id, h));

  const sortedDates = Object.keys(logs).sort();
  if (sortedDates.length === 0) {
    sortedDates.push(getTodayDateString());
  }

  const headers = [
    'Date',
    'Day',
    'Total Points',
    'Target Points',
    'Completion Rate (%)',
    'Streak Met',
    'Rest Day',
    'Completed Habits',
    'Partial / Progress',
    'Skipped Habits',
    'Missed Habits',
    'Memorable Moment / Reflection',
  ];

  const rows: string[][] = [];

  for (const dateStr of sortedDates) {
    const log = logs[dateStr] || {
      date: dateStr,
      completedHabitIds: [],
      totalPoints: 0,
      targetPoints: settings.dailyTargetPoints,
    };

    const d = parseLocalDate(dateStr);
    const dayName = d.toLocaleDateString('en-US', { weekday: 'short' });
    const target = log.targetPoints || settings.dailyTargetPoints || 1;
    const rate = Math.min(100, Math.round((log.totalPoints / Math.max(1, target)) * 100));
    const streakMet =
      log.isRestDay || log.totalPoints >= target * (settings.streakThresholdPercent / 100)
        ? 'YES'
        : 'NO';

    const completedNames = log.completedHabitIds
      .map((id) => habitMap.get(id)?.name || id)
      .join('; ');

    const progressSummary = habits
      .filter((h) => isQuantifiedHabit(h))
      .map((h) => {
        const val = getHabitValueOnLog(h, log);
        if (val <= 0) return '';
        return `${h.name}: ${val}/${getHabitTarget(h)}${h.unit ? ` ${h.unit}` : ''}`;
      })
      .filter(Boolean)
      .join('; ');

    const skippedIds = log.skippedHabitIds || [];
    const skippedNames = skippedIds.map((id) => habitMap.get(id)?.name || id).join('; ');

    const missedNames = habits
      .filter((h) => !log.completedHabitIds.includes(h.id) && !skippedIds.includes(h.id))
      .map((h) => h.name)
      .join('; ');

    const memory = log.memorableMoment || log.notes || '';

    rows.push([
      dateStr,
      dayName,
      String(log.totalPoints),
      String(target),
      `${rate}%`,
      streakMet,
      log.isRestDay ? 'YES' : 'NO',
      completedNames,
      progressSummary,
      skippedNames,
      missedNames,
      memory,
    ]);
  }

  const formatCell = (val: string) => {
    if (val.includes(',') || val.includes('"') || val.includes('\n') || val.includes(';')) {
      return `"${val.replace(/"/g, '""')}"`;
    }
    return val;
  };

  const csvContent =
    '\uFEFF' +
    [headers.map(formatCell).join(','), ...rows.map((row) => row.map(formatCell).join(','))].join(
      '\r\n'
    );

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const now = getTodayDateString();
  link.setAttribute('href', url);
  link.setAttribute('download', `Momentum_Habits_Log_${now}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
