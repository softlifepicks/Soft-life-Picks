import type { LinkHealthResult, LinkHealthStatus } from './affiliateHealth';

export interface NewlyBrokenFlag {
  healthKey: string;
  label: string;
  url: string;
  statusCode: number | null;
  reason: string;
  previousStatus: LinkHealthStatus | 'unchecked';
  detectedAt: string;
}

export interface DailyRunLogEntry {
  id: string;
  ranAt: string;
  source: 'scheduled' | 'simulated';
  checked: number;
  healthy: number;
  warning: number;
  broken: number;
  newlyBrokenCount: number;
  durationMs: number;
}

export interface DailyMonitorState {
  enabled: boolean;
  scheduledTime: string; // HH:MM (24-hour local)
  lastRunAt: string | null;
  lastRunSource: 'scheduled' | 'simulated' | null;
  newlyBroken: NewlyBrokenFlag[];
  history: DailyRunLogEntry[];
}

const DAILY_MONITOR_STORAGE_KEY = 'slp_affiliate_daily_monitor_v1';
const MAX_HISTORY_ENTRIES = 6;
const DEFAULT_TIME = '06:00';

export const DEFAULT_DAILY_MONITOR_STATE: DailyMonitorState = {
  enabled: true,
  scheduledTime: DEFAULT_TIME,
  lastRunAt: null,
  lastRunSource: null,
  newlyBroken: [],
  history: [],
};

export function normalizeScheduleTime(value: string | undefined): string {
  if (!value || !/^\d{2}:\d{2}$/.test(value)) return DEFAULT_TIME;
  const [h, m] = value.split(':').map(Number);
  if (h < 0 || h > 23 || m < 0 || m > 59) return DEFAULT_TIME;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function loadDailyMonitorState(): DailyMonitorState {
  if (typeof window === 'undefined') return DEFAULT_DAILY_MONITOR_STATE;
  try {
    const raw = window.localStorage.getItem(DAILY_MONITOR_STORAGE_KEY);
    if (!raw) return DEFAULT_DAILY_MONITOR_STATE;
    const parsed = JSON.parse(raw) as Partial<DailyMonitorState>;
    return {
      enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : true,
      scheduledTime: normalizeScheduleTime(parsed.scheduledTime),
      lastRunAt: typeof parsed.lastRunAt === 'string' ? parsed.lastRunAt : null,
      lastRunSource:
        parsed.lastRunSource === 'scheduled' || parsed.lastRunSource === 'simulated'
          ? parsed.lastRunSource
          : null,
      newlyBroken: Array.isArray(parsed.newlyBroken) ? parsed.newlyBroken : [],
      history: Array.isArray(parsed.history)
        ? parsed.history.slice(0, MAX_HISTORY_ENTRIES)
        : [],
    };
  } catch {
    return DEFAULT_DAILY_MONITOR_STATE;
  }
}

export function saveDailyMonitorState(state: DailyMonitorState): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      DAILY_MONITOR_STORAGE_KEY,
      JSON.stringify({
        ...state,
        history: state.history.slice(0, MAX_HISTORY_ENTRIES),
      })
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function getNextScheduledRunDate(scheduledTime: string, now = new Date()): Date {
  const [h, m] = normalizeScheduleTime(scheduledTime).split(':').map(Number);
  const next = new Date(now);
  next.setHours(h, m, 0, 0);
  if (next.getTime() <= now.getTime()) {
    next.setDate(next.getDate() + 1);
  }
  return next;
}

export function isDailyRunDue(state: DailyMonitorState, now = new Date()): boolean {
  if (!state.enabled) return false;
  if (!state.lastRunAt) return true;
  const last = new Date(state.lastRunAt).getTime();
  if (Number.isNaN(last)) return true;

  const [h, m] = normalizeScheduleTime(state.scheduledTime).split(':').map(Number);
  const todayScheduled = new Date(now);
  todayScheduled.setHours(h, m, 0, 0);

  // Due if today's scheduled window has already passed and we haven't run since then,
  // or if more than 24h have elapsed since the previous run.
  if (now.getTime() >= todayScheduled.getTime() && last < todayScheduled.getTime()) {
    return true;
  }
  return now.getTime() - last >= 24 * 60 * 60 * 1000;
}

export function formatCountdownUntil(target: Date, now = new Date()): string {
  const diffMs = Math.max(0, target.getTime() - now.getTime());
  const totalMin = Math.ceil(diffMs / 60_000);
  if (totalMin < 1) return 'Due now';
  if (totalMin < 60) return `in ${totalMin}m`;
  const hrs = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  return mins > 0 ? `in ${hrs}h ${mins}m` : `in ${hrs}h`;
}

export function detectNewlyBrokenLinks(
  previousResults: Record<string, LinkHealthResult>,
  newResults: LinkHealthResult[],
  labelByKey: Map<string, string>
): NewlyBrokenFlag[] {
  const nowIso = new Date().toISOString();
  const flagged: NewlyBrokenFlag[] = [];

  for (const res of newResults) {
    if (res.status !== 'broken') continue;
    const prev = previousResults[res.id];
    const prevSameUrl = prev && prev.url === res.url ? prev : undefined;
    const previousStatus: LinkHealthStatus | 'unchecked' = prevSameUrl?.status || 'unchecked';

    // Flag when newly discovered broken (previously healthy, warning, or unchecked)
    if (previousStatus !== 'broken') {
      flagged.push({
        healthKey: res.id,
        label: labelByKey.get(res.id) || res.url,
        url: res.url,
        statusCode: res.statusCode,
        reason: res.reason,
        previousStatus,
        detectedAt: nowIso,
      });
    }
  }

  return flagged;
}

export function appendDailyRunHistory(
  existing: DailyRunLogEntry[],
  entry: DailyRunLogEntry
): DailyRunLogEntry[] {
  return [entry, ...existing].slice(0, MAX_HISTORY_ENTRIES);
}
