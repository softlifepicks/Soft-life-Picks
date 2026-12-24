import { useEffect, useMemo, useState } from 'react';
import {
  Award,
  Bookmark,
  Check,
  ChevronDown,
  Clock,
  Crown,
  Flame,
  Sparkles,
} from 'lucide-react';
import {
  calculateLongestStreak,
  calculateReadingStreak,
  getLocalDateKey,
  getReadingAchievementBadges,
  getRecentGoalDays,
  getTotalReadingMinutes,
  loadDailyReadingGoal,
  READING_GOAL_UPDATED_EVENT,
  type DailyReadingGoalState,
  type StreakBadgeIconId,
} from '../lib/readingGoal';

function BadgeIcon({ id, className }: { id: StreakBadgeIconId; className?: string }) {
  switch (id) {
    case 'bookmark':
      return <Bookmark className={className} strokeWidth={1.85} aria-hidden="true" />;
    case 'flame':
      return <Flame className={className} strokeWidth={1.85} aria-hidden="true" />;
    case 'award':
      return <Award className={className} strokeWidth={1.85} aria-hidden="true" />;
    case 'sparkles':
      return <Sparkles className={className} strokeWidth={1.85} aria-hidden="true" />;
    case 'clock':
      return <Clock className={className} strokeWidth={1.85} aria-hidden="true" />;
    case 'crown':
      return <Crown className={className} strokeWidth={1.85} aria-hidden="true" />;
  }
}

