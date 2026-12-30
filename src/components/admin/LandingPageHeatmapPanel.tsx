import { useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Columns2,
  Flame,
  Maximize2,
  Monitor,
  MousePointerClick,
  RefreshCw,
  Smartphone,
  Trash2,
  X,
} from 'lucide-react';
import {
  buildVariantPageSnapshot,
  computeAbTestMetrics,
  formatDateRangeLabel,
  formatPercent,
  isDateRangeActive,
  isTimestampInDateRange,
} from '../../lib/landingPageAbMath';
import { LandingPageRenderer } from '../landing/LandingPageRenderer';
import { ConfirmDialog } from './ConfirmDialog';
import { LandingPageDateRangePicker } from './LandingPageDateRangePicker';
import type {
  LandingDateRangeFilter,
  LandingHeatmapDevice,
  LandingHeatmapDisplayMode,
  LandingPage,
  LandingPageAbStat,
  LandingPageHeatmapClick,
  LandingVariantKey,
} from '../../types/landingPage';

type TargetFilter = 'all' | 'interactive';
type DeviceFilter = 'all' | LandingHeatmapDevice;

interface LandingPageHeatmapPanelProps {
  page: LandingPage;
  stat?: LandingPageAbStat | null;
  dateRange?: LandingDateRangeFilter;
  onChangeDateRange?: (next: LandingDateRangeFilter) => void;
  clicks: LandingPageHeatmapClick[];
  loading: boolean;
  isNew: boolean;
  activeVariant: LandingVariantKey;
  overlayVisible: boolean;
  overlayMode: LandingHeatmapDisplayMode;
  overlayOpacity: number;
  onToggleOverlay: (visible: boolean) => void;
  onChangeMode: (mode: LandingHeatmapDisplayMode) => void;
  onChangeOpacity: (opacity: number) => void;
  onSelectVariant: (variant: LandingVariantKey) => void;
  onRefresh: () => void;
  onClearClicks: (variant?: LandingVariantKey) => Promise<void>;
  onFilteredClicksChange?: (variantA: LandingPageHeatmapClick[], variantB: LandingPageHeatmapClick[]) => void;
}

interface CvrChartRow {
  variant: LandingVariantKey;
  name: string;
  fullName: string;
  cvr: number;
  views: number;
  conversions: number;
  clicks: number;
  fill: string;
}

function CvrComparisonTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ payload?: CvrChartRow }>;
}) {
  if (!active || !payload || !payload[0]?.payload) return null;
  const row = payload[0].payload;
  return (
    <div className="bg-white border border-[#EAE1D8] rounded-xl px-3 py-2 shadow-sm text-[11px] space-y-1">
      <div className="flex items-center gap-1.5 font-semibold text-[#34312F]">
        <span
          className="w-2 h-2 rounded-full shrink-0"
          style={{ backgroundColor: row.fill }}
        />
        <span>
          Var {row.variant}: {row.fullName}
        </span>
      </div>
      <div className="text-[#34312F] font-semibold tabular-nums">
        {row.cvr.toFixed(2)}% CVR
      </div>
      <div className="text-[#6E665F] tabular-nums">
        {row.conversions.toLocaleString()} conversions / {row.views.toLocaleString()} visits
      </div>
      <div className="text-[#7B736C] tabular-nums">
        {row.clicks.toLocaleString()} heatmap clicks
      </div>
    </div>
  );
}

