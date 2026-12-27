import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Calendar,
  Download,
  Loader2,
  Pencil,
  Plus,
  Trash2,
  TrendingUp,
  Upload,
  X,
} from 'lucide-react';
import { collection, getDocs, limit, query } from 'firebase/firestore';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAuth } from '../../context/AuthContext';
import { db } from '../../lib/firebase';
import { fetchSeoAuditSnapshots, type SeoAuditSnapshot } from '../../lib/seoGradeHistory';
import {
  buildMonthlyAuditSeries,
  deleteSeoMonthlyTrend,
  exportSeoMonthlyTrendsCsv,
  fetchSeoMonthlyTrends,
  formatMonthLabel,
  getCurrentMonthKey,
  parseMonthlyTrendsCsv,
  upsertSeoMonthlyTrend,
  type SeoMonthlyTrend,
  type SeoTrendSource,
} from '../../lib/seoMonthlyTrends';
import { ConfirmDialog } from './ConfirmDialog';

type ChartView = 'traffic-rank' | 'rankings' | 'audit';
type RangeFilter = '6m' | '12m' | 'all';

interface FormState {
  month: string;
  organicClicks: string;
  impressions: string;
  avgPosition: string;
  top3Keywords: string;
  top10Keywords: string;
  top50Keywords: string;
  notes: string;
  source: SeoTrendSource;
}

function makeEmptyForm(prefillClicks?: number): FormState {
  return {
    month: getCurrentMonthKey(),
    organicClicks: prefillClicks && prefillClicks > 0 ? String(prefillClicks) : '',
    impressions: '',
    avgPosition: '',
    top3Keywords: '',
    top10Keywords: '',
    top50Keywords: '',
    notes: '',
    source: prefillClicks && prefillClicks > 0 ? 'site-stats' : 'manual',
  };
}

function fmtCompact(n: number): string {
  if (n >= 1000000) return `${(n / 1000000).toFixed(1)}M`;
  if (n >= 10000) return `${Math.round(n / 1000)}k`;
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return n.toLocaleString();
}

function formatDeltaPct(current: number, previous: number): { label: string; positive: boolean } | null {
  if (previous <= 0) return null;
  const pct = ((current - previous) / previous) * 100;
  return {
    label: `${pct >= 0 ? '+' : ''}${pct.toFixed(1)}%`,
    positive: pct >= 0,
  };
}

