import { useEffect, useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  BookmarkPlus,
  History,
  Loader2,
  Minus,
  Trash2,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import {
  deleteSeoAuditSnapshot,
  type SeoAuditSnapshot,
  type SeoSnapshotSource,
} from '../../lib/seoGradeHistory';
import type { SeoAuditReport, SeoLetterGrade } from '../../lib/seoHealthAudit';

type ChartMode = 'overall' | 'breakdown';
type TimeRange = '7d' | '30d' | '90d' | 'all';

interface SeoGradeTrendChartProps {
  report: SeoAuditReport;
  snapshots: SeoAuditSnapshot[];
  loading: boolean;
  saving: boolean;
  error: string | null;
  onSaveSnapshot: (source?: SeoSnapshotSource) => Promise<void>;
  onSnapshotDeleted?: (id: string) => void;
}

interface ChartPoint {
  key: string;
  label: string;
  fullDate: string;
  grade: SeoLetterGrade;
  gradeScore: number;
  auditScore: number;
  linksScore: number;
  metaScore: number;
  keywordScore: number;
  brokenLinks: number;
  missingMeta: number;
  altCoveragePct: number;
  sourceLabel: string;
  isLive: boolean;
}

function useIsDarkTheme(): boolean {
  const [isDark, setIsDark] = useState(
    () => typeof document !== 'undefined' && document.documentElement.classList.contains('dark')
  );

  useEffect(() => {
    const root = document.documentElement;
    const observer = new MutationObserver(() => {
      setIsDark(root.classList.contains('dark'));
    });
    observer.observe(root, { attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  }, []);

  return isDark;
}

function formatShortAxisDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function formatTooltipDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function getSourceLabel(source: SeoSnapshotSource): string {
  if (source === 'autofix') return 'AI Auto-Fix';
  if (source === 'auto') return 'Audit Run';
  return 'Manual Snapshot';
}

function getGradeBadgeClass(grade: SeoLetterGrade): string {
  if (grade.startsWith('A')) return 'bg-[#F4F8F4] border-[#D4E4D4] text-[#2D5F36]';
  if (grade.startsWith('B')) return 'bg-[#FAF7F4] border-[#E5DBD1] text-[#34312F]';
  if (grade.startsWith('C')) return 'bg-[#FFFBF2] border-[#EAD7B1] text-[#6B4F1D]';
  return 'bg-[#FDF2F2] border-[#F1D5D5] text-[#9E3535]';
}

function CustomTrendTooltip({
  active,
  payload,
  mode,
}: {
  active?: boolean;
  payload?: Array<{ payload: ChartPoint }>;
  mode: ChartMode;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const pt = payload[0].payload;

  return (
    <div className="bg-white border border-[#EAE1D8] rounded-xl p-3 shadow-lg min-w-[205px] text-xs">
      <div className="flex items-center justify-between gap-2 pb-2 mb-2 border-b border-[#F3ECE6]">
        <div>
          <p className="font-semibold text-[#34312F]">
            {pt.isLive ? 'Current Live Audit' : pt.fullDate}
          </p>
          <p className="text-[10px] text-[#7B736C]">{pt.sourceLabel}</p>
        </div>
        <span
          className={`px-2 py-0.5 rounded-full border text-[11px] font-serif font-semibold ${getGradeBadgeClass(pt.grade)}`}
        >
          {pt.grade}
        </span>
      </div>

      {mode === 'overall' ? (
        <div className="space-y-1 text-[11px] tabular-nums">
          <div className="flex items-center justify-between">
            <span className="text-[#6B645E]">Weighted Grade Score</span>
            <span className="font-semibold text-[#34312F]">{pt.gradeScore}/100</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[#6B645E]">Health Audit Score</span>
            <span className="font-medium text-[#34312F]">{pt.auditScore}/100</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[#6B645E]">Alt Text Coverage</span>
            <span className="font-medium text-[#34312F]">{pt.altCoveragePct}%</span>
          </div>
          <div className="flex items-center justify-between pt-1 border-t border-[#F3ECE6]">
            <span className="text-[#6B645E]">Broken Links</span>
            <span className={pt.brokenLinks > 0 ? 'font-semibold text-[#9E3535]' : 'font-medium text-[#2D5F36]'}>
              {pt.brokenLinks}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[#6B645E]">Missing Meta Desc.</span>
            <span className={pt.missingMeta > 0 ? 'font-semibold text-[#6B4F1D]' : 'font-medium text-[#2D5F36]'}>
              {pt.missingMeta}
            </span>
          </div>
        </div>
      ) : (
        <div className="space-y-1 text-[11px] tabular-nums">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-[#6B645E]">
              <span className="w-2 h-2 rounded-full bg-[#2D5F36]" />
              Broken Links
            </span>
            <span className="font-semibold text-[#34312F]">{pt.linksScore}/100</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-[#6B645E]">
              <span className="w-2 h-2 rounded-full bg-[#A56572]" />
              Meta Descriptions
            </span>
            <span className="font-semibold text-[#34312F]">{pt.metaScore}/100</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-[#6B645E]">
              <span className="w-2 h-2 rounded-full bg-[#8C715B]" />
              Keyword Density
            </span>
            <span className="font-semibold text-[#34312F]">{pt.keywordScore}/100</span>
          </div>
        </div>
      )}
    </div>
  );
}

export function SeoGradeTrendChart({
  report,
  snapshots,
  loading,
  saving,
  error,
  onSaveSnapshot,
  onSnapshotDeleted,
}: SeoGradeTrendChartProps) {
  const { role } = useAuth();
  const isDark = useIsDarkTheme();
  const [mode, setMode] = useState<ChartMode>('overall');
  const [range, setRange] = useState<TimeRange>('30d');
  const [showLog, setShowLog] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const canSave = role === 'super_admin' || role === 'editor';
  const canDelete = role === 'super_admin';

  const filteredSnapshots = useMemo(() => {
    if (range === 'all') return snapshots;
    const days = range === '7d' ? 7 : range === '30d' ? 30 : 90;
    const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
    return snapshots.filter((s) => new Date(s.createdAtIso).getTime() >= cutoff);
  }, [snapshots, range]);

  const chartData = useMemo<ChartPoint[]>(() => {
    const points: ChartPoint[] = filteredSnapshots.map((s) => ({
      key: s.id,
      label: formatShortAxisDate(s.createdAtIso),
      fullDate: formatTooltipDate(s.createdAtIso),
      grade: s.grade,
      gradeScore: s.gradeScore,
      auditScore: s.auditScore,
      linksScore: s.linksScore,
      metaScore: s.metaScore,
      keywordScore: s.keywordScore,
      brokenLinks: s.brokenLinks,
      missingMeta: s.missingMeta,
      altCoveragePct: s.altCoveragePct,
      sourceLabel: getSourceLabel(s.source),
      isLive: false,
    }));

    const livePoint: ChartPoint = {
      key: 'live-current',
      label: 'Now',
      fullDate: formatTooltipDate(report.auditedAt),
      grade: report.gradeSummary.grade,
      gradeScore: report.gradeSummary.score,
      auditScore: report.score,
      linksScore: report.gradeSummary.breakdown.links.score,
      metaScore: report.gradeSummary.breakdown.metaDescriptions.score,
      keywordScore: report.gradeSummary.breakdown.keywordDensity.score,
      brokenLinks: report.links.brokenLinks,
      missingMeta: report.gradeSummary.missingMetaDescriptions,
      altCoveragePct: report.altText.coveragePct,
      sourceLabel: 'Unsaved live preview',
      isLive: true,
    };

    const last = points[points.length - 1];
    const matchesLatest =
      last &&
      last.gradeScore === livePoint.gradeScore &&
      last.linksScore === livePoint.linksScore &&
      last.metaScore === livePoint.metaScore &&
      last.keywordScore === livePoint.keywordScore &&
      last.brokenLinks === livePoint.brokenLinks &&
      last.missingMeta === livePoint.missingMeta;

    if (!matchesLatest) {
      points.push(livePoint);
    }

    return points;
  }, [filteredSnapshots, report]);

  const trendDelta = useMemo(() => {
    if (chartData.length < 2) return null;
    const first = chartData[0];
    const latest = chartData[chartData.length - 1];
    const delta = latest.gradeScore - first.gradeScore;
    return {
      delta,
      fromGrade: first.grade,
      toGrade: latest.grade,
      fromScore: first.gradeScore,
      toScore: latest.gradeScore,
    };
  }, [chartData]);

  const handleDelete = async (id: string) => {
    setDeletingId(id);
    setDeleteError(null);
    try {
      await deleteSeoAuditSnapshot(id);
      onSnapshotDeleted?.(id);
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Unable to delete snapshot.');
    } finally {
      setDeletingId(null);
    }
  };

  const gridStroke = isDark ? '#3D3733' : '#EFE8E1';
  const tickFill = isDark ? '#B7AEA6' : '#7B736C';
  const primaryStroke = isDark ? '#CC8694' : '#A56572';
  const linksStroke = isDark ? '#7BB08B' : '#2D5F36';
  const keywordStroke = isDark ? '#D6B89D' : '#8C715B';

  const recentReversed = useMemo(
    () => [...snapshots].reverse().slice(0, 10),
    [snapshots]
  );

  return (
    <div className="rounded-2xl border border-[#EAE1D8] bg-[#FAF7F4]/60 p-5 space-y-4">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-serif text-lg font-semibold text-[#34312F]">
              SEO Grade History
            </h3>
            {trendDelta && (
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-semibold tabular-nums ${
                  trendDelta.delta > 0
                    ? 'bg-[#F4F8F4] border-[#D4E4D4] text-[#2D5F36]'
                    : trendDelta.delta < 0
                      ? 'bg-[#FDF2F2] border-[#F1D5D5] text-[#9E3535]'
                      : 'bg-white border-[#E5DBD1] text-[#6B645E]'
                }`}
              >
                {trendDelta.delta > 0 ? (
                  <TrendingUp className="w-3 h-3" />
                ) : trendDelta.delta < 0 ? (
                  <TrendingDown className="w-3 h-3" />
                ) : (
                  <Minus className="w-3 h-3" />
                )}
                <span>
                  {trendDelta.delta > 0 ? '+' : ''}
                  {trendDelta.delta} pts ({trendDelta.fromGrade} → {trendDelta.toGrade})
                </span>
              </span>
            )}
          </div>
          <p className="text-[11px] text-[#7B736C] mt-0.5">
            {snapshots.length === 0
              ? 'Save your first snapshot to begin tracking grade improvements over time.'
              : `${snapshots.length} saved ${snapshots.length === 1 ? 'snapshot' : 'snapshots'} · Tracks overall grade score and weighted SEO pillars.`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Metric mode switch */}
          <div className="inline-flex items-center rounded-full border border-[#DFD5CA] bg-white p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => setMode('overall')}
              className={`px-3 py-1 rounded-full font-medium transition-colors cursor-pointer ${
                mode === 'overall'
                  ? 'bg-[#34312F] text-white'
                  : 'text-[#5E5751] hover:text-[#34312F]'
              }`}
            >
              Overall Grade
            </button>
            <button
              type="button"
              onClick={() => setMode('breakdown')}
              className={`px-3 py-1 rounded-full font-medium transition-colors cursor-pointer ${
                mode === 'breakdown'
                  ? 'bg-[#34312F] text-white'
                  : 'text-[#5E5751] hover:text-[#34312F]'
              }`}
            >
              Sub-scores
            </button>
          </div>

          {/* Range selector */}
          <div className="inline-flex items-center rounded-full border border-[#DFD5CA] bg-white p-0.5 text-[11px]">
            {(
              [
                { id: '7d', label: '7D' },
                { id: '30d', label: '30D' },
                { id: '90d', label: '90D' },
                { id: 'all', label: 'All' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setRange(opt.id)}
                className={`px-2.5 py-1 rounded-full font-medium transition-colors cursor-pointer ${
                  range === opt.id
                    ? 'bg-[#A56572] text-white'
                    : 'text-[#5E5751] hover:text-[#34312F]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {snapshots.length > 0 && (
            <button
              type="button"
              onClick={() => setShowLog((v) => !v)}
              className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-full border text-[11px] font-medium cursor-pointer transition-colors ${
                showLog
                  ? 'bg-[#34312F] text-white border-[#34312F]'
                  : 'bg-white text-[#5E5751] border-[#DFD5CA] hover:border-[#8C715B]'
              }`}
            >
              <History className="w-3 h-3" />
              <span>Log</span>
            </button>
          )}

          {canSave && (
            <button
              type="button"
              onClick={() => void onSaveSnapshot('manual')}
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white border border-[#DFD5CA] hover:border-[#A56572] text-[11px] font-medium text-[#34312F] disabled:opacity-60 cursor-pointer transition-colors"
            >
              {saving ? (
                <Loader2 className="w-3 h-3 animate-spin text-[#A56572]" />
              ) : (
                <BookmarkPlus className="w-3 h-3 text-[#A56572]" />
              )}
              <span>{saving ? 'Saving...' : 'Save Snapshot'}</span>
            </button>
          )}
        </div>
      </div>

      {(error || deleteError) && (
        <div className="px-3 py-2 rounded-lg bg-[#FDF2F2] border border-[#F1D5D5] text-[11px] text-[#9E3535]">
          {error || deleteError}
        </div>
      )}

      {/* Recharts Container */}
      <div className="bg-white border border-[#EAE1D8] rounded-xl p-4">
        {loading ? (
          <div className="h-[230px] flex items-center justify-center gap-2 text-xs text-[#7B736C]">
            <Loader2 className="w-4 h-4 animate-spin text-[#A56572]" />
            <span>Loading historical SEO snapshots...</span>
          </div>
        ) : (
          <>
            <div className="h-[230px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                {mode === 'overall' ? (
                  <AreaChart data={chartData} margin={{ top: 10, right: 16, left: -12, bottom: 0 }}>
                    <defs>
                      <linearGradient id="slpSeoGradeFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor={primaryStroke} stopOpacity={0.28} />
                        <stop offset="95%" stopColor={primaryStroke} stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 11, fill: tickFill }}
                      axisLine={{ stroke: gridStroke }}
                      tickLine={false}
                      minTickGap={24}
                    />
                    <YAxis
                      domain={[0, 100]}
                      ticks={[0, 60, 70, 80, 90, 100]}
                      tick={{ fontSize: 11, fill: tickFill }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <ReferenceLine
                      y={90}
                      stroke={linksStroke}
                      strokeDasharray="4 4"
                      strokeOpacity={0.5}
                      label={{
                        value: 'A−',
                        position: 'insideTopRight',
                        fill: linksStroke,
                        fontSize: 10,
                      }}
                    />
                    <ReferenceLine
                      y={80}
                      stroke={keywordStroke}
                      strokeDasharray="4 4"
                      strokeOpacity={0.4}
                      label={{
                        value: 'B−',
                        position: 'insideTopRight',
                        fill: keywordStroke,
                        fontSize: 10,
                      }}
                    />
                    <Tooltip content={<CustomTrendTooltip mode="overall" />} />
                    <Area
                      type="monotone"
                      dataKey="gradeScore"
                      name="SEO Grade Score"
                      stroke={primaryStroke}
                      strokeWidth={2.5}
                      fill="url(#slpSeoGradeFill)"
                      dot={{ r: 3.5, fill: primaryStroke, strokeWidth: 1.5, stroke: '#FFFFFF' }}
                      activeDot={{ r: 5.5, fill: primaryStroke, strokeWidth: 2, stroke: '#FFFFFF' }}
                    />
                  </AreaChart>
                ) : (
                  <LineChart data={chartData} margin={{ top: 10, right: 16, left: -12, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 11, fill: tickFill }}
                      axisLine={{ stroke: gridStroke }}
                      tickLine={false}
                      minTickGap={24}
                    />
                    <YAxis
                      domain={[0, 100]}
                      ticks={[0, 25, 50, 75, 100]}
                      tick={{ fontSize: 11, fill: tickFill }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip content={<CustomTrendTooltip mode="breakdown" />} />
                    <Line
                      type="monotone"
                      dataKey="linksScore"
                      name="Broken Links"
                      stroke={linksStroke}
                      strokeWidth={2.25}
                      dot={{ r: 3, fill: linksStroke }}
                      activeDot={{ r: 5 }}
                    />
                    <Line
                      type="monotone"
                      dataKey="metaScore"
                      name="Meta Descriptions"
                      stroke={primaryStroke}
                      strokeWidth={2.25}
                      dot={{ r: 3, fill: primaryStroke }}
                      activeDot={{ r: 5 }}
                    />
                    <Line
                      type="monotone"
                      dataKey="keywordScore"
                      name="Keyword Density"
                      stroke={keywordStroke}
                      strokeWidth={2.25}
                      dot={{ r: 3, fill: keywordStroke }}
                      activeDot={{ r: 5 }}
                    />
                  </LineChart>
                )}
              </ResponsiveContainer>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 mt-2 border-t border-[#F3ECE6] text-[11px] text-[#7B736C]">
              {mode === 'overall' ? (
                <div className="flex flex-wrap items-center gap-3">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#A56572]" />
                    Weighted Grade Score (0–100)
                  </span>
                  <span className="text-[10px]">
                    Dashed lines mark A− (90) and B− (80) thresholds
                  </span>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-3">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#2D5F36]" />
                    Broken Links (40%)
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#A56572]" />
                    Meta Descriptions (35%)
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#8C715B]" />
                    Keyword Density (25%)
                  </span>
                </div>
              )}

              <span>
                {filteredSnapshots.length === 0
                  ? 'Showing live baseline — save snapshots as you optimize'
                  : 'Re-run Audit & AI Auto-Fix record new points automatically'}
              </span>
            </div>
          </>
        )}
      </div>

      {/* Expandable Snapshot Log */}
      {showLog && recentReversed.length > 0 && (
        <div className="bg-white border border-[#EAE1D8] rounded-xl overflow-x-auto">
          <table className="w-full text-xs text-left min-w-[600px]">
            <thead>
              <tr className="border-b border-[#EFE8E1] text-[10px] uppercase tracking-wider text-[#7B736C]">
                <th className="py-2 px-3">Date</th>
                <th className="py-2 px-3">Grade</th>
                <th className="py-2 px-3">Score</th>
                <th className="py-2 px-3">Links / Meta / Keywords</th>
                <th className="py-2 px-3">Source</th>
                {canDelete && <th className="py-2 px-3 text-right">Remove</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F3ECE6] tabular-nums">
              {recentReversed.map((s) => (
                <tr key={s.id} className="hover:bg-[#FAF7F4]/70">
                  <td className="py-2 px-3 text-[#34312F] whitespace-nowrap">
                    {formatTooltipDate(s.createdAtIso)}
                  </td>
                  <td className="py-2 px-3">
                    <span
                      className={`inline-block px-2 py-0.5 rounded-full border text-[10px] font-serif font-semibold ${getGradeBadgeClass(s.grade)}`}
                    >
                      {s.grade}
                    </span>
                  </td>
                  <td className="py-2 px-3 font-semibold text-[#34312F]">
                    {s.gradeScore}/100
                  </td>
                  <td className="py-2 px-3 text-[#6B645E]">
                    {s.linksScore} / {s.metaScore} / {s.keywordScore}
                  </td>
                  <td className="py-2 px-3 text-[#7B736C]">
                    {getSourceLabel(s.source)}
                  </td>
                  {canDelete && (
                    <td className="py-2 px-3 text-right">
                      <button
                        type="button"
                        onClick={() => void handleDelete(s.id)}
                        disabled={deletingId === s.id}
                        className="inline-flex items-center justify-center p-1 rounded-md text-[#7B736C] hover:text-[#9E3535] hover:bg-[#FDF2F2] disabled:opacity-50 cursor-pointer"
                        aria-label="Delete snapshot"
                      >
                        {deletingId === s.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Trash2 className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
