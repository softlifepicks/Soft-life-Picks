import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowUpDown,
  BarChart3,
  BookOpen,
  Eye,
  FileText,
  MessageSquare,
  MousePointerClick,
  RefreshCw,
  Search,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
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
import { isProductReviewArticle } from '../../lib/articleKind';
import type {
  AffiliateClick,
  Article,
  ArticleComment,
  ArticleStat,
  PublicAuthor,
} from '../../types/cms';
import { EditorialImage } from '../EditorialImage';

interface AuthorPerformanceTabProps {
  authors: PublicAuthor[];
  articles: Article[];
  onEditAuthor?: (author: PublicAuthor) => void;
  onAssignPosts?: (author: PublicAuthor) => void;
}

type SortKey = 'views' | 'engagement' | 'reviews' | 'blog' | 'clicks' | 'name';
type ChartMetric = 'combined' | 'engagement' | 'reviews';

interface AuthorMetricsRow {
  key: string;
  authorId: string;
  displayName: string;
  roleLabel: string;
  avatarUrl: string;
  isFromDirectory: boolean;
  directoryRecord?: PublicAuthor;
  reviewCount: number;
  blogCount: number;
  totalPosts: number;
  views: number;
  avgViewsPerPost: number;
  affiliateClicks: number;
  approvedComments: number;
  totalEngagements: number;
  engagementRate: number | null; // null when views === 0
  topArticleTitle: string;
  topArticleViews: number;
}

interface AuthorChartDatum extends AuthorMetricsRow {
  shortName: string;
  engagementNumeric: number;
}

function formatRate(rate: number | null): string {
  if (rate === null || Number.isNaN(rate)) return '—';
  return `${rate.toFixed(rate >= 10 ? 1 : 2)}%`;
}

