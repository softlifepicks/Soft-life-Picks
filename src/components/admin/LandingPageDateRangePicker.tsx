import { Calendar, X } from 'lucide-react';
import {
  formatDateRangeLabel,
  isDateRangeActive,
  presetToDateRange,
  toUtcDateKey,
} from '../../lib/landingPageAbMath';
import type {
  LandingDateRangeFilter,
  LandingDateRangePreset,
} from '../../types/landingPage';

interface LandingPageDateRangePickerProps {
  value: LandingDateRangeFilter;
  onChange: (next: LandingDateRangeFilter) => void;
  compact?: boolean;
}

const PRESET_OPTIONS: Array<{ id: LandingDateRangePreset; label: string }> = [
  { id: 'all', label: 'All' },
  { id: '7d', label: '7D' },
  { id: '14d', label: '14D' },
  { id: '30d', label: '30D' },
  { id: '90d', label: '90D' },
];

export function LandingPageDateRangePicker({
  value,
  onChange,
  compact = false,
}: LandingPageDateRangePickerProps) {
  const active = isDateRangeActive(value);
  const todayKey = toUtcDateKey(new Date());

  const handlePreset = (preset: LandingDateRangePreset) => {
    onChange(presetToDateRange(preset));
  };

  const handleStartChange = (nextStart: string) => {
    const endDate = value.endDate && nextStart && nextStart > value.endDate ? nextStart : value.endDate;
    onChange({
      preset: nextStart || endDate ? 'custom' : 'all',
      startDate: nextStart,
      endDate,
    });
  };

  const handleEndChange = (nextEnd: string) => {
    const startDate = value.startDate && nextEnd && nextEnd < value.startDate ? nextEnd : value.startDate;
    onChange({
      preset: startDate || nextEnd ? 'custom' : 'all',
      startDate,
      endDate: nextEnd,
    });
  };

  return (
    <div
      className={`${
        compact
          ? 'flex flex-wrap items-center gap-2'
          : 'bg-white border border-[#EAE1D8] rounded-2xl p-4 space-y-3'
      }`}
    >
      {!compact && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Calendar className="w-3.5 h-3.5 text-[#A56572] shrink-0" />
            <span className="text-xs font-semibold text-[#34312F]">Date Range</span>
            <span className="text-[11px] text-[#7B736C] truncate">
              {formatDateRangeLabel(value)}
            </span>
          </div>

          {active && (
            <button
              type="button"
              onClick={() => handlePreset('all')}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-[#7A3F4B] hover:text-[#34312F] cursor-pointer"
            >
              <X className="w-3 h-3" />
              Reset
            </button>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <div
          className="inline-flex items-center gap-0.5 p-0.5 bg-[#F5F0EB] rounded-lg"
          role="group"
          aria-label="Date range presets"
        >
          {PRESET_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => handlePreset(opt.id)}
              className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                value.preset === opt.id
                  ? 'bg-white text-[#34312F] shadow-xs'
                  : 'text-[#6E665F] hover:text-[#34312F]'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#6E665F]">
          <label className="sr-only" htmlFor={compact ? 'lp-range-start-compact' : 'lp-range-start'}>
            Start date
          </label>
          <input
            id={compact ? 'lp-range-start-compact' : 'lp-range-start'}
            type="date"
            value={value.startDate}
            max={value.endDate || todayKey}
            onChange={(e) => handleStartChange(e.target.value)}
            aria-label="Filter start date"
            className="px-2 py-1 text-[11px] bg-white border border-[#DFD5CA] rounded-lg text-[#34312F] focus:outline-none focus:border-[#A56572]"
          />
          <span className="text-[#9A9087]">to</span>
          <label className="sr-only" htmlFor={compact ? 'lp-range-end-compact' : 'lp-range-end'}>
            End date
          </label>
          <input
            id={compact ? 'lp-range-end-compact' : 'lp-range-end'}
            type="date"
            value={value.endDate}
            min={value.startDate || undefined}
            max={todayKey}
            onChange={(e) => handleEndChange(e.target.value)}
            aria-label="Filter end date"
            className="px-2 py-1 text-[11px] bg-white border border-[#DFD5CA] rounded-lg text-[#34312F] focus:outline-none focus:border-[#A56572]"
          />
          {compact && active && (
            <button
              type="button"
              onClick={() => handlePreset('all')}
              aria-label="Reset date range filter"
              className="p-1 rounded-md text-[#7A3F4B] hover:bg-[#FAF0F2] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {!compact && (
        <p className="text-[10px] text-[#7B736C] leading-relaxed">
          Applies to both A/B conversion metrics and click-tracking heatmaps (UTC dates).
        </p>
      )}
    </div>
  );
}
