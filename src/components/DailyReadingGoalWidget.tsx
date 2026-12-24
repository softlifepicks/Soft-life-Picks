import { useEffect, useState } from 'react';
import { Check, Flame, Pencil, Plus, RotateCcw, Target } from 'lucide-react';
import {
  addReadingMinutesToday,
  calculateReadingStreak,
  clampGoalMinutes,
  getLocalDateKey,
  loadDailyReadingGoal,
  READING_GOAL_UPDATED_EVENT,
  resetTodayReadingMinutes,
  setDailyGoalTarget,
  type DailyReadingGoalState,
} from '../lib/readingGoal';

const GOAL_PRESETS = [10, 15, 20, 30, 45, 60];

export function DailyReadingGoalWidget() {
  const [goalState, setGoalState] = useState<DailyReadingGoalState>(() => loadDailyReadingGoal());
  const [editing, setEditing] = useState(false);
  const [draftGoal, setDraftGoal] = useState(String(goalState.goalMinutes));

  useEffect(() => {
    const sync = () => {
      const latest = loadDailyReadingGoal();
      setGoalState(latest);
    };
    window.addEventListener(READING_GOAL_UPDATED_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(READING_GOAL_UPDATED_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const todayKey = getLocalDateKey();
  const todayMinutes = goalState.history[todayKey] || 0;
  const targetMinutes = goalState.goalMinutes;
  const progressPct = Math.min(100, Math.round((todayMinutes / Math.max(1, targetMinutes)) * 100));
  const goalReached = todayMinutes >= targetMinutes;
  const remainingMinutes = Math.max(0, targetMinutes - todayMinutes);
  const streak = calculateReadingStreak(goalState);

  const handleOpenEdit = () => {
    setDraftGoal(String(goalState.goalMinutes));
    setEditing((prev) => !prev);
  };

  const handleSelectPreset = (minutes: number) => {
    const next = setDailyGoalTarget(minutes);
    setGoalState(next);
    setDraftGoal(String(next.goalMinutes));
  };

  const handleSaveDraft = () => {
    const numeric = Number(draftGoal);
    const next = setDailyGoalTarget(clampGoalMinutes(numeric));
    setGoalState(next);
    setDraftGoal(String(next.goalMinutes));
    setEditing(false);
  };

  const handleLog = (minutes: number) => {
    setGoalState(addReadingMinutesToday(minutes));
  };

  const handleResetToday = () => {
    setGoalState(resetTodayReadingMinutes());
  };

  return (
    <section
      aria-label="Daily reading goal tracker"
      className={`mb-4 rounded-2xl border p-3.5 space-y-2.5 transition-[background-color,border-color,box-shadow] duration-300 ${
        goalReached
          ? 'bg-[#FAF2EE] border-[#E2C9C2] matte-shadow-xs'
          : 'bg-[#FFFDFA] border-[#EAE1D8]'
      }`}
    >
      {/* Header Row */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div
            className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 transition-colors duration-300 ${
              goalReached
                ? 'bg-[#A56572] text-white badge-pulse-rose badge-pop-in'
                : 'bg-[#F4E8E5] text-[#A56572]'
            }`}
          >
            {goalReached ? (
              <Check className="w-3.5 h-3.5" strokeWidth={2.3} aria-hidden="true" />
            ) : (
              <Target className="w-3.5 h-3.5" strokeWidth={1.85} aria-hidden="true" />
            )}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <p className="text-[11px] uppercase tracking-wider font-medium text-[#8C715B] leading-tight">
                Daily Reading Goal
              </p>
              {goalReached && (
                <span className="badge-pop-in badge-pulse-rose inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-[#FFFDFA] border border-[#E2C9C2] text-[9px] font-semibold uppercase tracking-wider text-[#A56572] whitespace-nowrap leading-none">
                  <span
                    aria-hidden="true"
                    className="badge-ping-dot w-1.5 h-1.5 rounded-full bg-[#A56572] text-[#A56572]"
                  />
                  <span>Goal Met</span>
                </span>
              )}
            </div>
            <p className="text-xs font-semibold text-[#34312F] tabular-nums truncate">
              {todayMinutes} / {targetMinutes} min{' '}
              <span className="font-normal text-[#7B736C]">
                {goalReached ? '· Complete for today' : `· ${remainingMinutes} min left`}
              </span>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {streak > 0 && (
            <span
              title={`${streak}-day reading streak`}
              className={`badge-pop-in inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#FAF2EE] border border-[#E2C9C2] text-[10px] font-semibold text-[#A56572] tabular-nums whitespace-nowrap ${
                goalReached ? 'badge-pulse-rose' : ''
              }`}
            >
              <Flame className="w-2.5 h-2.5" aria-hidden="true" />
              <span>{streak}d</span>
            </span>
          )}
          <button
            type="button"
            onClick={handleOpenEdit}
            aria-expanded={editing}
            aria-label={editing ? 'Close daily goal settings' : 'Edit daily reading goal'}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-full border border-[#EAE1D8] hover:border-[#C9A98F] text-[11px] font-medium text-[#5E5751] hover:text-[#34312F] transition-colors cursor-pointer"
          >
            <Pencil className="w-2.5 h-2.5" aria-hidden="true" />
            <span>{editing ? 'Done' : 'Goal'}</span>
          </button>
        </div>
      </div>

      {/* Rose-Gold Progress Bar */}
      <div
        role="progressbar"
        aria-label="Today's reading goal progress"
        aria-valuemin={0}
        aria-valuemax={targetMinutes}
        aria-valuenow={Math.min(todayMinutes, targetMinutes)}
        className="w-full h-2 rounded-full bg-[#EFE8E1] overflow-hidden"
      >
        <div
          className={`h-full rounded-full bg-gradient-to-r from-[#A56572] via-[#D4958A] to-[#EBC4B4] transition-[width] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
            goalReached ? 'goal-bar-shimmer' : ''
          }`}
          style={{ width: `${progressPct}%` }}
        />
      </div>

      {/* Quick Log Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => handleLog(5)}
            className="inline-flex items-center gap-0.5 px-2.5 py-1 rounded-full bg-[#FAF7F4] border border-[#EAE1D8] hover:border-[#A56572] hover:text-[#A56572] text-[11px] font-medium text-[#34312F] transition-colors cursor-pointer tabular-nums"
          >
            <Plus className="w-2.5 h-2.5" aria-hidden="true" />
            <span>5m</span>
          </button>
          <button
            type="button"
            onClick={() => handleLog(10)}
            className="inline-flex items-center gap-0.5 px-2.5 py-1 rounded-full bg-[#FAF7F4] border border-[#EAE1D8] hover:border-[#A56572] hover:text-[#A56572] text-[11px] font-medium text-[#34312F] transition-colors cursor-pointer tabular-nums"
          >
            <Plus className="w-2.5 h-2.5" aria-hidden="true" />
            <span>10m</span>
          </button>
          {todayMinutes >= 5 && (
            <button
              type="button"
              onClick={() => handleLog(-5)}
              title="Subtract 5 minutes from today"
              aria-label="Subtract 5 minutes from today's reading total"
              className="px-2 py-1 rounded-full text-[11px] font-medium text-[#7B736C] hover:text-[#34312F] transition-colors cursor-pointer tabular-nums"
            >
              −5m
            </button>
          )}
        </div>

        <span
          className={`text-[11px] tabular-nums transition-colors duration-300 ${
            goalReached ? 'text-[#A56572] font-semibold' : 'text-[#7B736C]'
          }`}
        >
          {progressPct}% today
        </span>
      </div>

      {/* Smooth Inline Goal Editor Accordion */}
      <div
        className="drawer-accordion"
        data-open={editing ? 'true' : 'false'}
        aria-hidden={!editing}
      >
        <div className="drawer-accordion-inner">
          <div className="pt-2.5 mt-1 border-t border-[#F0E8E0] space-y-2.5">
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Daily goal presets">
              {GOAL_PRESETS.map((mins) => {
                const active = targetMinutes === mins;
                return (
                  <button
                    key={mins}
                    type="button"
                    tabIndex={editing ? 0 : -1}
                    aria-pressed={active}
                    onClick={() => handleSelectPreset(mins)}
                    className={`px-2.5 py-1 rounded-full border text-[11px] font-medium transition-colors cursor-pointer tabular-nums ${
                      active
                        ? 'bg-[#A56572] border-[#A56572] text-white'
                        : 'bg-[#FAF7F4] border-[#EAE1D8] text-[#5E5751] hover:border-[#C9A98F] hover:text-[#34312F]'
                    }`}
                  >
                    {mins}m
                  </button>
                );
              })}
            </div>

            <div className="flex items-center justify-between gap-2">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleSaveDraft();
                }}
                className="flex items-center gap-2"
              >
                <label htmlFor="daily-reading-goal-input" className="text-[11px] text-[#6B645E]">
                  Custom:
                </label>
                <input
                  id="daily-reading-goal-input"
                  type="number"
                  min={5}
                  max={300}
                  step={5}
                  tabIndex={editing ? 0 : -1}
                  value={draftGoal}
                  onChange={(e) => setDraftGoal(e.target.value)}
                  className="w-16 px-2.5 py-1 rounded-full bg-[#FAF7F4] border border-[#DFD5CA] text-xs text-[#34312F] tabular-nums focus:outline-none focus:border-[#A56572]"
                />
                <span className="text-[11px] text-[#7B736C]">min/day</span>
                <button
                  type="submit"
                  tabIndex={editing ? 0 : -1}
                  className="px-2.5 py-1 rounded-full bg-[#34312F] hover:bg-[#4B4643] text-white text-[11px] font-medium cursor-pointer"
                >
                  Save
                </button>
              </form>

              {todayMinutes > 0 && (
                <button
                  type="button"
                  tabIndex={editing ? 0 : -1}
                  onClick={handleResetToday}
                  title="Reset today's logged minutes"
                  className="inline-flex items-center gap-1 text-[11px] text-[#7B736C] hover:text-[#9E3535] transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" aria-hidden="true" />
                  <span>Reset day</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
