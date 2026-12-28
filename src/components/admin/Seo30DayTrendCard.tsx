import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  ChevronDown,
  ChevronUp,
  Download,
  Loader2,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAuth } from '../../context/AuthContext';
import type { SeoHealthSnapshot } from '../../lib/seoDropAlerts';
import { fetchSeoAuditSnapshots, type SeoAuditSnapshot } from '../../lib/seoGradeHistory';
import {
  buildDailyTrendSeries,
  deleteSeoDailySnapshot,
  exportDailyTrendsCsv,
  fetchLiveTrafficTotals,
  fetchSeoDailySnapshots,
  formatShortDateLabel,
  getTodayDateKey,
  shiftDateKey,
  upsertSeoDailySnapshot,
  type DailyTrendChartPoint,
  type SeoDailySnapshot,
} from '../../lib/seoDailySnapshots';
import { ConfirmDialog } from './ConfirmDialog';

interface Seo30DayTrendCardProps {
  healthSnapshot: SeoHealthSnapshot | null;
  targetScore?: number;
}

type RangeDays = 7 | 14 | 30;
type ChartView = 'combined' | 'pillars' | 'traffic';

interface DailyFormState {
  date: string;
  seoScore: string;
  keywordScore: string;
  metaScore: string;
  schemaScore: string;
  sitemapScore: string;
  googleTraffic: string;
  totalViews: string;
}

function getPillarScore(snapshot: SeoHealthSnapshot | null, matchFragment: string): number {
  if (!snapshot) return 0;
  const hit = snapshot.pillars.find((p) =>
    p.label.toLowerCase().includes(matchFragment.toLowerCase())
  );
  return hit ? Math.max(0, Math.min(100, Math.round(hit.score))) : 0;
}

function fmtCompact(n: number): string {
  if (n >= 1000000) return `${(n / 1000000).toFixed(1)}M`;
  if (n >= 10000) return `${Math.round(n / 1000)}k`;
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return n.toLocaleString();
}

function DailyTrendTooltip({
  active,
  payload,
  chartView,
}: {
  active?: boolean;
  payload?: Array<{
    name?: string;
    value?: number | null;
    color?: string;
    dataKey?: string;
    payload?: DailyTrendChartPoint;
  }>;
  chartView: ChartView;
}) {
  if (!active || !payload?.length) return null;
  const point = payload[0]?.payload;
  const sourceLabel =
    point?.source === 'manual'
      ? 'Manual log'
      : point?.source === 'audit-snapshot'
      ? 'Audit snapshot'
      : 'Auto snapshot';

  return (
    <div className="bg-white border border-[#DFD5CA] rounded-xl shadow-md px-3.5 py-2.5 text-xs space-y-1.5 min-w-[205px]">
      <div className="flex items-center justify-between gap-3 border-b border-[#F3ECE6] pb-1">
        <span className="font-semibold text-[#34312F]">
          {point ? formatShortDateLabel(point.date) : ''}
        </span>
        <span className="text-[10px] font-medium uppercase tracking-wide text-[#8A8078]">
          {sourceLabel}
        </span>
      </div>
      {payload.map((entry) => {
        if (entry.value === null || entry.value === undefined) return null;
        const val = Number(entry.value);
        const isScore =
          chartView === 'pillars' ||
          entry.dataKey === 'seoScore' ||
          entry.dataKey === 'keywordScore' ||
          entry.dataKey === 'metaScore' ||
          entry.dataKey === 'schemaScore' ||
          entry.dataKey === 'sitemapScore';
        const formatted = isScore ? `${Math.round(val)}/100` : val.toLocaleString();
        return (
          <div
            key={String(entry.dataKey || entry.name)}
            className="flex items-center justify-between gap-4 tabular-nums"
          >
            <span className="inline-flex items-center gap-1.5 text-[#5E5751]">
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: entry.color || '#34312F' }}
              />
              <span>{entry.name}</span>
            </span>
            <span className="font-semibold text-[#34312F]">{formatted}</span>
          </div>
        );
      })}
    </div>
  );
}

