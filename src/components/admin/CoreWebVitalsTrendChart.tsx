import { useMemo, useState } from 'react';
import {
  PlusCircle,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  FID_GOOD_MS,
  formatCls,
  formatDurationMs,
  logCurrentWeeklySnapshot,
  VITAL_META,
  type WeeklyVitalSnapshot,
} from '../../lib/webVitalsMonitor';

interface CoreWebVitalsTrendChartProps {
  weeklyHistory: WeeklyVitalSnapshot[];
  onLoggedSnapshot?: (updated: ReturnType<typeof logCurrentWeeklySnapshot>) => void;
}

type TrendMetric = 'lcp' | 'fid' | 'cls';
type RangeFilter = 4 | 8 | 12 | 16;

interface MetricConfig {
  key: TrendMetric;
  label: string;
  fullName: string;
  color: string;
  fillId: string;
  goodThreshold: number;
  goodLabel: string;
  format: (v: number | null | undefined) => string;
}

const METRIC_CONFIGS: Record<TrendMetric, MetricConfig> = {
  lcp: {
    key: 'lcp',
    label: 'LCP',
    fullName: 'Largest Contentful Paint',
    color: '#A56572',
    fillId: 'cwvLcpFill',
    goodThreshold: VITAL_META.lcp.goodThreshold,
    goodLabel: 'Good ≤ 2.5s',
    format: (v) => formatDurationMs(v),
  },
  fid: {
    key: 'fid',
    label: 'FID',
    fullName: 'First Input Delay',
    color: '#8C715B',
    fillId: 'cwvFidFill',
    goodThreshold: FID_GOOD_MS,
    goodLabel: 'Good ≤ 100ms',
    format: (v) => formatDurationMs(v),
  },
  cls: {
    key: 'cls',
    label: 'CLS',
    fullName: 'Cumulative Layout Shift',
    color: '#5C8A6B',
    fillId: 'cwvClsFill',
    goodThreshold: VITAL_META.cls.goodThreshold,
    goodLabel: 'Good ≤ 0.100',
    format: (v) => formatCls(v),
  },
};

function getDelta(
  rows: Array<{ value: number | null }>
): { improved: boolean; deltaText: string } | null {
  const valid = rows.map((r) => r.value).filter((v): v is number => v !== null && Number.isFinite(v));
  if (valid.length < 2) return null;
  const first = valid[0];
  const last = valid[valid.length - 1];
  if (first === 0) return null;
  const diffPct = Math.round(((last - first) / first) * 100);
  if (diffPct === 0) return { improved: true, deltaText: '0% change' };
  const improved = last < first;
  return {
    improved,
    deltaText: `${diffPct > 0 ? '+' : ''}${diffPct}% ${improved ? 'better' : 'slower'}`,
  };
}