function formatCompactViews(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1).replace(/\.0$/, '')}k`;
  return String(Math.round(value));
}

function getShortAuthorLabel(name: string): string {
  const trimmed = name.trim();
  if (trimmed.length <= 13) return trimmed;
  const parts = trimmed.split(/\s+/);
  if (parts.length >= 2) {
    const candidate = `${parts[0]} ${parts[parts.length - 1].charAt(0)}.`;
    if (candidate.length <= 14) return candidate;
  }
  return `${trimmed.slice(0, 11)}…`;
}

function useIsDarkTheme(): boolean {
  const [isDark, setIsDark] = useState(() =>
    typeof document !== 'undefined' && document.documentElement.classList.contains('dark')
  );

  useEffect(() => {
    const root = document.documentElement;
    const sync = () => setIsDark(root.classList.contains('dark'));
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(root, { attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  }, []);

  return isDark;
}

interface AuthorTooltipProps {
  active?: boolean;
  payload?: Array<{ payload: AuthorChartDatum }>;
}

function AuthorChartTooltip({ active, payload }: AuthorTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const item = payload[0].payload;

  return (
    <div className="rounded-xl bg-[#FFFDFA] border border-[#EAE1D8] px-3.5 py-3 shadow-lg min-w-[196px]">
      <div className="flex items-center gap-2.5 pb-2 mb-2 border-b border-[#F0E8E0]">
        <div className="w-7 h-7 rounded-full overflow-hidden border border-[#E7DFD7] bg-[#F4E8E5] text-[#A56572] font-serif text-xs font-semibold flex items-center justify-center shrink-0">
          {item.avatarUrl ? (
            <EditorialImage
              src={item.avatarUrl}
              alt={item.displayName}
              fallbackTitle={item.displayName}
              className="w-full h-full object-cover"
            />
          ) : (
            <span>{item.displayName.charAt(0).toUpperCase()}</span>
          )}
        </div>
        <div className="min-w-0">
          <p className="text-xs font-semibold text-[#34312F] truncate">{item.displayName}</p>
          <p className="text-[10px] text-[#7B736C] truncate">{item.roleLabel}</p>
        </div>
      </div>

      <div className="space-y-1.5 text-[11px]">
        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 text-[#6B645E]">
            <span className="w-2 h-2 rounded-full bg-[#A56572]" />
            Total Views
          </span>
          <span className="font-semibold text-[#34312F] tabular-nums">
            {item.views.toLocaleString()}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 text-[#6B645E]">
            <span className="w-2 h-2 rounded-full bg-[#C3A68D]" />
            Reviews
          </span>
          <span className="font-semibold text-[#34312F] tabular-nums">
            {item.reviewCount}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 text-[#6B645E]">
            <span className="w-2 h-2 rounded-full bg-[#8C715B]" />
            Engagement Rate
          </span>
          <span className="font-semibold text-[#34312F] tabular-nums">
            {formatRate(item.engagementRate)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4 pt-1 border-t border-[#F0E8E0] text-[#7B736C]">
          <span>Blog Posts</span>
          <span className="tabular-nums">{item.blogCount}</span>
        </div>
      </div>
    </div>
  );
}

export function AuthorPerformanceTab({
  authors,
  articles,
  onEditAuthor,
  onAssignPosts,
}: AuthorPerformanceTabProps) {
  const [stats, setStats] = useState<ArticleStat[]>([]);
  const [clicks, setClicks] = useState<AffiliateClick[]>([]);
  const [comments, setComments] = useState<ArticleComment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<SortKey>('views');
  const [chartMetric, setChartMetric] = useState<ChartMetric>('combined');
  const isDark = useIsDarkTheme();

  const loadPerformance = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [statRows, clickRows, commentRows] = await Promise.all([
        fetchArticleStats(),
        fetchAffiliateClicks(),
        fetchAllArticleComments(),
      ]);
      setStats(statRows);
      setClicks(clickRows);
      setComments(commentRows);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to load author performance metrics.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadPerformance();
  }, [loadPerformance]);

  const rows = useMemo<AuthorMetricsRow[]>(() => {
    // Index stats, clicks, and approved comments by articleId and slug
    const viewsById = new Map<string, number>();
    const viewsBySlug = new Map<string, number>();
    for (const s of stats) {
      const v = s.views || 0;
      if (s.articleId) viewsById.set(s.articleId, (viewsById.get(s.articleId) || 0) + v);
      if (s.slug) viewsBySlug.set(s.slug, (viewsBySlug.get(s.slug) || 0) + v);
    }

    const clicksById = new Map<string, number>();
    const clicksBySlug = new Map<string, number>();
    for (const c of clicks) {
      if (c.articleId) clicksById.set(c.articleId, (clicksById.get(c.articleId) || 0) + 1);
      else if (c.articleSlug) {
        clicksBySlug.set(c.articleSlug, (clicksBySlug.get(c.articleSlug) || 0) + 1);
      }
    }

    const commentsById = new Map<string, number>();
    const commentsBySlug = new Map<string, number>();
    for (const cm of comments) {
      if (cm.status !== 'approved') continue;
      if (cm.articleId) {
        commentsById.set(cm.articleId, (commentsById.get(cm.articleId) || 0) + 1);
      } else if (cm.articleSlug) {
        commentsBySlug.set(cm.articleSlug, (commentsBySlug.get(cm.articleSlug) || 0) + 1);
      }
    }

    // Group managed authors and any legacy article bylines
    const directoryById = new Map<string, PublicAuthor>();
    const directoryByName = new Map<string, PublicAuthor>();
    const groupedArticles = new Map<string, { meta: AuthorMetricsRow; items: Article[] }>();

    for (const author of authors) {
      directoryById.set(author.id, author);
      if (author.displayName?.trim()) {
        directoryByName.set(author.displayName.trim().toLowerCase(), author);
      }
      groupedArticles.set(author.id, {
        meta: {
          key: author.id,
          authorId: author.id,
          displayName: author.displayName,
          roleLabel: author.roleLabel || 'Editorial Contributor',
          avatarUrl: author.avatarUrl || '',
          isFromDirectory: true,
          directoryRecord: author,
          reviewCount: 0,
          blogCount: 0,
          totalPosts: 0,
          views: 0,
          avgViewsPerPost: 0,
          affiliateClicks: 0,
          approvedComments: 0,
          totalEngagements: 0,
          engagementRate: null,
          topArticleTitle: '',
          topArticleViews: 0,
        },
        items: [],
      });
    }

    for (const art of articles) {
      const cleanId = (art.authorId || '').trim();
      const cleanName = (art.authorName || '').trim();
      let bucketKey = '';

      if (cleanId && directoryById.has(cleanId)) {
        bucketKey = cleanId;
      } else if (cleanName && directoryByName.has(cleanName.toLowerCase())) {
        bucketKey = directoryByName.get(cleanName.toLowerCase())!.id;
      } else {
        bucketKey = cleanId || `name:${(cleanName || 'editorial-team').toLowerCase()}`;
        if (!groupedArticles.has(bucketKey)) {
          groupedArticles.set(bucketKey, {
            meta: {
              key: bucketKey,
              authorId: cleanId,
              displayName: cleanName || 'SoftLifePicks Editorial',
              roleLabel: 'Unlinked Byline',
              avatarUrl: (art.authorAvatar || '').trim(),
              isFromDirectory: false,
              reviewCount: 0,
              blogCount: 0,
              totalPosts: 0,
              views: 0,
              avgViewsPerPost: 0,
              affiliateClicks: 0,
              approvedComments: 0,
              totalEngagements: 0,
              engagementRate: null,
              topArticleTitle: '',
              topArticleViews: 0,
            },
            items: [],
          });
        }
      }

      groupedArticles.get(bucketKey)!.items.push(art);
    }

    const result: AuthorMetricsRow[] = [];
    for (const { meta, items } of groupedArticles.values()) {
      let views = 0;
      let affiliateClicks = 0;
      let approvedComments = 0;
      let reviewCount = 0;
      let blogCount = 0;
      let topTitle = '';
      let topViews = -1;

      for (const art of items) {
        const isReview = isProductReviewArticle(art);
        if (isReview) reviewCount += 1;
        else blogCount += 1;

        const artViews =
          viewsById.get(art.id) ?? (art.slug ? viewsBySlug.get(art.slug) : undefined) ?? 0;
        const artClicks =
          (clicksById.get(art.id) || 0) +
          (art.slug && !clicksById.has(art.id) ? clicksBySlug.get(art.slug) || 0 : 0);
        const artComments =
          (commentsById.get(art.id) || 0) +
          (art.slug && !commentsById.has(art.id) ? commentsBySlug.get(art.slug) || 0 : 0);

        views += artViews;
        affiliateClicks += artClicks;
        approvedComments += artComments;

        if (artViews > topViews || (topTitle === '' && art.title)) {
          topViews = artViews;
          topTitle = art.title;
        }
      }

      const totalPosts = items.length;
      const totalEngagements = affiliateClicks + approvedComments;
      result.push({
        ...meta,
        reviewCount,
        blogCount,
        totalPosts,
        views,
        avgViewsPerPost: totalPosts > 0 ? Math.round(views / totalPosts) : 0,
        affiliateClicks,
        approvedComments,
        totalEngagements,
        engagementRate: views > 0 ? (totalEngagements / views) * 100 : null,
        topArticleTitle: topTitle,
        topArticleViews: Math.max(0, topViews),
      });
    }

    return result;
  }, [authors, articles, stats, clicks, comments]);

  const totals = useMemo(() => {
    const totalViews = rows.reduce((sum, r) => sum + r.views, 0);
    const totalClicks = rows.reduce((sum, r) => sum + r.affiliateClicks, 0);
    const totalComments = rows.reduce((sum, r) => sum + r.approvedComments, 0);
    const totalEngagements = totalClicks + totalComments;
    const totalReviews = rows.reduce((sum, r) => sum + r.reviewCount, 0);
    const avgEngagement = totalViews > 0 ? (totalEngagements / totalViews) * 100 : null;
    const topAuthor = [...rows].sort((a, b) => b.views - a.views)[0] || null;
    return {
      totalViews,
      totalClicks,
      totalComments,
      totalEngagements,
      totalReviews,
      avgEngagement,
      topAuthor: topAuthor && topAuthor.views > 0 ? topAuthor : null,
    };
  }, [rows]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = rows.filter((r) => {
      if (!q) return true;
      return (
        r.displayName.toLowerCase().includes(q) ||
        r.roleLabel.toLowerCase().includes(q) ||
        r.topArticleTitle.toLowerCase().includes(q)
      );
    });
    return [...list].sort((a, b) => {
      if (sortBy === 'name') return a.displayName.localeCompare(b.displayName);
      if (sortBy === 'engagement') {
        const diff = (b.engagementRate ?? -1) - (a.engagementRate ?? -1);
        return diff !== 0 ? diff : b.views - a.views;
      }
      if (sortBy === 'reviews') {
        const diff = b.reviewCount - a.reviewCount;
        return diff !== 0 ? diff : b.views - a.views;
      }
      if (sortBy === 'blog') {
        const diff = b.blogCount - a.blogCount;
        return diff !== 0 ? diff : b.views - a.views;
      }
      if (sortBy === 'clicks') {
        const diff = b.totalEngagements - a.totalEngagements;
        return diff !== 0 ? diff : b.views - a.views;
      }
      const diff = b.views - a.views;
      return diff !== 0 ? diff : b.reviewCount - a.reviewCount;
    });
  }, [rows, search, sortBy]);

  const chartData = useMemo<AuthorChartDatum[]>(() => {
    const ranked = [...rows].sort((a, b) => {
      if (chartMetric === 'engagement') {
        const diff = (b.engagementRate ?? -1) - (a.engagementRate ?? -1);
        return diff !== 0 ? diff : b.views - a.views;
      }
      if (chartMetric === 'reviews') {
        const diff = b.reviewCount - a.reviewCount;
        return diff !== 0 ? diff : b.views - a.views;
      }
      const diff = b.views - a.views;
      return diff !== 0 ? diff : b.reviewCount - a.reviewCount;
    });
    return ranked.slice(0, 8).map((row) => ({
      ...row,
      shortName: getShortAuthorLabel(row.displayName),
      engagementNumeric: row.engagementRate !== null ? Number(row.engagementRate.toFixed(2)) : 0,
    }));
  }, [rows, chartMetric]);

  const chartColors = useMemo(
    () => ({
      grid: isDark ? '#352D29' : '#EAE1D8',
      axisText: isDark ? '#C7BBB1' : '#6B645E',
      cursor: isDark ? 'rgba(201, 169, 143, 0.10)' : 'rgba(165, 101, 114, 0.06)',
      viewsBar: isDark ? '#C98291' : '#A56572',
      reviewsBar: isDark ? '#D1B396' : '#C3A68D',
      engagementBar: isDark ? '#B89B82' : '#8C715B',
    }),
    [isDark]
  );

  const hasChartValues = useMemo(
    () => chartData.some((d) => d.views > 0 || d.reviewCount > 0 || d.engagementNumeric > 0),
    [chartData]
  );

  return (
    <div className="space-y-6">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-serif text-xl font-semibold text-[#34312F]">
            Performance Overview
          </h2>
          <p className="text-xs text-[#6B645E] mt-0.5">
            Total views, engagement rate, affiliate clicks, approved comments, and review count per author.
          </p>
        </div>

        <button
          type="button"
          onClick={loadPerformance}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#FFFDFA] border border-[#DFD5CA] hover:border-[#A56572] rounded-full text-xs font-medium text-[#34312F] transition-colors disabled:opacity-60 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>{loading ? 'Refreshing...' : 'Refresh Metrics'}</span>
        </button>
      </div>

      {error && (
        <div className="px-4 py-3 rounded-xl bg-[#FDF2F2] border border-[#F1D5D5] text-xs text-[#9E3535] flex items-center justify-between gap-3">
          <span>{error}</span>
          <button
            type="button"
            onClick={loadPerformance}
            className="font-medium underline underline-offset-2 cursor-pointer shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      {/* KPI Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#FFFDFA] border border-[#EAE1D8] rounded-2xl p-5">
          <div className="flex items-center justify-between text-xs text-[#7B736C] mb-2">
            <span>Total Author Views</span>
            <Eye className="w-4 h-4 text-[#A56572]" />
          </div>
          <p className="font-serif text-3xl font-semibold text-[#34312F] tabular-nums">
            {loading ? '…' : totals.totalViews.toLocaleString()}
          </p>
          <p className="text-[11px] text-[#7B736C] mt-1 tabular-nums">
            Across {articles.length} {articles.length === 1 ? 'post' : 'posts'}
          </p>
        </div>

        <div className="bg-[#FFFDFA] border border-[#EAE1D8] rounded-2xl p-5">
          <div className="flex items-center justify-between text-xs text-[#7B736C] mb-2">
            <span>Avg. Engagement Rate</span>
            <TrendingUp className="w-4 h-4 text-[#A56572]" />
          </div>
          <p className="font-serif text-3xl font-semibold text-[#34312F] tabular-nums">
            {loading ? '…' : formatRate(totals.avgEngagement)}
          </p>
          <p className="text-[11px] text-[#7B736C] mt-1 tabular-nums">
            {totals.totalClicks} clicks · {totals.totalComments} comments
          </p>
        </div>

        <div className="bg-[#FFFDFA] border border-[#EAE1D8] rounded-2xl p-5">
          <div className="flex items-center justify-between text-xs text-[#7B736C] mb-2">
            <span>Total Reviews Published</span>
            <FileText className="w-4 h-4 text-[#A56572]" />
          </div>
          <p className="font-serif text-3xl font-semibold text-[#34312F] tabular-nums">
            {loading ? '…' : totals.totalReviews.toLocaleString()}
          </p>
          <p className="text-[11px] text-[#7B736C] mt-1 tabular-nums">
            {rows.filter((r) => r.reviewCount > 0).length} active reviewers
          </p>
        </div>

        <div className="bg-[#FFFDFA] border border-[#EAE1D8] rounded-2xl p-5">
          <div className="flex items-center justify-between text-xs text-[#7B736C] mb-2">
            <span>Top Performing Author</span>
            <Sparkles className="w-4 h-4 text-[#A56572]" />
          </div>
          {loading ? (
            <p className="font-serif text-3xl font-semibold text-[#34312F]">…</p>
          ) : totals.topAuthor ? (
            <>
              <p className="font-serif text-xl font-semibold text-[#34312F] truncate leading-snug">
                {totals.topAuthor.displayName}
              </p>
              <p className="text-[11px] text-[#7B736C] mt-1 tabular-nums">
                {totals.topAuthor.views.toLocaleString()} views ·{' '}
                {formatRate(totals.topAuthor.engagementRate)} eng.
              </p>
            </>
          ) : (
            <>
              <p className="font-serif text-xl font-semibold text-[#7B736C]">No views yet</p>
              <p className="text-[11px] text-[#7B736C] mt-1">
                Views appear as visitors read articles.
              </p>
            </>
          )}
        </div>
      </div>

      {/* Top Writers Recharts Graph */}
      {rows.length > 0 && (
        <div className="bg-[#FFFDFA] border border-[#EAE1D8] rounded-2xl p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-start sm:items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-[#A56572]" />
                <h3 className="font-serif text-lg font-semibold text-[#34312F]">
                  Top Writers Performance
                </h3>
              </div>
              <p className="text-[11px] text-[#7B736C] mt-0.5">
                {chartMetric === 'combined'
                  ? 'Comparing total reader views and published reviews across top contributors.'
                  : chartMetric === 'engagement'
                  ? 'Ranking top contributors by tracked reader engagement rate.'
                  : 'Ranking top contributors by number of published product reviews.'}
              </p>
            </div>

            <div
              className="inline-flex items-center p-1 rounded-full bg-[#F4ECE7] border border-[#E8DDD4]"
              role="group"
              aria-label="Chart metric"
            >
              {(
                [
                  { id: 'combined', label: 'Views & Reviews' },
                  { id: 'engagement', label: 'Engagement %' },
                  { id: 'reviews', label: 'Reviews' },
                ] as const
              ).map((option) => (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => setChartMetric(option.id)}
                  className={`px-3 py-1 rounded-full text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    chartMetric === option.id
                      ? 'bg-[#FFFDFA] text-[#34312F] matte-shadow-xs'
                      : 'text-[#6B645E] hover:text-[#34312F]'
                  }`}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>

          {/* Inline Legend */}
          <div className="flex flex-wrap items-center gap-4 text-[11px] text-[#5E5751]">
            {chartMetric === 'combined' && (
              <>
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="w-2.5 h-2.5 rounded-sm shrink-0"
                    style={{ backgroundColor: chartColors.viewsBar }}
                  />
                  Total Views (left axis)
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="w-2.5 h-2.5 rounded-sm shrink-0"
                    style={{ backgroundColor: chartColors.reviewsBar }}
                  />
                  Review Count (right axis)
                </span>
              </>
            )}
            {chartMetric === 'engagement' && (
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="w-2.5 h-2.5 rounded-sm shrink-0"
                  style={{ backgroundColor: chartColors.engagementBar }}
                />
                Engagement Rate (%)
              </span>
            )}
            {chartMetric === 'reviews' && (
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="w-2.5 h-2.5 rounded-sm shrink-0"
                  style={{ backgroundColor: chartColors.reviewsBar }}
                />
                Published Reviews
              </span>
            )}
          </div>

          {loading ? (
            <div className="h-[300px] rounded-xl bg-[#FAF7F4] border border-[#F0E8E0] animate-pulse flex items-center justify-center text-xs text-[#7B736C]">
              Loading writer metrics…
            </div>
          ) : (
            <div className="w-full h-[300px] min-w-0">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  key={chartMetric}
                  data={chartData}
                  margin={{
                    top: 10,
                    right: chartMetric === 'combined' ? 12 : 16,
                    left: 0,
                    bottom: 8,
                  }}
                  barGap={6}
                  barCategoryGap="24%"
                >
                  <CartesianGrid
                    vertical={false}
                    stroke={chartColors.grid}
                    strokeDasharray="3 4"
                  />
                  <XAxis
                    dataKey="shortName"
                    axisLine={{ stroke: chartColors.grid }}
                    tickLine={false}
                    tick={{ fill: chartColors.axisText, fontSize: 11 }}
                    interval={0}
                    height={36}
                  />

                  {chartMetric === 'combined' ? (
                    <>
                      <YAxis
                        yAxisId="views"
                        axisLine={false}
                        tickLine={false}
                        tick={{ fill: chartColors.axisText, fontSize: 11 }}
                        tickFormatter={formatCompactViews}
                        allowDecimals={false}
                        width={42}
                      />
                      <YAxis
                        yAxisId="reviews"
                        orientation="right"
                        axisLine={false}
                        tickLine={false}
                        tick={{ fill: chartColors.axisText, fontSize: 11 }}
                        allowDecimals={false}
                        width={36}
                      />
                    </>
                  ) : chartMetric === 'engagement' ? (
                    <YAxis
                      axisLine={false}
                      tickLine={false}
                      tick={{ fill: chartColors.axisText, fontSize: 11 }}
                      tickFormatter={(v: number) => `${v}%`}
                      width={44}
                    />
                  ) : (
                    <YAxis
                      axisLine={false}
                      tickLine={false}
                      tick={{ fill: chartColors.axisText, fontSize: 11 }}
                      allowDecimals={false}
                      width={36}
                    />
                  )}

                  <Tooltip
                    cursor={{ fill: chartColors.cursor, radius: 8 }}
                    content={<AuthorChartTooltip />}
                  />

                  {chartMetric === 'combined' && (
                    <>
                      <Bar
                        yAxisId="views"
                        dataKey="views"
                        name="Total Views"
                        fill={chartColors.viewsBar}
                        radius={[6, 6, 0, 0]}
                        maxBarSize={34}
                        animationDuration={550}
                      />
                      <Bar
                        yAxisId="reviews"
                        dataKey="reviewCount"
                        name="Review Count"
                        fill={chartColors.reviewsBar}
                        radius={[6, 6, 0, 0]}
                        maxBarSize={34}
                        animationDuration={650}
                      />
                    </>
                  )}

                  {chartMetric === 'engagement' && (
                    <Bar
                      dataKey="engagementNumeric"
                      name="Engagement Rate"
                      fill={chartColors.engagementBar}
                      radius={[6, 6, 0, 0]}
                      maxBarSize={44}
                      animationDuration={550}
                    />
                  )}

                  {chartMetric === 'reviews' && (
                    <Bar
                      dataKey="reviewCount"
                      name="Review Count"
                      fill={chartColors.reviewsBar}
                      radius={[6, 6, 0, 0]}
                      maxBarSize={44}
                      animationDuration={550}
                    />
                  )}
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}

          {!loading && !hasChartValues && (
            <p className="text-[11px] text-[#7B736C] text-center">
              Chart bars will populate automatically as authors publish reviews and visitors read posts.
            </p>
          )}
        </div>
      )}

      {/* Search + Sort Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-[#7B736C] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter authors by name, role, or top post..."
            className="w-full pl-11 pr-4 py-2 bg-[#FFFDFA] border border-[#DFD5CA] rounded-full text-sm text-[#34312F] focus:outline-none focus:border-[#A56572]"
          />
        </div>

        <div className="inline-flex items-center gap-2 shrink-0">
          <ArrowUpDown className="w-3.5 h-3.5 text-[#A56572]" />
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as SortKey)}
            aria-label="Sort author performance"
            className="px-3.5 py-2 bg-[#FFFDFA] border border-[#DFD5CA] rounded-full text-xs font-medium text-[#34312F] focus:outline-none focus:border-[#A56572] cursor-pointer"
          >
            <option value="views">Sort: Total Views</option>
            <option value="engagement">Sort: Engagement Rate</option>
            <option value="reviews">Sort: Review Count</option>
            <option value="blog">Sort: Blog Posts</option>
            <option value="clicks">Sort: Total Interactions</option>
            <option value="name">Sort: Name (A–Z)</option>
          </select>
        </div>
      </div>

      {/* Breakdown Table */}
      <div className="bg-[#FFFDFA] border border-[#EAE1D8] rounded-2xl overflow-hidden">
        {filteredRows.length === 0 ? (
          <div className="p-10 text-center">
            <p className="font-serif text-xl font-semibold text-[#34312F] mb-1">
              {rows.length === 0 ? 'No author performance data yet' : 'No matching authors found'}
            </p>
            <p className="text-xs text-[#6B645E]">
              {rows.length === 0
                ? 'Add author profiles and assign posts to start tracking per-author views and engagement.'
                : 'Try clearing your search filter.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[760px]">
              <thead>
                <tr className="bg-[#FAF7F4] border-b border-[#EAE1D8] text-[11px] uppercase tracking-wider text-[#7B736C]">
                  <th className="py-3.5 px-5 font-semibold">Author</th>
                  <th className="py-3.5 px-3 font-semibold text-right">Reviews</th>
                  <th className="py-3.5 px-3 font-semibold text-right">Blog</th>
                  <th className="py-3.5 px-3 font-semibold text-right">Total Views</th>
                  <th className="py-3.5 px-3 font-semibold text-right">Interactions</th>
                  <th className="py-3.5 px-3 font-semibold text-right">Eng. Rate</th>
                  <th className="py-3.5 px-4 font-semibold">Top Post</th>
                  {(onEditAuthor || onAssignPosts) && (
                    <th className="py-3.5 px-5 font-semibold text-right">Manage</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0E8E0] text-sm">
                {filteredRows.map((row) => (
                  <tr key={row.key} className="hover:bg-[#FCF9F4] transition-colors">
                    <td className="py-3.5 px-5">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-9 h-9 rounded-full overflow-hidden border border-[#E7DFD7] bg-[#F4E8E5] text-[#A56572] font-serif text-sm font-semibold flex items-center justify-center shrink-0">
                          {row.avatarUrl ? (
                            <EditorialImage
                              src={row.avatarUrl}
                              alt={row.displayName}
                              fallbackTitle={row.displayName}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <span>{row.displayName.charAt(0).toUpperCase()}</span>
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-medium text-[#34312F] truncate">
                              {row.displayName}
                            </span>
                            {!row.isFromDirectory && (
                              <span className="px-2 py-0.5 rounded-full bg-[#FAF2EE] border border-[#E2C9C2] text-[10px] font-medium text-[#A56572] shrink-0">
                                Unlinked
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-[#7B736C] truncate">{row.roleLabel}</p>
                        </div>
                      </div>
                    </td>

                    <td className="py-3.5 px-3 text-right tabular-nums text-[#34312F] font-medium">
                      <span className="inline-flex items-center justify-end gap-1">
                        <FileText className="w-3.5 h-3.5 text-[#A56572]" aria-hidden="true" />
                        {row.reviewCount}
                      </span>
                    </td>

                    <td className="py-3.5 px-3 text-right tabular-nums text-[#5E5751]">
                      <span className="inline-flex items-center justify-end gap-1">
                        <BookOpen className="w-3.5 h-3.5 text-[#8C715B]" aria-hidden="true" />
                        {row.blogCount}
                      </span>
                    </td>

                    <td className="py-3.5 px-3 text-right tabular-nums">
                      <p className="font-semibold text-[#34312F]">
                        {loading ? '…' : row.views.toLocaleString()}
                      </p>
                      {row.totalPosts > 0 && !loading && (
                        <p className="text-[10px] text-[#7B736C]">
                          {row.avgViewsPerPost.toLocaleString()} avg/post
                        </p>
                      )}
                    </td>

                    <td className="py-3.5 px-3 text-right tabular-nums">
                      <div className="inline-flex items-center justify-end gap-2.5 text-xs text-[#5E5751]">
                        <span
                          title="Affiliate clicks"
                          className="inline-flex items-center gap-0.5"
                        >
                          <MousePointerClick className="w-3 h-3 text-[#A56572]" />
                          {loading ? '…' : row.affiliateClicks}
                        </span>
                        <span
                          title="Approved comments"
                          className="inline-flex items-center gap-0.5"
                        >
                          <MessageSquare className="w-3 h-3 text-[#8C715B]" />
                          {loading ? '…' : row.approvedComments}
                        </span>
                      </div>
                    </td>

                    <td className="py-3.5 px-3 text-right tabular-nums">
                      <span
                        className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                          row.engagementRate !== null && row.engagementRate > 0
                            ? 'bg-[#F4E8E5] text-[#A56572]'
                            : 'text-[#7B736C]'
                        }`}
                      >
                        {loading ? '…' : formatRate(row.engagementRate)}
                      </span>
                    </td>

                    <td className="py-3.5 px-4 max-w-[220px]">
                      {row.topArticleTitle ? (
                        <div className="min-w-0">
                          <p className="text-xs font-medium text-[#34312F] truncate">
                            {row.topArticleTitle}
                          </p>
                          <p className="text-[10px] text-[#7B736C] tabular-nums">
                            {loading ? '…' : `${row.topArticleViews.toLocaleString()} views`}
                          </p>
                        </div>
                      ) : (
                        <span className="text-xs text-[#8A8078]">No posts assigned</span>
                      )}
                    </td>

                    {(onEditAuthor || onAssignPosts) && (
                      <td className="py-3.5 px-5 text-right whitespace-nowrap">
                        {row.directoryRecord ? (
                          <div className="inline-flex items-center gap-2">
                            {onAssignPosts && (
                              <button
                                type="button"
                                onClick={() => onAssignPosts(row.directoryRecord!)}
                                className="text-xs font-medium text-[#A56572] hover:text-[#7D4652] underline underline-offset-4 cursor-pointer"
                              >
                                Posts
                              </button>
                            )}
                            {onEditAuthor && (
                              <button
                                type="button"
                                onClick={() => onEditAuthor(row.directoryRecord!)}
                                className="text-xs font-medium text-[#5E5751] hover:text-[#34312F] underline underline-offset-4 cursor-pointer"
                              >
                                Edit
                              </button>
                            )}
                          </div>
                        ) : (
                          <span className="text-[11px] text-[#8A8078]">Import in Directory</span>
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

      <p className="text-[11px] text-[#7B736C] leading-relaxed">
        Engagement rate is calculated from tracked reader interactions:{' '}
        <span className="font-medium text-[#5E5751]">
          (Affiliate Clicks + Approved Comments) ÷ Total Views × 100
        </span>
        . Legacy bylines not yet saved in the Author Directory appear with an &ldquo;Unlinked&rdquo; label so all traffic is accounted for.
      </p>
    </div>
  );
}
