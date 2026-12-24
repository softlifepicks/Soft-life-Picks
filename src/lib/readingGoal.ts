export interface DailyReadingGoalState {
  goalMinutes: number;
  /** Map of local date string (YYYY-MM-DD) -> logged reading minutes. */
  history: Record<string, number>;
}

const STORAGE_KEY = 'slp_daily_reading_goal_v1';
export const READING_GOAL_UPDATED_EVENT = 'slp:reading-goal-updated';
const DEFAULT_GOAL_MINUTES = 20;
const MAX_HISTORY_DAYS = 60;

export function getLocalDateKey(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function clampGoalMinutes(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_GOAL_MINUTES;
  return Math.min(300, Math.max(5, Math.round(value)));
}

function pruneHistory(history: Record<string, number>): Record<string, number> {
  const keys = Object.keys(history).sort().slice(-MAX_HISTORY_DAYS);
  const pruned: Record<string, number> = {};
  for (const k of keys) {
    const val = history[k];
    if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
      pruned[k] = Math.round(val);
    }
  }
  return pruned;
}

export function loadDailyReadingGoal(): DailyReadingGoalState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return { goalMinutes: DEFAULT_GOAL_MINUTES, history: {} };
    }
    const parsed = JSON.parse(raw) as Partial<DailyReadingGoalState>;
    const goalMinutes = clampGoalMinutes(
      typeof parsed.goalMinutes === 'number' ? parsed.goalMinutes : DEFAULT_GOAL_MINUTES
    );
    const history =
      parsed.history && typeof parsed.history === 'object' && !Array.isArray(parsed.history)
        ? pruneHistory(parsed.history as Record<string, number>)
        : {};
    return { goalMinutes, history };
  } catch {
    return { goalMinutes: DEFAULT_GOAL_MINUTES, history: {} };
  }
}

export function saveDailyReadingGoal(state: DailyReadingGoalState): DailyReadingGoalState {
  const clean: DailyReadingGoalState = {
    goalMinutes: clampGoalMinutes(state.goalMinutes),
    history: pruneHistory(state.history),
  };
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(clean));
    window.dispatchEvent(new CustomEvent(READING_GOAL_UPDATED_EVENT, { detail: clean }));
  } catch {
    // Storage unavailable in restricted context
  }
  return clean;
}

export function addReadingMinutesToday(deltaMinutes: number): DailyReadingGoalState {
  const current = loadDailyReadingGoal();
  const todayKey = getLocalDateKey();
  const nextMinutes = Math.max(0, Math.min(1440, Math.round((current.history[todayKey] || 0) + deltaMinutes)));
  const nextHistory = { ...current.history };
  if (nextMinutes > 0) {
    nextHistory[todayKey] = nextMinutes;
  } else {
    delete nextHistory[todayKey];
  }
  return saveDailyReadingGoal({ goalMinutes: current.goalMinutes, history: nextHistory });
}

export function setDailyGoalTarget(goalMinutes: number): DailyReadingGoalState {
  const current = loadDailyReadingGoal();
  return saveDailyReadingGoal({ goalMinutes, history: current.history });
}

export function resetTodayReadingMinutes(): DailyReadingGoalState {
  const current = loadDailyReadingGoal();
  const todayKey = getLocalDateKey();
  const nextHistory = { ...current.history };
  delete nextHistory[todayKey];
  return saveDailyReadingGoal({ goalMinutes: current.goalMinutes, history: nextHistory });
}

export function calculateReadingStreak(state: DailyReadingGoalState): number {
  const goal = Math.max(1, state.goalMinutes);
  let streak = 0;
  const cursor = new Date();
  const todayKey = getLocalDateKey(cursor);
  // If today's goal isn't met yet, start counting backward from yesterday so an active streak isn't broken mid-day
  if ((state.history[todayKey] || 0) < goal) {
    cursor.setDate(cursor.getDate() - 1);
  }
  for (let i = 0; i < MAX_HISTORY_DAYS; i++) {
    const key = getLocalDateKey(cursor);
    if ((state.history[key] || 0) >= goal) {
      streak += 1;
      cursor.setDate(cursor.getDate() - 1);
    } else {
      break;
    }
  }
  return streak;
}