function VariantCvrBarChart({
  data,
  liftPercent,
  confidencePercent,
  totalViews,
  heightClass = 'h-[170px]',
}: {
  data: CvrChartRow[];
  liftPercent: number | null;
  confidencePercent: number;
  totalViews: number;
  heightClass?: string;
}) {
  const maxCvr = Math.max(1, ...data.map((d) => d.cvr));
  const yDomainMax = Math.ceil(maxCvr * 1.25);

  return (
    <div className="space-y-2 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <h4 className="text-xs font-semibold text-[#34312F]">
          Conversion Rate (A vs B)
        </h4>
        {totalViews > 0 ? (
          <div className="flex items-center gap-1.5 text-[10px] tabular-nums">
            {liftPercent !== null && (
              <span
                className={`px-1.5 py-0.5 rounded font-semibold ${
                  liftPercent > 0
                    ? 'bg-[#E9F3EC] text-[#2D5F36]'
                    : liftPercent < 0
                    ? 'bg-[#FDF2F2] text-[#9E3535]'
                    : 'bg-[#F0ECE8] text-[#5E5751]'
                }`}
              >
                {liftPercent > 0 ? '+' : ''}
                {liftPercent.toFixed(1)}% lift
              </span>
            )}
            <span className="text-[#7B736C]">
              {confidencePercent.toFixed(0)}% conf.
            </span>
          </div>
        ) : (
          <span className="text-[10px] text-[#7B736C]">No visits yet</span>
        )}
      </div>

      {totalViews === 0 ? (
        <div
          className={`${heightClass} w-full rounded-xl border border-dashed border-[#E2D8CE] bg-[#FAF7F4] flex flex-col items-center justify-center text-center px-3`}
        >
          <p className="text-[11px] font-medium text-[#5E5751]">
            Waiting for A/B visitor traffic
          </p>
          <p className="text-[10px] text-[#7B736C] mt-0.5">
            Conversion rates contrast automatically once visits arrive.
          </p>
        </div>
      ) : (
        <div className={`${heightClass} w-full`}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 18, right: 8, left: -18, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#EFEAE4" vertical={false} />
              <XAxis
                dataKey="name"
                tick={{ fontSize: 10, fill: '#5E5751' }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                domain={[0, yDomainMax]}
                tickFormatter={(v) => `${v}%`}
                tick={{ fontSize: 10, fill: '#7B736C' }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip content={<CvrComparisonTooltip />} cursor={{ fill: '#F5F0EB', opacity: 0.6 }} />
              <Bar dataKey="cvr" radius={[6, 6, 0, 0]} maxBarSize={48}>
                {data.map((entry) => (
                  <Cell key={entry.variant} fill={entry.fill} />
                ))}
                <LabelList
                  dataKey="cvr"
                  position="top"
                  formatter={(v: unknown) => `${Number(v ?? 0).toFixed(1)}%`}
                  style={{ fontSize: 10, fontWeight: 600, fill: '#34312F' }}
                />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}

const DEPTH_BANDS = [
  { key: 'fold', label: 'Top', min: 0, max: 25 },
  { key: 'upper', label: '25–50%', min: 25, max: 50 },
  { key: 'lower', label: '50–75%', min: 50, max: 75 },
  { key: 'bottom', label: 'Bottom', min: 75, max: 101 },
];

function formatBlockTypeLabel(type: string): string {
  switch (type) {
    case 'product-grid':
      return 'Product Grid';
    case 'hero':
      return 'Hero';
    case 'cta':
      return 'CTA Callout';
    case 'features':
      return 'Features';
    case 'testimonial':
      return 'Testimonial';
    case 'faq':
      return 'FAQ';
    case 'image':
      return 'Image';
    case 'text':
      return 'Text';
    case 'article-body':
      return 'Article Body';
    case 'divider':
      return 'Divider';
    case 'footer':
      return 'Footer';
    default:
      return 'Other';
  }
}

export function LandingPageHeatmapPanel({
  page,
  stat = null,
  dateRange,
  onChangeDateRange,
  clicks,
  loading,
  isNew,
  activeVariant,
  overlayVisible,
  overlayMode,
  overlayOpacity,
  onToggleOverlay,
  onChangeMode,
  onChangeOpacity,
  onSelectVariant,
  onRefresh,
  onClearClicks,
  onFilteredClicksChange,
}: LandingPageHeatmapPanelProps) {
  const [deviceFilter, setDeviceFilter] = useState<DeviceFilter>('all');
  const [targetFilter, setTargetFilter] = useState<TargetFilter>('all');
  const [compareOpen, setCompareOpen] = useState(false);
  const [compareDevice, setCompareDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [clearing, setClearing] = useState(false);

  const ab = page.abTest;
  const dateFilterActive = isDateRangeActive(dateRange);

  const filteredAll = useMemo(() => {
    return clicks.filter((click) => {
      if (!isTimestampInDateRange(click.createdAt, dateRange)) return false;
      if (deviceFilter !== 'all' && click.device !== deviceFilter) return false;
      if (
        targetFilter === 'interactive' &&
        click.targetKind !== 'cta' &&
        click.targetKind !== 'link'
      ) {
        return false;
      }
      return true;
    });
  }, [clicks, dateRange, deviceFilter, targetFilter]);

  const clicksA = useMemo(
    () => filteredAll.filter((c) => c.variant === 'A'),
    [filteredAll]
  );
  const clicksB = useMemo(
    () => filteredAll.filter((c) => c.variant === 'B'),
    [filteredAll]
  );

  // Notify parent preview pane so the live overlay respects the same device/target filters
  useEffect(() => {
    onFilteredClicksChange?.(clicksA, clicksB);
  }, [clicksA, clicksB, onFilteredClicksChange]);

  // Close expanded comparison modal on Escape
  useEffect(() => {
    if (!compareOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setCompareOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [compareOpen]);

  const activeClicks = activeVariant === 'B' ? clicksB : clicksA;
  const ctaSharePct = useMemo(() => {
    if (activeClicks.length === 0) return 0;
    const ctaCount = activeClicks.filter((c) => c.targetKind === 'cta').length;
    return (ctaCount / activeClicks.length) * 100;
  }, [activeClicks]);

  const abMetrics = useMemo(() => computeAbTestMetrics(stat), [stat]);

  const cvrComparisonData = useMemo<CvrChartRow[]>(() => {
    const labelA = ab?.labelA || 'Control';
    const labelB = ab?.labelB || 'Challenger';
    return [
      {
        variant: 'A',
        name: `Var A`,
        fullName: labelA,
        cvr: Number(abMetrics.cvrA.toFixed(2)),
        views: abMetrics.viewsA,
        conversions: abMetrics.conversionsA,
        clicks: clicksA.length,
        fill: '#34312F',
      },
      {
        variant: 'B',
        name: `Var B`,
        fullName: labelB,
        cvr: Number(abMetrics.cvrB.toFixed(2)),
        views: abMetrics.viewsB,
        conversions: abMetrics.conversionsB,
        clicks: clicksB.length,
        fill: '#A56572',
      },
    ];
  }, [ab?.labelA, ab?.labelB, abMetrics, clicksA.length, clicksB.length]);

  const depthChartData = useMemo(() => {
    return DEPTH_BANDS.map((band) => {
      const aCount = clicksA.filter((c) => c.yPct >= band.min && c.yPct < band.max).length;
      const bCount = clicksB.filter((c) => c.yPct >= band.min && c.yPct < band.max).length;
      return {
        zone: band.label,
        aPct: clicksA.length > 0 ? Number(((aCount / clicksA.length) * 100).toFixed(1)) : 0,
        bPct: clicksB.length > 0 ? Number(((bCount / clicksB.length) * 100).toFixed(1)) : 0,
        aCount,
        bCount,
      };
    });
  }, [clicksA, clicksB]);

  const sectionHotspots = useMemo(() => {
    const map = new Map<string, { blockType: string; count: number; ctaCount: number }>();
    for (const c of activeClicks) {
      const key = `${c.blockType}::${c.blockId || c.blockType}`;
      const prev = map.get(key) || { blockType: c.blockType, count: 0, ctaCount: 0 };
      prev.count += 1;
      if (c.targetKind === 'cta') prev.ctaCount += 1;
      map.set(key, prev);
    }
    return Array.from(map.entries())
      .map(([key, val]) => ({
        key,
        label: formatBlockTypeLabel(val.blockType),
        count: val.count,
        ctaCount: val.ctaCount,
        sharePct: activeClicks.length > 0 ? (val.count / activeClicks.length) * 100 : 0,
      }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 6);
  }, [activeClicks]);

  const topElements = useMemo(() => {
    const map = new Map<string, { label: string; kind: string; count: number }>();
    for (const c of activeClicks) {
      const cleanLabel = (c.targetLabel || '').trim() || `${formatBlockTypeLabel(c.blockType)} area`;
      const key = `${c.targetKind}::${cleanLabel.toLowerCase()}`;
      const prev = map.get(key) || { label: cleanLabel, kind: c.targetKind, count: 0 };
      prev.count += 1;
      map.set(key, prev);
    }
    return Array.from(map.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);
  }, [activeClicks]);

  const snapshotA = useMemo(() => buildVariantPageSnapshot(page, 'A'), [page]);
  const snapshotB = useMemo(() => buildVariantPageSnapshot(page, 'B'), [page]);

  const maxSectionCount = Math.max(1, sectionHotspots[0]?.count || 1);

  return (
    <div className="bg-white border border-[#EAE1D8] rounded-2xl p-5 space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-serif text-lg font-semibold text-[#34312F]">
              Click Heatmap &amp; Hotspots
            </h3>
            <span className="text-[11px] text-[#7B736C] tabular-nums">
              {clicksA.length} A · {clicksB.length} B clicks
              {dateFilterActive ? ` · ${formatDateRangeLabel(dateRange)}` : ''}
            </span>
          </div>
          <p className="text-[11px] text-[#6E665F]">
            Visualize where visitors click on each variation. Overlay updates live in the page preview.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={isNew}
            onClick={() => onToggleOverlay(!overlayVisible)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40 ${
              overlayVisible
                ? 'bg-[#34312F] text-white border-[#34312F]'
                : 'bg-white text-[#34312F] border-[#DFD5CA] hover:bg-[#FAF7F4]'
            }`}
          >
            <Flame className="w-3.5 h-3.5" />
            {overlayVisible ? 'Hide Overlay' : 'Show Overlay'}
          </button>
          <button
            type="button"
            disabled={isNew}
            onClick={() => setCompareOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#DFD5CA] bg-white text-[11px] font-medium text-[#34312F] hover:bg-[#FAF7F4] whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40"
          >
            <Columns2 className="w-3.5 h-3.5" />
            Compare A vs B
          </button>
          <button
            type="button"
            disabled={isNew || loading}
            onClick={onRefresh}
            aria-label="Refresh heatmap click data"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#DFD5CA] bg-white text-[11px] font-medium text-[#5E5751] hover:text-[#34312F] disabled:opacity-40 cursor-pointer"
          >
            <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            disabled={isNew || clicks.length === 0}
            onClick={() => setConfirmClearOpen(true)}
            aria-label="Clear heatmap clicks"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#F0CECE] bg-white text-[11px] font-medium text-[#9E3535] hover:bg-[#FDF2F2] disabled:opacity-40 cursor-pointer"
          >
            <Trash2 className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* Filters & Overlay Controls */}
      <div className="pt-3 border-t border-[#EAE1D8] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          {/* Variant selector */}
          <div className="inline-flex items-center gap-0.5 p-0.5 bg-[#F5F0EB] rounded-lg">
            <button
              type="button"
              onClick={() => onSelectVariant('A')}
              className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeVariant === 'A'
                  ? 'bg-white text-[#34312F] shadow-xs'
                  : 'text-[#6E665F] hover:text-[#34312F]'
              }`}
            >
              Var A ({clicksA.length})
            </button>
            <button
              type="button"
              onClick={() => onSelectVariant('B')}
              className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeVariant === 'B'
                  ? 'bg-white text-[#7A3F4B] shadow-xs'
                  : 'text-[#6E665F] hover:text-[#34312F]'
              }`}
            >
              Var B ({clicksB.length})
            </button>
          </div>

          {/* Device filter */}
          <div className="inline-flex items-center gap-0.5 p-0.5 bg-[#F5F0EB] rounded-lg">
            {(
              [
                { id: 'all', label: 'All Devices' },
                { id: 'desktop', label: 'Desktop' },
                { id: 'mobile', label: 'Mobile' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setDeviceFilter(opt.id)}
                className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  deviceFilter === opt.id
                    ? 'bg-white text-[#34312F] shadow-xs'
                    : 'text-[#6E665F] hover:text-[#34312F]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          {/* Target filter */}
          <div className="inline-flex items-center gap-0.5 p-0.5 bg-[#F5F0EB] rounded-lg">
            <button
              type="button"
              onClick={() => setTargetFilter('all')}
              className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                targetFilter === 'all'
                  ? 'bg-white text-[#34312F] shadow-xs'
                  : 'text-[#6E665F] hover:text-[#34312F]'
              }`}
            >
              All Clicks
            </button>
            <button
              type="button"
              onClick={() => setTargetFilter('interactive')}
              className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                targetFilter === 'interactive'
                  ? 'bg-white text-[#34312F] shadow-xs'
                  : 'text-[#6E665F] hover:text-[#34312F]'
              }`}
            >
              CTAs &amp; Links
            </button>
          </div>

          {/* Display mode */}
          <div className="inline-flex items-center gap-0.5 p-0.5 bg-[#F5F0EB] rounded-lg">
            {(
              [
                { id: 'heat', label: 'Heat' },
                { id: 'pins', label: 'Pins' },
                { id: 'both', label: 'Both' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  onChangeMode(opt.id);
                  if (!overlayVisible) onToggleOverlay(true);
                }}
                className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  overlayMode === opt.id
                    ? 'bg-white text-[#34312F] shadow-xs'
                    : 'text-[#6E665F] hover:text-[#34312F]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Thermal Scale Legend + Opacity Control */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex items-center gap-2 text-[10px] text-[#6E665F]">
            <span>Cool</span>
            <div
              className="w-28 h-2 rounded-full"
              style={{
                background:
                  'linear-gradient(90deg, #2563EB 0%, #06B6D4 28%, #84CC16 58%, #F97316 80%, #DC2626 100%)',
              }}
            />
            <span>Hot</span>
          </div>

          <label className="flex items-center gap-2 text-[10px] text-[#6E665F]">
            <span>Intensity</span>
            <input
              type="range"
              min={0.25}
              max={0.95}
              step={0.05}
              value={overlayOpacity}
              onChange={(e) => onChangeOpacity(Number(e.target.value))}
              aria-label="Heatmap overlay intensity"
              className="w-20 accent-[#A56572] cursor-pointer"
            />
            <span className="tabular-nums w-7 text-right">
              {Math.round(overlayOpacity * 100)}%
            </span>
          </label>
        </div>
      </div>

      {/* Empty / Populated Data State */}
      {loading && clicks.length === 0 ? (
        <div className="py-8 text-center text-xs text-[#7B736C]">
          Loading recorded click hotspots…
        </div>
      ) : filteredAll.length === 0 ? (
        <div className="pt-4 border-t border-[#EAE1D8] space-y-4">
          <VariantCvrBarChart
            data={cvrComparisonData}
            liftPercent={abMetrics.liftPercent}
            confidencePercent={abMetrics.confidencePercent}
            totalViews={abMetrics.totalViews}
          />
          <div className="py-6 px-4 text-center rounded-xl border border-dashed border-[#E2D8CE] bg-[#FAF7F4] space-y-1.5">
            <MousePointerClick className="w-5 h-5 text-[#A56572] mx-auto opacity-80" />
            <p className="text-xs font-medium text-[#34312F]">
              No clicks recorded for these filters yet
            </p>
            <p className="text-[11px] text-[#6E665F] max-w-sm mx-auto leading-relaxed">
              Once visitors click anywhere on your published A/B test link, interaction hotspots appear automatically here and across the live page preview. Staff previews are excluded.
            </p>
          </div>
        </div>
      ) : (
        <div className="pt-3 border-t border-[#EAE1D8] space-y-5">
          {/* Quick Inline Summary Strip */}
          <div className="grid grid-cols-3 gap-3 text-left">
            <div>
              <div className="text-[10px] text-[#7B736C]">Var {activeVariant} Clicks</div>
              <div className="text-lg font-semibold text-[#34312F] tabular-nums">
                {activeClicks.length.toLocaleString()}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-[#7B736C]">CTA Focus</div>
              <div className="text-lg font-semibold text-[#7A3F4B] tabular-nums">
                {ctaSharePct.toFixed(0)}%
              </div>
            </div>
            <div>
              <div className="text-[10px] text-[#7B736C]">Top Zone</div>
              <div className="text-sm font-semibold text-[#34312F] mt-1 truncate">
                {sectionHotspots[0]?.label || '—'}
              </div>
            </div>
          </div>

          {/* Section Hotspot Breakdown */}
          {sectionHotspots.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-semibold text-[#34312F]">
                  Section Hotspots · Variation {activeVariant}
                </h4>
                <span className="text-[10px] text-[#7B736C]">Clicks · Share</span>
              </div>
              <div className="divide-y divide-[#F0E8E0] border-y border-[#F0E8E0]">
                {sectionHotspots.map((row) => (
                  <div key={row.key} className="py-2 flex items-center gap-3 text-xs">
                    <span className="w-24 text-[#34312F] font-medium truncate shrink-0">
                      {row.label}
                    </span>
                    <div className="flex-1 h-2 bg-[#F5F0EB] rounded-full overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all"
                        style={{
                          width: `${Math.max(4, (row.count / maxSectionCount) * 100)}%`,
                          backgroundColor: activeVariant === 'B' ? '#A56572' : '#34312F',
                        }}
                      />
                    </div>
                    <span className="text-[11px] text-[#5E5751] tabular-nums w-20 text-right shrink-0">
                      {row.count} · {row.sharePct.toFixed(0)}%
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Top Clicked Elements */}
          {topElements.length > 0 && (
            <div className="space-y-2">
              <h4 className="text-xs font-semibold text-[#34312F]">
                Top Clicked Elements · Variation {activeVariant}
              </h4>
              <div className="divide-y divide-[#F0E8E0] border-y border-[#F0E8E0]">
                {topElements.map((item, idx) => (
                  <div
                    key={`${item.kind}-${item.label}-${idx}`}
                    className="py-1.5 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0 flex items-center gap-2">
                      <span className="text-[10px] text-[#7B736C] tabular-nums w-4 shrink-0">
                        {idx + 1}.
                      </span>
                      <span className="text-[#34312F] truncate">{item.label}</span>
                      <span className="text-[10px] text-[#7B736C] capitalize shrink-0">
                        {item.kind}
                      </span>
                    </div>
                    <span className="text-[11px] font-medium text-[#34312F] tabular-nums shrink-0">
                      {item.count}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Comparative Charts: Conversion Rate alongside Scroll Depth Distribution */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
            <VariantCvrBarChart
              data={cvrComparisonData}
              liftPercent={abMetrics.liftPercent}
              confidencePercent={abMetrics.confidencePercent}
              totalViews={abMetrics.totalViews}
              heightClass="h-[175px]"
            />

            <div className="space-y-2 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-xs font-semibold text-[#34312F]">
                  Scroll Depth Clicks (A vs B)
                </h4>
                <span className="text-[10px] text-[#7B736C]">% of clicks</span>
              </div>
              <div className="h-[175px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={depthChartData} margin={{ top: 10, right: 6, left: -20, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#EFEAE4" vertical={false} />
                    <XAxis
                      dataKey="zone"
                      tick={{ fontSize: 10, fill: '#5E5751' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      tickFormatter={(v) => `${v}%`}
                      tick={{ fontSize: 10, fill: '#7B736C' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      formatter={(value: unknown, name: unknown) => [
                        `${Number(value || 0).toFixed(1)}%`,
                        String(name),
                      ]}
                      contentStyle={{
                        backgroundColor: '#FFFFFF',
                        borderColor: '#EAE1D8',
                        borderRadius: '10px',
                        fontSize: '11px',
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: '10px' }} />
                    <Bar
                      dataKey="aPct"
                      name="Var A"
                      fill="#34312F"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={20}
                    />
                    <Bar
                      dataKey="bPct"
                      name="Var B"
                      fill="#A56572"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={20}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setCompareOpen(true)}
            className="w-full py-2 rounded-lg border border-[#DFD5CA] bg-[#FAF7F4] hover:bg-[#F1EAE2] text-xs font-medium text-[#34312F] inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Maximize2 className="w-3.5 h-3.5" />
            Open Side-by-Side Heatmap Comparison
          </button>
        </div>
      )}

      {/* Side-by-Side Full-Width Comparison Modal */}
      {compareOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Side-by-side landing page heatmap comparison"
          onClick={(e) => {
            if (e.target === e.currentTarget) setCompareOpen(false);
          }}
        >
          <div className="bg-[#FAF7F4] border border-[#EAE1D8] rounded-2xl w-full max-w-[1400px] max-h-[92vh] flex flex-col overflow-hidden shadow-2xl">
            {/* Modal Toolbar */}
            <div className="px-5 py-3.5 bg-white border-b border-[#EAE1D8] flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-serif text-lg font-semibold text-[#34312F]">
                  Side-by-Side Heatmap Comparison
                </h2>
                <p className="text-[11px] text-[#6E665F]">
                  {page.title} · {clicksA.length} A clicks · {clicksB.length} B clicks ·{' '}
                  {formatDateRangeLabel(dateRange)}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {dateRange && onChangeDateRange && (
                  <LandingPageDateRangePicker
                    compact
                    value={dateRange}
                    onChange={onChangeDateRange}
                  />
                )}
                <div className="inline-flex items-center gap-0.5 p-0.5 bg-[#F5F0EB] rounded-lg">
                  {(['heat', 'pins', 'both'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => onChangeMode(m)}
                      className={`px-2.5 py-1 text-[11px] font-medium rounded-md capitalize cursor-pointer ${
                        overlayMode === m
                          ? 'bg-white text-[#34312F] shadow-xs'
                          : 'text-[#6E665F] hover:text-[#34312F]'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>

                <div className="inline-flex items-center gap-0.5 p-0.5 bg-[#F5F0EB] rounded-lg">
                  <button
                    type="button"
                    onClick={() => setCompareDevice('desktop')}
                    aria-label="Desktop comparison width"
                    className={`p-1.5 rounded-md cursor-pointer ${
                      compareDevice === 'desktop'
                        ? 'bg-white text-[#34312F] shadow-xs'
                        : 'text-[#6E665F]'
                    }`}
                  >
                    <Monitor className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setCompareDevice('mobile')}
                    aria-label="Mobile comparison width"
                    className={`p-1.5 rounded-md cursor-pointer ${
                      compareDevice === 'mobile'
                        ? 'bg-white text-[#34312F] shadow-xs'
                        : 'text-[#6E665F]'
                    }`}
                  >
                    <Smartphone className="w-3.5 h-3.5" />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setCompareOpen(false)}
                  aria-label="Close comparison modal"
                  className="p-1.5 rounded-lg border border-[#DFD5CA] bg-white text-[#5E5751] hover:text-[#34312F] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Dual Canvas Viewports + Comparative Analytics Strip */}
            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {/* Comparative Conversion Rate & Scroll Depth Charts */}
              <div className="bg-white border border-[#EAE1D8] rounded-xl p-4 grid grid-cols-1 lg:grid-cols-2 gap-5">
                <VariantCvrBarChart
                  data={cvrComparisonData}
                  liftPercent={abMetrics.liftPercent}
                  confidencePercent={abMetrics.confidencePercent}
                  totalViews={abMetrics.totalViews}
                  heightClass="h-[180px]"
                />
                <div className="space-y-2 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-xs font-semibold text-[#34312F]">
                      Scroll Depth Clicks (A vs B)
                    </h4>
                    <span className="text-[10px] text-[#7B736C] tabular-nums">
                      {clicksA.length} A · {clicksB.length} B clicks
                    </span>
                  </div>
                  <div className="h-[180px] w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={depthChartData} margin={{ top: 12, right: 8, left: -16, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#EFEAE4" vertical={false} />
                        <XAxis
                          dataKey="zone"
                          tick={{ fontSize: 10, fill: '#5E5751' }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <YAxis
                          tickFormatter={(v) => `${v}%`}
                          tick={{ fontSize: 10, fill: '#7B736C' }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <Tooltip
                          formatter={(value: unknown, name: unknown) => [
                            `${Number(value || 0).toFixed(1)}%`,
                            String(name),
                          ]}
                          contentStyle={{
                            backgroundColor: '#FFFFFF',
                            borderColor: '#EAE1D8',
                            borderRadius: '10px',
                            fontSize: '11px',
                          }}
                        />
                        <Legend wrapperStyle={{ fontSize: '11px' }} />
                        <Bar
                          dataKey="aPct"
                          name={ab?.labelA || 'Variation A'}
                          fill="#34312F"
                          radius={[4, 4, 0, 0]}
                          maxBarSize={28}
                        />
                        <Bar
                          dataKey="bPct"
                          name={ab?.labelB || 'Variation B'}
                          fill="#A56572"
                          radius={[4, 4, 0, 0]}
                          maxBarSize={28}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              {/* Variation A Pane */}
              <div className="flex flex-col space-y-2">
                <div className="flex items-center justify-between text-xs px-1">
                  <span className="font-semibold text-[#34312F]">
                    Variation A · {ab?.labelA || 'Control'}
                  </span>
                  <span className="text-[#6E665F] tabular-nums">
                    {formatPercent(abMetrics.cvrA)} CVR · {clicksA.length} clicks
                  </span>
                </div>
                <div className="flex-1 bg-[#EFEAE4] rounded-xl p-3 flex justify-center border border-[#E2D8CE]">
                  <div
                    className={`w-full overflow-hidden rounded-lg border border-black/10 shadow-sm ${
                      compareDevice === 'mobile' ? 'max-w-[375px]' : 'max-w-full'
                    }`}
                  >
                    <LandingPageRenderer
                      page={snapshotA}
                      previewMode
                      forceCompact={compareDevice === 'mobile'}
                      heatmapOverlay={{
                        clicks: clicksA,
                        visible: true,
                        opacity: overlayOpacity,
                        mode: overlayMode,
                      }}
                    />
                  </div>
                </div>
              </div>

              {/* Variation B Pane */}
              <div className="flex flex-col space-y-2">
                <div className="flex items-center justify-between text-xs px-1">
                  <span className="font-semibold text-[#7A3F4B]">
                    Variation B · {ab?.labelB || 'Challenger'}
                  </span>
                  <span className="text-[#6E665F] tabular-nums">
                    {formatPercent(abMetrics.cvrB)} CVR · {clicksB.length} clicks
                  </span>
                </div>
                <div className="flex-1 bg-[#EFEAE4] rounded-xl p-3 flex justify-center border border-[#E2D8CE]">
                  <div
                    className={`w-full overflow-hidden rounded-lg border border-black/10 shadow-sm ${
                      compareDevice === 'mobile' ? 'max-w-[375px]' : 'max-w-full'
                    }`}
                  >
                    <LandingPageRenderer
                      page={snapshotB}
                      previewMode
                      forceCompact={compareDevice === 'mobile'}
                      heatmapOverlay={{
                        clicks: clicksB,
                        visible: true,
                        opacity: overlayOpacity,
                        mode: overlayMode,
                      }}
                    />
                  </div>
                </div>
              </div>
              </div>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={confirmClearOpen}
        title="Clear Heatmap Click Data?"
        description="This permanently removes all recorded click coordinates for both Variation A and Variation B on this landing page. Conversion counters remain unchanged."
        confirmLabel="Clear Click Data"
        destructive
        busy={clearing}
        onConfirm={async () => {
          setClearing(true);
          try {
            await onClearClicks();
            setConfirmClearOpen(false);
          } finally {
            setClearing(false);
          }
        }}
        onCancel={() => {
          if (!clearing) setConfirmClearOpen(false);
        }}
      />
    </div>
  );
}
