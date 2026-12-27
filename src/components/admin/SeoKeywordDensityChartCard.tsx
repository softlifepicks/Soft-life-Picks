import React, { useMemo, useState } from 'react';
import {
  ArrowUpDown,
  BarChart3,
  CheckCircle2,
  Download,
  ExternalLink,
  Pencil,
  Search,
  X,
  XCircle,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { formatSlugLabel, getArticleUrl } from '../../lib/seo';
import {
  analyzeKeywordDensity,
  exportKeywordDensityCsv,
  OPTIMAL_DENSITY_MAX,
  OPTIMAL_DENSITY_MIN,
  type ArticleDensityRow,
  type DensityStatus,
} from '../../lib/seoKeywordDensity';
import type { Article } from '../../types/cms';

interface SeoKeywordDensityChartCardProps {
  articles: Article[];
  onQuickEdit: (article: Article) => void;
  onOpenFullEditor: (articleId: string) => void;
}

type ChartMode = 'density' | 'score' | 'distribution';
type DistributionSource = 'focus' | 'organic' | 'category';
type SortOrder = 'lowest' | 'highest';
type DensityStatusFilter = 'all' | DensityStatus;
type DensityRangeFilter = 'all' | 'zero' | 'under-08' | '08-15' | '15-25' | 'over-25';
type TableSortKey = 'density' | 'score' | 'words' | 'hits' | 'title';

const STATUS_COLOR: Record<DensityStatus, string> = {
  optimal: '#2D5F36',
  low: '#B38746',
  high: '#9E3535',
  missing: '#B5ABA1',
};

const STATUS_LABEL: Record<DensityStatus, string> = {
  optimal: 'Optimal',
  low: 'Low',
  high: 'Overused',
  missing: 'Missing',
};

const STATUS_BADGE: Record<DensityStatus, string> = {
  optimal: 'bg-[#F4F8F4] border-[#D4E4D4] text-[#2D5F36]',
  low: 'bg-[#FFFBF2] border-[#EAD7B1] text-[#6B4F1D]',
  high: 'bg-[#FDF2F2] border-[#F1D5D5] text-[#9E3535]',
  missing: 'bg-[#FAF7F4] border-[#DFD5CA] text-[#6B645E]',
};

function getScoreBarColor(score: number): string {
  if (score >= 80) return '#2D5F36';
  if (score >= 55) return '#B38746';
  if (score > 0) return '#A56572';
  return '#B5ABA1';
}

function DensityTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ payload?: ArticleDensityRow }>;
}) {
  if (!active || !payload?.length || !payload[0]?.payload) return null;
  const row = payload[0].payload;
  return (
    <div className="bg-white border border-[#DFD5CA] rounded-xl shadow-md px-3.5 py-2.5 text-xs max-w-[260px] space-y-1">
      <p className="font-semibold text-[#34312F] leading-snug">{row.article.title}</p>
      <p className="text-[#6B645E]">
        Keyword:{' '}
        <span className="font-medium text-[#34312F]">
          {row.primaryKeyword || 'Not assigned'}
        </span>
      </p>
      <div className="flex items-center justify-between gap-4 pt-1 border-t border-[#F3ECE6] tabular-nums">
        <span className="text-[#6B645E]">Density</span>
        <span className="font-semibold text-[#34312F]">
          {row.density.toFixed(2)}% ({row.occurrences} hits)
        </span>
      </div>
      <div className="flex items-center justify-between gap-4 tabular-nums">
        <span className="text-[#6B645E]">Density Score</span>
        <span className="font-semibold text-[#34312F]">{row.densityScore}/100</span>
      </div>
      <div className="flex items-center justify-between gap-4 tabular-nums">
        <span className="text-[#6B645E]">Word Count</span>
        <span className="text-[#5E5751]">{row.wordCount}</span>
      </div>
    </div>
  );
}

