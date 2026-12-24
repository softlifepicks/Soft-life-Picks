import { useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, Pause, Play, RotateCcw } from 'lucide-react';
import { addReadingMinutesToday } from '../lib/readingGoal';

interface ReadingSprintTimerProps {
  /** Total estimated reading minutes for the user's current reading list. */
  suggestedMinutes: number;
  /** Called whenever the sprint active/running state changes so the parent can keep it visible. */
  onStatusChange?: (status: { running: boolean; started: boolean; completed: boolean }) => void;
}

interface StoredSprintState {
  durationSec: number;
  remainingSec: number;
  running: boolean;
  endAtMs: number | null;
}

const STORAGE_KEY = 'slp_reading_sprint_v1';
const RING_RADIUS = 20;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;
const PRESET_MINUTES = [5, 15, 25];

function clampMinutes(mins: number): number {
  if (!Number.isFinite(mins) || mins < 1) return 15;
  return Math.min(180, Math.max(1, Math.round(mins)));
}

function loadSprintState(defaultMinutes: number): StoredSprintState {
  const fallbackDuration = clampMinutes(defaultMinutes) * 60;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return {
        durationSec: fallbackDuration,
        remainingSec: fallbackDuration,
        running: false,
        endAtMs: null,
      };
    }
    const parsed = JSON.parse(raw) as Partial<StoredSprintState>;
    const durationSec =
      typeof parsed.durationSec === 'number' && parsed.durationSec >= 60 && parsed.durationSec <= 10800
        ? Math.round(parsed.durationSec)
        : fallbackDuration;

    if (parsed.running && typeof parsed.endAtMs === 'number') {
      const remaining = Math.max(0, Math.ceil((parsed.endAtMs - Date.now()) / 1000));
      if (remaining === 0) {
        return {
          durationSec,
          remainingSec: 0,
          running: false,
          endAtMs: null,
        };
      }
      return {
        durationSec,
        remainingSec: remaining,
        running: true,
        endAtMs: parsed.endAtMs,
      };
    }

    const remainingSec =
      typeof parsed.remainingSec === 'number' && parsed.remainingSec >= 0
        ? Math.min(durationSec, Math.round(parsed.remainingSec))
        : durationSec;

    return {
      durationSec,
      remainingSec,
      running: false,
      endAtMs: null,
    };
  } catch {
    return {
      durationSec: fallbackDuration,
      remainingSec: fallbackDuration,
      running: false,
      endAtMs: null,
    };
  }
}

function saveSprintState(state: StoredSprintState): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Storage unavailable in restricted browser context
  }
}

function formatClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.round(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hrs > 0) return `${hrs}:${pad(mins)}:${pad(secs)}`;
  return `${pad(mins)}:${pad(secs)}`;
}