export function ReadingStreakTracker() {
  const [goalState, setGoalState] = useState<DailyReadingGoalState>(() => loadDailyReadingGoal());
  const [badgesOpen, setBadgesOpen] = useState(true);

  useEffect(() => {
    const sync = () => setGoalState(loadDailyReadingGoal());
    window.addEventListener(READING_GOAL_UPDATED_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(READING_GOAL_UPDATED_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const summary = useMemo(() => {
    const todayKey = getLocalDateKey();
    const todayMet = (goalState.history[todayKey] || 0) >= Math.max(1, goalState.goalMinutes);
    const currentStreak = calculateReadingStreak(goalState);
    const bestStreak = Math.max(currentStreak, calculateLongestStreak(goalState));
    const totalMinutes = getTotalReadingMinutes(goalState);
    const recentDays = getRecentGoalDays(goalState, 7);
    const badges = getReadingAchievementBadges(goalState);
    const unlockedCount = badges.filter((b) => b.unlocked).length;
    const nextLockedBadge = badges.find((b) => !b.unlocked) || null;
    const latestUnlockedId = [...badges].reverse().find((b) => b.unlocked)?.id || null;

    return {
      todayMet,
      currentStreak,
      bestStreak,
      totalMinutes,
      recentDays,
      badges,
      unlockedCount,
      nextLockedBadge,
      latestUnlockedId,
    };
  }, [goalState]);

  const hasActiveStreak = summary.currentStreak > 0;

  return (
    <section
      aria-label="Daily reading streak and achievement badges"
      className={`mb-4 rounded-2xl border p-3.5 space-y-3 transition-[background-color,border-color,box-shadow] duration-300 ${
        summary.todayMet && hasActiveStreak
          ? 'bg-[#FAF2EE] border-[#E2C9C2] matte-shadow-xs'
          : 'bg-[#FFFDFA] border-[#EAE1D8]'
      }`}
    >
      {/* Streak Counter Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 transition-colors duration-300 ${
              summary.todayMet && hasActiveStreak
                ? 'bg-[#A56572] text-white badge-pulse-rose badge-pop-in'
                : hasActiveStreak
                ? 'bg-[#F4E8E5] text-[#A56572]'
                : 'bg-[#F8F4F0] text-[#8C715B]'
            }`}
          >
            <Flame className="w-4 h-4" strokeWidth={1.9} aria-hidden="true" />
          </div>

          <div className="min-w-0">
            <p className="text-[11px] uppercase tracking-wider font-medium text-[#8C715B] leading-tight">
              Reading Streak
            </p>
            <div className="flex items-baseline gap-1.5">
              <span className="font-serif text-2xl font-semibold text-[#34312F] leading-none tabular-nums">
                {summary.currentStreak}
              </span>
              <span className="text-xs font-medium text-[#5E5751] truncate">
                {summary.currentStreak === 1 ? 'consecutive day' : 'consecutive days'}
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0 text-right tabular-nums">
          <div>
            <p className="text-[10px] uppercase tracking-wider text-[#7B736C] leading-tight">
              Best
            </p>
            <p className="text-xs font-semibold text-[#34312F]">{summary.bestStreak}d</p>
          </div>
          <div className="h-6 w-px bg-[#EAE1D8]" aria-hidden="true" />
          <div>
            <p className="text-[10px] uppercase tracking-wider text-[#7B736C] leading-tight">
              Total
            </p>
            <p className="text-xs font-semibold text-[#34312F]">{summary.totalMinutes}m</p>
          </div>
        </div>
      </div>

      {/* 7-Day Consecutive Dots Strip */}
      <div
        role="list"
        aria-label="Past 7 days reading goal status"
        className="grid grid-cols-7 gap-1.5 pt-0.5"
      >
        {summary.recentDays.map((day) => {
          const partial = !day.met && day.minutes > 0;
          return (
            <div
              key={day.dateKey}
              role="listitem"
              title={`${day.label}: ${day.minutes} min${day.met ? ' (Goal met)' : ''}`}
              className="flex flex-col items-center gap-1"
            >
              <span
                className={`w-7 h-7 rounded-full border inline-flex items-center justify-center transition-all duration-300 ${
                  day.met
                    ? `bg-[#A56572] border-[#A56572] text-white ${
                        day.isToday ? 'badge-pulse-rose badge-pop-in' : ''
                      }`
                    : partial
                    ? 'bg-[#F4E8E5] border-[#E2C9C2] text-[#A56572]'
                    : day.isToday
                    ? 'bg-[#FFFDFA] border-dashed border-[#A56572] text-[#A56572]'
                    : 'bg-[#FAF7F4] border-[#EAE1D8] text-[#8A8078]'
                }`}
              >
                {day.met ? (
                  <Check className="w-3.5 h-3.5" strokeWidth={2.5} aria-hidden="true" />
                ) : partial ? (
                  <span
                    aria-hidden="true"
                    className="w-1.5 h-1.5 rounded-full bg-[#A56572]"
                  />
                ) : (
                  <span className="text-[10px] font-medium tabular-nums">
                    {day.dayInitial}
                  </span>
                )}
              </span>
              <span
                className={`text-[9px] leading-none ${
                  day.isToday ? 'font-semibold text-[#A56572]' : 'text-[#7B736C]'
                }`}
              >
                {day.isToday ? 'Today' : day.dayInitial}
              </span>
            </div>
          );
        })}
      </div>

      {/* Achievement Badges Toggle Header */}
      <div className="pt-2 border-t border-[#F0E8E0]">
        <button
          type="button"
          onClick={() => setBadgesOpen((prev) => !prev)}
          aria-expanded={badgesOpen}
          className="w-full flex items-center justify-between gap-2 text-left cursor-pointer group"
        >
          <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#5E5751] group-hover:text-[#34312F] transition-colors">
            <Award className="w-3.5 h-3.5 text-[#A56572]" strokeWidth={1.85} aria-hidden="true" />
            <span>Achievement Badges</span>
            <span className="px-1.5 py-0.5 rounded-full bg-[#F4ECE7] text-[10px] font-semibold text-[#7B736C] tabular-nums leading-none">
              {summary.unlockedCount}/{summary.badges.length}
            </span>
          </span>
          <ChevronDown
            className={`w-3.5 h-3.5 text-[#7B736C] transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
              badgesOpen ? 'rotate-180' : ''
            }`}
            aria-hidden="true"
          />
        </button>

        {/* Smooth Accordion Badges Grid */}
        <div
          className="drawer-accordion"
          data-open={badgesOpen ? 'true' : 'false'}
          aria-hidden={!badgesOpen}
        >
          <div className="drawer-accordion-inner">
            <div className="pt-2.5 grid grid-cols-3 gap-2">
              {summary.badges.map((badge) => {
                const isLatest = badge.unlocked && badge.id === summary.latestUnlockedId;
                const progressPct = Math.round(
                  (badge.progressCurrent / Math.max(1, badge.progressTarget)) * 100
                );

                return (
                  <div
                    key={badge.id}
                    title={`${badge.title} (${badge.requirementLabel})${
                      badge.unlocked ? ' · Unlocked' : ''
                    }`}
                    className={`rounded-xl border p-2 text-center flex flex-col items-center gap-1 transition-all duration-300 ${
                      badge.unlocked
                        ? `bg-[#FAF2EE] border-[#E2C9C2] text-[#34312F] ${
                            isLatest && summary.todayMet ? 'badge-pulse-rose badge-pop-in' : ''
                          }`
                        : 'bg-[#FAF7F4] border-[#EAE1D8] text-[#7B736C]'
                    }`}
                  >
                    <div
                      className={`relative w-7 h-7 rounded-full flex items-center justify-center ${
                        badge.unlocked
                          ? 'bg-[#A56572] text-white'
                          : 'bg-[#F4ECE7] text-[#8A8078]'
                      }`}
                    >
                      <BadgeIcon id={badge.icon} className="w-3.5 h-3.5" />
                      {badge.unlocked && (
                        <span
                          aria-hidden="true"
                          className="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full bg-[#FFFDFA] border border-[#E2C9C2] text-[#A56572] inline-flex items-center justify-center"
                        >
                          <Check className="w-2 h-2" strokeWidth={3} />
                        </span>
                      )}
                    </div>

                    <p
                      className={`text-[10px] font-semibold leading-tight line-clamp-1 ${
                        badge.unlocked ? 'text-[#34312F]' : 'text-[#6B645E]'
                      }`}
                    >
                      {badge.title}
                    </p>

                    {badge.unlocked ? (
                      <span className="text-[9px] font-medium text-[#A56572] leading-none">
                        Unlocked
                      </span>
                    ) : (
                      <div className="w-full space-y-1">
                        <div className="w-full h-1 rounded-full bg-[#EFE8E1] overflow-hidden">
                          <div
                            className="h-full rounded-full bg-[#D4958A] transition-[width] duration-300"
                            style={{ width: `${progressPct}%` }}
                          />
                        </div>
                        <span className="block text-[9px] text-[#7B736C] tabular-nums leading-none">
                          {badge.progressCurrent}/{badge.progressTarget}
                          {badge.progressUnit === 'day' ? 'd' : badge.progressUnit}
                        </span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {summary.nextLockedBadge && (
              <p className="mt-2.5 text-[10px] text-[#7B736C] text-center">
                Next milestone:{' '}
                <strong className="font-medium text-[#34312F]">
                  {summary.nextLockedBadge.title}
                </strong>{' '}
                ({summary.nextLockedBadge.requirementLabel})
              </p>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