function DistributionTooltip({
  active,
  payload,
  source,
}: {
  active?: boolean;
  payload?: Array<{
    payload?: {
      keyword?: string;
      primaryCount?: number;
      secondaryCount?: number;
      totalCount?: number;
      avgDensity?: number;
      avgScore?: number;
      term?: string;
      count?: number;
      articleCount?: number;
      categoryLabel?: string;
      reviewCount?: number;
      optimalCount?: number;
    };
  }>;
  source: DistributionSource;
}) {
  if (!active || !payload?.length || !payload[0]?.payload) return null;
  const d = payload[0].payload;

  if (source === 'focus') {
    return (
      <div className="bg-white border border-[#DFD5CA] rounded-xl shadow-md px-3.5 py-2.5 text-xs space-y-1">
        <p className="font-semibold text-[#34312F]">{d.keyword}</p>
        <p className="text-[#6B645E] tabular-nums">
          Primary: <span className="font-medium text-[#34312F]">{d.primaryCount}</span> · Secondary:{' '}
          <span className="font-medium text-[#34312F]">{d.secondaryCount}</span>
        </p>
        <p className="text-[#6B645E] tabular-nums">
          Avg. Density: <span className="font-medium text-[#34312F]">{d.avgDensity?.toFixed(2)}%</span>
        </p>
      </div>
    );
  }

  if (source === 'organic') {
    return (
      <div className="bg-white border border-[#DFD5CA] rounded-xl shadow-md px-3.5 py-2.5 text-xs space-y-1">
        <p className="font-semibold text-[#34312F]">{d.term}</p>
        <p className="text-[#6B645E] tabular-nums">
          Total Uses: <span className="font-medium text-[#34312F]">{d.count}</span> across{' '}
          <span className="font-medium text-[#34312F]">{d.articleCount}</span> article
          {d.articleCount === 1 ? '' : 's'}
        </p>
        <p className="text-[#6B645E] tabular-nums">
          Avg. Density: <span className="font-medium text-[#34312F]">{d.avgDensity?.toFixed(2)}%</span>
        </p>
      </div>
    );
  }

  return (
    <div className="bg-white border border-[#DFD5CA] rounded-xl shadow-md px-3.5 py-2.5 text-xs space-y-1">
      <p className="font-semibold text-[#34312F]">{d.categoryLabel}</p>
      <p className="text-[#6B645E] tabular-nums">
        Articles: <span className="font-medium text-[#34312F]">{d.reviewCount}</span> · Optimal:{' '}
        <span className="font-medium text-[#2D5F36]">{d.optimalCount}</span>
      </p>
      <p className="text-[#6B645E] tabular-nums">
        Avg. Density: <span className="font-medium text-[#34312F]">{d.avgDensity?.toFixed(2)}%</span> ·
        Avg. Score: <span className="font-medium text-[#34312F]">{d.avgScore}/100</span>
      </p>
    </div>
  );
}