export function CoreWebVitalsTrendChart({
  weeklyHistory,
  onLoggedSnapshot,
}: CoreWebVitalsTrendChartProps) {
  const [metric, setMetric] = useState<TrendMetric>('lcp');
  const [rangeWeeks, setRangeWeeks] = useState<RangeFilter>(8);

  const visibleWeeks = useMemo(() => {
    const sorted = [...weeklyHistory].sort((a, b) => a.weekStartMs - b.weekStartMs);
    return sorted.slice(-rangeWeeks);
  }, [weeklyHistory, rangeWeeks]);

  const seriesByMetric = useMemo(() => {
    return {
      lcp: visibleWeeks.map((w) => ({
        weekLabel: w.weekLabel,
        value: w.lcpMs !== null ? Math.round(w.lcpMs) : null,
        samples: w.lcpSamples,
      })),
      fid: visibleWeeks.map((w) => ({
        weekLabel: w.weekLabel,
        value: w.fidMs !== null ? Math.round(w.fidMs) : null,
        samples: w.fidSamples,
      })),
      cls: visibleWeeks.map((w) => ({
        weekLabel: w.weekLabel,
        value: w.clsValue !== null ? Number(w.clsValue.toFixed(4)) : null,
        samples: w.clsSamples,
      })),
    };
  }, [visibleWeeks]);

  const activeConfig = METRIC_CONFIGS[metric];
  const activeSeries = seriesByMetric[metric];
  const activeHasPoints = activeSeries.some((p) => p.value !== null);
  const activeDelta = getDelta(activeSeries);

  const handleLogNow = () => {
    const updated = logCurrentWeeklySnapshot();
    onLoggedSnapshot?.(updated);
  };

  const yMax = useMemo(() => {
    const values = activeSeries
      .map((p) => p.value)
      .filter((v): v is number => v !== null && Number.isFinite(v));
    const peak = Math.max(activeConfig.goodThreshold * 1.25, ...values, 0);
    if (metric === 'cls') return Number(Math.max(0.15, peak * 1.15).toFixed(3));
    return Math.ceil((peak * 1.15) / 50) * 50;
  }, [activeSeries, activeConfig.goodThreshold, metric]);

  return (
    <div className="px-6 py-5 border-b border-[#EFE8E1] space-y-4">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h3 className="font-serif text-lg font-semibold text-[#34312F]">
            Weekly Core Web Vitals Trend
          </h3>
          <p className="text-xs text-[#6B645E] mt-0.5">
            Tracks real browser LCP, FID, and CLS weekly averages against Google&apos;s Good thresholds.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-[#DFD5CA] bg-[#FAF7F4] p-0.5 text-[11px]">
            {([4, 8, 12, 16] as const).map((weeks) => (
              <button
                key={weeks}
                type="button"
                onClick={() => setRangeWeeks(weeks)}
                className={`px-2.5 py-1 rounded-md font-medium cursor-pointer transition-colors ${
                  rangeWeeks === weeks
                    ? 'bg-white text-[#34312F] shadow-xs'
                    : 'text-[#6B645E] hover:text-[#34312F]'
                }`}
              >
                {weeks === 16 ? 'All' : `${weeks}W`}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleLogNow}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-[#DFD5CA] rounded-lg text-[11px] font-medium text-[#34312F] hover:bg-[#FAF7F4] cursor-pointer"
          >
            <PlusCircle className="w-3.5 h-3.5 text-[#A56572]" />
            <span>Log Snapshot</span>
          </button>
        </div>
      </div>

      {/* 3 Metric Switcher Cards (LCP / FID / CLS) */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {(['lcp', 'fid', 'cls'] as const).map((key) => {
          const cfg = METRIC_CONFIGS[key];
          const series = seriesByMetric[key];
          const latestPoint = [...series].reverse().find((p) => p.value !== null) ?? null;
          const delta = getDelta(series);
          const selected = metric === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => setMetric(key)}
              className={`text-left rounded-xl border p-3.5 transition-colors cursor-pointer ${
                selected
                  ? 'bg-[#FAF7F4] border-[#A56572]'
                  : 'bg-white border-[#EFE8E1] hover:border-[#D9C9BC]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#5E5751]">
                  <span
                    className="w-2 h-2 rounded-full"
                    style={{ backgroundColor: cfg.color }}
                  />
                  {cfg.label}
                </span>
                {delta ? (
                  <span
                    className={`inline-flex items-center gap-0.5 text-[10px] font-medium px-1.5 py-0.5 rounded border ${
                      delta.improved
                        ? 'bg-[#F4F8F4] text-[#2D5F36] border-[#CFE1D2]'
                        : 'bg-[#FDF2F2] text-[#9E3535] border-[#F1D5D5]'
                    }`}
                  >
                    {delta.improved ? (
                      <TrendingDown className="w-2.5 h-2.5" />
                    ) : (
                      <TrendingUp className="w-2.5 h-2.5" />
                    )}
                    {delta.deltaText}
                  </span>
                ) : (
                  <span className="text-[10px] text-[#8C715B]">{cfg.goodLabel}</span>
                )}
              </div>
              <p className="font-serif text-2xl font-semibold text-[#34312F] tabular-nums mt-1.5">
                {cfg.format(latestPoint?.value ?? null)}
              </p>
              <p className="text-[10px] text-[#8C715B] mt-0.5">
                {latestPoint
                  ? `Latest week (${latestPoint.weekLabel}) · ${latestPoint.samples} sample${latestPoint.samples === 1 ? '' : 's'}`
                  : key === 'fid'
                  ? 'Waiting for first interaction'
                  : 'No weekly samples yet'}
              </p>
            </button>
          );
        })}
      </div>

      {/* Main Recharts Area Chart */}
      <div className="bg-[#FAF7F4]/60 border border-[#EFE8E1] rounded-xl p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3 text-xs">
          <div className="flex items-center gap-2">
            <span className="font-medium text-[#34312F]">
              {activeConfig.label} — {activeConfig.fullName}
            </span>
            {activeDelta && (
              <span className="text-[11px] text-[#8C715B]">({activeDelta.deltaText})</span>
            )}
          </div>
          <span className="text-[11px] text-[#2D5F36] font-medium">
            Dashed line: {activeConfig.goodLabel}
          </span>
        </div>

        {!activeHasPoints ? (
          <div className="h-52 flex flex-col items-center justify-center text-center px-4">
            <p className="text-sm font-medium text-[#34312F]">
              No weekly {activeConfig.label} readings recorded yet
            </p>
            <p className="text-xs text-[#7B736C] mt-1 max-w-md">
              {metric === 'fid'
                ? 'First Input Delay is recorded automatically after your first tap, click, or keypress on a page.'
                : `Browse public pages or click "Log Snapshot" to start building your weekly ${activeConfig.label} history.`}
            </p>
          </div>
        ) : (
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={activeSeries}
                margin={{ top: 10, right: 16, left: 4, bottom: 4 }}
              >
                <defs>
                  <linearGradient id={activeConfig.fillId} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={activeConfig.color} stopOpacity={0.28} />
                    <stop offset="95%" stopColor={activeConfig.color} stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#EAE1D8" vertical={false} />
                <XAxis
                  dataKey="weekLabel"
                  tick={{ fontSize: 11, fill: '#7B736C' }}
                  axisLine={{ stroke: '#DFD5CA' }}
                  tickLine={false}
                />
                <YAxis
                  domain={[0, yMax]}
                  tick={{ fontSize: 10, fill: '#7B736C' }}
                  axisLine={false}
                  tickLine={false}
                  width={48}
                  tickFormatter={(val: number) =>
                    metric === 'cls' ? val.toFixed(2) : val >= 1000 ? `${(val / 1000).toFixed(1)}s` : `${val}`
                  }
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#FFFFFF',
                    borderColor: '#EAE1D8',
                    borderRadius: '10px',
                    fontSize: '12px',
                    color: '#34312F',
                  }}
                  formatter={(value: unknown) => [
                    activeConfig.format(typeof value === 'number' ? value : null),
                    `${activeConfig.label} Avg`,
                  ]}
                  labelFormatter={(label: unknown) => `Week of ${String(label)}`}
                />
                <ReferenceLine
                  y={activeConfig.goodThreshold}
                  stroke="#5C8A6B"
                  strokeDasharray="4 4"
                  strokeWidth={1.5}
                />
                <Area
                  type="monotone"
                  dataKey="value"
                  stroke={activeConfig.color}
                  strokeWidth={2.5}
                  fill={`url(#${activeConfig.fillId})`}
                  connectNulls
                  dot={{ r: 4, fill: activeConfig.color, stroke: '#FFFFFF', strokeWidth: 2 }}
                  activeDot={{ r: 6, fill: activeConfig.color, stroke: '#FFFFFF', strokeWidth: 2 }}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}

        {visibleWeeks.length === 1 && activeHasPoints && (
          <p className="text-[11px] text-[#8C715B] text-center mt-2">
            First weekly baseline recorded! The trend line will connect automatically as new weeks of data are captured.
          </p>
        )}
      </div>
    </div>
  );
}
