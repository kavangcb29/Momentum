import React, { useState } from 'react';
import {
  Check,
  Trash2,
  ChevronDown,
  ChevronUp,
  ShieldAlert,
  Sparkles,
  BookOpen,
  Calendar,
  Pencil,
  Minus,
  Plus,
  SkipForward,
  Bell,
  StickyNote,
  Activity,
} from 'lucide-react';
import type { Habit } from '../types';
import { soundManager } from '../utils/audio';
import { getHabitStep, getHabitTarget, isQuantifiedHabit } from '../utils/scoring';

interface HabitCardProps {
  habit: Habit;
  isDone: boolean;
  isSkipped?: boolean;
  isScheduled?: boolean;
  currentValue?: number;
  strength?: number;
  note?: string;
  onToggle: (id: string) => void;
  onAdjustValue: (id: string, delta: number) => void;
  onToggleSkip: (id: string) => void;
  onSaveNote: (habitId: string, note: string) => void;
  onEdit: (habit: Habit) => void;
  onDelete: (id: string) => void;
  shortcutKey?: number;
}

const CATEGORY_STYLES: Record<string, { bg: string; text: string; border: string }> = {
  'Recovery & Circadian':  { bg: 'bg-indigo-50 dark:bg-indigo-950/40',  text: 'text-indigo-600 dark:text-indigo-400',  border: 'border-indigo-200 dark:border-indigo-800' },
  'Circadian Shield':      { bg: 'bg-blue-50 dark:bg-blue-950/40',    text: 'text-blue-600 dark:text-blue-400',    border: 'border-blue-200 dark:border-blue-800' },
  'Circadian Shield & Sleep Recovery': { bg: 'bg-indigo-50 dark:bg-indigo-950/40', text: 'text-indigo-600 dark:text-indigo-400', border: 'border-indigo-200 dark:border-indigo-800' },
  'Mindset & Focus':       { bg: 'bg-purple-50 dark:bg-purple-950/40',  text: 'text-purple-600 dark:text-purple-400',  border: 'border-purple-200 dark:border-purple-800' },
  'Environment Reset':     { bg: 'bg-teal-50 dark:bg-teal-950/40',    text: 'text-teal-600 dark:text-teal-400',    border: 'border-teal-200 dark:border-teal-800' },
  'Physical Hypertrophy':  { bg: 'bg-amber-50 dark:bg-amber-950/40',   text: 'text-amber-700 dark:text-amber-400',   border: 'border-amber-200 dark:border-amber-800' },
  'Physical Hypertrophy & Strength': { bg: 'bg-amber-50 dark:bg-amber-950/40', text: 'text-amber-700 dark:text-amber-400', border: 'border-amber-200 dark:border-amber-800' },
  'Nutrition & Bulk':      { bg: 'bg-emerald-50 dark:bg-emerald-950/40', text: 'text-emerald-600 dark:text-emerald-400', border: 'border-emerald-200 dark:border-emerald-800' },
  'Nutrition & Fuel':      { bg: 'bg-emerald-50 dark:bg-emerald-950/40', text: 'text-emerald-600 dark:text-emerald-400', border: 'border-emerald-200 dark:border-emerald-800' },
  'Technical & Academics': { bg: 'bg-cyan-50 dark:bg-cyan-950/40',    text: 'text-cyan-600 dark:text-cyan-400',    border: 'border-cyan-200 dark:border-cyan-800' },
  'Technical Skill & Academics': { bg: 'bg-cyan-50 dark:bg-cyan-950/40', text: 'text-cyan-600 dark:text-cyan-400', border: 'border-cyan-200 dark:border-cyan-800' },
  'Knowledge Base':        { bg: 'bg-sky-50 dark:bg-sky-950/40',     text: 'text-sky-600 dark:text-sky-400',     border: 'border-sky-200 dark:border-sky-800' },
  'Career Transition':     { bg: 'bg-rose-50 dark:bg-rose-950/40',    text: 'text-rose-600 dark:text-rose-400',    border: 'border-rose-200 dark:border-rose-800' },
  'Career Transition & Pipeline': { bg: 'bg-rose-50 dark:bg-rose-950/40', text: 'text-rose-600 dark:text-rose-400', border: 'border-rose-200 dark:border-rose-800' },
  'Interview Mastery':     { bg: 'bg-violet-50 dark:bg-violet-950/40',  text: 'text-violet-600 dark:text-violet-400',  border: 'border-violet-200 dark:border-violet-800' },
  'Weekly Retrospective':  { bg: 'bg-yellow-50 dark:bg-yellow-950/40',  text: 'text-yellow-700 dark:text-yellow-400',  border: 'border-yellow-200 dark:border-yellow-800' },
};