function TrendTooltip({
  active,
  payload,
  label,
  chartView,
}: {
  active?: boolean;
  payload?: Array<{ name?: string; value?: number; color?: string; dataKey?: string }>;
  label?: string;
  chartView: ChartView;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-white border border-[#DFD5CA] rounded-xl shadow-md px-3.5 py-2.5 text-xs space-y-1.5 min-w-[180px]">
      <p className="font-semibold text-[#34312F] border-b border-[#F3ECE6] pb-1">{label}</p>
      {payload.map((entry) => {
        const val = typeof entry.value === 'number' ? entry.value : 0;
        let formatted = val.toLocaleString();
        if (entry.dataKey === 'avgPosition') formatted = val > 0 ? `#${val.toFixed(1)}` : '—';
        else if (chartView === 'audit') formatted = `${val}/100`;
        return (
          <div
            key={entry.dataKey || entry.name}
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

export function SeoHistoricalTrendsCard() {
  const { authReady, isAuthorizedTeamMember, role } = useAuth();
  const canWrite = role === 'super_admin' || role === 'editor';
  const canDelete = role === 'super_admin';

  const [trends, setTrends] = useState<SeoMonthlyTrend[]>([]);
  const [auditSnapshots, setAuditSnapshots] = useState<SeoAuditSnapshot[]>([]);
  const [liveSiteGoogleVisits, setLiveSiteGoogleVisits] = useState(0);
  const [liveSiteTotalViews, setLiveSiteTotalViews] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [chartView, setChartView] = useState<ChartView>('traffic-rank');
  const [range, setRange] = useState<RangeFilter>('12m');
  const [showImpressions, setShowImpressions] = useState(true);

  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<FormState>(() => makeEmptyForm());
  const [saving, setSaving] = useState(false);

  const [showImport, setShowImport] = useState(false);
  const [csvText, setCsvText] = useState('');
  const [importing, setImporting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [pendingDeleteMonth, setPendingDeleteMonth] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadData = useCallback(async () => {
    if (!authReady || !isAuthorizedTeamMember) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [trendRows, snapRows, statsSnap] = await Promise.all([
        fetchSeoMonthlyTrends(60),
        fetchSeoAuditSnapshots(60).catch(() => []),
        getDocs(query(collection(db, 'articleStats'), limit(150))).catch(() => null),
      ]);
      setTrends(trendRows);
      setAuditSnapshots(snapRows);

      if (statsSnap) {
        let googleSum = 0;
        let viewsSum = 0;
        statsSnap.forEach((docSnap) => {
          const d = docSnap.data() as Record<string, unknown>;
          googleSum += Number(d.sourceGoogle || 0);
          viewsSum += Number(d.views || 0);
        });
        setLiveSiteGoogleVisits(Math.round(googleSum));
        setLiveSiteTotalViews(Math.round(viewsSum));
      }

      // If no Search Console monthly entries exist yet but audit snapshots do, show audit trend immediately
      if (trendRows.length === 0 && snapRows.length > 0) {
        setChartView('audit');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load monthly SEO trends.');
    } finally {
      setLoading(false);
    }
  }, [authReady, isAuthorizedTeamMember]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const auditMonthlySeries = useMemo(
    () => buildMonthlyAuditSeries(auditSnapshots),
    [auditSnapshots]
  );

  const visibleTrends = useMemo(() => {
    const sliceCount = range === '6m' ? 6 : range === '12m' ? 12 : trends.length;
    return trends.slice(-sliceCount).map((t) => ({
      ...t,
      label: formatMonthLabel(t.month),
      avgPositionPlot: t.avgPosition > 0 ? t.avgPosition : null,
    }));
  }, [trends, range]);

  const visibleAuditSeries = useMemo(() => {
    const sliceCount = range === '6m' ? 6 : range === '12m' ? 12 : auditMonthlySeries.length;
    return auditMonthlySeries.slice(-sliceCount);
  }, [auditMonthlySeries, range]);

  const latest = trends[trends.length - 1] || null;
  const previous = trends.length >= 2 ? trends[trends.length - 2] : null;

  const clicksDelta = latest && previous ? formatDeltaPct(latest.organicClicks, previous.organicClicks) : null;
  const posDelta =
    latest && previous && latest.avgPosition > 0 && previous.avgPosition > 0
      ? Math.round((previous.avgPosition - latest.avgPosition) * 10) / 10 // positive means moved closer to #1
      : null;
  const top10Delta = latest && previous ? latest.top10Keywords - previous.top10Keywords : null;

  const openLogNewMonth = (prefillFromSite = false) => {
    setNotice(null);
    setError(null);
    setShowImport(false);
    setForm(makeEmptyForm(prefillFromSite ? liveSiteGoogleVisits : undefined));
    setShowForm(true);
  };

  const openEditMonth = (row: SeoMonthlyTrend) => {
    setNotice(null);
    setError(null);
    setShowImport(false);
    setForm({
      month: row.month,
      organicClicks: String(row.organicClicks),
      impressions: String(row.impressions),
      avgPosition: row.avgPosition > 0 ? String(row.avgPosition) : '',
      top3Keywords: String(row.top3Keywords),
      top10Keywords: String(row.top10Keywords),
      top50Keywords: String(row.top50Keywords),
      notes: row.notes || '',
      source: row.source,
    });
    setShowForm(true);
  };

  const handleSaveMonth = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const saved = await upsertSeoMonthlyTrend({
        month: form.month,
        organicClicks: Number(form.organicClicks || 0),
        impressions: Number(form.impressions || 0),
        avgPosition: Number(form.avgPosition || 0),
        top3Keywords: Number(form.top3Keywords || 0),
        top10Keywords: Number(form.top10Keywords || 0),
        top50Keywords: Number(form.top50Keywords || 0),
        notes: form.notes,
        source: form.source,
      });
      setTrends((prev) => {
        const next = prev.filter((r) => r.month !== saved.month);
        next.push(saved);
        return next.sort((a, b) => a.month.localeCompare(b.month));
      });
      if (chartView === 'audit') setChartView('traffic-rank');
      setShowForm(false);
      setNotice(`Saved monthly SEO snapshot for ${formatMonthLabel(saved.month)}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save monthly SEO trend.');
    } finally {
      setSaving(false);
    }
  };

  const handleImportCsv = async () => {
    const { entries, skippedRows } = parseMonthlyTrendsCsv(csvText);
    if (entries.length === 0) {
      setError(
        'No valid rows found. Include a header row with at least "month" (YYYY-MM), plus columns like clicks, impressions, position, top3, top10, top50.'
      );
      return;
    }
    setImporting(true);
    setError(null);
    setNotice(null);
    try {
      const savedRows: SeoMonthlyTrend[] = [];
      for (const entry of entries.slice(0, 60)) {
        const saved = await upsertSeoMonthlyTrend(entry);
        savedRows.push(saved);
      }
      setTrends((prev) => {
        const map = new Map(prev.map((r) => [r.month, r]));
        savedRows.forEach((s) => map.set(s.month, s));
        return Array.from(map.values()).sort((a, b) => a.month.localeCompare(b.month));
      });
      setCsvText('');
      setShowImport(false);
      if (chartView === 'audit') setChartView('traffic-rank');
      setNotice(
        `Imported ${savedRows.length} monthly record${savedRows.length === 1 ? '' : 's'}${
          skippedRows > 0 ? ` (${skippedRows} skipped)` : ''
        }.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'CSV import failed.');
    } finally {
      setImporting(false);
    }
  };

  const handleCsvFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setCsvText(reader.result);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleExportCsv = () => {
    const csv = exportSeoMonthlyTrendsCsv(trends);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `softlifepicks-seo-monthly-trends-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadTemplate = () => {
    const template =
      'month,organic_clicks,impressions,avg_position,top3_keywords,top10_keywords,top50_keywords,notes\n' +
      `${getCurrentMonthKey()},0,0,0,0,0,0,"Monthly Search Console export"\n`;
    const blob = new Blob([template], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'seo-monthly-trends-template.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const executeDeleteMonth = async () => {
    if (!pendingDeleteMonth) return;
    setDeleting(true);
    setError(null);
    try {
      await deleteSeoMonthlyTrend(pendingDeleteMonth);
      setTrends((prev) => prev.filter((r) => r.month !== pendingDeleteMonth));
      setNotice(`Deleted monthly record for ${formatMonthLabel(pendingDeleteMonth)}.`);
      setPendingDeleteMonth(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete monthly record.');
      setPendingDeleteMonth(null);
    } finally {
      setDeleting(false);
    }
  };

  const posDomainMax = useMemo(() => {
    const maxPos = visibleTrends.reduce(
      (m, t) => Math.max(m, t.avgPosition > 0 ? t.avgPosition : 0),
      0
    );
    return Math.max(10, Math.ceil((maxPos + 4) / 5) * 5);
  }, [visibleTrends]);

  return (
    <section className="bg-white border border-[#EAE1D8] rounded-xl p-6 space-y-5">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-[#A56572]" />
            <h2 className="font-serif text-xl font-semibold text-[#34312F]">
              Historical Keyword Rankings &amp; Organic Traffic Trends
            </h2>
          </div>
          <p className="text-xs text-[#7B736C]">
            Track real monthly Google Search Console clicks, impressions, average ranking positions,
            and keyword tiers stored in Firestore.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {canWrite && (
            <>
              <button
                type="button"
                onClick={() => openLogNewMonth(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-[#34312F] hover:bg-[#4B4643] text-white rounded-lg text-xs font-medium cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Log Month</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowForm(false);
                  setShowImport((v) => !v);
                  setError(null);
                  setNotice(null);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-[#DFD5CA] hover:bg-[#FAF7F4] rounded-lg text-xs font-medium text-[#34312F] cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Import CSV</span>
              </button>
            </>
          )}
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={trends.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-[#DFD5CA] hover:bg-[#FAF7F4] rounded-lg text-xs font-medium text-[#34312F] disabled:opacity-50 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {/* Feedback Notices */}
      {error && (
        <div className="p-3 bg-[#FDF2F2] border border-[#F1D5D5] rounded-lg text-xs text-[#9E3535]">
          {error}
        </div>
      )}
      {notice && (
        <div className="p-3 bg-[#F4F8F4] border border-[#D4E4D4] rounded-lg text-xs text-[#2D5F36]">
          {notice}
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-[#FAF7F4] border border-[#EAE1D8] rounded-xl px-4 py-3">
          <p className="text-[11px] uppercase tracking-wider text-[#7B736C]">
            {latest ? `Organic Clicks (${formatMonthLabel(latest.month)})` : 'Live Google Referrals'}
          </p>
          <div className="flex items-baseline gap-2 mt-0.5">
            <p className="font-serif text-2xl font-semibold text-[#34312F] tabular-nums">
              {latest ? latest.organicClicks.toLocaleString() : liveSiteGoogleVisits.toLocaleString()}
            </p>
            {clicksDelta && (
              <span
                className={`inline-flex items-center text-[11px] font-medium tabular-nums ${
                  clicksDelta.positive ? 'text-[#2D5F36]' : 'text-[#9E3535]'
                }`}
              >
                {clicksDelta.positive ? (
                  <ArrowUpRight className="w-3 h-3" />
                ) : (
                  <ArrowDownRight className="w-3 h-3" />
                )}
                {clicksDelta.label}
              </span>
            )}
          </div>
          {!latest && (
            <p className="text-[10px] text-[#8A8078] mt-0.5">
              From articleStats ({liveSiteTotalViews.toLocaleString()} total views)
            </p>
          )}
        </div>

        <div className="bg-[#FAF7F4] border border-[#EAE1D8] rounded-xl px-4 py-3">
          <p className="text-[11px] uppercase tracking-wider text-[#7B736C]">Avg. Keyword Position</p>
          <div className="flex items-baseline gap-2 mt-0.5">
            <p className="font-serif text-2xl font-semibold text-[#34312F] tabular-nums">
              {latest && latest.avgPosition > 0 ? `#${latest.avgPosition.toFixed(1)}` : '—'}
            </p>
            {posDelta !== null && posDelta !== 0 && (
              <span
                className={`inline-flex items-center text-[11px] font-medium tabular-nums ${
                  posDelta > 0 ? 'text-[#2D5F36]' : 'text-[#9E3535]'
                }`}
              >
                {posDelta > 0 ? `+${posDelta.toFixed(1)} up` : `${posDelta.toFixed(1)} dn`}
              </span>
            )}
          </div>
          <p className="text-[10px] text-[#8A8078] mt-0.5">Lower position number is better</p>
        </div>

        <div className="bg-[#FAF7F4] border border-[#EAE1D8] rounded-xl px-4 py-3">
          <p className="text-[11px] uppercase tracking-wider text-[#7B736C]">Top 10 Keywords</p>
          <div className="flex items-baseline gap-2 mt-0.5">
            <p className="font-serif text-2xl font-semibold text-[#34312F] tabular-nums">
              {latest ? latest.top10Keywords.toLocaleString() : '—'}
            </p>
            {top10Delta !== null && top10Delta !== 0 && (
              <span
                className={`text-[11px] font-medium tabular-nums ${
                  top10Delta > 0 ? 'text-[#2D5F36]' : 'text-[#9E3535]'
                }`}
              >
                {top10Delta > 0 ? `+${top10Delta}` : top10Delta}
              </span>
            )}
          </div>
          {latest && (
            <p className="text-[10px] text-[#8A8078] mt-0.5 tabular-nums">
              Top 3: {latest.top3Keywords.toLocaleString()} · Top 50: {latest.top50Keywords.toLocaleString()}
            </p>
          )}
        </div>

        <div className="bg-[#FAF7F4] border border-[#EAE1D8] rounded-xl px-4 py-3">
          <p className="text-[11px] uppercase tracking-wider text-[#7B736C]">Search Impressions</p>
          <p className="font-serif text-2xl font-semibold text-[#34312F] mt-0.5 tabular-nums">
            {latest ? fmtCompact(latest.impressions) : '—'}
          </p>
          <p className="text-[10px] text-[#8A8078] mt-0.5 tabular-nums">
            {latest ? `CTR: ${latest.ctr.toFixed(2)}%` : `${trends.length} month(s) recorded`}
          </p>
        </div>
      </div>

      {/* Log / Edit Month Inline Form */}
      {showForm && canWrite && (
        <form
          onSubmit={handleSaveMonth}
          className="bg-[#FAF7F4] border border-[#EAE1D8] rounded-xl p-4 space-y-3"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#34312F]">
              <Calendar className="w-3.5 h-3.5 text-[#A56572]" />
              <span>Record Monthly SEO Snapshot</span>
            </div>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="p-1 text-[#7B736C] hover:text-[#34312F] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <label className="space-y-1">
              <span className="text-[#5E5751] font-medium block">Month</span>
              <input
                type="month"
                required
                value={form.month}
                onChange={(e) => setForm((p) => ({ ...p, month: e.target.value }))}
                className="w-full px-3 py-1.5 bg-white border border-[#DFD5CA] rounded-lg"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[#5E5751] font-medium block">Organic Clicks</span>
              <input
                type="number"
                min={0}
                required
                value={form.organicClicks}
                onChange={(e) => setForm((p) => ({ ...p, organicClicks: e.target.value }))}
                placeholder="e.g. 1240"
                className="w-full px-3 py-1.5 bg-white border border-[#DFD5CA] rounded-lg tabular-nums"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[#5E5751] font-medium block">Impressions</span>
              <input
                type="number"
                min={0}
                value={form.impressions}
                onChange={(e) => setForm((p) => ({ ...p, impressions: e.target.value }))}
                placeholder="e.g. 48200"
                className="w-full px-3 py-1.5 bg-white border border-[#DFD5CA] rounded-lg tabular-nums"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[#5E5751] font-medium block">Avg. Position (1–100)</span>
              <input
                type="number"
                min={0}
                max={100}
                step="0.1"
                value={form.avgPosition}
                onChange={(e) => setForm((p) => ({ ...p, avgPosition: e.target.value }))}
                placeholder="e.g. 18.4"
                className="w-full px-3 py-1.5 bg-white border border-[#DFD5CA] rounded-lg tabular-nums"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[#5E5751] font-medium block">Top 3 Keywords</span>
              <input
                type="number"
                min={0}
                value={form.top3Keywords}
                onChange={(e) => setForm((p) => ({ ...p, top3Keywords: e.target.value }))}
                placeholder="0"
                className="w-full px-3 py-1.5 bg-white border border-[#DFD5CA] rounded-lg tabular-nums"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[#5E5751] font-medium block">Top 10 Keywords</span>
              <input
                type="number"
                min={0}
                value={form.top10Keywords}
                onChange={(e) => setForm((p) => ({ ...p, top10Keywords: e.target.value }))}
                placeholder="0"
                className="w-full px-3 py-1.5 bg-white border border-[#DFD5CA] rounded-lg tabular-nums"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[#5E5751] font-medium block">Top 50 Keywords</span>
              <input
                type="number"
                min={0}
                value={form.top50Keywords}
                onChange={(e) => setForm((p) => ({ ...p, top50Keywords: e.target.value }))}
                placeholder="0"
                className="w-full px-3 py-1.5 bg-white border border-[#DFD5CA] rounded-lg tabular-nums"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[#5E5751] font-medium block">Note (optional)</span>
              <input
                type="text"
                maxLength={400}
                value={form.notes}
                onChange={(e) => setForm((p) => ({ ...p, notes: e.target.value }))}
                placeholder="e.g. Launched spring guide"
                className="w-full px-3 py-1.5 bg-white border border-[#DFD5CA] rounded-lg"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            {liveSiteGoogleVisits > 0 ? (
              <button
                type="button"
                onClick={() =>
                  setForm((p) => ({
                    ...p,
                    organicClicks: String(liveSiteGoogleVisits),
                    source: 'site-stats',
                  }))
                }
                className="text-[11px] font-medium text-[#A56572] hover:underline cursor-pointer"
              >
                Use live site Google referrals ({liveSiteGoogleVisits.toLocaleString()})
              </button>
            ) : (
              <span className="text-[11px] text-[#8A8078]">
                Tip: Copy monthly totals straight from Google Search Console &rarr; Performance.
              </span>
            )}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="px-3.5 py-1.5 bg-white border border-[#DFD5CA] rounded-lg text-xs cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 bg-[#34312F] hover:bg-[#4B4643] text-white rounded-lg text-xs font-medium disabled:opacity-60 cursor-pointer"
              >
                {saving && <Loader2 className="w-3 h-3 animate-spin" />}
                <span>{saving ? 'Saving...' : 'Save Month'}</span>
              </button>
            </div>
          </div>
        </form>
      )}

      {/* CSV Import Inline Panel */}
      {showImport && canWrite && (
        <div className="bg-[#FAF7F4] border border-[#EAE1D8] rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-xs font-semibold text-[#34312F]">
                Import Monthly History CSV (Search Console / Ahrefs / Semrush)
              </p>
              <p className="text-[11px] text-[#7B736C] mt-0.5">
                Columns recognized: <span className="font-mono">month, clicks, impressions, position, top3, top10, top50, notes</span>
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleDownloadTemplate}
                className="px-2.5 py-1 bg-white border border-[#DFD5CA] rounded-lg text-[11px] text-[#34312F] cursor-pointer"
              >
                Template CSV
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="px-2.5 py-1 bg-white border border-[#DFD5CA] rounded-lg text-[11px] text-[#34312F] cursor-pointer"
              >
                Choose File
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,text/csv"
                onChange={handleCsvFileChange}
                className="hidden"
              />
            </div>
          </div>

          <textarea
            rows={4}
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            placeholder={'month,organic_clicks,impressions,avg_position,top3_keywords,top10_keywords,top50_keywords\n2026-10,420,12500,24.3,2,14,58'}
            className="w-full px-3 py-2 bg-white border border-[#DFD5CA] rounded-lg text-xs font-mono"
          />

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowImport(false)}
              className="px-3.5 py-1.5 bg-white border border-[#DFD5CA] rounded-lg text-xs cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={importing || !csvText.trim()}
              onClick={handleImportCsv}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 bg-[#34312F] hover:bg-[#4B4643] text-white rounded-lg text-xs font-medium disabled:opacity-60 cursor-pointer"
            >
              {importing && <Loader2 className="w-3 h-3 animate-spin" />}
              <span>{importing ? 'Importing...' : 'Import Rows'}</span>
            </button>
          </div>
        </div>
      )}

      {/* View Switcher & Range Selector */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'traffic-rank', label: 'Organic Traffic & Rank' },
              { id: 'rankings', label: 'Keyword Tiers (Top 3/10/50)' },
              {
                id: 'audit',
                label: `SEO Audit Score Trend (${auditMonthlySeries.length})`,
              },
            ] as Array<{ id: ChartView; label: string }>
          ).map((mode) => (
            <button
              key={mode.id}
              type="button"
              onClick={() => setChartView(mode.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                chartView === mode.id
                  ? 'bg-[#34312F] border-[#34312F] text-white'
                  : 'bg-white border-[#DFD5CA] text-[#5E5751] hover:bg-[#FAF7F4]'
              }`}
            >
              {mode.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {chartView === 'traffic-rank' && (
            <label className="inline-flex items-center gap-1.5 text-xs text-[#5E5751] mr-1 cursor-pointer">
              <input
                type="checkbox"
                checked={showImpressions}
                onChange={(e) => setShowImpressions(e.target.checked)}
              />
              <span>Show impressions</span>
            </label>
          )}
          <div className="inline-flex rounded-lg border border-[#DFD5CA] bg-[#FAF7F4] p-0.5 text-xs">
            {(
              [
                { id: '6m', label: '6M' },
                { id: '12m', label: '12M' },
                { id: 'all', label: 'All' },
              ] as Array<{ id: RangeFilter; label: string }>
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setRange(opt.id)}
                className={`px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer ${
                  range === opt.id
                    ? 'bg-white text-[#34312F] shadow-sm'
                    : 'text-[#6B645E] hover:text-[#34312F]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Main Line Chart Area */}
      {loading ? (
        <div className="h-[280px] flex items-center justify-center bg-[#FAF7F4]/60 border border-[#EAE1D8] rounded-xl text-xs text-[#7B736C] gap-2">
          <Loader2 className="w-4 h-4 animate-spin text-[#A56572]" />
          <span>Loading historical SEO trends...</span>
        </div>
      ) : chartView === 'audit' ? (
        visibleAuditSeries.length === 0 ? (
          <div className="bg-[#FAF7F4] border border-dashed border-[#DFD5CA] rounded-xl py-12 px-6 text-center space-y-2">
            <p className="font-serif text-lg text-[#34312F]">No SEO audit snapshots recorded yet</p>
            <p className="text-xs text-[#7B736C]">
              Run and save an audit in the SEO Health Audit card below to plot monthly grade,
              keyword, meta, and link scores over time.
            </p>
          </div>
        ) : (
          <div className="bg-[#FAF7F4]/60 border border-[#EAE1D8] rounded-xl p-4">
            <div className="h-[290px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={visibleAuditSeries} margin={{ top: 10, right: 20, left: 4, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E8DFD6" />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#7B736C' }} stroke="#DFD5CA" />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: '#7B736C' }} stroke="#DFD5CA" />
                  <Tooltip content={<TrendTooltip chartView="audit" />} />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <Line
                    type="monotone"
                    dataKey="gradeScore"
                    name="Overall Grade"
                    stroke="#34312F"
                    strokeWidth={2.5}
                    dot={{ r: 4 }}
                    activeDot={{ r: 6 }}
                  />
                  <Line
                    type="monotone"
                    dataKey="keywordScore"
                    name="Keyword Score"
                    stroke="#A56572"
                    strokeWidth={2}
                    dot={{ r: 3 }}
                  />
                  <Line
                    type="monotone"
                    dataKey="metaScore"
                    name="Meta Score"
                    stroke="#2D5F36"
                    strokeWidth={2}
                    dot={{ r: 3 }}
                  />
                  <Line
                    type="monotone"
                    dataKey="linksScore"
                    name="Links Score"
                    stroke="#B38746"
                    strokeWidth={2}
                    dot={{ r: 3 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>
        )
      ) : visibleTrends.length === 0 ? (
        <div className="bg-[#FAF7F4] border border-dashed border-[#DFD5CA] rounded-xl py-12 px-6 text-center space-y-3">
          <p className="font-serif text-lg text-[#34312F]">
            No monthly Search Console trends logged yet
          </p>
          <p className="text-xs text-[#7B736C] max-w-md mx-auto">
            Add your real monthly organic clicks, impressions, and keyword ranking metrics — or
            import a CSV export — to visualize growth over time. No synthetic data is displayed.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            {canWrite && (
              <>
                <button
                  type="button"
                  onClick={() => openLogNewMonth(true)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#34312F] hover:bg-[#4B4643] text-white rounded-lg text-xs font-medium cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Log Current Month</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowImport(true)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-white border border-[#DFD5CA] hover:bg-[#F3ECE6] rounded-lg text-xs font-medium text-[#34312F] cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Import CSV History</span>
                </button>
              </>
            )}
            {auditMonthlySeries.length > 0 && (
              <button
                type="button"
                onClick={() => setChartView('audit')}
                className="px-4 py-2 bg-white border border-[#DFD5CA] hover:bg-[#F3ECE6] rounded-lg text-xs text-[#5E5751] cursor-pointer"
              >
                View Audit Score Trend
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="bg-[#FAF7F4]/60 border border-[#EAE1D8] rounded-xl p-4 space-y-2">
          <div className="h-[300px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              {chartView === 'traffic-rank' ? (
                <LineChart data={visibleTrends} margin={{ top: 10, right: 16, left: 4, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E8DFD6" />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#7B736C' }} stroke="#DFD5CA" />
                  <YAxis
                    yAxisId="traffic"
                    tickFormatter={(v) => fmtCompact(Number(v))}
                    tick={{ fontSize: 11, fill: '#7B736C' }}
                    stroke="#DFD5CA"
                  />
                  <YAxis
                    yAxisId="rank"
                    orientation="right"
                    reversed
                    domain={[1, posDomainMax]}
                    tickFormatter={(v) => `#${v}`}
                    tick={{ fontSize: 11, fill: '#A56572' }}
                    stroke="#E4CBD3"
                  />
                  <Tooltip content={<TrendTooltip chartView="traffic-rank" />} />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <Line
                    yAxisId="traffic"
                    type="monotone"
                    dataKey="organicClicks"
                    name="Organic Clicks"
                    stroke="#2D5F36"
                    strokeWidth={2.5}
                    dot={{ r: 4 }}
                    activeDot={{ r: 6 }}
                  />
                  {showImpressions && (
                    <Line
                      yAxisId="traffic"
                      type="monotone"
                      dataKey="impressions"
                      name="Impressions"
                      stroke="#C9A98F"
                      strokeWidth={2}
                      strokeDasharray="5 4"
                      dot={{ r: 3 }}
                    />
                  )}
                  <Line
                    yAxisId="rank"
                    type="monotone"
                    dataKey="avgPositionPlot"
                    name="Avg. Position"
                    stroke="#A56572"
                    strokeWidth={2.5}
                    connectNulls
                    dot={{ r: 4 }}
                    activeDot={{ r: 6 }}
                  />
                </LineChart>
              ) : (
                <LineChart data={visibleTrends} margin={{ top: 10, right: 16, left: 4, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E8DFD6" />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#7B736C' }} stroke="#DFD5CA" />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fontSize: 11, fill: '#7B736C' }}
                    stroke="#DFD5CA"
                  />
                  <Tooltip content={<TrendTooltip chartView="rankings" />} />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <Line
                    type="monotone"
                    dataKey="top3Keywords"
                    name="Top 3 Keywords"
                    stroke="#2D5F36"
                    strokeWidth={2.5}
                    dot={{ r: 4 }}
                  />
                  <Line
                    type="monotone"
                    dataKey="top10Keywords"
                    name="Top 10 Keywords"
                    stroke="#A56572"
                    strokeWidth={2.5}
                    dot={{ r: 4 }}
                  />
                  <Line
                    type="monotone"
                    dataKey="top50Keywords"
                    name="Top 50 Keywords"
                    stroke="#B38746"
                    strokeWidth={2}
                    dot={{ r: 3 }}
                  />
                </LineChart>
              )}
            </ResponsiveContainer>
          </div>
          {chartView === 'traffic-rank' && (
            <p className="text-[11px] text-[#8A8078]">
              The right-hand ranking axis is inverted so moving upward reflects ranking closer to #1.
            </p>
          )}
        </div>
      )}

      {/* Monthly Records Table */}
      {trends.length > 0 && chartView !== 'audit' && (
        <div className="border border-[#EAE1D8] rounded-xl overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-[#FAF7F4] border-b border-[#EAE1D8] uppercase tracking-wider text-[#7B736C]">
              <tr>
                <th className="text-left px-4 py-2.5 font-medium">Month</th>
                <th className="text-right px-3 py-2.5 font-medium">Clicks</th>
                <th className="text-right px-3 py-2.5 font-medium">Impressions</th>
                <th className="text-right px-3 py-2.5 font-medium">CTR</th>
                <th className="text-right px-3 py-2.5 font-medium">Avg. Pos</th>
                <th className="text-right px-3 py-2.5 font-medium">Top 3 / 10 / 50</th>
                <th className="text-left px-3 py-2.5 font-medium">Notes</th>
                {canWrite && <th className="text-right px-4 py-2.5 font-medium">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F3ECE6] bg-white">
              {[...trends].reverse().map((row) => (
                <tr key={row.month} className="hover:bg-[#FAF7F4]/60">
                  <td className="px-4 py-2.5 font-medium text-[#34312F] whitespace-nowrap">
                    {formatMonthLabel(row.month)}
                    <span className="text-[10px] text-[#8A8078] ml-1.5 font-mono">{row.month}</span>
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums font-semibold text-[#34312F]">
                    {row.organicClicks.toLocaleString()}
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-[#5E5751]">
                    {row.impressions.toLocaleString()}
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-[#5E5751]">
                    {row.ctr.toFixed(2)}%
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-[#34312F]">
                    {row.avgPosition > 0 ? `#${row.avgPosition.toFixed(1)}` : '—'}
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-[#5E5751] whitespace-nowrap">
                    {row.top3Keywords} / {row.top10Keywords} / {row.top50Keywords}
                  </td>
                  <td className="px-3 py-2.5 max-w-[180px] truncate text-[#6B645E]">
                    {row.notes || '—'}
                  </td>
                  {canWrite && (
                    <td className="px-4 py-2.5 text-right whitespace-nowrap space-x-2.5">
                      <button
                        type="button"
                        onClick={() => openEditMonth(row)}
                        className="inline-flex items-center gap-1 text-[#A56572] hover:underline font-medium cursor-pointer"
                      >
                        <Pencil className="w-3 h-3" />
                        <span>Edit</span>
                      </button>
                      {canDelete && (
                        <button
                          type="button"
                          onClick={() => setPendingDeleteMonth(row.month)}
                          aria-label={`Delete ${row.month}`}
                          className="text-red-700 hover:underline inline-flex items-center cursor-pointer"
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

      <ConfirmDialog
        open={Boolean(pendingDeleteMonth)}
        title="Delete monthly SEO record?"
        description={`Remove stored trend metrics for ${
          pendingDeleteMonth ? formatMonthLabel(pendingDeleteMonth) : ''
        }?`}
        confirmLabel="Delete"
        busy={deleting}
        onConfirm={executeDeleteMonth}
        onCancel={() => setPendingDeleteMonth(null)}
      />
    </section>
  );
}
