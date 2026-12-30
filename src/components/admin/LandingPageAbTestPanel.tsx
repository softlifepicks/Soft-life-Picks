import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowRightLeft,
  CheckCircle2,
  Copy,
  ExternalLink,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  RotateCcw,
  Split,
  Trophy,
} from 'lucide-react';
import {
  aggregateDailyAbStats,
  computeAbTestMetrics,
  formatDateRangeLabel,
  formatPercent,
  isDateRangeActive,
} from '../../lib/landingPageAbMath';
import {
  buildLandingPagePath,
  cloneBlocksWithFreshIds,
  createDefaultAbTestFromPage,
} from '../../lib/landingPageService';
import { ConfirmDialog } from './ConfirmDialog';
import { LandingPageDateRangePicker } from './LandingPageDateRangePicker';
import { LandingPageHeatmapPanel } from './LandingPageHeatmapPanel';
import type {
  LandingAbStatus,
  LandingDateRangeFilter,
  LandingHeatmapDisplayMode,
  LandingPage,
  LandingPageAbDailyStat,
  LandingPageAbStat,
  LandingPageHeatmapClick,
  LandingVariantKey,
} from '../../types/landingPage';

interface LandingPageAbTestPanelProps {
  page: LandingPage;
  stat: LandingPageAbStat | null;
  dailyStats: LandingPageAbDailyStat[];
  dateRange: LandingDateRangeFilter;
  onChangeDateRange: (next: LandingDateRangeFilter) => void;
  loadingStat: boolean;
  isNew: boolean;
  activeVariant: LandingVariantKey;
  onSelectVariant: (variant: LandingVariantKey) => void;
  onChangePage: (next: LandingPage) => void;
  onRefreshStat: () => void;
  onResetStat: () => Promise<void>;
  heatmapClicks: LandingPageHeatmapClick[];
  loadingHeatmap: boolean;
  heatmapVisible: boolean;
  heatmapMode: LandingHeatmapDisplayMode;
  heatmapOpacity: number;
  onToggleHeatmap: (visible: boolean) => void;
  onChangeHeatmapMode: (mode: LandingHeatmapDisplayMode) => void;
  onChangeHeatmapOpacity: (opacity: number) => void;
  onRefreshHeatmap: () => void;
  onClearHeatmap: (variant?: LandingVariantKey) => Promise<void>;
  onFilteredHeatmapChange?: (
    variantA: LandingPageHeatmapClick[],
    variantB: LandingPageHeatmapClick[]
  ) => void;
}

const STATUS_META: Record<
  LandingAbStatus,
  { label: string; badgeClass: string; desc: string }
> = {
  running: {
    label: 'Running Split',
    badgeClass: 'bg-[#E9F3EC] text-[#2D5F36] border-[#C6E1CE]',
    desc: 'Visitors on the shared link are randomly split between A and B and pinned to their assigned version.',
  },
  paused: {
    label: 'Paused (100% A)',
    badgeClass: 'bg-[#F5EFE6] text-[#6B4F1D] border-[#E4D5BF]',
    desc: 'Traffic is currently sent only to Variation A while keeping your B layout saved.',
  },
  winner_a: {
    label: 'Winner: Variation A',
    badgeClass: 'bg-[#F0ECE8] text-[#34312F] border-[#D7CEC5]',
    desc: '100% of visitors on this URL now see Variation A.',
  },
  winner_b: {
    label: 'Winner: Variation B',
    badgeClass: 'bg-[#FAF0F2] text-[#7A3F4B] border-[#EBCFD6]',
    desc: '100% of visitors on this URL now see Variation B.',
  },
};