export function calculateLongestStreak(state: DailyReadingGoalState): number {
  const goal = Math.max(1, state.goalMinutes);
  const metKeys = Object.keys(state.history)
    .filter((key) => (state.history[key] || 0) >= goal)
    .sort();
  if (metKeys.length === 0) return 0;

  let longest = 1;
  let current = 1;

  for (let i = 1; i < metKeys.length; i += 1) {
    const prev = new Date(`${metKeys[i - 1]}T12:00:00`);
    const curr = new Date(`${metKeys[i]}T12:00:00`);
    const diffDays = Math.round((curr.getTime() - prev.getTime()) / 86400000);
    if (diffDays === 1) {
      current += 1;
      if (current > longest) longest = current;
    } else if (diffDays > 1) {
      current = 1;
    }
  }
  return longest;
}

export function getTotalReadingMinutes(state: DailyReadingGoalState): number {
  return Object.values(state.history).reduce(
    (sum, mins) => sum + (typeof mins === 'number' && mins > 0 ? mins : 0),
    0
  );
}

export function getGoalMetDaysCount(state: DailyReadingGoalState): number {
  const goal = Math.max(1, state.goalMinutes);
  return Object.values(state.history).filter((mins) => mins >= goal).length;
}

export interface RecentGoalDay {
  dateKey: string;
  dayInitial: string;
  label: string;
  minutes: number;
  met: boolean;
  isToday: boolean;
}

export function getRecentGoalDays(
  state: DailyReadingGoalState,
  days = 7
): RecentGoalDay[] {
  const goal = Math.max(1, state.goalMinutes);
  const today = new Date();
  const out: RecentGoalDay[] = [];

  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - offset);
    const key = getLocalDateKey(d);
    const minutes = state.history[key] || 0;
    const isToday = offset === 0;
    const weekday = d.toLocaleDateString('en-US', { weekday: 'short' });
    const monthDay = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    out.push({
      dateKey: key,
      dayInitial: weekday.charAt(0),
      label: isToday ? `Today (${monthDay})` : `${weekday} (${monthDay})`,
      minutes,
      met: minutes >= goal,
      isToday,
    });
  }
  return out;
}

export type StreakBadgeIconId = 'bookmark' | 'flame' | 'award' | 'sparkles' | 'clock' | 'crown';

export interface ReadingAchievementBadge {
  id: string;
  title: string;
  requirementLabel: string;
  icon: StreakBadgeIconId;
  unlocked: boolean;
  progressCurrent: number;
  progressTarget: number;
  progressUnit: string;
}

export function getReadingAchievementBadges(
  state: DailyReadingGoalState
): ReadingAchievementBadge[] {
  const bestStreak = Math.max(calculateReadingStreak(state), calculateLongestStreak(state));
  const metDays = getGoalMetDaysCount(state);
  const totalMinutes = getTotalReadingMinutes(state);

  return [
    {
      id: 'first-chapter',
      title: 'First Chapter',
      requirementLabel: 'Hit daily goal once',
      icon: 'bookmark',
      unlocked: metDays >= 1,
      progressCurrent: Math.min(1, metDays),
      progressTarget: 1,
      progressUnit: 'day',
    },
    {
      id: 'three-day-spark',
      title: '3-Day Spark',
      requirementLabel: '3-day streak',
      icon: 'flame',
      unlocked: bestStreak >= 3,
      progressCurrent: Math.min(3, bestStreak),
      progressTarget: 3,
      progressUnit: 'd',
    },
    {
      id: 'weekly-ritual',
      title: 'Weekly Ritual',
      requirementLabel: '7-day streak',
      icon: 'award',
      unlocked: bestStreak >= 7,
      progressCurrent: Math.min(7, bestStreak),
      progressTarget: 7,
      progressUnit: 'd',
    },
    {
      id: 'fortnight-flow',
      title: 'Fortnight Flow',
      requirementLabel: '14-day streak',
      icon: 'sparkles',
      unlocked: bestStreak >= 14,
      progressCurrent: Math.min(14, bestStreak),
      progressTarget: 14,
      progressUnit: 'd',
    },
    {
      id: 'hour-reader',
      title: 'Hour Club',
      requirementLabel: '60 total minutes',
      icon: 'clock',
      unlocked: totalMinutes >= 60,
      progressCurrent: Math.min(60, totalMinutes),
      progressTarget: 60,
      progressUnit: 'm',
    },
    {
      id: 'monthly-devotee',
      title: '30-Day Habit',
      requirementLabel: '30-day streak',
      icon: 'crown',
      unlocked: bestStreak >= 30,
      progressCurrent: Math.min(30, bestStreak),
      progressTarget: 30,
      progressUnit: 'd',
    },
  ];
}