export function Seo30DayTrendCard({
  healthSnapshot,
  targetScore = 85,
}: Seo30DayTrendCardProps) {
  const { authReady, isAuthorizedTeamMember, role } = useAuth();
  const canRead = authReady && isAuthorizedTeamMember;
  const canWrite = role === 'super_admin' || role === 'editor';
  const canDelete = role === 'super_admin';

  const [dailySnapshots, setDailySnapshots] = useState<SeoDailySnapshot[]>([]);
  const [auditSnapshots, setAuditSnapshots] = useState<SeoAuditSnapshot[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [capturing, setCapturing] = useState(false);

  const [rangeDays, setRangeDays] = useState<RangeDays>(30);
  const [chartView, setChartView] = useState<ChartView>('combined');
  const [showLogForm, setShowLogForm] = useState(false);
  const [showLedger, setShowLedger] = useState(false);
  const [savingForm, setSavingForm] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [pendingDeleteDate, setPendingDeleteDate] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [form, setForm] = useState<DailyFormState>({
    date: shiftDateKey(getTodayDateKey(), -1),
    seoScore: '',
    keywordScore: '',
    metaScore: '',
    schemaScore: '',
    sitemapScore: '',
    googleTraffic: '',
    totalViews: '',
  });

  const autoCapturedRef = useRef(false);

  const loadData = useCallback(async () => {
    if (!canRead) return;
    setLoading(true);
    setLoadError(null);
    try {
      const [daily, audits] = await Promise.all([
        fetchSeoDailySnapshots(60),
        fetchSeoAuditSnapshots(60),
      ]);
      setDailySnapshots(daily);
      setAuditSnapshots(audits);
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : 'Unable to load 30-day SEO trend history.'
      );
    } finally {
      setLoading(false);
    }
  }, [canRead]);

  useEffect(() => {
    if (canRead) {
      void loadData();
    } else if (authReady) {
      setLoading(false);
    }
  }, [authReady, canRead, loadData]);

  const captureTodaySnapshot = useCallback(
    async (silent = false) => {
      if (!canWrite || !healthSnapshot?.isReady) return;
      if (!silent) {
        setCapturing(true);
        setNotice(null);
        setLoadError(null);
      }
      try {
        const traffic = await fetchLiveTrafficTotals();
        const today = getTodayDateKey();
        const saved = await upsertSeoDailySnapshot({
          date: today,
          seoScore: Math.round(healthSnapshot.overallScore),
          keywordScore: getPillarScore(healthSnapshot, 'keyword'),
          metaScore: getPillarScore(healthSnapshot, 'meta'),
          schemaScore: getPillarScore(healthSnapshot, 'schema'),
          sitemapScore: getPillarScore(healthSnapshot, 'sitemap'),
          googleTraffic: traffic.googleTraffic,
          totalViews: traffic.totalViews,
          source: 'auto',
        });
        setDailySnapshots((prev) => {
          const rest = prev.filter((item) => item.date !== saved.date);
          return [...rest, saved].sort((a, b) => a.date.localeCompare(b.date));
        });
        if (!silent) {
          setNotice(
            `Captured today’s live snapshot (${saved.seoScore}/100, ${saved.googleTraffic.toLocaleString()} organic visits).`
          );
        }
      } catch (err) {
        if (!silent) {
          setLoadError(
            err instanceof Error ? err.message : 'Failed to record today’s SEO snapshot.'
          );
        }
      } finally {
        if (!silent) setCapturing(false);
      }
    },
    [canWrite, healthSnapshot]
  );

  // Auto-capture today's real snapshot once when dashboard opens and today isn't logged yet
  useEffect(() => {
    if (
      autoCapturedRef.current ||
      !canRead ||
      !canWrite ||
      loading ||
      !healthSnapshot?.isReady
    ) {
      return;
    }
    const today = getTodayDateKey();
    const alreadyExists = dailySnapshots.some((snap) => snap.date === today);
    if (alreadyExists) {
      autoCapturedRef.current = true;
      return;
    }
    autoCapturedRef.current = true;
    void captureTodaySnapshot(true);
  }, [canRead, canWrite, loading, healthSnapshot, dailySnapshots, captureTodaySnapshot]);

  const series = useMemo(
    () => buildDailyTrendSeries(dailySnapshots, auditSnapshots, rangeDays),
    [dailySnapshots, auditSnapshots, rangeDays]
  );

  const kpis = useMemo(() => {
    if (series.length === 0) {
      return {
        latestScore: null as number | null,
        scoreDelta: null as number | null,
        latestTraffic: null as number | null,
        trafficDeltaPct: null as number | null,
        highScore: null as number | null,
        daysRecorded: 0,
      };
    }

    const first = series[0];
    const last = series[series.length - 1];
    const scoreDelta = series.length >= 2 ? last.seoScore - first.seoScore : null;
    const highScore = Math.max(...series.map((p) => p.seoScore));

    const trafficPoints = series.filter((p) => p.googleTraffic !== null);
    const latestTraffic =
      trafficPoints.length > 0 ? trafficPoints[trafficPoints.length - 1].googleTraffic : null;
    const earliestTraffic =
      trafficPoints.length >= 2 ? trafficPoints[0].googleTraffic : null;
    const trafficDeltaPct =
      latestTraffic !== null && earliestTraffic !== null && earliestTraffic > 0
        ? ((latestTraffic - earliestTraffic) / earliestTraffic) * 100
        : null;

    return {
      latestScore: last.seoScore,
      scoreDelta,
      latestTraffic,
      trafficDeltaPct,
      highScore,
      daysRecorded: series.length,
    };
  }, [series]);

  const hasTrafficData = useMemo(
    () => series.some((p) => (p.googleTraffic ?? 0) > 0 || (p.totalViews ?? 0) > 0),
    [series]
  );

  const hasAnyTrafficRecorded = useMemo(
    () => series.some((p) => p.googleTraffic !== null || p.totalViews !== null),
    [series]
  );

  const handleOpenLogForm = () => {
    setFormError(null);
    setNotice(null);
    if (!showLogForm) {
      setForm({
        date: shiftDateKey(getTodayDateKey(), -1),
        seoScore: healthSnapshot?.isReady ? String(Math.round(healthSnapshot.overallScore)) : '',
        keywordScore: healthSnapshot?.isReady
          ? String(getPillarScore(healthSnapshot, 'keyword'))
          : '',
        metaScore: healthSnapshot?.isReady ? String(getPillarScore(healthSnapshot, 'meta')) : '',
        schemaScore: healthSnapshot?.isReady
          ? String(getPillarScore(healthSnapshot, 'schema'))
          : '',
        sitemapScore: healthSnapshot?.isReady
          ? String(getPillarScore(healthSnapshot, 'sitemap'))
          : '',
        googleTraffic: '',
        totalViews: '',
      });
    }
    setShowLogForm((prev) => !prev);
  };

  const handleSaveManualEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setNotice(null);

    const seoScore = Number(form.seoScore);
    if (!Number.isFinite(seoScore) || seoScore < 0 || seoScore > 100) {
      setFormError('Enter an overall SEO score between 0 and 100.');
      return;
    }

    const googleTraffic = form.googleTraffic.trim() === '' ? 0 : Number(form.googleTraffic);
    const totalViews = form.totalViews.trim() === '' ? googleTraffic : Number(form.totalViews);
    if (!Number.isFinite(googleTraffic) || googleTraffic < 0) {
      setFormError('Organic Google traffic must be 0 or higher.');
      return;
    }
    if (!Number.isFinite(totalViews) || totalViews < 0) {
      setFormError('Total site views must be 0 or higher.');
      return;
    }

    setSavingForm(true);
    try {
      const saved = await upsertSeoDailySnapshot({
        date: form.date,
        seoScore,
        keywordScore: form.keywordScore.trim() === '' ? seoScore : Number(form.keywordScore),
        metaScore: form.metaScore.trim() === '' ? seoScore : Number(form.metaScore),
        schemaScore: form.schemaScore.trim() === '' ? seoScore : Number(form.schemaScore),
        sitemapScore: form.sitemapScore.trim() === '' ? seoScore : Number(form.sitemapScore),
        googleTraffic,
        totalViews,
        source: 'manual',
      });
      setDailySnapshots((prev) => {
        const rest = prev.filter((item) => item.date !== saved.date);
        return [...rest, saved].sort((a, b) => a.date.localeCompare(b.date));
      });
      setShowLogForm(false);
      setNotice(`Saved daily SEO snapshot for ${formatShortDateLabel(saved.date)}.`);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save daily entry.');
    } finally {
      setSavingForm(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!pendingDeleteDate) return;
    setDeleting(true);
    try {
      await deleteSeoDailySnapshot(pendingDeleteDate);
      setDailySnapshots((prev) => prev.filter((item) => item.date !== pendingDeleteDate));
      setNotice(`Deleted snapshot for ${formatShortDateLabel(pendingDeleteDate)}.`);
      setPendingDeleteDate(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to delete snapshot.');
    } finally {
      setDeleting(false);
    }
  };

  const safeTarget = Math.max(1, Math.min(100, Math.round(targetScore)));

  return (
    <section
      id="seo-30day-trend-card"
      className="bg-white border border-[#EAE1D8] rounded-2xl overflow-hidden"
    >
      {/* Header */}
      <div className="px-6 py-5 border-b border-[#F2EBE4] flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-[#A56572]" />
            <h2 className="font-serif text-xl font-semibold text-[#34312F]">
              30-Day SEO Score &amp; Traffic Trend
            </h2>
          </div>
          <p className="text-xs text-[#6B645E]">
            Tracks daily overall health score, pillar scores, and organic Google traffic over the past {rangeDays} days. Automatically captures today’s live snapshot once per day.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Range toggle */}
          <div className="inline-flex items-center bg-[#FAF7F4] border border-[#EAE1D8] rounded-lg p-0.5">
            {([7, 14, 30] as RangeDays[]).map((days) => (
              <button
                key={days}
                type="button"
                onClick={() => setRangeDays(days)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  rangeDays === days
                    ? 'bg-white text-[#34312F] shadow-xs border border-[#EAE1D8]'
                    : 'text-[#6B645E] hover:text-[#34312F]'
                }`}
              >
                {days}d
              </button>
            ))}
          </div>

          {canWrite && (
            <>
              <button
                type="button"
                onClick={() => void captureTodaySnapshot(false)}
                disabled={capturing || !healthSnapshot?.isReady}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#EAE1D8] bg-[#FAF7F4] text-[#34312F] hover:border-[#C9A98F] disabled:opacity-50 cursor-pointer transition-colors"
                title="Save or refresh today’s live SEO score and traffic snapshot"
              >
                {capturing ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" />
                )}
                <span>Capture Today</span>
              </button>

              <button
                type="button"
                onClick={handleOpenLogForm}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#A56572]/40 bg-[#A56572]/10 text-[#7A3F4D] hover:bg-[#A56572]/15 cursor-pointer transition-colors"
              >
                {showLogForm ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                <span>{showLogForm ? 'Close Form' : 'Log Entry'}</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => exportDailyTrendsCsv(series, rangeDays)}
            disabled={series.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#EAE1D8] bg-white text-[#5E5751] hover:border-[#C9A98F] disabled:opacity-40 cursor-pointer transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            <span>CSV</span>
          </button>
        </div>
      </div>

      {/* Notices */}
      {(loadError || notice) && (
        <div className="px-6 pt-4 space-y-2">
          {loadError && (
            <div className="rounded-lg border border-[#E5B8B8] bg-[#FDF2F2] px-3.5 py-2 text-xs text-[#9E3535]">
              {loadError}
            </div>
          )}
          {notice && (
            <div className="rounded-lg border border-[#BFD8C4] bg-[#F2F8F3] px-3.5 py-2 text-xs text-[#2D5F36]">
              {notice}
            </div>
          )}
        </div>
      )}

      {/* Manual Daily Entry / Backfill Form */}
      {showLogForm && canWrite && (
        <form
          onSubmit={handleSaveManualEntry}
          className="mx-6 mt-5 p-4 rounded-xl bg-[#FAF7F4] border border-[#EAE1D8] space-y-3"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[#34312F]">
              Log Daily SEO Snapshot
            </h3>
            <span className="text-[11px] text-[#6B645E]">
              Backfill real daily Search Console / GA4 figures
            </span>
          </div>

          {formError && (
            <p className="text-xs text-[#9E3535] bg-[#FDF2F2] border border-[#E5B8B8] rounded-md px-3 py-1.5">
              {formError}
            </p>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <label className="text-[11px] font-medium text-[#5E5751] space-y-1">
              <span>Date</span>
              <input
                type="date"
                required
                max={getTodayDateKey()}
                value={form.date}
                onChange={(e) => setForm((f) => ({ ...f, date: e.target.value }))}
                className="w-full px-2.5 py-1.5 rounded-lg border border-[#DFD5CA] bg-white text-xs text-[#34312F]"
              />
            </label>
            <label className="text-[11px] font-medium text-[#5E5751] space-y-1">
              <span>Overall Score (0–100)</span>
              <input
                type="number"
                required
                min={0}
                max={100}
                value={form.seoScore}
                onChange={(e) => setForm((f) => ({ ...f, seoScore: e.target.value }))}
                placeholder="86"
                className="w-full px-2.5 py-1.5 rounded-lg border border-[#DFD5CA] bg-white text-xs text-[#34312F] tabular-nums"
              />
            </label>
            <label className="text-[11px] font-medium text-[#5E5751] space-y-1">
              <span>Organic Google Traffic</span>
              <input
                type="number"
                min={0}
                value={form.googleTraffic}
                onChange={(e) => setForm((f) => ({ ...f, googleTraffic: e.target.value }))}
                placeholder="0"
                className="w-full px-2.5 py-1.5 rounded-lg border border-[#DFD5CA] bg-white text-xs text-[#34312F] tabular-nums"
              />
            </label>
            <label className="text-[11px] font-medium text-[#5E5751] space-y-1">
              <span>Total Site Views</span>
              <input
                type="number"
                min={0}
                value={form.totalViews}
                onChange={(e) => setForm((f) => ({ ...f, totalViews: e.target.value }))}
                placeholder="0"
                className="w-full px-2.5 py-1.5 rounded-lg border border-[#DFD5CA] bg-white text-xs text-[#34312F] tabular-nums"
              />
            </label>

            <label className="text-[11px] font-medium text-[#5E5751] space-y-1">
              <span>Keyword Score</span>
              <input
                type="number"
                min={0}
                max={100}
                value={form.keywordScore}
                onChange={(e) => setForm((f) => ({ ...f, keywordScore: e.target.value }))}
                placeholder="Optional"
                className="w-full px-2.5 py-1.5 rounded-lg border border-[#DFD5CA] bg-white text-xs text-[#34312F] tabular-nums"
              />
            </label>
            <label className="text-[11px] font-medium text-[#5E5751] space-y-1">
              <span>Meta Tags Score</span>
              <input
                type="number"
                min={0}
                max={100}
                value={form.metaScore}
                onChange={(e) => setForm((f) => ({ ...f, metaScore: e.target.value }))}
                placeholder="Optional"
                className="w-full px-2.5 py-1.5 rounded-lg border border-[#DFD5CA] bg-white text-xs text-[#34312F] tabular-nums"
              />
            </label>
            <label className="text-[11px] font-medium text-[#5E5751] space-y-1">
              <span>Schema Score</span>
              <input
                type="number"
                min={0}
                max={100}
                value={form.schemaScore}
                onChange={(e) => setForm((f) => ({ ...f, schemaScore: e.target.value }))}
                placeholder="Optional"
                className="w-full px-2.5 py-1.5 rounded-lg border border-[#DFD5CA] bg-white text-xs text-[#34312F] tabular-nums"
              />
            </label>
            <label className="text-[11px] font-medium text-[#5E5751] space-y-1">
              <span>Sitemap Score</span>
              <input
                type="number"
                min={0}
                max={100}
                value={form.sitemapScore}
                onChange={(e) => setForm((f) => ({ ...f, sitemapScore: e.target.value }))}
                placeholder="Optional"
                className="w-full px-2.5 py-1.5 rounded-lg border border-[#DFD5CA] bg-white text-xs text-[#34312F] tabular-nums"
              />
            </label>
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setShowLogForm(false)}
              className="px-3 py-1.5 text-xs font-medium text-[#5E5751] hover:text-[#34312F] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingForm}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg bg-[#34312F] text-white hover:bg-[#4A4643] disabled:opacity-50 cursor-pointer"
            >
              {savingForm && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>Save Snapshot</span>
            </button>
          </div>
        </form>
      )}

      {/* Body */}
      <div className="p-6 space-y-5">
        {/* KPI Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-xl bg-[#FAF7F4] border border-[#EAE1D8] px-4 py-3">
            <p className="text-[11px] font-medium uppercase tracking-wide text-[#8A8078]">
              Latest SEO Score
            </p>
            <div className="mt-1 flex items-baseline gap-2 tabular-nums">
              <span className="font-serif text-2xl font-semibold text-[#34312F]">
                {kpis.latestScore !== null ? `${kpis.latestScore}` : '—'}
              </span>
              {kpis.latestScore !== null && (
                <span className="text-xs text-[#8A8078]">/ 100</span>
              )}
              {kpis.scoreDelta !== null && (
                <span
                  className={`ml-auto inline-flex items-center text-[11px] font-semibold ${
                    kpis.scoreDelta >= 0 ? 'text-[#2D5F36]' : 'text-[#9E3535]'
                  }`}
                >
                  {kpis.scoreDelta >= 0 ? (
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  ) : (
                    <ArrowDownRight className="w-3.5 h-3.5" />
                  )}
                  {kpis.scoreDelta >= 0 ? `+${kpis.scoreDelta}` : kpis.scoreDelta}
                </span>
              )}
            </div>
          </div>

          <div className="rounded-xl bg-[#FAF7F4] border border-[#EAE1D8] px-4 py-3">
            <p className="text-[11px] font-medium uppercase tracking-wide text-[#8A8078]">
              Organic Traffic
            </p>
            <div className="mt-1 flex items-baseline gap-2 tabular-nums">
              <span className="font-serif text-2xl font-semibold text-[#34312F]">
                {kpis.latestTraffic !== null ? fmtCompact(kpis.latestTraffic) : '—'}
              </span>
              {kpis.trafficDeltaPct !== null && (
                <span
                  className={`ml-auto inline-flex items-center text-[11px] font-semibold ${
                    kpis.trafficDeltaPct >= 0 ? 'text-[#2D5F36]' : 'text-[#9E3535]'
                  }`}
                >
                  {kpis.trafficDeltaPct >= 0 ? (
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  ) : (
                    <ArrowDownRight className="w-3.5 h-3.5" />
                  )}
                  {kpis.trafficDeltaPct >= 0
                    ? `+${kpis.trafficDeltaPct.toFixed(1)}%`
                    : `${kpis.trafficDeltaPct.toFixed(1)}%`}
                </span>
              )}
            </div>
          </div>

          <div className="rounded-xl bg-[#FAF7F4] border border-[#EAE1D8] px-4 py-3">
            <p className="text-[11px] font-medium uppercase tracking-wide text-[#8A8078]">
              {rangeDays}d High Score
            </p>
            <div className="mt-1 flex items-baseline gap-1.5 tabular-nums">
              <span className="font-serif text-2xl font-semibold text-[#34312F]">
                {kpis.highScore !== null ? `${kpis.highScore}` : '—'}
              </span>
              {kpis.highScore !== null && (
                <span className="text-xs text-[#8A8078]">/ 100</span>
              )}
            </div>
          </div>

          <div className="rounded-xl bg-[#FAF7F4] border border-[#EAE1D8] px-4 py-3">
            <p className="text-[11px] font-medium uppercase tracking-wide text-[#8A8078]">
              Days Recorded
            </p>
            <div className="mt-1 flex items-baseline gap-1.5 tabular-nums">
              <span className="font-serif text-2xl font-semibold text-[#34312F]">
                {kpis.daysRecorded}
              </span>
              <span className="text-xs text-[#8A8078]">/ {rangeDays}</span>
            </div>
          </div>
        </div>

        {/* Chart View Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex items-center gap-1 bg-[#FAF7F4] border border-[#EAE1D8] rounded-lg p-0.5">
            {(
              [
                { id: 'combined', label: 'Score & Traffic' },
                { id: 'pillars', label: '4-Pillar Scores' },
                { id: 'traffic', label: 'Traffic Growth' },
              ] as Array<{ id: ChartView; label: string }>
            ).map((view) => (
              <button
                key={view.id}
                type="button"
                onClick={() => setChartView(view.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  chartView === view.id
                    ? 'bg-white text-[#34312F] shadow-xs border border-[#EAE1D8]'
                    : 'text-[#6B645E] hover:text-[#34312F]'
                }`}
              >
                {view.label}
              </button>
            ))}
          </div>

          <span className="text-[11px] text-[#8A8078]">
            Target threshold: <strong className="text-[#5E5751]">{safeTarget}/100</strong>
          </span>
        </div>

        {/* Chart Area */}
        {loading ? (
          <div className="h-[300px] flex items-center justify-center bg-[#FAF7F4] border border-dashed border-[#DFD5CA] rounded-xl text-xs text-[#6B645E] gap-2">
            <Loader2 className="w-4 h-4 animate-spin text-[#A56572]" />
            <span>Loading {rangeDays}-day SEO history…</span>
          </div>
        ) : series.length === 0 ? (
          <div className="h-[260px] flex flex-col items-center justify-center text-center bg-[#FAF7F4] border border-dashed border-[#DFD5CA] rounded-xl px-6 space-y-3">
            <p className="font-serif text-base font-semibold text-[#34312F]">
              No daily snapshots recorded yet for the past {rangeDays} days
            </p>
            <p className="text-xs text-[#6B645E] max-w-md">
              We never plot fabricated data. Capture today’s live health score and traffic to begin building your real 30-day trendline, or log historical days manually.
            </p>
            {canWrite && (
              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => void captureTodaySnapshot(false)}
                  disabled={capturing || !healthSnapshot?.isReady}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg bg-[#34312F] text-white hover:bg-[#4A4643] disabled:opacity-50 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Capture Today</span>
                </button>
                <button
                  type="button"
                  onClick={handleOpenLogForm}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg border border-[#DFD5CA] bg-white text-[#34312F] hover:border-[#C9A98F] cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Log Historical Day</span>
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-2">
            {series.length === 1 && (
              <p className="text-[11px] text-[#6B4F1D] bg-[#FBF6EC] border border-[#EADBBF] rounded-lg px-3 py-1.5">
                Showing your first recorded snapshot ({formatShortDateLabel(series[0].date)}). Additional points will plot automatically each day you open this dashboard, or you can backfill past days with <strong>Log Entry</strong>.
              </p>
            )}

            <div className="h-[310px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                {chartView === 'combined' ? (
                  <ComposedChart
                    data={series}
                    margin={{ top: 12, right: 16, left: 0, bottom: 4 }}
                  >
                    <defs>
                      <linearGradient id="seoTrafficFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#2D5F36" stopOpacity={0.22} />
                        <stop offset="95%" stopColor="#2D5F36" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#EFE8E1" vertical={false} />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 11, fill: '#6B645E' }}
                      axisLine={{ stroke: '#EAE1D8' }}
                      tickLine={false}
                    />
                    <YAxis
                      yAxisId="score"
                      domain={[0, 100]}
                      tick={{ fontSize: 11, fill: '#6B645E' }}
                      axisLine={false}
                      tickLine={false}
                      width={34}
                    />
                    {hasAnyTrafficRecorded && (
                      <YAxis
                        yAxisId="traffic"
                        orientation="right"
                        tickFormatter={fmtCompact}
                        tick={{ fontSize: 11, fill: '#2D5F36' }}
                        axisLine={false}
                        tickLine={false}
                        width={46}
                      />
                    )}
                    <Tooltip content={<DailyTrendTooltip chartView="combined" />} />
                    <Legend wrapperStyle={{ fontSize: 12, paddingTop: 8 }} />
                    <ReferenceLine
                      yAxisId="score"
                      y={safeTarget}
                      stroke="#B38746"
                      strokeDasharray="4 4"
                      label={{
                        value: `Target ${safeTarget}`,
                        position: 'insideTopRight',
                        fill: '#9C7235',
                        fontSize: 10,
                      }}
                    />
                    {hasAnyTrafficRecorded && (
                      <Area
                        yAxisId="traffic"
                        type="monotone"
                        dataKey={hasTrafficData ? 'googleTraffic' : 'totalViews'}
                        name={hasTrafficData ? 'Organic Google Traffic' : 'Total Site Views'}
                        stroke="#2D5F36"
                        strokeWidth={2}
                        fill="url(#seoTrafficFill)"
                        connectNulls
                        dot={{ r: 3, fill: '#2D5F36' }}
                        activeDot={{ r: 5 }}
                      />
                    )}
                    <Line
                      yAxisId="score"
                      type="monotone"
                      dataKey="seoScore"
                      name="Overall SEO Score"
                      stroke="#A56572"
                      strokeWidth={2.5}
                      connectNulls
                      dot={{ r: 3.5, fill: '#A56572' }}
                      activeDot={{ r: 5.5 }}
                    />
                  </ComposedChart>
                ) : chartView === 'pillars' ? (
                  <LineChart
                    data={series}
                    margin={{ top: 12, right: 16, left: 0, bottom: 4 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#EFE8E1" vertical={false} />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 11, fill: '#6B645E' }}
                      axisLine={{ stroke: '#EAE1D8' }}
                      tickLine={false}
                    />
                    <YAxis
                      domain={[0, 100]}
                      tick={{ fontSize: 11, fill: '#6B645E' }}
                      axisLine={false}
                      tickLine={false}
                      width={34}
                    />
                    <Tooltip content={<DailyTrendTooltip chartView="pillars" />} />
                    <Legend wrapperStyle={{ fontSize: 12, paddingTop: 8 }} />
                    <ReferenceLine
                      y={safeTarget}
                      stroke="#B38746"
                      strokeDasharray="4 4"
                    />
                    <Line
                      type="monotone"
                      dataKey="keywordScore"
                      name="Keyword Density"
                      stroke="#A56572"
                      strokeWidth={2}
                      connectNulls
                      dot={{ r: 3 }}
                    />
                    <Line
                      type="monotone"
                      dataKey="metaScore"
                      name="Meta Tags"
                      stroke="#2D5F36"
                      strokeWidth={2}
                      connectNulls
                      dot={{ r: 3 }}
                    />
                    <Line
                      type="monotone"
                      dataKey="schemaScore"
                      name="Schema Validation"
                      stroke="#B38746"
                      strokeWidth={2}
                      connectNulls
                      dot={{ r: 3 }}
                    />
                    <Line
                      type="monotone"
                      dataKey="sitemapScore"
                      name="Sitemaps & Indexing"
                      stroke="#5A6E82"
                      strokeWidth={2}
                      connectNulls
                      dot={{ r: 3 }}
                    />
                  </LineChart>
                ) : (
                  <AreaChart
                    data={series}
                    margin={{ top: 12, right: 16, left: 0, bottom: 4 }}
                  >
                    <defs>
                      <linearGradient id="organicFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#2D5F36" stopOpacity={0.28} />
                        <stop offset="95%" stopColor="#2D5F36" stopOpacity={0.03} />
                      </linearGradient>
                      <linearGradient id="totalViewsFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#C9A98F" stopOpacity={0.28} />
                        <stop offset="95%" stopColor="#C9A98F" stopOpacity={0.03} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#EFE8E1" vertical={false} />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 11, fill: '#6B645E' }}
                      axisLine={{ stroke: '#EAE1D8' }}
                      tickLine={false}
                    />
                    <YAxis
                      tickFormatter={fmtCompact}
                      tick={{ fontSize: 11, fill: '#6B645E' }}
                      axisLine={false}
                      tickLine={false}
                      width={46}
                    />
                    <Tooltip content={<DailyTrendTooltip chartView="traffic" />} />
                    <Legend wrapperStyle={{ fontSize: 12, paddingTop: 8 }} />
                    <Area
                      type="monotone"
                      dataKey="totalViews"
                      name="Total Site Views"
                      stroke="#B38746"
                      strokeWidth={2}
                      fill="url(#totalViewsFill)"
                      connectNulls
                      dot={{ r: 3 }}
                    />
                    <Area
                      type="monotone"
                      dataKey="googleTraffic"
                      name="Organic Google Traffic"
                      stroke="#2D5F36"
                      strokeWidth={2.2}
                      fill="url(#organicFill)"
                      connectNulls
                      dot={{ r: 3 }}
                    />
                  </AreaChart>
                )}
              </ResponsiveContainer>
            </div>
          </div>
        )}

        {/* Collapsible Daily Snapshot Ledger */}
        {series.length > 0 && (
          <div className="border-t border-[#F2EBE4] pt-4">
            <button
              type="button"
              onClick={() => setShowLedger((prev) => !prev)}
              className="flex items-center gap-1.5 text-xs font-medium text-[#5E5751] hover:text-[#34312F] cursor-pointer"
            >
              {showLedger ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
              <span>
                {showLedger ? 'Hide' : 'View'} daily snapshot log ({series.length})
              </span>
            </button>

            {showLedger && (
              <div className="mt-3 overflow-x-auto border border-[#EAE1D8] rounded-xl">
                <table className="w-full text-xs text-left">
                  <thead className="bg-[#FAF7F4] text-[#6B645E] border-b border-[#EAE1D8]">
                    <tr>
                      <th className="py-2 px-3 font-medium">Date</th>
                      <th className="py-2 px-3 font-medium text-right">Overall</th>
                      <th className="py-2 px-3 font-medium text-right">Keywords</th>
                      <th className="py-2 px-3 font-medium text-right">Meta</th>
                      <th className="py-2 px-3 font-medium text-right">Schema</th>
                      <th className="py-2 px-3 font-medium text-right">Sitemaps</th>
                      <th className="py-2 px-3 font-medium text-right">Organic</th>
                      <th className="py-2 px-3 font-medium text-right">Total Views</th>
                      <th className="py-2 px-3 font-medium">Source</th>
                      {canDelete && <th className="py-2 px-3 w-10" />}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F2EBE4] tabular-nums">
                    {[...series].reverse().map((row) => (
                      <tr key={row.date} className="hover:bg-[#FCF9F6]">
                        <td className="py-2 px-3 font-medium text-[#34312F] whitespace-nowrap">
                          {formatShortDateLabel(row.date)}
                        </td>
                        <td
                          className={`py-2 px-3 text-right font-semibold ${
                            row.seoScore >= safeTarget
                              ? 'text-[#2D5F36]'
                              : row.seoScore >= 70
                              ? 'text-[#B38746]'
                              : 'text-[#9E3535]'
                          }`}
                        >
                          {row.seoScore}
                        </td>
                        <td className="py-2 px-3 text-right text-[#5E5751]">
                          {row.keywordScore ?? '—'}
                        </td>
                        <td className="py-2 px-3 text-right text-[#5E5751]">
                          {row.metaScore ?? '—'}
                        </td>
                        <td className="py-2 px-3 text-right text-[#5E5751]">
                          {row.schemaScore ?? '—'}
                        </td>
                        <td className="py-2 px-3 text-right text-[#5E5751]">
                          {row.sitemapScore ?? '—'}
                        </td>
                        <td className="py-2 px-3 text-right text-[#2D5F36] font-medium">
                          {row.googleTraffic !== null
                            ? row.googleTraffic.toLocaleString()
                            : '—'}
                        </td>
                        <td className="py-2 px-3 text-right text-[#5E5751]">
                          {row.totalViews !== null ? row.totalViews.toLocaleString() : '—'}
                        </td>
                        <td className="py-2 px-3 text-[#6B645E] capitalize whitespace-nowrap">
                          {row.source === 'audit-snapshot' ? 'Audit' : row.source}
                        </td>
                        {canDelete && (
                          <td className="py-2 px-3 text-right">
                            {row.isPersistedDaily && (
                              <button
                                type="button"
                                onClick={() => setPendingDeleteDate(row.date)}
                                className="text-[#8A8078] hover:text-[#9E3535] cursor-pointer"
                                title={`Delete ${row.date}`}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      <ConfirmDialog
        open={pendingDeleteDate !== null}
        title="Delete Daily Snapshot?"
        description={
          pendingDeleteDate
            ? `Remove the recorded SEO snapshot for ${formatShortDateLabel(pendingDeleteDate)}? This cannot be undone.`
            : ''
        }
        confirmLabel={deleting ? 'Deleting…' : 'Delete'}
        destructive
        busy={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setPendingDeleteDate(null)}
      />
    </section>
  );
}