export function SeoKeywordDensityChartCard({
  articles,
  onQuickEdit,
  onOpenFullEditor,
}: SeoKeywordDensityChartCardProps) {
  const [reviewsOnly, setReviewsOnly] = useState(true);
  const [categorySlug, setCategorySlug] = useState('all');
  const [search, setSearch] = useState('');
  const [chartMode, setChartMode] = useState<ChartMode>('density');
  const [distSource, setDistSource] = useState<DistributionSource>('focus');
  const [sortOrder, setSortOrder] = useState<SortOrder>('highest');
  const [selectedArticleId, setSelectedArticleId] = useState<string | null>(null);
  const [tableSearch, setTableSearch] = useState('');
  const [densityStatusFilter, setDensityStatusFilter] = useState<DensityStatusFilter>('all');
  const [densityRangeFilter, setDensityRangeFilter] = useState<DensityRangeFilter>('all');
  const [tableSortKey, setTableSortKey] = useState<TableSortKey>('density');
  const [tableSortDir, setTableSortDir] = useState<'asc' | 'desc'>('desc');

  const availableCategories = useMemo(() => {
    const slugs = new Set<string>();
    for (const art of articles) {
      if (art.status === 'published' && art.categorySlug) {
        slugs.add(art.categorySlug);
      }
    }
    return Array.from(slugs).sort((a, b) => a.localeCompare(b));
  }, [articles]);

  const report = useMemo(
    () => analyzeKeywordDensity(articles, { reviewsOnly, categorySlug }),
    [articles, reviewsOnly, categorySlug]
  );

  // If no focus keywords exist in the current scope, default gracefully to organic terms for distribution view
  const effectiveDistSource: DistributionSource = useMemo(() => {
    if (distSource === 'focus' && report.focusDistribution.length === 0) {
      return report.organicTerms.length > 0 ? 'organic' : 'category';
    }
    return distSource;
  }, [distSource, report.focusDistribution.length, report.organicTerms.length]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = report.rows.filter((r) => {
      if (!q) return true;
      return (
        r.article.title.toLowerCase().includes(q) ||
        r.primaryKeyword.toLowerCase().includes(q) ||
        r.categoryLabel.toLowerCase().includes(q)
      );
    });
    return [...list].sort((a, b) => {
      const aVal = chartMode === 'score' ? a.densityScore : a.density;
      const bVal = chartMode === 'score' ? b.densityScore : b.density;
      return sortOrder === 'highest' ? bVal - aVal : aVal - bVal;
    });
  }, [report.rows, search, chartMode, sortOrder]);

  const chartRows = useMemo(() => filteredRows.slice(0, 14), [filteredRows]);

  const densityAxisMax = useMemo(() => {
    const maxVal = chartRows.reduce((m, r) => Math.max(m, r.density), 0);
    return Math.max(3.2, Math.ceil((maxVal + 0.5) * 2) / 2);
  }, [chartRows]);

  const chartHeight = useMemo(() => {
    if (chartMode === 'distribution') {
      const count =
        effectiveDistSource === 'focus'
          ? Math.min(12, report.focusDistribution.length)
          : effectiveDistSource === 'organic'
          ? Math.min(12, report.organicTerms.length)
          : Math.min(12, report.categoryDistribution.length);
      return Math.max(250, Math.min(440, count * 34 + 54));
    }
    return Math.max(260, Math.min(460, chartRows.length * 36 + 56));
  }, [
    chartMode,
    effectiveDistSource,
    chartRows.length,
    report.focusDistribution.length,
    report.organicTerms.length,
    report.categoryDistribution.length,
  ]);

  const donutData = useMemo(
    () => report.statusBuckets.filter((b) => b.count > 0),
    [report.statusBuckets]
  );

  const selectedRow: ArticleDensityRow | null = useMemo(() => {
    if (selectedArticleId) {
      const found = report.rows.find((r) => r.article.id === selectedArticleId);
      if (found) return found;
    }
    return filteredRows[0] || null;
  }, [selectedArticleId, report.rows, filteredRows]);

  const tableRows = useMemo(() => {
    const q = tableSearch.trim().toLowerCase();
    const list = report.rows.filter((r) => {
      if (densityStatusFilter !== 'all' && r.status !== densityStatusFilter) return false;
      if (densityRangeFilter === 'zero' && r.density !== 0) return false;
      if (densityRangeFilter === 'under-08' && !(r.density > 0 && r.density < 0.8)) return false;
      if (densityRangeFilter === '08-15' && !(r.density >= 0.8 && r.density <= 1.5)) return false;
      if (densityRangeFilter === '15-25' && !(r.density > 1.5 && r.density <= 2.5)) return false;
      if (densityRangeFilter === 'over-25' && r.density <= 2.5) return false;
      if (!q) return true;
      return (
        r.article.title.toLowerCase().includes(q) ||
        r.primaryKeyword.toLowerCase().includes(q) ||
        r.secondaryKeywords.some((s) => s.keyword.toLowerCase().includes(q)) ||
        r.categoryLabel.toLowerCase().includes(q) ||
        r.status.toLowerCase().includes(q)
      );
    });

    return [...list].sort((a, b) => {
      let cmp = 0;
      if (tableSortKey === 'density') cmp = a.density - b.density;
      else if (tableSortKey === 'score') cmp = a.densityScore - b.densityScore;
      else if (tableSortKey === 'words') cmp = a.wordCount - b.wordCount;
      else if (tableSortKey === 'hits') cmp = a.occurrences - b.occurrences;
      else cmp = a.article.title.localeCompare(b.article.title);
      return tableSortDir === 'desc' ? -cmp : cmp;
    });
  }, [report.rows, tableSearch, densityStatusFilter, densityRangeFilter, tableSortKey, tableSortDir]);

  const hasTableFilters =
    tableSearch.trim().length > 0 ||
    densityStatusFilter !== 'all' ||
    densityRangeFilter !== 'all';

  const handleToggleTableSort = (key: TableSortKey) => {
    if (tableSortKey === key) {
      setTableSortDir((prev) => (prev === 'desc' ? 'asc' : 'desc'));
    } else {
      setTableSortKey(key);
      setTableSortDir(key === 'title' ? 'asc' : 'desc');
    }
  };

  const clearTableFilters = () => {
    setTableSearch('');
    setDensityStatusFilter('all');
    setDensityRangeFilter('all');
  };

  const handleExportCsv = () => {
    const csv = exportKeywordDensityCsv(tableRows);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `softlifepicks-keyword-density-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section className="bg-white border border-[#EAE1D8] rounded-xl p-6 space-y-5">
      {/* Header & Global Controls */}
      <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-[#A56572]" />
            <h2 className="font-serif text-xl font-semibold text-[#34312F]">
              Keyword Distribution &amp; Density Chart
            </h2>
          </div>
          <p className="text-xs text-[#7B736C]">
            Compare primary keyword density (ideal {OPTIMAL_DENSITY_MIN}%–{OPTIMAL_DENSITY_MAX}%),
            composite density scores, and keyword spread across published{' '}
            {reviewsOnly ? 'review articles' : 'articles & guides'}.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="inline-flex rounded-lg border border-[#DFD5CA] bg-[#FAF7F4] p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setReviewsOnly(true)}
              className={`px-3 py-1.5 rounded-md font-medium transition-colors cursor-pointer ${
                reviewsOnly
                  ? 'bg-white text-[#34312F] shadow-sm'
                  : 'text-[#6B645E] hover:text-[#34312F]'
              }`}
            >
              Published Reviews
            </button>
            <button
              type="button"
              onClick={() => setReviewsOnly(false)}
              className={`px-3 py-1.5 rounded-md font-medium transition-colors cursor-pointer ${
                !reviewsOnly
                  ? 'bg-white text-[#34312F] shadow-sm'
                  : 'text-[#6B645E] hover:text-[#34312F]'
              }`}
            >
              All Published
            </button>
          </div>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filteredRows.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-[#DFD5CA] hover:bg-[#FAF7F4] rounded-lg text-xs font-medium text-[#34312F] disabled:opacity-50 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-[#FAF7F4] border border-[#EAE1D8] rounded-xl px-4 py-3">
          <p className="text-[11px] uppercase tracking-wider text-[#7B736C]">
            {reviewsOnly ? 'Published Reviews' : 'Published Posts'}
          </p>
          <p className="font-serif text-2xl font-semibold text-[#34312F] mt-0.5 tabular-nums">
            {report.rows.length}
          </p>
        </div>
        <div className="bg-[#FAF7F4] border border-[#EAE1D8] rounded-xl px-4 py-3">
          <p className="text-[11px] uppercase tracking-wider text-[#7B736C]">Avg. Keyword Density</p>
          <p
            className={`font-serif text-2xl font-semibold mt-0.5 tabular-nums ${
              report.avgDensity >= OPTIMAL_DENSITY_MIN && report.avgDensity <= OPTIMAL_DENSITY_MAX
                ? 'text-[#2D5F36]'
                : report.avgDensity > OPTIMAL_DENSITY_MAX
                ? 'text-[#9E3535]'
                : 'text-[#6B4F1D]'
            }`}
          >
            {report.avgDensity.toFixed(2)}%
          </p>
        </div>
        <div className="bg-[#FAF7F4] border border-[#EAE1D8] rounded-xl px-4 py-3">
          <p className="text-[11px] uppercase tracking-wider text-[#7B736C]">Avg. Density Score</p>
          <p className="font-serif text-2xl font-semibold text-[#34312F] mt-0.5 tabular-nums">
            {report.avgDensityScore}
            <span className="text-sm font-sans font-normal text-[#8A8078]">/100</span>
          </p>
        </div>
        <div className="bg-[#FAF7F4] border border-[#EAE1D8] rounded-xl px-4 py-3">
          <p className="text-[11px] uppercase tracking-wider text-[#7B736C]">In Optimal Range</p>
          <p className="font-serif text-2xl font-semibold text-[#2D5F36] mt-0.5 tabular-nums">
            {report.optimalCount}
            <span className="text-sm font-sans font-normal text-[#8A8078]">
              /{report.rows.length}
            </span>
          </p>
        </div>
      </div>

      {/* Mode Switch & Filters */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pt-1">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'density', label: 'Density % by Review' },
              { id: 'score', label: 'Density Scores' },
              { id: 'distribution', label: 'Keyword Distribution' },
            ] as Array<{ id: ChartMode; label: string }>
          ).map((mode) => (
            <button
              key={mode.id}
              type="button"
              onClick={() => setChartMode(mode.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                chartMode === mode.id
                  ? 'bg-[#34312F] border-[#34312F] text-white'
                  : 'bg-white border-[#DFD5CA] text-[#5E5751] hover:bg-[#FAF7F4]'
              }`}
            >
              {mode.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {chartMode !== 'distribution' && (
            <>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#8A8078] absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Filter reviews..."
                  className="pl-8 pr-3 py-1.5 bg-[#FAF7F4] border border-[#DFD5CA] rounded-lg text-xs w-40"
                />
              </div>
              <select
                value={sortOrder}
                onChange={(e) => setSortOrder(e.target.value as SortOrder)}
                aria-label="Sort reviews"
                className="px-2.5 py-1.5 bg-white border border-[#DFD5CA] rounded-lg text-xs"
              >
                <option value="highest">Highest first</option>
                <option value="lowest">Lowest first</option>
              </select>
            </>
          )}

          {chartMode === 'distribution' && (
            <select
              value={effectiveDistSource}
              onChange={(e) => setDistSource(e.target.value as DistributionSource)}
              aria-label="Distribution data source"
              className="px-2.5 py-1.5 bg-white border border-[#DFD5CA] rounded-lg text-xs"
            >
              <option value="focus">
                Focus Keywords ({report.focusDistribution.length})
              </option>
              <option value="organic">
                Organic Terms ({report.organicTerms.length})
              </option>
              <option value="category">
                By Category ({report.categoryDistribution.length})
              </option>
            </select>
          )}

          <select
            value={categorySlug}
            onChange={(e) => setCategorySlug(e.target.value)}
            aria-label="Filter by category"
            className="px-2.5 py-1.5 bg-white border border-[#DFD5CA] rounded-lg text-xs"
          >
            <option value="all">All Categories</option>
            {availableCategories.map((slug) => (
              <option key={slug} value={slug}>
                {formatSlugLabel(slug)}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Main Chart + Donut Breakdown */}
      {report.rows.length === 0 ? (
        <div className="bg-[#FAF7F4] border border-dashed border-[#DFD5CA] rounded-xl py-12 px-6 text-center space-y-2">
          <p className="font-serif text-lg text-[#34312F]">
            No published {reviewsOnly ? 'review articles' : 'posts'} found in this filter
          </p>
          <p className="text-xs text-[#7B736C]">
            Try switching to “All Published” or selecting “All Categories” to view keyword data.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left: Primary Interactive Chart */}
          <div className="lg:col-span-8 bg-[#FAF7F4]/60 border border-[#EAE1D8] rounded-xl p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <p className="text-xs font-semibold text-[#34312F]">
                {chartMode === 'density' &&
                  `Primary Keyword Density (%) — Top ${chartRows.length} shown`}
                {chartMode === 'score' &&
                  `Composite Density Score (0–100) — Top ${chartRows.length} shown`}
                {chartMode === 'distribution' &&
                  effectiveDistSource === 'focus' &&
                  'Focus Keyword Distribution (Primary vs. Secondary)'}
                {chartMode === 'distribution' &&
                  effectiveDistSource === 'organic' &&
                  'Top Recurring Organic Terms Across Reviews'}
                {chartMode === 'distribution' &&
                  effectiveDistSource === 'category' &&
                  'Average Density Score by Category'}
              </p>

              {chartMode === 'density' && (
                <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#6B645E]">
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded-sm bg-[#2D5F36]" />
                    Optimal
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded-sm bg-[#B38746]" />
                    Low
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded-sm bg-[#9E3535]" />
                    Overused
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded-sm bg-[#B5ABA1]" />
                    Missing
                  </span>
                </div>
              )}

              {chartMode === 'distribution' && effectiveDistSource === 'focus' && (
                <div className="flex items-center gap-3 text-[11px] text-[#6B645E]">
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded-sm bg-[#A56572]" />
                    Primary
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded-sm bg-[#D6BEAE]" />
                    Secondary
                  </span>
                </div>
              )}
            </div>

            <div style={{ width: '100%', height: chartHeight }}>
              <ResponsiveContainer width="100%" height="100%">
                {chartMode === 'density' ? (
                  <BarChart
                    data={chartRows}
                    layout="vertical"
                    margin={{ top: 6, right: 20, left: 6, bottom: 6 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#E8DFD6" horizontal={false} />
                    <XAxis
                      type="number"
                      domain={[0, densityAxisMax]}
                      tickFormatter={(v) => `${v}%`}
                      tick={{ fontSize: 11, fill: '#7B736C' }}
                      stroke="#DFD5CA"
                    />
                    <YAxis
                      type="category"
                      dataKey="shortTitle"
                      width={158}
                      tick={{ fontSize: 11, fill: '#34312F' }}
                      stroke="#DFD5CA"
                    />
                    <ReferenceArea
                      x1={OPTIMAL_DENSITY_MIN}
                      x2={OPTIMAL_DENSITY_MAX}
                      fill="#2D5F36"
                      fillOpacity={0.07}
                    />
                    <ReferenceLine
                      x={OPTIMAL_DENSITY_MIN}
                      stroke="#2D5F36"
                      strokeDasharray="4 4"
                      strokeOpacity={0.55}
                    />
                    <ReferenceLine
                      x={OPTIMAL_DENSITY_MAX}
                      stroke="#9E3535"
                      strokeDasharray="4 4"
                      strokeOpacity={0.55}
                    />
                    <Tooltip content={<DensityTooltip />} cursor={{ fill: '#EAE1D8', opacity: 0.35 }} />
                    <Bar
                      dataKey="density"
                      radius={[0, 6, 6, 0]}
                      barSize={20}
                      onClick={(entry) => {
                        const id = (entry as { payload?: ArticleDensityRow })?.payload?.article?.id;
                        if (id) setSelectedArticleId(id);
                      }}
                    >
                      {chartRows.map((entry) => (
                        <Cell
                          key={entry.article.id}
                          fill={STATUS_COLOR[entry.status]}
                          fillOpacity={
                            selectedRow?.article.id === entry.article.id ? 1 : 0.85
                          }
                          className="cursor-pointer"
                        />
                      ))}
                    </Bar>
                  </BarChart>
                ) : chartMode === 'score' ? (
                  <BarChart
                    data={chartRows}
                    layout="vertical"
                    margin={{ top: 6, right: 20, left: 6, bottom: 6 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#E8DFD6" horizontal={false} />
                    <XAxis
                      type="number"
                      domain={[0, 100]}
                      tick={{ fontSize: 11, fill: '#7B736C' }}
                      stroke="#DFD5CA"
                    />
                    <YAxis
                      type="category"
                      dataKey="shortTitle"
                      width={158}
                      tick={{ fontSize: 11, fill: '#34312F' }}
                      stroke="#DFD5CA"
                    />
                    <ReferenceLine
                      x={80}
                      stroke="#2D5F36"
                      strokeDasharray="4 4"
                      strokeOpacity={0.55}
                    />
                    <Tooltip content={<DensityTooltip />} cursor={{ fill: '#EAE1D8', opacity: 0.35 }} />
                    <Bar
                      dataKey="densityScore"
                      radius={[0, 6, 6, 0]}
                      barSize={20}
                      onClick={(entry) => {
                        const id = (entry as { payload?: ArticleDensityRow })?.payload?.article?.id;
                        if (id) setSelectedArticleId(id);
                      }}
                    >
                      {chartRows.map((entry) => (
                        <Cell
                          key={entry.article.id}
                          fill={getScoreBarColor(entry.densityScore)}
                          fillOpacity={
                            selectedRow?.article.id === entry.article.id ? 1 : 0.88
                          }
                          className="cursor-pointer"
                        />
                      ))}
                    </Bar>
                  </BarChart>
                ) : effectiveDistSource === 'focus' ? (
                  <BarChart
                    data={report.focusDistribution.slice(0, 12)}
                    layout="vertical"
                    margin={{ top: 6, right: 20, left: 6, bottom: 6 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#E8DFD6" horizontal={false} />
                    <XAxis
                      type="number"
                      allowDecimals={false}
                      tick={{ fontSize: 11, fill: '#7B736C' }}
                      stroke="#DFD5CA"
                    />
                    <YAxis
                      type="category"
                      dataKey="shortKeyword"
                      width={145}
                      tick={{ fontSize: 11, fill: '#34312F' }}
                      stroke="#DFD5CA"
                    />
                    <Tooltip
                      content={<DistributionTooltip source="focus" />}
                      cursor={{ fill: '#EAE1D8', opacity: 0.35 }}
                    />
                    <Bar dataKey="primaryCount" stackId="a" fill="#A56572" barSize={18} />
                    <Bar
                      dataKey="secondaryCount"
                      stackId="a"
                      fill="#D6BEAE"
                      radius={[0, 6, 6, 0]}
                      barSize={18}
                    />
                  </BarChart>
                ) : effectiveDistSource === 'organic' ? (
                  <BarChart
                    data={report.organicTerms.slice(0, 12)}
                    layout="vertical"
                    margin={{ top: 6, right: 20, left: 6, bottom: 6 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#E8DFD6" horizontal={false} />
                    <XAxis
                      type="number"
                      allowDecimals={false}
                      tick={{ fontSize: 11, fill: '#7B736C' }}
                      stroke="#DFD5CA"
                    />
                    <YAxis
                      type="category"
                      dataKey="term"
                      width={130}
                      tick={{ fontSize: 11, fill: '#34312F' }}
                      stroke="#DFD5CA"
                    />
                    <Tooltip
                      content={<DistributionTooltip source="organic" />}
                      cursor={{ fill: '#EAE1D8', opacity: 0.35 }}
                    />
                    <Bar dataKey="count" fill="#8E6C60" radius={[0, 6, 6, 0]} barSize={18} />
                  </BarChart>
                ) : (
                  <BarChart
                    data={report.categoryDistribution.slice(0, 12)}
                    layout="vertical"
                    margin={{ top: 6, right: 20, left: 6, bottom: 6 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#E8DFD6" horizontal={false} />
                    <XAxis
                      type="number"
                      domain={[0, 100]}
                      tick={{ fontSize: 11, fill: '#7B736C' }}
                      stroke="#DFD5CA"
                    />
                    <YAxis
                      type="category"
                      dataKey="categoryLabel"
                      width={140}
                      tick={{ fontSize: 11, fill: '#34312F' }}
                      stroke="#DFD5CA"
                    />
                    <Tooltip
                      content={<DistributionTooltip source="category" />}
                      cursor={{ fill: '#EAE1D8', opacity: 0.35 }}
                    />
                    <Bar dataKey="avgScore" fill="#2D5F36" radius={[0, 6, 6, 0]} barSize={18} />
                  </BarChart>
                )}
              </ResponsiveContainer>
            </div>

            {chartMode !== 'distribution' && (
              <p className="text-[11px] text-[#8A8078] mt-2">
                Click any bar to inspect keyword placement and edit that article below.
                {chartMode === 'density' && ' Shaded green band marks the 0.8%–2.5% optimal zone.'}
              </p>
            )}
          </div>

          {/* Right: Health Donut & Breakdown */}
          <div className="lg:col-span-4 bg-[#FAF7F4]/60 border border-[#EAE1D8] rounded-xl p-4 space-y-4">
            <div>
              <p className="text-xs font-semibold text-[#34312F]">Density Health Distribution</p>
              <p className="text-[11px] text-[#7B736C] mt-0.5">
                {report.uniqueFocusKeywords} unique focus keyword
                {report.uniqueFocusKeywords === 1 ? '' : 's'} tracked
              </p>
            </div>

            <div className="h-[190px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={donutData}
                    dataKey="count"
                    nameKey="label"
                    cx="50%"
                    cy="50%"
                    innerRadius={52}
                    outerRadius={78}
                    paddingAngle={2}
                  >
                    {donutData.map((entry) => (
                      <Cell key={entry.status} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip
                    formatter={(val, name) => [`${val} article${val === 1 ? '' : 's'}`, String(name)]}
                    contentStyle={{
                      fontSize: '12px',
                      borderRadius: '10px',
                      border: '1px solid #DFD5CA',
                    }}
                  />
                </PieChart>
              </ResponsiveContainer>
            </div>

            <ul className="space-y-1.5 text-xs">
              {report.statusBuckets.map((bucket) => {
                const pct =
                  report.rows.length > 0 ? Math.round((bucket.count / report.rows.length) * 100) : 0;
                const active = densityStatusFilter === bucket.status;
                return (
                  <li key={bucket.status}>
                    <button
                      type="button"
                      onClick={() =>
                        setDensityStatusFilter((prev) =>
                          prev === bucket.status ? 'all' : bucket.status
                        )
                      }
                      className={`w-full flex items-center justify-between gap-2 px-2 py-1 rounded-lg transition-colors cursor-pointer ${
                        active ? 'bg-white border border-[#DFD5CA]' : 'hover:bg-white/70 border border-transparent'
                      }`}
                    >
                      <span className="inline-flex items-center gap-2 text-[#5E5751]">
                        <span
                          className="w-2.5 h-2.5 rounded-sm shrink-0"
                          style={{ backgroundColor: bucket.color }}
                        />
                        <span>{bucket.label}</span>
                      </span>
                      <span className="tabular-nums font-medium text-[#34312F]">
                        {bucket.count}{' '}
                        <span className="text-[#8A8078] font-normal">({pct}%)</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      )}

      {/* Selected Article Inspection Panel */}
      {selectedRow && chartMode !== 'distribution' && (
        <div className="bg-[#FAF7F4] border border-[#EAE1D8] rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-semibold text-[#34312F] truncate">
                {selectedRow.article.title}
              </p>
              <span
                className={`px-2 py-0.5 rounded border text-[11px] font-medium ${STATUS_BADGE[selectedRow.status]}`}
              >
                {STATUS_LABEL[selectedRow.status]}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#6B645E] tabular-nums">
              <span>
                Primary:{' '}
                <strong className="text-[#34312F]">
                  {selectedRow.primaryKeyword || 'Not set'}
                </strong>
              </span>
              <span>
                Density:{' '}
                <strong className="text-[#34312F]">{selectedRow.density.toFixed(2)}%</strong> (
                {selectedRow.occurrences} hits / {selectedRow.wordCount} words)
              </span>
              <span>
                Score: <strong className="text-[#34312F]">{selectedRow.densityScore}/100</strong>
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-[11px] pt-0.5">
              {[
                { label: 'In Title', ok: selectedRow.inTitle },
                { label: 'In Meta Desc', ok: selectedRow.inMeta },
                { label: 'In Intro', ok: selectedRow.inIntro },
              ].map((chk) => (
                <span
                  key={chk.label}
                  className={`inline-flex items-center gap-1 ${
                    chk.ok ? 'text-[#2D5F36]' : 'text-[#8A8078]'
                  }`}
                >
                  {chk.ok ? (
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  ) : (
                    <XCircle className="w-3.5 h-3.5" />
                  )}
                  <span>{chk.label}</span>
                </span>
              ))}

              {selectedRow.secondaryKeywords.length > 0 && (
                <span className="text-[#7B736C]">
                  · Secondary:{' '}
                  {selectedRow.secondaryKeywords
                    .slice(0, 3)
                    .map((s) => `${s.keyword} (${s.density.toFixed(1)}%)`)
                    .join(', ')}
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <a
              href={getArticleUrl(selectedRow.article)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-[#DFD5CA] hover:bg-[#F3ECE6] rounded-lg text-xs text-[#34312F]"
            >
              <span>View</span>
              <ExternalLink className="w-3 h-3" />
            </a>
            <button
              type="button"
              onClick={() => onQuickEdit(selectedRow.article)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#34312F] hover:bg-[#4B4643] text-white rounded-lg text-xs font-medium cursor-pointer"
            >
              <Pencil className="w-3 h-3" />
              <span>Quick Edit SEO</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenFullEditor(selectedRow.article.id)}
              className="px-3 py-1.5 bg-white border border-[#DFD5CA] hover:bg-[#F3ECE6] rounded-lg text-xs text-[#34312F] cursor-pointer"
            >
              Full Editor
            </button>
          </div>
        </div>
      )}

      {/* Keyword Density Table with Search & Density Filters */}
      {report.rows.length > 0 && (
        <div className="border border-[#EAE1D8] rounded-xl overflow-hidden">
          <div className="p-4 bg-[#FAF7F4]/70 border-b border-[#EAE1D8] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-[#34312F]">
                Keyword Density Table ({tableRows.length}/{report.rows.length})
              </h3>
              <p className="text-[11px] text-[#7B736C] mt-0.5">
                Search by title, keyword, or category, or filter by keyword density status and range.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#8A8078] absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={tableSearch}
                  onChange={(e) => setTableSearch(e.target.value)}
                  placeholder="Search title or keyword..."
                  aria-label="Search keyword density table"
                  className="pl-8 pr-7 py-1.5 bg-white border border-[#DFD5CA] rounded-lg text-xs w-52 focus:outline-none focus:border-[#A56572]"
                />
                {tableSearch && (
                  <button
                    type="button"
                    onClick={() => setTableSearch('')}
                    aria-label="Clear table search"
                    className="p-0.5 text-[#8A8078] hover:text-[#34312F] absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <select
                value={densityStatusFilter}
                onChange={(e) => setDensityStatusFilter(e.target.value as DensityStatusFilter)}
                aria-label="Filter by keyword density status"
                className="px-2.5 py-1.5 bg-white border border-[#DFD5CA] rounded-lg text-xs"
              >
                <option value="all">All Statuses</option>
                <option value="optimal">Optimal (0.8–2.5%)</option>
                <option value="low">Low (&lt;0.8%)</option>
                <option value="high">Overused (&gt;2.5%)</option>
                <option value="missing">Missing / None</option>
              </select>

              <select
                value={densityRangeFilter}
                onChange={(e) => setDensityRangeFilter(e.target.value as DensityRangeFilter)}
                aria-label="Filter by keyword density range"
                className="px-2.5 py-1.5 bg-white border border-[#DFD5CA] rounded-lg text-xs"
              >
                <option value="all">Any Density %</option>
                <option value="zero">0% (None)</option>
                <option value="under-08">0.01% – 0.79%</option>
                <option value="08-15">0.80% – 1.50%</option>
                <option value="15-25">1.51% – 2.50%</option>
                <option value="over-25">&gt; 2.50%</option>
              </select>

              {hasTableFilters && (
                <button
                  type="button"
                  onClick={clearTableFilters}
                  className="px-2.5 py-1.5 text-xs font-medium text-[#A56572] hover:underline cursor-pointer"
                >
                  Clear filters
                </button>
              )}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-[#FAF7F4] border-b border-[#EAE1D8] uppercase tracking-wider text-[#7B736C]">
                <tr>
                  <th className="text-left px-4 py-2.5 font-medium">
                    <button
                      type="button"
                      onClick={() => handleToggleTableSort('title')}
                      className="inline-flex items-center gap-1 hover:text-[#34312F] cursor-pointer"
                    >
                      <span>Article</span>
                      <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="text-left px-3 py-2.5 font-medium">Primary Keyword</th>
                  <th className="text-right px-3 py-2.5 font-medium">
                    <button
                      type="button"
                      onClick={() => handleToggleTableSort('words')}
                      className="inline-flex items-center gap-1 hover:text-[#34312F] cursor-pointer"
                    >
                      <span>Words</span>
                      <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="text-right px-3 py-2.5 font-medium">
                    <button
                      type="button"
                      onClick={() => handleToggleTableSort('hits')}
                      className="inline-flex items-center gap-1 hover:text-[#34312F] cursor-pointer"
                    >
                      <span>Hits</span>
                      <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="text-right px-3 py-2.5 font-medium">
                    <button
                      type="button"
                      onClick={() => handleToggleTableSort('density')}
                      className="inline-flex items-center gap-1 hover:text-[#34312F] cursor-pointer"
                    >
                      <span>Density</span>
                      <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="text-right px-3 py-2.5 font-medium">
                    <button
                      type="button"
                      onClick={() => handleToggleTableSort('score')}
                      className="inline-flex items-center gap-1 hover:text-[#34312F] cursor-pointer"
                    >
                      <span>Score</span>
                      <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="text-left px-3 py-2.5 font-medium">Status</th>
                  <th className="text-left px-3 py-2.5 font-medium">Placement</th>
                  <th className="text-right px-4 py-2.5 font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F3ECE6] bg-white">
                {tableRows.map((row) => {
                  const isSelected = selectedRow?.article.id === row.article.id;
                  return (
                    <tr
                      key={row.article.id}
                      onClick={() => setSelectedArticleId(row.article.id)}
                      className={`transition-colors cursor-pointer ${
                        isSelected ? 'bg-[#FAF7F4]' : 'hover:bg-[#FAF7F4]/60'
                      }`}
                    >
                      <td className="px-4 py-2.5 max-w-[230px]">
                        <p className="font-medium text-[#34312F] truncate">{row.article.title}</p>
                        <p className="text-[11px] text-[#8A8078] mt-0.5">{row.categoryLabel}</p>
                      </td>
                      <td className="px-3 py-2.5 max-w-[160px] truncate text-[#5E5751]">
                        {row.primaryKeyword || '—'}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-[#5E5751]">
                        {row.wordCount}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-[#5E5751]">
                        {row.occurrences}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums font-semibold text-[#34312F]">
                        {row.density.toFixed(2)}%
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums font-medium text-[#34312F]">
                        {row.densityScore}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <span
                          className={`inline-block px-2 py-0.5 rounded border text-[10px] font-medium ${STATUS_BADGE[row.status]}`}
                        >
                          {STATUS_LABEL[row.status]}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap text-[10px] tracking-wide">
                        <span className={row.inTitle ? 'text-[#2D5F36] font-semibold' : 'text-[#C2B9B0]'}>
                          T
                        </span>
                        <span className="text-[#DFD5CA] mx-1">·</span>
                        <span className={row.inMeta ? 'text-[#2D5F36] font-semibold' : 'text-[#C2B9B0]'}>
                          M
                        </span>
                        <span className="text-[#DFD5CA] mx-1">·</span>
                        <span className={row.inIntro ? 'text-[#2D5F36] font-semibold' : 'text-[#C2B9B0]'}>
                          I
                        </span>
                      </td>
                      <td
                        className="px-4 py-2.5 text-right whitespace-nowrap space-x-2.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() => onQuickEdit(row.article)}
                          className="font-medium text-[#A56572] hover:underline cursor-pointer"
                        >
                          Quick Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenFullEditor(row.article.id)}
                          className="text-[#6B645E] hover:underline cursor-pointer"
                        >
                          Full
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {tableRows.length === 0 && (
                  <tr>
                    <td colSpan={9} className="px-4 py-8 text-center text-[#7B736C]">
                      No articles match the current search or keyword density filters.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="px-4 py-2 bg-[#FAF7F4]/50 border-t border-[#EAE1D8] flex items-center justify-between text-[11px] text-[#8A8078]">
            <span>Placement legend: T = Title · M = Meta Description · I = Intro</span>
            <span className="tabular-nums">
              Showing {tableRows.length} of {report.rows.length}
            </span>
          </div>
        </div>
      )}
    </section>
  );
}
