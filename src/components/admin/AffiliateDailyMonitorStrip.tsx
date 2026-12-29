import { useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  History,
  Play,
  RefreshCw,
} from 'lucide-react';
import {
  formatCountdownUntil,
  getNextScheduledRunDate,
  type DailyMonitorState,
} from '../../lib/affiliateDailyMonitor';

interface AffiliateDailyMonitorStripProps {
  state: DailyMonitorState;
  running: boolean;
  progress: { done: number; total: number } | null;
  verifiableCount: number;
  onToggleEnabled: (enabled: boolean) => void;
  onChangeTime: (nextTime: string) => void;
  onSimulateRun: () => void;
  onClearFlags: () => void;
  onFocusBroken: () => void;
}

function formatShortTimestamp(iso: string | null): string {
  if (!iso) return 'Not run yet';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Not run yet';
  return d.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function AffiliateDailyMonitorStrip({
  state,
  running,
  progress,
  verifiableCount,
  onToggleEnabled,
  onChangeTime,
  onSimulateRun,
  onClearFlags,
  onFocusBroken,
}: AffiliateDailyMonitorStripProps) {
  const [showHistory, setShowHistory] = useState(false);

  const nextRun = getNextScheduledRunDate(state.scheduledTime);
  const countdownLabel = state.enabled ? formatCountdownUntil(nextRun) : 'Paused';
  const hasNewFlags = state.newlyBroken.length > 0;

  return (
    <div className="px-6 py-4 bg-[#FAF7F4]/80 border-b border-[#EFE8E1] space-y-3">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <div
            className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
              running
                ? 'bg-[#F8F1F2] text-[#A56572]'
                : hasNewFlags
                ? 'bg-[#FDF2F2] text-[#9E3535]'
                : state.enabled
                ? 'bg-[#F4F8F4] text-[#2D5F36]'
                : 'bg-[#EFE8E1] text-[#6B645E]'
            }`}
          >
            {running ? (
              <RefreshCw className="w-4 h-4 animate-spin" />
            ) : (
              <CalendarClock className="w-4 h-4" />
            )}
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-[#34312F]">
                Scheduled Daily Background Check
              </span>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-medium border ${
                  running
                    ? 'bg-[#F8F1F2] border-[#E6CFD4] text-[#7D4652]'
                    : state.enabled
                    ? 'bg-[#F4F8F4] border-[#D4E4D4] text-[#2D5F36]'
                    : 'bg-white border-[#DFD5CA] text-[#6B645E]'
                }`}
              >
                {running && progress
                  ? `Pinging ${progress.done}/${progress.total}…`
                  : state.enabled
                  ? `Active · Next ${countdownLabel}`
                  : 'Paused'}
              </span>
            </div>
            <p className="text-[11px] text-[#6B645E] mt-0.5">
              Last run: {formatShortTimestamp(state.lastRunAt)}
              {state.lastRunSource ? ` (${state.lastRunSource})` : ''}
              {' · '}
              Daily window: {state.scheduledTime} local
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <label className="inline-flex items-center gap-1.5 text-[11px] text-[#5E5751] bg-white border border-[#DFD5CA] rounded-lg px-2.5 py-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={state.enabled}
              onChange={(e) => onToggleEnabled(e.target.checked)}
              className="accent-[#A56572]"
            />
            <span>Daily Auto-Ping</span>
          </label>

          <input
            type="time"
            value={state.scheduledTime}
            onChange={(e) => onChangeTime(e.target.value)}
            aria-label="Daily background check time"
            className="px-2.5 py-1.5 bg-white border border-[#DFD5CA] rounded-lg text-[11px] text-[#34312F] tabular-nums focus:outline-none focus:border-[#A56572]"
          />

          <button
            type="button"
            disabled={running || verifiableCount === 0}
            onClick={onSimulateRun}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#A56572] hover:bg-[#925562] text-white text-[11px] font-medium disabled:opacity-60 cursor-pointer"
          >
            {running ? (
              <RefreshCw className="w-3 h-3 animate-spin" />
            ) : (
              <Play className="w-3 h-3 fill-current" />
            )}
            <span>{running ? 'Running Check…' : 'Simulate Daily Run'}</span>
          </button>

          {state.history.length > 0 && (
            <button
              type="button"
              onClick={() => setShowHistory((v) => !v)}
              aria-expanded={showHistory}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-[#DFD5CA] hover:border-[#A56572] text-[11px] font-medium text-[#5E5751] cursor-pointer"
            >
              <History className="w-3 h-3 text-[#8C715B]" />
              <span>Runs ({state.history.length})</span>
              {showHistory ? (
                <ChevronUp className="w-3 h-3" />
              ) : (
                <ChevronDown className="w-3 h-3" />
              )}
            </button>
          )}
        </div>
      </div>

      {/* Newly Broken Alert Banner */}
      {hasNewFlags && (
        <div className="p-3 rounded-xl bg-[#FDF2F2] border border-[#F1D5D5] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs text-[#9E3535]">
          <div className="flex items-start gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <p className="font-semibold">
                {state.newlyBroken.length} newly broken affiliate{' '}
                {state.newlyBroken.length === 1 ? 'link' : 'links'} flagged
              </p>
              <p className="text-[11px] opacity-90 truncate mt-0.5">
                {state.newlyBroken
                  .slice(0, 3)
                  .map((f) => `${f.label} (${f.statusCode ?? 'ERR'})`)
                  .join(' · ')}
                {state.newlyBroken.length > 3 ? ` +${state.newlyBroken.length - 3} more` : ''}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onFocusBroken}
              className="px-2.5 py-1 rounded-lg bg-white border border-[#F1D5D5] font-medium hover:bg-[#FFF8F8] cursor-pointer"
            >
              Review Broken
            </button>
            <button
              type="button"
              onClick={onClearFlags}
              className="px-2.5 py-1 rounded-lg bg-white/70 border border-[#F1D5D5] text-[11px] font-medium hover:bg-white cursor-pointer"
            >
              Dismiss Flags
            </button>
          </div>
        </div>
      )}

      {/* Expandable Recent Runs Log */}
      {showHistory && state.history.length > 0 && (
        <div className="bg-white border border-[#EAE1D8] rounded-xl overflow-hidden">
          <div className="divide-y divide-[#F3ECE6]">
            {state.history.map((entry) => (
              <div
                key={entry.id}
                className="px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]"
              >
                <div className="flex items-center gap-2">
                  {entry.broken > 0 ? (
                    <AlertTriangle className="w-3.5 h-3.5 text-[#9E3535] shrink-0" />
                  ) : (
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#2D5F36] shrink-0" />
                  )}
                  <span className="font-medium text-[#34312F]">
                    {formatShortTimestamp(entry.ranAt)}
                  </span>
                  <span className="px-1.5 py-0.5 rounded bg-[#FAF7F4] border border-[#EAE1D8] text-[10px] text-[#6B645E] capitalize">
                    {entry.source}
                  </span>
                </div>
                <div className="flex items-center gap-3 text-[#5E5751] tabular-nums">
                  <span>{entry.checked} pinged</span>
                  <span className="text-[#2D5F36]">{entry.healthy} ok</span>
                  {entry.warning > 0 && (
                    <span className="text-[#6B4F1D]">{entry.warning} warn</span>
                  )}
                  <span className={entry.broken > 0 ? 'text-[#9E3535] font-semibold' : ''}>
                    {entry.broken} broken
                  </span>
                  {entry.newlyBrokenCount > 0 && (
                    <span className="px-1.5 py-0.5 rounded-full bg-[#FDF2F2] text-[#9E3535] font-semibold text-[10px]">
                      +{entry.newlyBrokenCount} new
                    </span>
                  )}
                  <span className="text-[#8C715B]">
                    {(entry.durationMs / 1000).toFixed(1)}s
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
