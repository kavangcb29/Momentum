import type { DayLog, Habit } from '../types';
import { addLocalDays, getTodayDateString, isHabitScheduledOnDate } from './date';

/**
 * Exponential smoothing decay factor inspired by Loop Habit Tracker (`iSoron/uhabits`).
 * Half-life ~13 days: ~2 weeks of consistency ≈ 52%, 30 days ≈ 80%, 60 days ≈ 96%.
 * Missing one day after a long run gently lowers strength (~5%) instead of wiping it to 0.
 */
const HALF_LIFE_DAYS = 13;
const DECAY = Math.pow(0.5, 1 / HALF_LIFE_DAYS);

export function getHabitTarget(habit: Habit): number {
  if ((habit.kind === 'counter' || habit.kind === 'numeric') && Number(habit.target) > 0) {
    return Number(habit.target);
  }
  return 1;
}

export function getHabitStep(habit: Habit): number {
  return Number(habit.step) > 0 ? Number(habit.step) : 1;
}

export function isQuantifiedHabit(habit: Habit): boolean {
  return habit.kind === 'counter' || habit.kind === 'numeric';
}

export function getHabitValueOnLog(habit: Habit, log?: DayLog): number {
  if (log?.progress && typeof log.progress[habit.id] === 'number') {
    return Math.max(0, log.progress[habit.id]);
  }
  if (log?.completedHabitIds?.includes(habit.id)) {
    return getHabitTarget(habit);
  }
  return 0;
}

export function isHabitCompletedOnLog(habit: Habit, log?: DayLog): boolean {
  return getHabitValueOnLog(habit, log) >= getHabitTarget(habit);
}

export function isHabitSkippedOnLog(habitId: string, log?: DayLog): boolean {
  return Boolean(log?.skippedHabitIds?.includes(habitId));
}

export function getHabitCompletionRatio(habit: Habit, log?: DayLog): number {
  const target = getHabitTarget(habit);
  if (target <= 0) return 0;
  return Math.min(1, Math.max(0, getHabitValueOnLog(habit, log) / target));
}

/**
 * Recomputes completedHabitIds, progress, totalPoints, and schedule-aware targetPoints
 * for a given date log across all active habits.
 */
export function computeLogTotals(
  habits: Habit[],
  log: Partial<DayLog>,
  dateStr: string,
  fallbackTarget = 0
): Pick<DayLog, 'completedHabitIds' | 'progress' | 'skippedHabitIds' | 'totalPoints' | 'targetPoints'> {
  const activeHabits = habits.filter((h) => !h.deletedAt && !h.archived);
  const progress: Record<string, number> = { ...(log.progress || {}) };
  const skippedSet = new Set(log.skippedHabitIds || []);
  const completedHabitIds: string[] = [];
  let totalPoints = 0;
  let targetPoints = 0;

  for (const h of activeHabits) {
    const scheduled = isHabitScheduledOnDate(h, dateStr);
    const skipped = skippedSet.has(h.id);
    const target = getHabitTarget(h);
    const val =
      typeof progress[h.id] === 'number'
        ? Math.max(0, progress[h.id])
        : log.completedHabitIds?.includes(h.id)
          ? target
          : 0;

    if (scheduled && !skipped) {
      targetPoints += h.points;
    }

    if (isQuantifiedHabit(h)) {
      progress[h.id] = val;
      if (val >= target) {
        completedHabitIds.push(h.id);
        totalPoints += h.points;
      } else if (val > 0) {
        totalPoints += Math.round(h.points * Math.min(1, val / target));
      }
    } else if (val >= 1) {
      completedHabitIds.push(h.id);
      totalPoints += h.points;
    }
  }

  return {
    completedHabitIds,
    progress,
    skippedHabitIds: Array.from(skippedSet),
    totalPoints,
    targetPoints: targetPoints > 0 ? targetPoints : fallbackTarget,
  };
}

/**
 * Loop-style Habit Strength Score (0–100) for a single habit over recent local days.
 * Unscheduled days, per-habit skips, and full Rest Days freeze the score cleanly.
 */
export function calculateHabitStrength(
  habit: Habit,
  logs: Record<string, DayLog>,
  asOfDate: string = getTodayDateString(),
  windowDays = 60
): number {
  let score = 0;
  const createdLocal = habit.createdAt ? habit.createdAt.slice(0, 10) : '';
  const hasStart = /^\d{4}-\d{2}-\d{2}$/.test(createdLocal);

  for (let i = windowDays - 1; i >= 0; i--) {
    const dateStr = addLocalDays(asOfDate, -i);
    if (hasStart && dateStr < createdLocal && !logs[dateStr]) {
      continue;
    }
    const log = logs[dateStr];
    if (log?.isRestDay || isHabitSkippedOnLog(habit.id, log) || !isHabitScheduledOnDate(habit, dateStr)) {
      continue;
    }
    const ratio = getHabitCompletionRatio(habit, log);
    // Avoid penalizing "today" if it's still in progress and nothing has been checked yet.
    if (i === 0 && ratio === 0) {
      continue;
    }
    score = score * DECAY + ratio * (1 - DECAY);
  }

  return Math.round(Math.max(0, Math.min(100, score * 100)));
}

/** Points-weighted overall Momentum Strength % across all active habits. */
export function calculateOverallStrength(
  habits: Habit[],
  logs: Record<string, DayLog>,
  asOfDate: string = getTodayDateString()
): number {
  const active = habits.filter((h) => !h.deletedAt && !h.archived);
  if (active.length === 0) return 0;

  let weightedSum = 0;
  let totalWeight = 0;
  for (const h of active) {
    const weight = Math.max(1, h.points);
    weightedSum += calculateHabitStrength(h, logs, asOfDate) * weight;
    totalWeight += weight;
  }
  return Math.round(weightedSum / Math.max(1, totalWeight));
}

/** Calculates current consecutive streak strictly in local calendar time. */
export function calculateStreak(
  logs: Record<string, DayLog>,
  defaultTargetPoints: number,
  thresholdPercent: number,
  asOfDate: string = getTodayDateString()
): number {
  let streak = 0;
  let checkDateStr = asOfDate;

  const isDayMet = (log?: DayLog): boolean => {
    if (!log || log.deletedAt) return false;
    if (log.isRestDay) return true;
    const target = log.targetPoints > 0 ? log.targetPoints : defaultTargetPoints;
    const threshold = target * (thresholdPercent / 100);
    return target > 0 && log.totalPoints >= threshold;
  };

  if (isDayMet(logs[checkDateStr])) {
    streak++;
  }

  // Allow checking up to 3,650 consecutive days backwards safely.
  for (let i = 0; i < 3650; i++) {
    checkDateStr = addLocalDays(checkDateStr, -1);
    if (isDayMet(logs[checkDateStr])) {
      streak++;
    } else {
      break;
    }
  }

  return streak;
}
