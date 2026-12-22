export type HabitKind = 'binary' | 'counter' | 'numeric';

export interface Habit {
  id: string;
  name: string;
  category: string;
  points: number;
  icon?: string;
  color?: string;
  /** Tracking mode: binary checkbox (default), counter (+1/+N), or numeric quantity (min/g/km). */
  kind?: HabitKind;
  /** Target value per day for counter/numeric habits (e.g. 3 pts, 90 min, 80 g). */
  target?: number;
  /** Increment step for counter/numeric controls (e.g. 1, 15, 10). */
  step?: number;
  /** Display unit for counter/numeric habits (e.g. "pts", "min", "g"). */
  unit?: string;
  /** Optional daily local reminder time in 24h "HH:MM" format. */
  reminderTime?: string;
  frequency?: 'daily' | 'weekly' | '4_times_per_week' | string;
  scheduled_days?: string[]; // e.g. ["Mon", "Tue", "Thu", "Fri"]
  strict_rule?: string;
  minimum_resilient?: string;
  scientific_rationale?: string;
  description?: string;
  archived?: boolean;
  createdAt: string;
  updatedAt?: string;
  deletedAt?: string | null;
}

export interface DayLog {
  date: string; // YYYY-MM-DD (local time)
  completedHabitIds: string[];
  /** Per-habit numeric/counter progress for this date. */
  progress?: Record<string, number>;
  /** Per-habit skipped IDs (freezes strength score without breaking momentum). */
  skippedHabitIds?: string[];
  totalPoints: number;
  targetPoints: number;
  memorableMoment?: string;
  highlight?: string;
  notes?: string;
  isRestDay?: boolean;
  updatedAt?: string;
  deletedAt?: string | null;
}

export interface HabitNote {
  id: string; // `${date}__${habitId}`
  habitId: string;
  date: string; // YYYY-MM-DD (local time)
  note: string;
  updatedAt: string;
  deletedAt?: string | null;
}

export interface ReminderConfig {
  browserEnabled: boolean;
  webhookUrl?: string;
  timezone: string;
  updatedAt?: string;
}

export interface WinterArcSettings {
  startDate: string; // YYYY-MM-DD (local time)
  endDate: string; // YYYY-MM-DD (local time)
  dailyTargetPoints: number;
  streakThresholdPercent: number; // e.g. 70% to maintain streak
  userName: string;
  theme: 'slate' | 'oled' | 'cyber';
  updatedAt?: string;
}

/** Backend-agnostic delta payload used for SQLite API, Cloudflare D1, PocketBase, or Supabase adapters. */
export interface SyncDeltaPayload {
  habits?: Habit[];
  logs?: DayLog[];
  habitNotes?: HabitNote[];
  settings?: Record<string, unknown>;
}
