import type { Habit } from '../types';

export const WEEKDAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
export const WEEKDAYS_MON_FIRST = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

/** Formats a Date strictly in the user's LOCAL timezone as YYYY-MM-DD (never UTC). */
export function formatLocalDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** Today's calendar date strictly in local time (YYYY-MM-DD). */
export function getTodayDateString(): string {
  return formatLocalDate(new Date());
}

/** Parses YYYY-MM-DD into a local midnight Date object without UTC drift. */
export function parseLocalDate(dateStr: string): Date {
  return new Date(`${dateStr}T00:00:00`);
}

/** Shifts a YYYY-MM-DD string by deltaDays strictly in local time. */
export function addLocalDays(dateStr: string, deltaDays: number): string {
  const d = parseLocalDate(dateStr);
  d.setDate(d.getDate() + deltaDays);
  return formatLocalDate(d);
}

/** Short weekday ("Sun".."Sat") for a local YYYY-MM-DD date string. */
export function getWeekdayShort(dateStr: string): string {
  return WEEKDAYS_SHORT[parseLocalDate(dateStr).getDay()];
}

/** Current local wall-clock time as "HH:MM" (24-hour). */
export function getCurrentTimeHHMM(date: Date = new Date()): string {
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

/** Returns true if a habit is scheduled on the given local date (empty schedule = every day). */
export function isHabitScheduledOnDate(habit: Habit, dateStr: string): boolean {
  if (!Array.isArray(habit.scheduled_days) || habit.scheduled_days.length === 0) {
    return true;
  }
  const day = getWeekdayShort(dateStr);
  return habit.scheduled_days.includes(day);
}

/** Generates `count` consecutive local date strings ending at `endDateStr` inclusive. */
export function getLocalDateRange(endDateStr: string, count: number): string[] {
  const dates: string[] = [];
  for (let i = count - 1; i >= 0; i--) {
    dates.push(addLocalDays(endDateStr, -i));
  }
  return dates;
}