export function ReadingSprintTimer({
  suggestedMinutes,
  onStatusChange,
}: ReadingSprintTimerProps) {
  const fullListMinutes = clampMinutes(suggestedMinutes);
  const defaultMinutes = PRESET_MINUTES.includes(fullListMinutes)
    ? fullListMinutes
    : fullListMinutes <= 25
    ? fullListMinutes
    : 15;

  const [state, setState] = useState<StoredSprintState>(() => loadSprintState(defaultMinutes));
  const creditedRef = useRef(false);

  // Keep state synced to localStorage
  useEffect(() => {
    saveSprintState(state);
  }, [state]);

  const completed = state.remainingSec === 0 && !state.running;
  const started = state.running || (state.remainingSec < state.durationSec && state.remainingSec > 0);

  useEffect(() => {
    onStatusChange?.({ running: state.running, started, completed });
  }, [state.running, started, completed, onStatusChange]);

  const completedMinutesRef = useRef<number | null>(null);

  // Tick smoothly every 500ms while active, anchored to endAtMs to prevent drift
  useEffect(() => {
    if (!state.running || state.endAtMs === null) return;
    creditedRef.current = false;
    const endAt = state.endAtMs;
    const sprintMinutes = Math.max(1, Math.round(state.durationSec / 60));

    const tick = () => {
      const remaining = Math.max(0, Math.ceil((endAt - Date.now()) / 1000));
      if (remaining === 0 && !creditedRef.current) {
        creditedRef.current = true;
        completedMinutesRef.current = sprintMinutes;
        setState((prev) =>
          prev.running ? { ...prev, remainingSec: 0, running: false, endAtMs: null } : prev
        );
        return;
      }
      setState((prev) => {
        if (!prev.running || remaining === prev.remainingSec) return prev;
        return { ...prev, remainingSec: remaining };
      });
    };

    tick();
    const id = window.setInterval(tick, 500);
    return () => window.clearInterval(id);
  }, [state.running, state.endAtMs, state.durationSec]);

  useEffect(() => {
    if (completed && completedMinutesRef.current !== null) {
      const mins = completedMinutesRef.current;
      completedMinutesRef.current = null;
      addReadingMinutesToday(mins);
    }
  }, [completed]);

  const presetOptions = useMemo(() => {
    const items = PRESET_MINUTES.map((m) => ({ minutes: m, label: `${m}m` }));
    if (fullListMinutes >= 1 && !PRESET_MINUTES.includes(fullListMinutes)) {
      items.push({ minutes: fullListMinutes, label: `Full (${fullListMinutes}m)` });
    }
    return items;
  }, [fullListMinutes]);

  const progressRatio =
    state.durationSec > 0
      ? Math.min(1, Math.max(0, (state.durationSec - state.remainingSec) / state.durationSec))
      : 0;
  const dashOffset = RING_CIRCUMFERENCE * (1 - progressRatio);
  const selectedMinutes = Math.round(state.durationSec / 60);

  const handleSelectDuration = (minutes: number) => {
    const durationSec = clampMinutes(minutes) * 60;
    setState({
      durationSec,
      remainingSec: durationSec,
      running: false,
      endAtMs: null,
    });
  };

  const handleToggleRun = () => {
    setState((prev) => {
      if (prev.running) {
        const remaining =
          prev.endAtMs !== null
            ? Math.max(0, Math.ceil((prev.endAtMs - Date.now()) / 1000))
            : prev.remainingSec;
        return { ...prev, remainingSec: remaining, running: false, endAtMs: null };
      }
      const startFrom = prev.remainingSec > 0 ? prev.remainingSec : prev.durationSec;
      return {
        ...prev,
        remainingSec: startFrom,
        running: true,
        endAtMs: Date.now() + startFrom * 1000,
      };
    });
  };

  const handleReset = () => {
    setState((prev) => ({
      ...prev,
      remainingSec: prev.durationSec,
      running: false,
      endAtMs: null,
    }));
  };

  const statusText = completed
    ? 'Sprint complete'
    : state.running
    ? 'Reading sprint in progress'
    : started
    ? 'Sprint paused'
    : 'Plan a reading sprint';

  return (
    <div className="pt-3 mt-3 border-t border-[#EAE1D8] space-y-3">
      {/* Main Countdown Row */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          {/* Circular Countdown Progress Ring */}
          <div
            className={`relative w-12 h-12 shrink-0 flex items-center justify-center rounded-full transition-shadow duration-300 ${
              completed ? 'badge-pulse-rose bg-[#FAF2EE]' : ''
            }`}
          >
            <svg
              className="w-12 h-12 -rotate-90"
              viewBox="0 0 48 48"
              aria-hidden="true"
            >
              <circle
                cx="24"
                cy="24"
                r={RING_RADIUS}
                fill="none"
                stroke="#EFE8E1"
                strokeWidth="3"
              />
              <circle
                cx="24"
                cy="24"
                r={RING_RADIUS}
                fill="none"
                stroke="#A56572"
                strokeWidth="3"
                strokeLinecap="round"
                strokeDasharray={RING_CIRCUMFERENCE}
                strokeDashoffset={dashOffset}
                className="transition-[stroke-dashoffset] duration-300 ease-out"
              />
            </svg>
            <span className="absolute inset-0 flex items-center justify-center text-[10px] font-semibold text-[#34312F] tabular-nums">
              {completed ? (
                <CheckCircle2
                  className="w-4 h-4 text-[#A56572] badge-pop-in"
                  aria-hidden="true"
                />
              ) : (
                `${Math.round(progressRatio * 100)}%`
              )}
            </span>
          </div>

          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <p
                aria-live="polite"
                aria-label={`Reading sprint timer: ${formatClock(state.remainingSec)} remaining`}
                className="font-serif text-2xl font-semibold text-[#34312F] leading-none tabular-nums"
              >
                {formatClock(state.remainingSec)}
              </p>
              {completed && (
                <span className="badge-pop-in badge-pulse-rose inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#FAF2EE] border border-[#E2C9C2] text-[10px] font-semibold uppercase tracking-wider text-[#A56572] whitespace-nowrap">
                  <span
                    aria-hidden="true"
                    className="badge-ping-dot w-1.5 h-1.5 rounded-full bg-[#A56572] text-[#A56572]"
                  />
                  <span>Done</span>
                </span>
              )}
            </div>
            <p className="text-[11px] text-[#7B736C] mt-1 flex items-center gap-1.5 truncate">
              {state.running && (
                <span
                  aria-hidden="true"
                  className="badge-ping-dot w-1.5 h-1.5 rounded-full bg-[#A56572] text-[#A56572] shrink-0"
                />
              )}
              <span className="truncate">{statusText}</span>
            </p>
          </div>
        </div>

        {/* Start / Pause + Reset Controls */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleToggleRun}
            aria-label={
              state.running
                ? 'Pause reading sprint'
                : completed
                ? 'Restart reading sprint'
                : started
                ? 'Resume reading sprint'
                : 'Start reading sprint'
            }
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              state.running
                ? 'bg-[#34312F] hover:bg-[#4B4643] text-white'
                : 'bg-[#A56572] hover:bg-[#925562] text-white'
            }`}
          >
            {state.running ? (
              <>
                <Pause className="w-3 h-3" aria-hidden="true" />
                <span>Pause</span>
              </>
            ) : (
              <>
                <Play className="w-3 h-3 fill-current" aria-hidden="true" />
                <span>{completed ? 'Again' : started ? 'Resume' : 'Start'}</span>
              </>
            )}
          </button>

          {(started || completed) && (
            <button
              type="button"
              onClick={handleReset}
              aria-label="Reset reading sprint timer"
              title="Reset timer"
              className="p-1.5 rounded-full border border-[#DFD5CA] bg-[#FFFDFA] text-[#6B645E] hover:text-[#34312F] hover:border-[#C9A98F] transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* Sprint Length Preset Pills */}
      <div
        className="flex flex-wrap items-center gap-1.5"
        role="group"
        aria-label="Choose reading sprint length"
      >
        {presetOptions.map((opt) => {
          const active = selectedMinutes === opt.minutes;
          return (
            <button
              key={opt.minutes}
              type="button"
              aria-pressed={active}
              onClick={() => handleSelectDuration(opt.minutes)}
              className={`px-2.5 py-1 rounded-full border text-[11px] font-medium transition-colors cursor-pointer tabular-nums ${
                active
                  ? 'bg-[#F4E8E5] border-[#E2C9C2] text-[#A56572]'
                  : 'bg-[#FFFDFA] border-[#EAE1D8] text-[#6B645E] hover:border-[#C9A98F] hover:text-[#34312F]'
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
