import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BarChart3,
  Download,
  ExternalLink,
  HelpCircle,
  MessageCircle,
  MousePointerClick,
  RefreshCw,
  Search,
  Star,
  TrendingUp,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  fetchAffiliateClicks,
  fetchAllArticleComments,
  fetchArticleStats,
} from '../../lib/cmsService';
import {
  computeArticleEngagementRows,
  computeDailyClickTrend,
  computePlacementBreakdown,
  computeProductLeaderboard,
  computeQaSummary,
  exportRowsToCsv,
  formatPlacementLabel,
  getTimestampMillis,
} from '../../lib/qaAnalytics';
import type {
  AffiliateClick,
  Article,
  ArticleComment,
  ArticleStat,
  Product,
} from '../../types/cms';
import type { CommentQueueFilter } from './AdminCommentsView';

interface AdminAnalyticsViewProps {
  articles: Article[];
  products: Product[];
  onOpenComments?: (filter?: CommentQueueFilter) => void;
}

type DateRange = 'all' | '30d' | '7d';
type ArticleSort = 'views' | 'clicks' | 'ctr' | 'openQuestions' | 'rating';

function formatClickDate(createdAt: unknown): string {
  const ts = createdAt as { toDate?: () => Date } | undefined;
  if (ts && typeof ts.toDate === 'function') {
    return ts.toDate().toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }
  return 'Recent';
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

export function AdminAnalyticsView({
  articles,
  products,
  onOpenComments,
}: AdminAnalyticsViewProps) {
  const isDark = useIsDarkTheme();
  const [stats, setStats] = useState<ArticleStat[]>([]);
  const [clicks, setClicks] = useState<AffiliateClick[]>([]);
  const [comments, setComments] = useState<ArticleComment[]>([]);
  const [loading, setLoading] = useState(true);
  const [dateRange, setDateRange] = useState<DateRange>('30d');
  const [articleSearch, setArticleSearch] = useState('');
  const [articleSort, setArticleSort] = useState<ArticleSort>('views');

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    try {
      const [statRows, clickRows, commentRows] = await Promise.all([
        fetchArticleStats(),
        fetchAffiliateClicks(),
        fetchAllArticleComments().catch(() => [] as ArticleComment[]),
      ]);
      setStats([...statRows].sort((a, b) => (b.views || 0) - (a.views || 0)));
      setClicks(
        [...clickRows].sort(
          (a, b) => getTimestampMillis(b.createdAt) - getTimestampMillis(a.createdAt)
        )
      );
      setComments(commentRows);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAnalytics();
  }, [loadAnalytics]);

  const cutoffMs = useMemo(() => {
    if (dateRange === 'all') return 0;
    const days = dateRange === '7d' ? 7 : 30;
    return Date.now() - days * 24 * 60 * 60 * 1000;
  }, [dateRange]);

  const filteredClicks = useMemo(() => {
    if (cutoffMs === 0) return clicks;
    return clicks.filter((c) => getTimestampMillis(c.createdAt) >= cutoffMs);
  }, [clicks, cutoffMs]);

  const filteredComments = useMemo(() => {
    if (cutoffMs === 0) return comments;
    return comments.filter((c) => getTimestampMillis(c.createdAt) >= cutoffMs);
  }, [comments, cutoffMs]);

  const qaSummary = useMemo(() => computeQaSummary(comments), [comments]);
  const rangedQaSummary = useMemo(() => computeQaSummary(filteredComments), [filteredComments]);

  const totals = useMemo(() => {
    return stats.reduce(
      (acc, s) => ({
        views: acc.views + (s.views || 0),
        google: acc.google + (s.sourceGoogle || 0),
        pinterest: acc.pinterest + (s.sourcePinterest || 0),
        direct: acc.direct + (s.sourceDirect || 0),
        referral: acc.referral + (s.sourceReferral || 0),
      }),
      { views: 0, google: 0, pinterest: 0, direct: 0, referral: 0 }
    );
  }, [stats]);

  const overallCtrPct = useMemo(() => {
    if (totals.views <= 0) return 0;
    return Math.round((clicks.length / totals.views) * 1000) / 10;
  }, [clicks.length, totals.views]);

  const engagementRows = useMemo(
    () => computeArticleEngagementRows(articles, stats, clicks, comments),
    [articles, stats, clicks, comments]
  );

  const visibleArticleRows = useMemo(() => {
    const q = articleSearch.trim().toLowerCase();
    const list = q
      ? engagementRows.filter((row) =>
          `${row.title} ${row.slug}`.toLowerCase().includes(q)
        )
      : engagementRows;
    return [...list].sort((a, b) => {
      if (articleSort === 'clicks') return b.clicks - a.clicks || b.views - a.views;
      if (articleSort === 'ctr') return b.ctrPct - a.ctrPct || b.clicks - a.clicks;
      if (articleSort === 'openQuestions')
        return b.openQuestions - a.openQuestions || b.views - a.views;
      if (articleSort === 'rating') return b.avgRating - a.avgRating || b.ratedCount - a.ratedCount;
      return b.views - a.views || b.clicks - a.clicks;
    });
  }, [engagementRows, articleSearch, articleSort]);

  const conversionOpportunities = useMemo(() => {
    return engagementRows
      .filter((r) => r.openQuestions > 0 || (r.views >= 10 && r.ctrPct < 2))
      .sort((a, b) => b.openQuestions - a.openQuestions || b.views - a.views)
      .slice(0, 5);
  }, [engagementRows]);

  const productLeaderboard = useMemo(
    () => computeProductLeaderboard(filteredClicks, products),
    [filteredClicks, products]
  );

  const placementBreakdown = useMemo(
    () => computePlacementBreakdown(filteredClicks),
    [filteredClicks]
  );

  const trendDays = dateRange === '7d' ? 7 : dateRange === '30d' ? 30 : 14;
  const dailyTrend = useMemo(
    () => computeDailyClickTrend(clicks, trendDays),
    [clicks, trendDays]
  );

  const sourceSlices = useMemo(
    () =>
      [
        { name: 'Google Search', value: totals.google, color: '#A56572' },
        { name: 'Pinterest', value: totals.pinterest, color: '#C98A7B' },
        { name: 'Direct Visits', value: totals.direct, color: '#8C715B' },
        { name: 'Referral Links', value: totals.referral, color: '#C3B6AA' },
      ].filter((s) => s.value > 0),
    [totals]
  );

  const productMap = useMemo(() => {
    const map = new Map<string, Product>();
    products.forEach((p) => map.set(p.id, p));
    return map;
  }, [products]);

  const gridStroke = isDark ? '#3D3733' : '#EFE8E1';
  const tickFill = isDark ? '#B7AEA6' : '#7B736C';
  const tooltipStyle = {
    backgroundColor: isDark ? '#2B2623' : '#FFFFFF',
    border: `1px solid ${isDark ? '#453E39' : '#EAE1D8'}`,
    borderRadius: '10px',
    fontSize: '12px',
    color: isDark ? '#F3ECE5' : '#34312F',
    boxShadow: '0 8px 24px -12px rgba(49,45,42,0.2)',
  };

  const handleExportEngagementCsv = () => {
    exportRowsToCsv(
      `softlifepicks-engagement-${new Date().toISOString().slice(0, 10)}.csv`,
      [
        'Article',
        'Slug',
        'Views',
        'Affiliate Clicks',
        'CTR %',
        'Google Views',
        'Pinterest Views',
        'Direct Views',
        'Referral Views',
        'Questions',
        'Answered Qs',
        'Open Qs',
        'Thoughts',
        'Avg Rating',
        'Helpful %',
      ],
      visibleArticleRows.map((row) => [
        row.title,
        row.slug,
        row.views,
        row.clicks,
        row.ctrPct,
        row.sourceGoogle,
        row.sourcePinterest,
        row.sourceDirect,
        row.sourceReferral,
        row.questions,
        row.answeredQuestions,
        row.openQuestions,
        row.thoughts,
        row.ratedCount > 0 ? row.avgRating.toFixed(2) : '',
        row.helpfulPct !== null ? row.helpfulPct : '',
      ])
    );
  };

  const handleExportClicksCsv = () => {
    exportRowsToCsv(
      `softlifepicks-clicks-${dateRange}-${new Date().toISOString().slice(0, 10)}.csv`,
      ['Product', 'Article Source', 'Placement', 'Time'],
      filteredClicks.map((click) => {
        const prod = click.productId ? productMap.get(click.productId) : undefined;
        return [
          click.productName || prod?.name || click.productId || click.affiliateLinkId || 'Affiliate Link',
          click.articleSlug || 'Catalog / Home',
          formatPlacementLabel(click.source),
          formatClickDate(click.createdAt),
        ];
      })
    );
  };

  return (
    <div className="space-y-7 max-w-6xl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-serif text-3xl font-semibold text-[#34312F]">
            Engagement &amp; Conversion Analytics
          </h1>
          <p className="text-sm text-[#6B645E] mt-1">
            Track click-through conversion, placement performance, traffic sources, and shopper Q&amp;A health.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-[#DFD5CA] bg-white p-0.5 text-xs">
            {(
              [
                { id: '7d', label: '7D' },
                { id: '30d', label: '30D' },
                { id: 'all', label: 'All Time' },
              ] as Array<{ id: DateRange; label: string }>
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setDateRange(opt.id)}
                className={`px-3 py-1.5 rounded-md font-medium transition-colors cursor-pointer ${
                  dateRange === opt.id
                    ? 'bg-[#34312F] text-white'
                    : 'text-[#5E5751] hover:text-[#34312F]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={loadAnalytics}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white border border-[#DFD5CA] rounded-lg text-xs font-medium text-[#34312F] hover:bg-[#FAF7F4] cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3.5">
        <div className="bg-white border border-[#EAE1D8] rounded-xl p-4">
          <div className="flex items-center justify-between text-[11px] uppercase tracking-wider text-[#7B736C] mb-1.5">
            <span>Total Views</span>
            <BarChart3 className="w-4 h-4 text-[#A56572]" />
          </div>
          <p className="font-serif text-3xl font-semibold text-[#34312F] tabular-nums">
            {totals.views.toLocaleString()}
          </p>
          <p className="text-[11px] text-[#8A8078] mt-0.5">Cumulative readership</p>
        </div>

        <div className="bg-white border border-[#EAE1D8] rounded-xl p-4">
          <div className="flex items-center justify-between text-[11px] uppercase tracking-wider text-[#7B736C] mb-1.5">
            <span>Clicks ({dateRange.toUpperCase()})</span>
            <MousePointerClick className="w-4 h-4 text-[#A56572]" />
          </div>
          <p className="font-serif text-3xl font-semibold text-[#34312F] tabular-nums">
            {filteredClicks.length.toLocaleString()}
          </p>
          <p className="text-[11px] text-[#8A8078] mt-0.5">
            {clicks.length.toLocaleString()} all-time
          </p>
        </div>

        <div className="bg-white border border-[#EAE1D8] rounded-xl p-4">
          <div className="flex items-center justify-between text-[11px] uppercase tracking-wider text-[#7B736C] mb-1.5">
            <span>Overall CTR</span>
            <TrendingUp className="w-4 h-4 text-[#5C8A6B]" />
          </div>
          <p className="font-serif text-3xl font-semibold text-[#34312F] tabular-nums">
            {totals.views > 0 ? `${overallCtrPct}%` : '—'}
          </p>
          <p className="text-[11px] text-[#8A8078] mt-0.5">Outbound clicks / views</p>
        </div>

        <div className="bg-white border border-[#EAE1D8] rounded-xl p-4">
          <div className="flex items-center justify-between text-[11px] uppercase tracking-wider text-[#7B736C] mb-1.5">
            <span>Q&amp;A Answer Rate</span>
            <MessageCircle className="w-4 h-4 text-[#8C715B]" />
          </div>
          <p className="font-serif text-3xl font-semibold text-[#34312F] tabular-nums">
            {qaSummary.totalQuestions > 0 ? `${qaSummary.answerRatePct}%` : '—'}
          </p>
          <p className="text-[11px] text-[#8A8078] mt-0.5 tabular-nums">
            {rangedQaSummary.totalQuestions} Qs in period
          </p>
        </div>

        <button
          type="button"
          onClick={() => onOpenComments?.(qaSummary.unansweredQuestions > 0 ? 'unanswered' : 'all')}
          className={`bg-white border rounded-xl p-4 text-left transition-colors cursor-pointer col-span-2 lg:col-span-1 ${
            qaSummary.unansweredQuestions > 0
              ? 'border-[#D9A7B2] hover:border-[#A56572]'
              : 'border-[#EAE1D8] hover:border-[#C9A98F]'
          }`}
        >
          <div className="flex items-center justify-between text-[11px] uppercase tracking-wider text-[#7B736C] mb-1.5">
            <span>Open Questions</span>
            <HelpCircle className="w-4 h-4 text-[#A56572]" />
          </div>
          <p
            className={`font-serif text-3xl font-semibold tabular-nums ${
              qaSummary.unansweredQuestions > 0 ? 'text-[#A56572]' : 'text-[#34312F]'
            }`}
          >
            {qaSummary.unansweredQuestions}
          </p>
          <p className="text-[11px] text-[#8C715B] mt-0.5">
            {qaSummary.unansweredQuestions > 0 ? 'Click to answer now →' : 'All caught up'}
          </p>
        </button>
      </div>

      {/* Charts Grid: Daily Click Trend + Traffic Sources */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <section className="lg:col-span-7 bg-white border border-[#EAE1D8] rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-serif text-xl font-semibold text-[#34312F]">
                Outbound Affiliate Clicks
              </h2>
              <p className="text-xs text-[#7B736C]">
                Last {trendDays} days of reader click-through intent
              </p>
            </div>
          </div>

          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={dailyTrend} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
                <defs>
                  <linearGradient id="slpClicksFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#A56572" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="#A56572" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fill: tickFill, fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  interval="preserveStartEnd"
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fill: tickFill, fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip contentStyle={tooltipStyle} />
                <Area
                  type="monotone"
                  dataKey="clicks"
                  name="Affiliate Clicks"
                  stroke="#A56572"
                  strokeWidth={2}
                  fill="url(#slpClicksFill)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="lg:col-span-5 bg-white border border-[#EAE1D8] rounded-xl p-6 space-y-4">
          <div>
            <h2 className="font-serif text-xl font-semibold text-[#34312F]">Traffic Sources</h2>
            <p className="text-xs text-[#7B736C]">
              Google + Pinterest share:{' '}
              <span className="font-semibold text-[#34312F]">
                {totals.views > 0
                  ? `${Math.round(((totals.google + totals.pinterest) / totals.views) * 100)}%`
                  : '0%'}
              </span>
            </p>
          </div>

          {sourceSlices.length > 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
              <div className="h-44">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={sourceSlices}
                      dataKey="value"
                      nameKey="name"
                      innerRadius={42}
                      outerRadius={66}
                      paddingAngle={2}
                    >
                      {sourceSlices.map((entry) => (
                        <Cell key={entry.name} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip contentStyle={tooltipStyle} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="space-y-2.5 text-xs">
                {sourceSlices.map((slice) => {
                  const pct =
                    totals.views > 0 ? Math.round((slice.value / totals.views) * 100) : 0;
                  return (
                    <div key={slice.name} className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-2 text-[#4A4643]">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: slice.color }}
                        />
                        <span>{slice.name}</span>
                      </span>
                      <span className="font-medium text-[#34312F] tabular-nums">
                        {pct}%
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="h-44 flex items-center justify-center text-xs text-[#7B736C]">
              Traffic attribution will appear as readers visit published articles.
            </div>
          )}
        </section>
      </div>

      {/* Placement Performance + Top Shopper Topics */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <section className="lg:col-span-7 bg-white border border-[#EAE1D8] rounded-xl p-6 space-y-4">
          <div>
            <h2 className="font-serif text-xl font-semibold text-[#34312F]">
              Converting Placements
            </h2>
            <p className="text-xs text-[#7B736C]">
              Which buttons and surfaces turn browsers into store visitors ({dateRange.toUpperCase()})
            </p>
          </div>

          {placementBreakdown.length > 0 ? (
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={placementBreakdown.slice(0, 6)}
                  layout="vertical"
                  margin={{ top: 4, right: 16, left: 20, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} horizontal={false} />
                  <XAxis
                    type="number"
                    allowDecimals={false}
                    tick={{ fill: tickFill, fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    type="category"
                    dataKey="label"
                    width={136}
                    tick={{ fill: tickFill, fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip contentStyle={tooltipStyle} />
                  <Bar dataKey="clicks" name="Clicks" fill="#8C715B" radius={[0, 6, 6, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="h-44 flex items-center justify-center text-xs text-[#7B736C]">
              No outbound placement events in this period yet.
            </div>
          )}
        </section>

        <section className="lg:col-span-5 bg-white border border-[#EAE1D8] rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-serif text-xl font-semibold text-[#34312F]">
                Top Asked Topics
              </h2>
              <p className="text-xs text-[#7B736C]">
                Common buyer questions across reviews
              </p>
            </div>
            {onOpenComments && (
              <button
                type="button"
                onClick={() => onOpenComments('unanswered')}
                className="text-xs font-medium text-[#A56572] hover:underline cursor-pointer shrink-0"
              >
                Open Q&amp;A
              </button>
            )}
          </div>

          {qaSummary.topicBreakdown.length > 0 ? (
            <div className="space-y-3">
              {qaSummary.topicBreakdown.slice(0, 6).map((t) => {
                const maxCount = qaSummary.topicBreakdown[0]?.count || 1;
                const widthPct = Math.round((t.count / maxCount) * 100);
                return (
                  <div key={t.topic} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-[#34312F]">{t.topic}</span>
                      <span className="text-[#6B645E] tabular-nums">
                        {t.count} total
                        {t.openQuestions > 0 && (
                          <span className="text-[#A56572] font-semibold">
                            {' '}· {t.openQuestions} open
                          </span>
                        )}
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-[#F5EFEA] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#A56572]"
                        style={{ width: `${Math.max(6, widthPct)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="h-44 flex items-center justify-center text-xs text-[#7B736C] text-center">
              Topics like Fit &amp; Sizing, Quality, and Everyday Use will appear as readers post Q&amp;As.
            </div>
          )}
        </section>
      </div>

      {/* Conversion Opportunities Callout */}
      {conversionOpportunities.length > 0 && (
        <section className="bg-[#FBF6F3] border border-[#E6D4CB] rounded-xl p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-[#A56572]" />
              <h2 className="font-serif text-lg font-semibold text-[#34312F]">
                Conversion Opportunities
              </h2>
            </div>
            <span className="text-xs text-[#6B645E]">
              High-interest posts with unanswered shopper questions or room to lift CTR
            </span>
          </div>
          <div className="divide-y divide-[#EFE3DC]">
            {conversionOpportunities.map((item) => (
              <div
                key={item.articleId}
                className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-medium text-[#34312F] truncate">{item.title}</p>
                  <p className="text-[#7B736C] tabular-nums">
                    {item.views.toLocaleString()} views · {item.clicks} clicks ({item.ctrPct}% CTR)
                    {item.openQuestions > 0 && (
                      <span className="text-[#A56572] font-semibold">
                        {' '}· {item.openQuestions} open shopper {item.openQuestions === 1 ? 'question' : 'questions'}
                      </span>
                    )}
                  </p>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  {item.openQuestions > 0 && onOpenComments && (
                    <button
                      type="button"
                      onClick={() => onOpenComments('unanswered')}
                      className="font-medium text-[#A56572] hover:underline cursor-pointer"
                    >
                      Answer Q&amp;A
                    </button>
                  )}
                  {item.slug && (
                    <a
                      href={`/reviews/${item.slug}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[#5E5751] hover:text-[#34312F]"
                    >
                      <span>View</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Article Performance & Conversion Table */}
      <section className="bg-white border border-[#EAE1D8] rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-[#EFE8E1] flex flex-col md:flex-row md:items-center justify-between gap-3">
          <h2 className="font-serif text-xl font-semibold text-[#34312F]">
            Article Conversion &amp; Engagement
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#8A8078] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={articleSearch}
                onChange={(e) => setArticleSearch(e.target.value)}
                placeholder="Filter articles..."
                className="pl-8 pr-3 py-1.5 bg-[#FAF7F4] border border-[#DFD5CA] rounded-lg text-xs text-[#34312F] focus:outline-none focus:border-[#A56572]"
              />
            </div>
            <select
              value={articleSort}
              onChange={(e) => setArticleSort(e.target.value as ArticleSort)}
              aria-label="Sort articles"
              className="px-3 py-1.5 bg-[#FAF7F4] border border-[#DFD5CA] rounded-lg text-xs text-[#34312F]"
            >
              <option value="views">Sort: Most Views</option>
              <option value="clicks">Sort: Most Clicks</option>
              <option value="ctr">Sort: Highest CTR</option>
              <option value="openQuestions">Sort: Open Q&amp;As</option>
              <option value="rating">Sort: Highest Rated</option>
            </select>
            <button
              type="button"
              onClick={handleExportEngagementCsv}
              disabled={visibleArticleRows.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-[#DFD5CA] rounded-lg text-xs font-medium text-[#34312F] hover:bg-[#FAF7F4] disabled:opacity-50 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>CSV</span>
            </button>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-[#FAF7F4] border-b border-[#EAE1D8] text-xs uppercase tracking-wider text-[#7B736C]">
              <tr>
                <th className="text-left px-5 py-3 font-medium">Article</th>
                <th className="text-right px-4 py-3 font-medium">Views</th>
                <th className="text-right px-4 py-3 font-medium">Clicks</th>
                <th className="text-right px-4 py-3 font-medium">CTR</th>
                <th className="text-right px-4 py-3 font-medium">Q&amp;A</th>
                <th className="text-right px-4 py-3 font-medium">Rating</th>
                <th className="text-right px-5 py-3 font-medium">Helpful</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F3ECE6]">
              {visibleArticleRows.slice(0, 25).map((row) => (
                <tr key={row.articleId} className="hover:bg-[#FAF7F4]/60">
                  <td className="px-5 py-3 max-w-sm">
                    <p className="font-medium text-[#34312F] line-clamp-1">{row.title}</p>
                    {row.slug && (
                      <p className="text-[11px] font-mono text-[#8C715B] truncate">/{row.slug}</p>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right font-semibold text-[#34312F] tabular-nums">
                    {row.views.toLocaleString()}
                  </td>
                  <td className="px-4 py-3 text-right text-xs text-[#34312F] tabular-nums">
                    {row.clicks.toLocaleString()}
                  </td>
                  <td className="px-4 py-3 text-right text-xs tabular-nums">
                    <span
                      className={`px-2 py-0.5 rounded-full font-medium ${
                        row.ctrPct >= 5
                          ? 'bg-[#F4F8F4] text-[#2D5F36]'
                          : 'text-[#5E5751]'
                      }`}
                    >
                      {row.views > 0 ? `${row.ctrPct}%` : '—'}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right text-xs tabular-nums">
                    {row.questions > 0 ? (
                      <span className="inline-flex items-center gap-1 justify-end">
                        <span className="text-[#34312F] font-medium">
                          {row.answeredQuestions}/{row.questions}
                        </span>
                        {row.openQuestions > 0 && (
                          <span className="text-[#A56572] font-semibold">
                            ({row.openQuestions} open)
                          </span>
                        )}
                      </span>
                    ) : (
                      <span className="text-[#9A9088]">—</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right text-xs tabular-nums">
                    {row.ratedCount > 0 ? (
                      <span className="inline-flex items-center gap-1 justify-end text-[#34312F] font-medium">
                        <Star className="w-3 h-3 fill-[#A56572] text-[#A56572]" />
                        <span>{row.avgRating.toFixed(1)}</span>
                      </span>
                    ) : (
                      <span className="text-[#9A9088]">—</span>
                    )}
                  </td>
                  <td className="px-5 py-3 text-right text-xs text-[#5E5751] tabular-nums">
                    {row.helpfulPct !== null ? `${row.helpfulPct}%` : '—'}
                  </td>
                </tr>
              ))}
              {visibleArticleRows.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-5 py-8 text-center text-sm text-[#7B736C]">
                    Article view, click, and Q&amp;A engagement metrics will appear as readers interact.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Product Conversion Leaderboard */}
      <section className="bg-white border border-[#EAE1D8] rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-[#EFE8E1]">
          <h2 className="font-serif text-xl font-semibold text-[#34312F]">
            Top Converting Products ({dateRange.toUpperCase()})
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-[#FAF7F4] border-b border-[#EAE1D8] text-xs uppercase tracking-wider text-[#7B736C]">
              <tr>
                <th className="text-left px-5 py-3 font-medium">Product</th>
                <th className="text-right px-4 py-3 font-medium">Outbound Clicks</th>
                <th className="text-right px-4 py-3 font-medium">Review Sources</th>
                <th className="text-left px-5 py-3 font-medium">Top Placement</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F3ECE6]">
              {productLeaderboard.map((row) => (
                <tr key={row.key} className="hover:bg-[#FAF7F4]/60">
                  <td className="px-5 py-3 text-xs font-medium text-[#34312F]">{row.name}</td>
                  <td className="px-4 py-3 text-right font-semibold text-[#34312F] tabular-nums">
                    {row.clicks}
                  </td>
                  <td className="px-4 py-3 text-right text-xs text-[#5E5751] tabular-nums">
                    {row.articleCount}
                  </td>
                  <td className="px-5 py-3 text-xs text-[#6B645E]">{row.topPlacement}</td>
                </tr>
              ))}
              {productLeaderboard.length === 0 && (
                <tr>
                  <td colSpan={4} className="px-5 py-8 text-center text-sm text-[#7B736C]">
                    No product click events recorded in this date range.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Recent Affiliate Clicks */}
      <section className="bg-white border border-[#EAE1D8] rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-[#EFE8E1] flex items-center justify-between gap-3">
          <h2 className="font-serif text-xl font-semibold text-[#34312F]">
            Recent Affiliate Click Events
          </h2>
          <button
            type="button"
            onClick={handleExportClicksCsv}
            disabled={filteredClicks.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-[#DFD5CA] rounded-lg text-xs font-medium text-[#34312F] hover:bg-[#FAF7F4] disabled:opacity-50 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-[#FAF7F4] border-b border-[#EAE1D8] text-xs uppercase tracking-wider text-[#7B736C]">
              <tr>
                <th className="text-left px-5 py-3 font-medium">Product</th>
                <th className="text-left px-4 py-3 font-medium">Article Source</th>
                <th className="text-left px-4 py-3 font-medium">Placement</th>
                <th className="text-right px-5 py-3 font-medium">Time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F3ECE6]">
              {filteredClicks.slice(0, 25).map((click) => {
                const prod = click.productId ? productMap.get(click.productId) : undefined;
                return (
                  <tr key={click.id} className="hover:bg-[#FAF7F4]/60">
                    <td className="px-5 py-3 text-xs font-medium text-[#34312F]">
                      {click.productName ||
                        prod?.name ||
                        click.productId ||
                        click.affiliateLinkId ||
                        'Affiliate Link'}
                    </td>
                    <td className="px-4 py-3 text-xs font-mono text-[#8C715B]">
                      {click.articleSlug ? `/${click.articleSlug}` : 'Catalog / Home'}
                    </td>
                    <td className="px-4 py-3 text-xs text-[#5E5751]">
                      <span className="px-2 py-0.5 rounded-full bg-[#FAF7F4] border border-[#EAE1D8]">
                        {formatPlacementLabel(click.source)}
                      </span>
                    </td>
                    <td className="px-5 py-3 text-right text-xs text-[#7B736C] tabular-nums">
                      {formatClickDate(click.createdAt)}
                    </td>
                  </tr>
                );
              })}
              {filteredClicks.length === 0 && (
                <tr>
                  <td colSpan={4} className="px-5 py-8 text-center text-sm text-[#7B736C]">
                    No affiliate product click events recorded in this period.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