export const HabitCard: React.FC<HabitCardProps> = ({
  habit,
  isDone,
  isSkipped = false,
  isScheduled = true,
  currentValue = 0,
  strength = 0,
  note = '',
  onToggle,
  onAdjustValue,
  onToggleSkip,
  onSaveNote,
  onEdit,
  onDelete,
  shortcutKey,
}) => {
  const [isExpanded, setIsExpanded] = useState(false);
  const [draftNote, setDraftNote] = useState(note);
  const [prevNote, setPrevNote] = useState(note);
  const [noteSaved, setNoteSaved] = useState(false);

  if (note !== prevNote) {
    setPrevNote(note);
    setDraftNote(note);
    setNoteSaved(false);
  }

  const quantified = isQuantifiedHabit(habit);
  const target = getHabitTarget(habit);
  const step = getHabitStep(habit);
  const ratio = Math.min(100, Math.round((currentValue / Math.max(1, target)) * 100));

  const catStyle = CATEGORY_STYLES[habit.category] || {
    bg: 'bg-stone-50 dark:bg-stone-800',
    text: 'text-stone-500 dark:text-stone-400',
    border: 'border-stone-200 dark:border-stone-700',
  };

  const strengthColor =
    strength >= 75
      ? 'text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900/50'
      : strength >= 40
        ? 'text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-900/50'
        : 'text-stone-500 dark:text-stone-400 bg-stone-100 dark:bg-stone-800 border-stone-200 dark:border-stone-700';

  const handleToggleClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (typeof navigator !== 'undefined' && navigator.vibrate) {
      navigator.vibrate(isDone ? 20 : 35);
    }
    if (!isDone) {
      soundManager.playCheck();
    } else {
      soundManager.playUncheck();
    }
    onToggle(habit.id);
  };

  const handleAdjust = (e: React.MouseEvent, delta: number) => {
    e.stopPropagation();
    if (typeof navigator !== 'undefined' && navigator.vibrate) {
      navigator.vibrate(15);
    }
    if (delta > 0 && currentValue + delta >= target && currentValue < target) {
      soundManager.playCheck();
    }
    onAdjustValue(habit.id, delta);
  };

  const commitNote = () => {
    if (draftNote !== note) {
      onSaveNote(habit.id, draftNote);
      setNoteSaved(true);
      setTimeout(() => setNoteSaved(false), 2000);
    }
  };

  return (
    <div
      className={`group rounded-3xl border transition-colors duration-150 overflow-hidden select-none ${
        isSkipped
          ? 'bg-sky-50/40 dark:bg-sky-950/15 border-sky-200/80 dark:border-sky-900/50 shadow-card opacity-85'
          : isDone
            ? 'bg-white/65 dark:bg-stone-900/55 border-stone-200/80 dark:border-stone-800/80 shadow-card'
            : !isScheduled
              ? 'bg-stone-50/80 dark:bg-stone-900/40 border-dashed border-stone-200 dark:border-stone-800 opacity-80'
              : 'bg-white dark:bg-stone-900 border-stone-200/80 dark:border-stone-800 shadow-card hover:shadow-soft dark:hover:border-stone-700'
      }`}
    >
      {/* Main Row */}
      <div
        onClick={() => setIsExpanded(!isExpanded)}
        className="p-4 flex items-center justify-between cursor-pointer gap-2"
      >
        <div className="flex items-center gap-3 min-w-0 flex-1">
          {/* Habit Icon */}
          <div
            className={`w-10 h-10 rounded-2xl flex items-center justify-center text-base flex-shrink-0 transition-colors duration-150 ${
              isDone
                ? 'bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800'
                : 'bg-stone-100 dark:bg-stone-800 border border-stone-200 dark:border-stone-700'
            }`}
            style={
              !isDone && habit.color
                ? { backgroundColor: `${habit.color}25`, borderColor: `${habit.color}70` }
                : undefined
            }
          >
            {habit.icon || '⚡'}
          </div>

          {/* Title & Meta */}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              {shortcutKey !== undefined && shortcutKey <= 9 && (
                <span className="hidden md:inline-flex text-[10px] font-mono px-1.5 py-0.5 rounded-md bg-stone-100 dark:bg-stone-800 text-stone-400 font-bold">
                  {shortcutKey}
                </span>
              )}
              <div
                className={`text-sm font-semibold truncate transition-colors duration-150 ${
                  isDone || isSkipped
                    ? 'line-through text-stone-400 dark:text-stone-500'
                    : 'text-stone-800 dark:text-stone-100'
                }`}
              >
                {habit.name}
              </div>
            </div>

            <div className="flex items-center gap-1.5 mt-1 flex-wrap">
              <span className="text-[11px] font-bold text-stone-500 dark:text-stone-400">
                +{habit.points} pts
              </span>
              <span
                className={`text-[10px] px-1.5 py-0.5 rounded-lg font-bold border inline-flex items-center gap-0.5 ${strengthColor}`}
                title="Loop-style Habit Strength Score (0–100%)"
              >
                <Activity className="w-2.5 h-2.5" />
                {strength}%
              </span>
              <span
                className={`text-[10px] px-1.5 py-0.5 rounded-lg font-medium border ${catStyle.bg} ${catStyle.text} ${catStyle.border}`}
              >
                {habit.category}
              </span>
              {!isScheduled && (
                <span className="text-[10px] px-1.5 py-0.5 rounded-lg font-semibold bg-stone-100 dark:bg-stone-800 text-stone-500">
                  Off today
                </span>
              )}
              {isSkipped && (
                <span className="text-[10px] px-1.5 py-0.5 rounded-lg font-semibold bg-sky-100 dark:bg-sky-900/50 text-sky-700 dark:text-sky-300">
                  Skipped
                </span>
              )}
              {habit.reminderTime && (
                <span className="text-[10px] text-stone-400 inline-flex items-center gap-0.5">
                  <Bell className="w-2.5 h-2.5" />
                  <span>{habit.reminderTime}</span>
                </span>
              )}
              {note.trim().length > 0 && (
                <span className="text-[10px] text-violet-500 dark:text-violet-400 inline-flex items-center gap-0.5" title="Has note for this day">
                  <StickyNote className="w-2.5 h-2.5" />
                </span>
              )}
              {habit.scheduled_days && habit.scheduled_days.length > 0 && isScheduled && (
                <span className="hidden sm:inline-flex text-[10px] text-stone-400 items-center gap-0.5">
                  <Calendar className="w-2.5 h-2.5" />
                  <span>{habit.scheduled_days.join(', ')}</span>
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Right Controls */}
        <div className="flex items-center gap-1.5 flex-shrink-0">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setIsExpanded(!isExpanded);
            }}
            className="p-1.5 text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 rounded-xl hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors"
            title="Notes, rules & options"
          >
            {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>

          {/* Primary Action: Stepper for counter/numeric OR Checkmark for binary */}
          {quantified ? (
            <div className="flex items-center gap-1 bg-stone-100 dark:bg-stone-800 rounded-full p-0.5 border border-stone-200/80 dark:border-stone-700">
              <button
                type="button"
                onClick={(e) => handleAdjust(e, -step)}
                disabled={currentValue <= 0}
                className="w-7 h-7 rounded-full flex items-center justify-center text-stone-600 dark:text-stone-300 hover:bg-white dark:hover:bg-stone-700 disabled:opacity-30 active:scale-90 transition-all"
                title={`Subtract ${step}${habit.unit ? ` ${habit.unit}` : ''}`}
              >
                <Minus className="w-3.5 h-3.5" />
              </button>
              <span
                className={`text-[11px] font-bold min-w-[42px] text-center tabular-nums px-0.5 ${
                  isDone ? 'text-emerald-600 dark:text-emerald-400' : 'text-stone-800 dark:text-stone-100'
                }`}
              >
                {currentValue}/{target}
                {habit.unit ? <span className="font-normal opacity-75"> {habit.unit}</span> : null}
              </span>
              <button
                type="button"
                onClick={(e) => handleAdjust(e, step)}
                className={`w-7 h-7 rounded-full flex items-center justify-center active:scale-90 transition-all ${
                  isDone
                    ? 'bg-emerald-600 text-white'
                    : 'bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900'
                }`}
                title={`Add ${step}${habit.unit ? ` ${habit.unit}` : ''}`}
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={handleToggleClick}
              className={`w-8 h-8 rounded-full border-2 flex items-center justify-center transition-transform duration-100 active:scale-90 ${
                isDone
                  ? 'bg-stone-900 dark:bg-stone-100 border-stone-900 dark:border-stone-100 text-white dark:text-stone-900 shadow-sm'
                  : 'border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-800 hover:border-stone-500'
              }`}
              title={isDone ? 'Mark incomplete' : 'Mark complete'}
            >
              {isDone && <Check className="w-4 h-4 stroke-[3]" />}
            </button>
          )}
        </div>
      </div>

      {/* Subtle progress bar for quantified habits */}
      {quantified && currentValue > 0 && (
        <div className="h-1 bg-stone-100 dark:bg-stone-800 mx-4 mb-2 rounded-full overflow-hidden">
          <div
            className={`h-full rounded-full transition-all duration-300 ${
              isDone ? 'bg-emerald-500' : 'bg-stone-800 dark:bg-stone-200'
            }`}
            style={{ width: `${ratio}%` }}
          />
        </div>
      )}

      {/* Expandable Drawer: Per-Habit Note, Quick Actions, Protocol */}
      {isExpanded && (
        <div className="px-4 pb-4 pt-2 space-y-2.5 border-t border-stone-100 dark:border-stone-800 bg-stone-50/50 dark:bg-stone-800/30 text-xs animate-fadeIn">
          {/* Quick Action Bar */}
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleSkip(habit.id);
                }}
                className={`px-2.5 py-1.5 rounded-xl text-[11px] font-semibold flex items-center gap-1 border transition-colors ${
                  isSkipped
                    ? 'bg-sky-100 dark:bg-sky-900/40 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-800'
                    : 'bg-white dark:bg-stone-900 text-stone-600 dark:text-stone-300 border-stone-200 dark:border-stone-700 hover:border-sky-300'
                }`}
                title="Skip for today without lowering your Habit Strength score"
              >
                <SkipForward className="w-3 h-3" />
                <span>{isSkipped ? 'Undo Skip' : 'Skip Today'}</span>
              </button>

              {quantified && !isDone && (
                <button
                  type="button"
                  onClick={handleToggleClick}
                  className="px-2.5 py-1.5 rounded-xl text-[11px] font-semibold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800"
                >
                  Complete ({target}{habit.unit ? ` ${habit.unit}` : ''})
                </button>
              )}
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onEdit(habit);
                }}
                className="px-2.5 py-1.5 rounded-xl text-[11px] font-semibold flex items-center gap-1 bg-white dark:bg-stone-900 text-stone-600 dark:text-stone-300 border border-stone-200 dark:border-stone-700 hover:text-stone-900 dark:hover:text-white"
              >
                <Pencil className="w-3 h-3" />
                <span>Edit</span>
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onDelete(habit.id);
                }}
                className="px-2.5 py-1.5 rounded-xl text-[11px] font-semibold flex items-center gap-1 bg-white dark:bg-stone-900 text-rose-500 border border-stone-200 dark:border-stone-700 hover:bg-rose-50 dark:hover:bg-rose-950/40"
              >
                <Trash2 className="w-3 h-3" />
                <span>Delete</span>
              </button>
            </div>
          </div>

          {/* Per-Habit Note for this day */}
          <div className="p-3 rounded-2xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 space-y-1.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-stone-700 dark:text-stone-300 font-bold text-[11px] uppercase tracking-wider">
                <StickyNote className="w-3.5 h-3.5 text-violet-500" />
                <span>Habit Note</span>
              </div>
              {noteSaved && (
                <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400">Saved</span>
              )}
            </div>
            <textarea
              rows={2}
              value={draftNote}
              onChange={(e) => setDraftNote(e.target.value)}
              onBlur={commitNote}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault();
                  commitNote();
                }
              }}
              placeholder="Log details for this day (weights/reps, SQL topic, meals)..."
              className="w-full bg-stone-50 dark:bg-stone-800/60 border border-stone-200/80 dark:border-stone-700 rounded-xl p-2 text-xs text-stone-800 dark:text-stone-200 placeholder-stone-400 focus:outline-none focus:border-stone-400 resize-none"
            />
          </div>

          {/* Strict Rule */}
          {habit.strict_rule && (
            <div className="p-3 rounded-2xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 space-y-1">
              <div className="flex items-center gap-1.5 text-stone-700 dark:text-stone-300 font-bold text-[11px] uppercase tracking-wider">
                <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                <span>Strict Execution Protocol</span>
              </div>
              <p className="text-stone-600 dark:text-stone-400 leading-relaxed whitespace-pre-line">{habit.strict_rule}</p>
            </div>
          )}

          {/* Minimum Resilient Fallback */}
          {habit.minimum_resilient && (
            <div className="p-3 rounded-2xl bg-amber-50/50 dark:bg-amber-950/20 border border-amber-100 dark:border-amber-900/40 space-y-1">
              <div className="flex items-center gap-1.5 text-amber-700 dark:text-amber-400 font-bold text-[11px] uppercase tracking-wider">
                <ShieldAlert className="w-3.5 h-3.5" />
                <span>Minimum Resilient Floor</span>
              </div>
              <p className="text-stone-600 dark:text-stone-400 leading-relaxed">{habit.minimum_resilient}</p>
            </div>
          )}

          {/* Scientific Rationale */}
          {habit.scientific_rationale && (
            <div className="p-3 rounded-2xl bg-violet-50/50 dark:bg-violet-950/20 border border-violet-100 dark:border-violet-900/40 space-y-1">
              <div className="flex items-center gap-1.5 text-violet-700 dark:text-violet-400 font-bold text-[11px] uppercase tracking-wider">
                <BookOpen className="w-3.5 h-3.5" />
                <span>Scientific Rationale</span>
              </div>
              <p className="text-stone-500 dark:text-stone-400 italic leading-relaxed">"{habit.scientific_rationale}"</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
