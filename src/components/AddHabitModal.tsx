import React, { useState } from 'react';
import { X, Plus, Save, Bell, Calendar } from 'lucide-react';
import type { Habit, HabitKind } from '../types';
import { WEEKDAYS_MON_FIRST } from '../utils/date';

interface AddHabitModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSaveHabit: (habit: Habit, isEdit: boolean) => void;
  editingHabit?: Habit | null;
}

const CATEGORIES: Habit['category'][] = [
  'Circadian Shield & Sleep Recovery',
  'Physical Hypertrophy & Strength',
  'Nutrition & Fuel',
  'Technical Skill & Academics',
  'Career Transition & Pipeline',
  'Mindset & Focus',
  'Environment Reset',
  'Knowledge Base',
  'Interview Mastery',
  'Weekly Retrospective',
];

const EMOJIS = ['⚡', '🌙', '🔥', '🥗', '📚', '🎯', '🏋️', '💻', '📖', '🧘', '💧', '📵', '🧠', '🌅', '🧹', '📊'];

export const AddHabitModal: React.FC<AddHabitModalProps> = ({
  isOpen,
  onClose,
  onSaveHabit,
  editingHabit = null,
}) => {
  const [name, setName] = useState(editingHabit?.name || '');
  const [points, setPoints] = useState<number>(editingHabit?.points ?? 1);
  const [category, setCategory] = useState<Habit['category']>(editingHabit?.category || 'Mindset & Focus');
  const [icon, setIcon] = useState(editingHabit?.icon || '⚡');
  const [kind, setKind] = useState<HabitKind>(editingHabit?.kind || 'binary');
  const [target, setTarget] = useState<number>(editingHabit?.target ?? 3);
  const [step, setStep] = useState<number>(editingHabit?.step ?? 1);
  const [unit, setUnit] = useState(editingHabit?.unit || '');
  const [scheduledDays, setScheduledDays] = useState<string[]>(editingHabit?.scheduled_days || []);
  const [reminderTime, setReminderTime] = useState(editingHabit?.reminderTime || '');
  const [strictRule, setStrictRule] = useState(editingHabit?.strict_rule || '');
  const [minResilient, setMinResilient] = useState(editingHabit?.minimum_resilient || '');
  const [scientificRationale, setScientificRationale] = useState(editingHabit?.scientific_rationale || '');

  const formKey = editingHabit?.id || '__new__';
  const [prevKey, setPrevKey] = useState(formKey);
  const [prevOpen, setPrevOpen] = useState(isOpen);

  if (formKey !== prevKey || (isOpen && !prevOpen)) {
    setPrevKey(formKey);
    setPrevOpen(isOpen);
    setName(editingHabit?.name || '');
    setPoints(editingHabit?.points ?? 1);
    setCategory(editingHabit?.category || 'Mindset & Focus');
    setIcon(editingHabit?.icon || '⚡');
    setKind(editingHabit?.kind || 'binary');
    setTarget(editingHabit?.target ?? 3);
    setStep(editingHabit?.step ?? 1);
    setUnit(editingHabit?.unit || '');
    setScheduledDays(editingHabit?.scheduled_days || []);
    setReminderTime(editingHabit?.reminderTime || '');
    setStrictRule(editingHabit?.strict_rule || '');
    setMinResilient(editingHabit?.minimum_resilient || '');
    setScientificRationale(editingHabit?.scientific_rationale || '');
  } else if (isOpen !== prevOpen) {
    setPrevOpen(isOpen);
  }

  if (!isOpen) return null;

  const isEdit = Boolean(editingHabit);

  const toggleDay = (day: string) => {
    setScheduledDays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day]
    );
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    const now = new Date().toISOString();
    const isQuantified = kind === 'counter' || kind === 'numeric';

    const saved: Habit = {
      ...(editingHabit || { id: `h_${Date.now()}`, createdAt: now }),
      name: name.trim(),
      points: Math.max(1, Number(points) || 1),
      category,
      icon,
      kind,
      target: isQuantified ? Math.max(1, Number(target) || 1) : undefined,
      step: isQuantified ? Math.max(1, Number(step) || 1) : undefined,
      unit: isQuantified && unit.trim() ? unit.trim() : undefined,
      scheduled_days: scheduledDays.length > 0 && scheduledDays.length < 7 ? scheduledDays : undefined,
      frequency: scheduledDays.length > 0 && scheduledDays.length < 7 ? `${scheduledDays.length}_times_per_week` : 'daily',
      reminderTime: reminderTime.trim() || undefined,
      strict_rule: strictRule.trim() || undefined,
      minimum_resilient: minResilient.trim() || undefined,
      scientific_rationale: scientificRationale.trim() || undefined,
      updatedAt: now,
      deletedAt: null,
    };

    onSaveHabit(saved, isEdit);
    onClose();
  };

  const categoryOptions = CATEGORIES.includes(category) ? CATEGORIES : [category, ...CATEGORIES];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-stone-900/50 backdrop-blur-sm animate-fadeIn">
      <div className="w-full max-w-md bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-3xl p-6 shadow-2xl relative max-h-[90vh] flex flex-col transition-colors">
        <div className="flex items-center justify-between pb-3 border-b border-stone-100 dark:border-stone-800">
          <div>
            <h3 className="font-bold text-stone-900 dark:text-stone-100 text-base">
              {isEdit ? 'Edit Habit' : 'New Challenge / Habit'}
            </h3>
            <p className="text-xs text-stone-400">
              {isEdit ? 'Update protocol, target, schedule, or reminder' : 'Add a binary, counter, or numeric habit'}
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 rounded-full hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="py-3 space-y-3.5 overflow-y-auto flex-1 pr-1 smooth-momentum-scroll">
          <div>
            <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1">
              Habit Name
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. 90-Min Daily Study Sprint"
              className="w-full bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-2xl px-3.5 py-2.5 text-sm text-stone-800 dark:text-stone-100 focus:outline-none focus:border-stone-400 transition-all"
            />
          </div>

          {/* Tracking Type */}
          <div>
            <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1">
              Tracking Type
            </label>
            <div className="grid grid-cols-3 gap-1.5 bg-stone-100 dark:bg-stone-800 p-1 rounded-2xl">
              {([
                ['binary', 'Yes / No'],
                ['counter', 'Counter'],
                ['numeric', 'Numeric'],
              ] as [HabitKind, string][]).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setKind(k)}
                  className={`py-1.5 rounded-xl text-xs font-semibold transition-colors ${
                    kind === k
                      ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 shadow-xs'
                      : 'text-stone-500 hover:text-stone-800 dark:hover:text-stone-200'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {(kind === 'counter' || kind === 'numeric') && (
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block text-[11px] font-semibold text-stone-600 dark:text-stone-400 mb-1">Target</label>
                <input
                  type="number"
                  min="1"
                  value={target}
                  onChange={(e) => setTarget(Number(e.target.value))}
                  className="w-full bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-xl px-3 py-2 text-xs font-semibold text-stone-800 dark:text-stone-100"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-stone-600 dark:text-stone-400 mb-1">Step</label>
                <input
                  type="number"
                  min="1"
                  value={step}
                  onChange={(e) => setStep(Number(e.target.value))}
                  className="w-full bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-xl px-3 py-2 text-xs font-semibold text-stone-800 dark:text-stone-100"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-stone-600 dark:text-stone-400 mb-1">Unit</label>
                <input
                  type="text"
                  value={unit}
                  onChange={(e) => setUnit(e.target.value)}
                  placeholder="pts / min / g"
                  className="w-full bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-xl px-3 py-2 text-xs text-stone-800 dark:text-stone-100"
                />
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1">
                Points Weight
              </label>
              <input
                type="number"
                min="1"
                max="100"
                value={points}
                onChange={(e) => setPoints(Number(e.target.value))}
                className="w-full bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-2xl px-3.5 py-2.5 text-sm font-semibold text-stone-800 dark:text-stone-100"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1">
                Category
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-2xl px-3 py-2.5 text-xs text-stone-800 dark:text-stone-100"
              >
                {categoryOptions.map((c) => (
                  <option key={c} value={c} className="dark:bg-stone-800">
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Scheduled Days */}
          <div>
            <label className="flex items-center gap-1.5 text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1.5">
              <Calendar className="w-3.5 h-3.5 text-stone-400" />
              <span>Scheduled Days</span>
              <span className="text-[10px] font-normal text-stone-400">
                ({scheduledDays.length === 0 || scheduledDays.length === 7 ? 'Every day' : `${scheduledDays.length} days/wk`})
              </span>
            </label>
            <div className="grid grid-cols-7 gap-1">
              {WEEKDAYS_MON_FIRST.map((day) => {
                const active = scheduledDays.includes(day);
                return (
                  <button
                    key={day}
                    type="button"
                    onClick={() => toggleDay(day)}
                    className={`py-1.5 rounded-xl text-[11px] font-bold border transition-colors ${
                      active
                        ? 'bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900 border-stone-900 dark:border-stone-100'
                        : 'bg-stone-50 dark:bg-stone-800 text-stone-500 border-stone-200 dark:border-stone-700'
                    }`}
                  >
                    {day}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Daily Reminder Time */}
          <div>
            <label className="flex items-center gap-1.5 text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1">
              <Bell className="w-3.5 h-3.5 text-stone-400" />
              <span>Daily Reminder Time (Optional, local time)</span>
            </label>
            <div className="flex items-center gap-2">
              <input
                type="time"
                value={reminderTime}
                onChange={(e) => setReminderTime(e.target.value)}
                className="flex-1 bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-2xl px-3.5 py-2 text-xs text-stone-800 dark:text-stone-100"
              />
              {reminderTime && (
                <button
                  type="button"
                  onClick={() => setReminderTime('')}
                  className="text-xs font-semibold text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 px-2"
                >
                  Clear
                </button>
              )}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1.5">
              Icon Emoji
            </label>
            <div className="flex flex-wrap gap-1.5">
              {EMOJIS.map((e) => (
                <button
                  key={e}
                  type="button"
                  onClick={() => setIcon(e)}
                  className={`w-8 h-8 rounded-xl flex items-center justify-center text-sm border transition-all ${
                    icon === e
                      ? 'bg-stone-900 dark:bg-stone-100 border-stone-900 dark:border-stone-100 text-white dark:text-stone-900 shadow-sm scale-105'
                      : 'bg-stone-50 dark:bg-stone-800 border-stone-200 dark:border-stone-700 hover:bg-stone-100 dark:hover:bg-stone-700'
                  }`}
                >
                  {e}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1">
              Strict Rule (Optional)
            </label>
            <textarea
              rows={2}
              value={strictRule}
              onChange={(e) => setStrictRule(e.target.value)}
              placeholder="e.g. Execute 90 minutes of deep work without phone distraction."
              className="w-full bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-2xl p-2.5 text-xs text-stone-800 dark:text-stone-100 placeholder-stone-400 resize-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1">
              Minimum Resilient Floor (Optional)
            </label>
            <input
              type="text"
              value={minResilient}
              onChange={(e) => setMinResilient(e.target.value)}
              placeholder="e.g. 15 minutes reviewing lecture notes on low-energy days."
              className="w-full bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-2xl px-3 py-2 text-xs text-stone-800 dark:text-stone-100 placeholder-stone-400"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1">
              Scientific Rationale (Optional)
            </label>
            <input
              type="text"
              value={scientificRationale}
              onChange={(e) => setScientificRationale(e.target.value)}
              placeholder="e.g. Protects REM sleep architecture and memory consolidation."
              className="w-full bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-2xl px-3 py-2 text-xs text-stone-800 dark:text-stone-100 placeholder-stone-400"
            />
          </div>

          <div className="pt-3 border-t border-stone-100 dark:border-stone-800 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold text-stone-500 hover:text-stone-800 dark:hover:text-stone-200 rounded-xl"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-5 py-2.5 rounded-full bg-stone-900 dark:bg-stone-100 hover:bg-black dark:hover:bg-white text-white dark:text-stone-900 font-semibold text-xs flex items-center gap-1.5 shadow-md active:scale-95 transition-all"
            >
              {isEdit ? <Save className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
              <span>{isEdit ? 'Save Changes' : 'Create Challenge'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