export function LandingPageAbTestPanel({
  page,
  stat,
  dailyStats,
  dateRange,
  onChangeDateRange,
  loadingStat,
  isNew,
  activeVariant,
  onSelectVariant,
  onChangePage,
  onRefreshStat,
  onResetStat,
  heatmapClicks,
  loadingHeatmap,
  heatmapVisible,
  heatmapMode,
  heatmapOpacity,
  onToggleHeatmap,
  onChangeHeatmapMode,
  onChangeHeatmapOpacity,
  onRefreshHeatmap,
  onClearHeatmap,
  onFilteredHeatmapChange,
}: LandingPageAbTestPanelProps) {
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [confirmCopyOpen, setConfirmCopyOpen] = useState(false);
  const [resetting, setResetting] = useState(false);

  const ab = page.abTest;
  const dateFilterActive = isDateRangeActive(dateRange);
  const effectiveStat = useMemo(() => {
    if (!dateFilterActive) return stat;
    return aggregateDailyAbStats(dailyStats, dateRange, page.slug);
  }, [dateFilterActive, stat, dailyStats, dateRange, page.slug]);

  const metrics = useMemo(() => computeAbTestMetrics(effectiveStat), [effectiveStat]);
  const hasLifetimeVisitsWithoutDaily =
    dateFilterActive &&
    dailyStats.length === 0 &&
    ((stat?.viewsA || 0) + (stat?.viewsB || 0)) > 0;

  const chartData = useMemo(() => {
    const labelA = ab?.labelA || 'Variation A';
    const labelB = ab?.labelB || 'Variation B';
    return [
      {
        name: labelA.length > 18 ? `${labelA.slice(0, 16)}…` : labelA,
        cvr: Number(metrics.cvrA.toFixed(2)),
        views: metrics.viewsA,
        conversions: metrics.conversionsA,
        fill: '#34312F',
      },
      {
        name: labelB.length > 18 ? `${labelB.slice(0, 16)}…` : labelB,
        cvr: Number(metrics.cvrB.toFixed(2)),
        views: metrics.viewsB,
        conversions: metrics.conversionsB,
        fill: '#A56572',
      },
    ];
  }, [ab?.labelA, ab?.labelB, metrics]);

  const handleEnableAb = () => {
    onChangePage({
      ...page,
      abTest: createDefaultAbTestFromPage(page),
    });
    onSelectVariant('B');
  };

  const handleCopyAToB = () => {
    if (!ab) return;
    onChangePage({
      ...page,
      abTest: {
        ...ab,
        themeB: { ...page.theme },
        blocksB: cloneBlocksWithFreshIds(page.blocks),
      },
    });
    setConfirmCopyOpen(false);
    onSelectVariant('B');
  };

  const handlePromoteWinner = (winner: LandingVariantKey) => {
    if (!ab) return;
    onChangePage({
      ...page,
      abTest: {
        ...ab,
        enabled: true,
        status: winner === 'A' ? 'winner_a' : 'winner_b',
      },
    });
  };

  const handleMakeWinnerPermanentControl = () => {
    if (!ab) return;
    onChangePage({
      ...page,
      theme: { ...ab.themeB },
      blocks: cloneBlocksWithFreshIds(ab.blocksB),
      abTest: {
        ...ab,
        enabled: false,
        status: 'winner_b',
      },
    });
    onSelectVariant('A');
  };

  if (!ab) {
    return (
      <div className="bg-white border border-[#EAE1D8] rounded-2xl p-6 space-y-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#FAF0F2] text-[#A56572] flex items-center justify-center shrink-0">
            <Split className="w-5 h-5" />
          </div>
          <div className="space-y-1">
            <h3 className="font-serif text-lg font-semibold text-[#34312F]">
              A/B Variation Testing
            </h3>
            <p className="text-xs text-[#6E665F] leading-relaxed">
              Test two distinct layouts, headlines, color palettes, or CTA offers under the{' '}
              <span className="font-mono text-[#34312F]">{buildLandingPagePath(page.slug)}</span>{' '}
              link. Visitors are split automatically and stick to their assigned version while views and CTA conversions are tracked side-by-side.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleEnableAb}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-[#A56572] hover:bg-[#8E535F] text-white text-xs font-medium cursor-pointer"
        >
          <Split className="w-3.5 h-3.5" />
          Enable A/B Test (Create Variation B)
        </button>
      </div>
    );
  }

  const splitA = 100 - ab.splitPercentB;
  const splitB = ab.splitPercentB;
  const statusInfo = STATUS_META[ab.status];

  return (
    <div className="space-y-4">
      {/* Status & Controls Card */}
      <div className="bg-white border border-[#EAE1D8] rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-serif text-lg font-semibold text-[#34312F]">
                A/B Split Experiment
              </h3>
              <span
                className={`px-2.5 py-0.5 rounded-full border text-[10px] font-semibold uppercase tracking-wide ${statusInfo.badgeClass}`}
              >
                {ab.enabled ? statusInfo.label : 'Disabled'}
              </span>
            </div>
            <p className="text-[11px] text-[#6E665F] leading-relaxed">
              {statusInfo.desc}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() =>
                onChangePage({
                  ...page,
                  abTest: {
                    ...ab,
                    enabled: true,
                    status: ab.status === 'running' ? 'paused' : 'running',
                    startedAt: ab.startedAt || new Date().toISOString(),
                  },
                })
              }
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border cursor-pointer ${
                ab.enabled && ab.status === 'running'
                  ? 'border-[#E4D5BF] bg-[#F5EFE6] text-[#6B4F1D] hover:bg-[#ECE2D3]'
                  : 'border-[#C6E1CE] bg-[#E9F3EC] text-[#2D5F36] hover:bg-[#DCECE1]'
              }`}
            >
              {ab.enabled && ab.status === 'running' ? (
                <>
                  <PauseCircle className="w-3.5 h-3.5" />
                  Pause Split
                </>
              ) : (
                <>
                  <PlayCircle className="w-3.5 h-3.5" />
                  Start Split
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => setConfirmCopyOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-[#DFD5CA] bg-white text-xs font-medium text-[#5E5751] hover:text-[#34312F] hover:bg-[#FAF7F4] cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" />
              Copy A → B
            </button>
          </div>
        </div>

        {/* Active Shared Link */}
        <div className="p-3 rounded-xl bg-[#FAF7F4] border border-[#EAE1D8] flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <ArrowRightLeft className="w-3.5 h-3.5 text-[#A56572] shrink-0" />
            <span className="text-[#5E5751]">Shared redirect URL:</span>
            <code className="font-mono text-[#34312F] truncate">
              {buildLandingPagePath(page.slug)}
            </code>
          </div>
          {!isNew && (
            <div className="flex items-center gap-2 shrink-0">
              <a
                href={`${buildLandingPagePath(page.slug)}?variant=A`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[11px] font-medium text-[#5E5751] hover:text-[#34312F]"
              >
                Preview A
                <ExternalLink className="w-3 h-3" />
              </a>
              <span className="text-[#D3C6B8]">·</span>
              <a
                href={`${buildLandingPagePath(page.slug)}?variant=B`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[11px] font-medium text-[#A56572] hover:text-[#7A3F4B]"
              >
                Preview B
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          )}
        </div>

        {/* Variant Names & Goal */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-[10px] font-medium text-[#7B736C] mb-1">
              Variation A Label (Control)
            </label>
            <input
              type="text"
              value={ab.labelA}
              onChange={(e) =>
                onChangePage({ ...page, abTest: { ...ab, labelA: e.target.value } })
              }
              maxLength={80}
              className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#DFD5CA] rounded-lg focus:outline-none focus:border-[#A56572]"
            />
          </div>
          <div>
            <label className="block text-[10px] font-medium text-[#7B736C] mb-1">
              Variation B Label (Challenger)
            </label>
            <input
              type="text"
              value={ab.labelB}
              onChange={(e) =>
                onChangePage({ ...page, abTest: { ...ab, labelB: e.target.value } })
              }
              maxLength={80}
              className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#DFD5CA] rounded-lg focus:outline-none focus:border-[#A56572]"
            />
          </div>
          <div>
            <label className="block text-[10px] font-medium text-[#7B736C] mb-1">
              Tracked Conversion Goal
            </label>
            <input
              type="text"
              value={ab.goalLabel}
              onChange={(e) =>
                onChangePage({ ...page, abTest: { ...ab, goalLabel: e.target.value } })
              }
              maxLength={80}
              placeholder="CTA / Affiliate Click"
              className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#DFD5CA] rounded-lg focus:outline-none focus:border-[#A56572]"
            />
          </div>
        </div>

        {/* Traffic Split Slider */}
        <div className="space-y-2 pt-1">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-[#34312F]">
              Traffic Split: {splitA}% Variation A / {splitB}% Variation B
            </span>
            <div className="flex items-center gap-1.5">
              {[20, 50, 80].map((pct) => (
                <button
                  key={pct}
                  type="button"
                  onClick={() =>
                    onChangePage({ ...page, abTest: { ...ab, splitPercentB: pct } })
                  }
                  className={`px-2 py-0.5 rounded-full text-[10px] font-medium border cursor-pointer ${
                    ab.splitPercentB === pct
                      ? 'bg-[#34312F] text-white border-[#34312F]'
                      : 'bg-white text-[#5E5751] border-[#DFD5CA]'
                  }`}
                >
                  {100 - pct}/{pct}
                </button>
              ))}
            </div>
          </div>
          <input
            type="range"
            min={10}
            max={90}
            step={5}
            value={ab.splitPercentB}
            onChange={(e) =>
              onChangePage({
                ...page,
                abTest: { ...ab, splitPercentB: Number(e.target.value) },
              })
            }
            aria-label="Percentage of traffic routed to Variation B"
            className="w-full accent-[#A56572] cursor-pointer"
          />
          <div className="h-2.5 rounded-full overflow-hidden flex bg-[#EFEAE4]">
            <div
              className="h-full bg-[#34312F] transition-all"
              style={{ width: `${splitA}%` }}
            />
            <div
              className="h-full bg-[#A56572] transition-all"
              style={{ width: `${splitB}%` }}
            />
          </div>
        </div>

        {/* Edit Switcher */}
        <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-[#EAE1D8]">
          <span className="text-[11px] text-[#7B736C] mr-1">Currently editing:</span>
          <button
            type="button"
            onClick={() => onSelectVariant('A')}
            className={`px-3 py-1 rounded-full text-xs font-medium border cursor-pointer ${
              activeVariant === 'A'
                ? 'bg-[#34312F] text-white border-[#34312F]'
                : 'bg-white text-[#5E5751] border-[#DFD5CA]'
            }`}
          >
            A: {ab.labelA}
          </button>
          <button
            type="button"
            onClick={() => onSelectVariant('B')}
            className={`px-3 py-1 rounded-full text-xs font-medium border cursor-pointer ${
              activeVariant === 'B'
                ? 'bg-[#A56572] text-white border-[#A56572]'
                : 'bg-white text-[#5E5751] border-[#DFD5CA]'
            }`}
          >
            B: {ab.labelB}
          </button>
        </div>
      </div>

      {/* Shared Date Range Picker for A/B Metrics & Heatmap */}
      <LandingPageDateRangePicker value={dateRange} onChange={onChangeDateRange} />

      {/* Conversion Performance Card */}
      <div className="bg-white border border-[#EAE1D8] rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-serif text-lg font-semibold text-[#34312F]">
              Conversion Tracking Results
            </h3>
            <p className="text-[11px] text-[#7B736C]">
              Goal: {ab.goalLabel || 'CTA / Affiliate Click'} · {formatDateRangeLabel(dateRange)}
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={isNew || loadingStat}
              onClick={onRefreshStat}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full border border-[#DFD5CA] bg-white text-[11px] font-medium text-[#5E5751] hover:text-[#34312F] disabled:opacity-40 cursor-pointer"
            >
              <RefreshCw className={`w-3 h-3 ${loadingStat ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <button
              type="button"
              disabled={isNew || metrics.totalViews === 0}
              onClick={() => setConfirmResetOpen(true)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full border border-[#F0CECE] bg-white text-[11px] font-medium text-[#9E3535] hover:bg-[#FDF2F2] disabled:opacity-40 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              Reset
            </button>
          </div>
        </div>

        {/* Comparison Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div
            className={`p-4 rounded-xl border ${
              ab.status === 'winner_a' || (metrics.isSignificant && metrics.leadingVariant === 'A')
                ? 'border-[#34312F] bg-[#F8F5F2]'
                : 'border-[#EAE1D8] bg-[#FCF9F6]'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#34312F]">
                <span className="w-2.5 h-2.5 rounded-full bg-[#34312F]" />
                {ab.labelA}
              </span>
              {(ab.status === 'winner_a' || metrics.leadingVariant === 'A') && metrics.totalViews > 0 && (
                <Trophy className="w-3.5 h-3.5 text-[#34312F]" />
              )}
            </div>
            <div className="font-serif text-3xl font-semibold text-[#34312F] mt-2 tabular-nums">
              {formatPercent(metrics.cvrA)}
            </div>
            <div className="mt-1 text-[11px] text-[#6E665F] tabular-nums">
              {metrics.conversionsA.toLocaleString()} conversions / {metrics.viewsA.toLocaleString()} visits
            </div>
          </div>

          <div
            className={`p-4 rounded-xl border ${
              ab.status === 'winner_b' || (metrics.isSignificant && metrics.leadingVariant === 'B')
                ? 'border-[#A56572] bg-[#FAF0F2]'
                : 'border-[#EAE1D8] bg-[#FCF9F6]'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#7A3F4B]">
                <span className="w-2.5 h-2.5 rounded-full bg-[#A56572]" />
                {ab.labelB}
              </span>
              {metrics.liftPercent !== null && (
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-semibold tabular-nums ${
                    metrics.liftPercent > 0
                      ? 'bg-[#E9F3EC] text-[#2D5F36]'
                      : metrics.liftPercent < 0
                      ? 'bg-[#FDF2F2] text-[#9E3535]'
                      : 'bg-[#F0ECE8] text-[#5E5751]'
                  }`}
                >
                  {metrics.liftPercent > 0 ? '+' : ''}
                  {metrics.liftPercent.toFixed(1)}% lift
                </span>
              )}
            </div>
            <div className="font-serif text-3xl font-semibold text-[#7A3F4B] mt-2 tabular-nums">
              {formatPercent(metrics.cvrB)}
            </div>
            <div className="mt-1 text-[11px] text-[#6E665F] tabular-nums">
              {metrics.conversionsB.toLocaleString()} conversions / {metrics.viewsB.toLocaleString()} visits
            </div>
          </div>
        </div>

        {/* Significance Callout */}
        <div
          className={`p-3 rounded-xl border text-xs flex items-start gap-2.5 ${
            metrics.isSignificant
              ? 'bg-[#E9F3EC] border-[#C6E1CE] text-[#2D5F36]'
              : 'bg-[#FAF7F4] border-[#EAE1D8] text-[#5E5751]'
          }`}
        >
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <div className="font-semibold">
              {metrics.totalViews > 0
                ? `${metrics.confidencePercent.toFixed(1)}% statistical confidence`
                : dateFilterActive
                ? `No visits recorded for ${formatDateRangeLabel(dateRange)}`
                : 'Awaiting first visitor'}
            </div>
            <p className="text-[11px] opacity-90">
              {hasLifetimeVisitsWithoutDaily
                ? 'Daily date-range rollups begin tracking with new visits from today onward. Switch to All to view lifetime totals.'
                : metrics.recommendation}
            </p>
          </div>
        </div>

        {/* Recharts CVR Comparison Chart */}
        {metrics.totalViews > 0 && (
          <div className="h-[180px] w-full pt-1">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#EFEAE4" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#5E5751' }} axisLine={false} tickLine={false} />
                <YAxis
                  tickFormatter={(v) => `${v}%`}
                  tick={{ fontSize: 11, fill: '#7B736C' }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  formatter={(value: unknown) => [`${Number(value || 0).toFixed(2)}%`, 'Conversion Rate']}
                  contentStyle={{
                    backgroundColor: '#FFFFFF',
                    borderColor: '#EAE1D8',
                    borderRadius: '12px',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="cvr" radius={[8, 8, 0, 0]} maxBarSize={64}>
                  {chartData.map((entry) => (
                    <Cell key={entry.name} fill={entry.fill} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}

        {/* Promote Winner Actions */}
        <div className="pt-3 border-t border-[#EAE1D8] flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => handlePromoteWinner('A')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border cursor-pointer ${
              ab.status === 'winner_a'
                ? 'bg-[#34312F] text-white border-[#34312F]'
                : 'bg-white text-[#34312F] border-[#DFD5CA] hover:bg-[#FAF7F4]'
            }`}
          >
            <Trophy className="w-3.5 h-3.5" />
            Route 100% to A
          </button>
          <button
            type="button"
            onClick={() => handlePromoteWinner('B')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border cursor-pointer ${
              ab.status === 'winner_b'
                ? 'bg-[#A56572] text-white border-[#A56572]'
                : 'bg-white text-[#7A3F4B] border-[#EBCFD6] hover:bg-[#FAF0F2]'
            }`}
          >
            <Trophy className="w-3.5 h-3.5" />
            Route 100% to B
          </button>
          <button
            type="button"
            onClick={handleMakeWinnerPermanentControl}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-[#DFD5CA] bg-white text-[11px] font-medium text-[#5E5751] hover:text-[#34312F] cursor-pointer"
          >
            Apply B as New Control (A)
          </button>
        </div>
        <p className="text-[10px] text-[#7B736C]">
          Remember to click <strong>Update Live</strong> or <strong>Publish</strong> in the top bar after changing split settings or promoting a winner.
        </p>
      </div>

      {/* Click-Tracking Heatmap & Hotspots Card */}
      <LandingPageHeatmapPanel
        page={page}
        stat={effectiveStat}
        dateRange={dateRange}
        onChangeDateRange={onChangeDateRange}
        clicks={heatmapClicks}
        loading={loadingHeatmap}
        isNew={isNew}
        activeVariant={activeVariant}
        overlayVisible={heatmapVisible}
        overlayMode={heatmapMode}
        overlayOpacity={heatmapOpacity}
        onToggleOverlay={onToggleHeatmap}
        onChangeMode={onChangeHeatmapMode}
        onChangeOpacity={onChangeHeatmapOpacity}
        onSelectVariant={onSelectVariant}
        onRefresh={onRefreshHeatmap}
        onClearClicks={onClearHeatmap}
        onFilteredClicksChange={onFilteredHeatmapChange}
      />

      <ConfirmDialog
        open={confirmCopyOpen}
        title="Overwrite Variation B with A?"
        description="This replaces Variation B's current content blocks and theme colors with a fresh copy of Variation A so you can iterate from the control layout."
        confirmLabel="Copy A → B"
        destructive={false}
        onConfirm={handleCopyAToB}
        onCancel={() => setConfirmCopyOpen(false)}
      />

      <ConfirmDialog
        open={confirmResetOpen}
        title="Reset A/B Test Statistics?"
        description="All recorded visits and conversions for Variation A and Variation B on this landing page will be reset to 0."
        confirmLabel="Reset Stats"
        destructive
        busy={resetting}
        onConfirm={async () => {
          setResetting(true);
          try {
            await onResetStat();
            setConfirmResetOpen(false);
          } finally {
            setResetting(false);
          }
        }}
        onCancel={() => {
          if (!resetting) setConfirmResetOpen(false);
        }}
      />
    </div>
  );
}
