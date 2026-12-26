import { CalendarClock, Play, RefreshCw } from 'lucide-react';
import type { AffiliateCronState } from '../../lib/affiliateHealth';

interface WeeklyCronCardProps {
  state: AffiliateCronState | null;
  loading: boolean;
  running: boolean;
  saving: boolean;
  onToggle: (enabled: boolean) => Promise<void>;
  onRunNow: () => Promise<void>;
  onLoadResults?: () => void;
}

function formatDateTime(iso: string | null): string {
  if (!iso) return 'Not scheduled';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Not scheduled';
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function WeeklyCronCard({
  state,
  loading,
  running,
  saving,
  onToggle,
  onRunNow,
  onLoadResults,
}: WeeklyCronCardProps) {
  const enabled = Boolean(state?.enabled);
  const summary = state?.lastRunSummary;
  const hasResults = Boolean(state?.results && state.results.length > 0);

  return (
    <div className="bg-white border border-[#E5DBD1] rounded-2xl p-5 flex flex-col gap-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-xl bg-[#FAF7F4] border border-[#EAE1D8] flex items-center justify-center shrink-0">
            <CalendarClock className="w-4 h-4 text-[#A56572]" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-serif text-lg font-semibold text-[#34312F]">
                Weekly Automated Background Scan
              </h3>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-medium border ${
                  enabled
                    ? 'bg-[#F4F8F4] border-[#D4E4D4] text-[#2D5F36]'
                    : 'bg-[#FAF7F4] border-[#EAE1D8] text-[#7B736C]'
                }`}
              >
                {enabled ? 'Active · Every 7 days' : 'Paused'}
              </span>
            </div>
            <p className="text-xs text-[#7B736C] mt-0.5">
              Automatically runs batch HTTP HEAD status code checks for all affiliate and product URLs in the background once per week.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {hasResults && onLoadResults && (
            <button
              type="button"
              onClick={onLoadResults}
              className="px-3.5 py-2 rounded-full bg-white border border-[#DFD5CA] text-xs font-medium text-[#34312F] hover:border-[#8C715B] cursor-pointer whitespace-nowrap"
            >
              Load Results
            </button>
          )}
          <button
            type="button"
            disabled={running || loading}
            onClick={() => void onRunNow()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white border border-[#DFD5CA] text-xs font-medium text-[#34312F] hover:border-[#A56572] disabled:opacity-60 cursor-pointer whitespace-nowrap"
          >
            {running ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin text-[#A56572]" />
            ) : (
              <Play className="w-3.5 h-3.5 text-[#A56572]" />
            )}
            <span>{running ? 'Running…' : 'Run Now'}</span>
          </button>
          <button
            type="button"
            role="switch"
            aria-checked={enabled}
            aria-label="Toggle weekly automated background URL scan"
            disabled={saving || loading}
            onClick={() => void onToggle(!enabled)}
            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors cursor-pointer disabled:opacity-60 ${
              enabled
                ? 'bg-[#34312F] border-[#34312F]'
                : 'bg-[#EAE1D8] border-[#DFD5CA]'
            }`}
          >
            <span
              className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                enabled ? 'translate-x-5' : 'translate-x-1'
              }`}
            />
          </button>
        </div>
      </div>

      {/* Schedule & Latest Run Summary */}
      <div className="pt-3 border-t border-[#F3ECE6] flex flex-col md:flex-row md:items-center justify-between gap-3 text-[11px] text-[#6B645E]">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
          <span>
            <strong className="font-medium text-[#34312F]">Last run:</strong>{' '}
            {state?.lastRunAt ? formatDateTime(state.lastRunAt) : 'Never'}
            {state?.lastRunDurationMs ? ` (${(state.lastRunDurationMs / 1000).toFixed(1)}s)` : ''}
          </span>
          <span>
            <strong className="font-medium text-[#34312F]">Next run:</strong>{' '}
            {enabled ? formatDateTime(state?.nextRunAt || null) : 'Disabled'}
          </span>
        </div>

        {summary && (
          <div className="flex flex-wrap items-center gap-1.5 tabular-nums">
            <span className="px-2 py-0.5 rounded-full bg-[#F4F8F4] border border-[#D4E4D4] text-[#2D5F36] font-medium">
              2xx: {summary.ok2xx}
            </span>
            <span className="px-2 py-0.5 rounded-full bg-[#FAF7F4] border border-[#EAE1D8] text-[#5E5751] font-medium">
              3xx: {summary.redirect3xx}
            </span>
            <span className="px-2 py-0.5 rounded-full bg-[#FFFBF2] border border-[#EAD7B1] text-[#6B4F1D] font-medium">
              4xx: {summary.client4xx}
            </span>
            {summary.server5xx > 0 && (
              <span className="px-2 py-0.5 rounded-full bg-[#FFFBF2] border border-[#EAD7B1] text-[#6B4F1D] font-medium">
                5xx: {summary.server5xx}
              </span>
            )}
            {summary.errors > 0 && (
              <span className="px-2 py-0.5 rounded-full bg-[#FDF2F2] border border-[#F1D5D5] text-[#9E3535] font-medium">
                ERR: {summary.errors}
              </span>
            )}
          </div>
        )}
      </div>

      {state?.lastError && (
        <div className="px-3 py-2 rounded-lg bg-[#FDF2F2] border border-[#F1D5D5] text-[11px] text-[#9E3535]">
          Last scheduled run note: {state.lastError}
        </div>
      )}
    </div>
  );
}
