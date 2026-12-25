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
  ArrowUpDown,
  Download,
  ExternalLink,
  FileText,
  Globe2,
  Layers,
  Megaphone,
  MousePointerClick,
  Search,
  Sparkles,
} from 'lucide-react';
import {
  buildAdSurfaceBreakdown,
  buildArticleClickBreakdown,
  buildNetworkClickBreakdown,
  buildUnifiedSummary,
  exportUnifiedMonetizationCsv,
  type NetworkClickRow,
} from '../../lib/monetizationMetrics';
import type { AdCampaign, AdPlacementStat, AdStat } from '../../types/ads';
import type { AffiliateClick, AffiliateLink, Article, ArticleStat, Product } from '../../types/cms';

interface MonetizationBreakdownPanelProps {
  links: AffiliateLink[];
  products: Product[];
  articles: Article[];
  articleStats: ArticleStat[];
  clicks: AffiliateClick[];
  adCampaigns: AdCampaign[];
  adStats: AdStat[];
  adPlacementStats: AdPlacementStat[];
  adDataUnavailable?: boolean;
  loading?: boolean;
  onNavigateAffiliate?: () => void;
  onNavigateAds?: () => void;
  showHeader?: boolean;
}

const AFFILIATE_BAR_COLORS = ['#8C715B', '#B48D88', '#C9A98F', '#7C6A5B', '#D5BCA7', '#9F8A7B'];
const DIRECT_AD_COLOR = '#A56572';

function formatCtr(pct: number): string {
  return `${pct.toFixed(2)}%`;
}

export function MonetizationBreakdownPanel({
  links,
  products,
  articles,
  articleStats,
  clicks,
  adCampaigns,
  adStats,
  adPlacementStats,
  adDataUnavailable = false,
  loading = false,
  onNavigateAffiliate,
  onNavigateAds,
  showHeader = true,
}: MonetizationBreakdownPanelProps) {
  const [channelFilter, setChannelFilter] = useState<'all' | 'affiliate' | 'direct_ad'>('all');
  const [articleSearch, setArticleSearch] = useState('');
  const [articleKindFilter, setArticleKindFilter] = useState<'all' | 'reviews' | 'guides'>('all');
  const [onlyWithClicks, setOnlyWithClicks] = useState(true);
  const [articleSort, setArticleSort] = useState<'clicks' | 'ctr' | 'views'>('clicks');

  const networkRows = useMemo(
    () =>
      buildNetworkClickBreakdown({
        links,
        products,
        clicks,
        adCampaigns,
        adStats,
      }),
    [links, products, clicks, adCampaigns, adStats]
  );

  const articleRows = useMemo(
    () =>
      buildArticleClickBreakdown({
        articles,
        articleStats,
        links,
        products,
        clicks,
      }),
    [articles, articleStats, links, products, clicks]
  );

  const adSurfaceRows = useMemo(
    () =>
      buildAdSurfaceBreakdown({
        placementStats: adPlacementStats,
        campaigns: adCampaigns,
      }),
    [adPlacementStats, adCampaigns]
  );

  const activeCampaignsCount = useMemo(
    () => adCampaigns.filter((c) => c.status === 'active').length,
    [adCampaigns]
  );

  const summary = useMemo(
    () =>
      buildUnifiedSummary({
        networks: networkRows,
        articles: articleRows,
        linksCount: links.length,
        activeCampaignsCount,
      }),
    [networkRows, articleRows, links.length, activeCampaignsCount]
  );

  const filteredNetworks = useMemo(() => {
    if (channelFilter === 'all') return networkRows;
    return networkRows.filter((row) => row.type === channelFilter);
  }, [networkRows, channelFilter]);

  const chartData = useMemo(() => {
    return filteredNetworks
      .slice(0, 8)
      .map((row) => ({
        name: row.name,
        clicks: row.clicks,
        type: row.type,
        sharePct: Number(row.sharePct.toFixed(1)),
      }));
  }, [filteredNetworks]);

  const filteredArticles = useMemo(() => {
    const q = articleSearch.trim().toLowerCase();
    const list = articleRows.filter((row) => {
      if (onlyWithClicks && row.affiliateClicks === 0) return false;
      if (articleKindFilter === 'reviews' && !row.isReview) return false;
      if (articleKindFilter === 'guides' && (row.isReview || row.key === 'unattributed')) return false;
      if (!q) return true;
      return (
        row.title.toLowerCase().includes(q) ||
        row.slug.toLowerCase().includes(q) ||
        row.categorySlug.toLowerCase().includes(q) ||
        row.topNetworks.some((n) => n.name.toLowerCase().includes(q)) ||
        row.topProducts.some((p) => p.name.toLowerCase().includes(q))
      );
    });

    return [...list].sort((a, b) => {
      if (articleSort === 'ctr') {
        return b.ctrPct - a.ctrPct || b.affiliateClicks - a.affiliateClicks || b.views - a.views;
      }
      if (articleSort === 'views') {
        return b.views - a.views || b.affiliateClicks - a.affiliateClicks;
      }
      return b.affiliateClicks - a.affiliateClicks || b.views - a.views;
    });
  }, [articleRows, articleSearch, articleKindFilter, onlyWithClicks, articleSort]);

  const hasAnyArticleClicks = useMemo(
    () => articleRows.some((r) => r.affiliateClicks > 0),
    [articleRows]
  );

  const totalAdSurfaceActivity = useMemo(
    () => adSurfaceRows.some((s) => s.impressions > 0 || s.clicks > 0 || s.activeSlots > 0),
    [adSurfaceRows]
  );

  const handleExport = () => {
    exportUnifiedMonetizationCsv({
      networks: networkRows,
      articles: articleRows,
      adSurfaces: adSurfaceRows,
    });
  };

  return (
    <div className="space-y-6">
      {showHeader && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-serif text-2xl font-semibold text-[#34312F]">
              Unified Click Breakdown
            </h2>
            <p className="text-xs text-[#7B736C] mt-0.5">
              Compare affiliate network clicks and direct ad performance side by side, plus article-level attribution.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {onNavigateAffiliate && (
              <button
                type="button"
                onClick={onNavigateAffiliate}
                className="px-3.5 py-2 rounded-full bg-white border border-[#DFD5CA] text-xs font-medium text-[#34312F] hover:border-[#8C715B] cursor-pointer"
              >
                Manage Affiliate Links
              </button>
            )}
            {onNavigateAds && (
              <button
                type="button"
                onClick={onNavigateAds}
                className="px-3.5 py-2 rounded-full bg-white border border-[#DFD5CA] text-xs font-medium text-[#34312F] hover:border-[#A56572] cursor-pointer"
              >
                Manage Direct Ads
              </button>
            )}
            <button
              type="button"
              onClick={handleExport}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#34312F] hover:bg-[#4B4643] text-white text-xs font-medium cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export Report CSV</span>
            </button>
          </div>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
        <div className="bg-white border border-[#E5DBD1] rounded-2xl p-4">
          <div className="flex items-center justify-between gap-2 text-[#7B736C] text-[11px] uppercase tracking-wider font-medium">
            <span>Total Outbound</span>
            <MousePointerClick className="w-3.5 h-3.5 text-[#34312F]" />
          </div>
          <p className="font-serif text-2xl font-semibold text-[#34312F] mt-2 tabular-nums">
            {loading ? '—' : summary.totalOutboundClicks.toLocaleString()}
          </p>
          <p className="text-[11px] text-[#7B736C] mt-1 tabular-nums">
            {summary.affiliateSharePct.toFixed(0)}% affiliate · {summary.adSharePct.toFixed(0)}% direct ads
          </p>
        </div>

        <div className="bg-white border border-[#E5DBD1] rounded-2xl p-4">
          <div className="flex items-center justify-between gap-2 text-[#7B736C] text-[11px] uppercase tracking-wider font-medium">
            <span>Affiliate Clicks</span>
            <Globe2 className="w-3.5 h-3.5 text-[#8C715B]" />
          </div>
          <p className="font-serif text-2xl font-semibold text-[#34312F] mt-2 tabular-nums">
            {loading ? '—' : summary.affiliateClicks.toLocaleString()}
          </p>
          <p className="text-[11px] text-[#7B736C] mt-1 tabular-nums">
            {summary.trackedLinksCount} tracked {summary.trackedLinksCount === 1 ? 'link' : 'links'}
          </p>
        </div>

        <div className="bg-white border border-[#E5DBD1] rounded-2xl p-4">
          <div className="flex items-center justify-between gap-2 text-[#7B736C] text-[11px] uppercase tracking-wider font-medium">
            <span>Direct Ad Clicks</span>
            <Megaphone className="w-3.5 h-3.5 text-[#A56572]" />
          </div>
          <p className="font-serif text-2xl font-semibold text-[#A56572] mt-2 tabular-nums">
            {loading ? '—' : summary.adClicks.toLocaleString()}
          </p>
          <p className="text-[11px] text-[#7B736C] mt-1 tabular-nums">
            {adDataUnavailable
              ? 'Ad stats unavailable'
              : `${summary.adImpressions.toLocaleString()} impr. · ${formatCtr(summary.adCtrPct)} CTR`}
          </p>
        </div>

        <div className="bg-white border border-[#E5DBD1] rounded-2xl p-4">
          <div className="flex items-center justify-between gap-2 text-[#7B736C] text-[11px] uppercase tracking-wider font-medium">
            <span>Top Network</span>
            <Sparkles className="w-3.5 h-3.5 text-[#8C715B]" />
          </div>
          <p className="font-serif text-xl font-semibold text-[#34312F] mt-2 truncate" title={summary.topNetwork?.name || ''}>
            {loading ? '—' : summary.topNetwork?.name || 'None yet'}
          </p>
          <p className="text-[11px] text-[#7B736C] mt-1 tabular-nums">
            {summary.topNetwork
              ? `${summary.topNetwork.clicks.toLocaleString()} clicks (${summary.topNetwork.sharePct.toFixed(0)}%)`
              : 'No clicks recorded'}
          </p>
        </div>

        <div className="bg-white border border-[#E5DBD1] rounded-2xl p-4">
          <div className="flex items-center justify-between gap-2 text-[#7B736C] text-[11px] uppercase tracking-wider font-medium">
            <span>Top Article</span>
            <FileText className="w-3.5 h-3.5 text-[#A56572]" />
          </div>
          <p
            className="font-serif text-base font-semibold text-[#34312F] mt-2 line-clamp-1"
            title={summary.topArticle?.title || ''}
          >
            {loading ? '—' : summary.topArticle?.title || 'None yet'}
          </p>
          <p className="text-[11px] text-[#7B736C] mt-1 tabular-nums">
            {summary.topArticle
              ? `${summary.topArticle.affiliateClicks.toLocaleString()} affiliate clicks`
              : 'Awaiting article clicks'}
          </p>
        </div>
      </div>

      {/* Network & Channel Breakdown */}
      <div className="bg-white border border-[#E5DBD1] rounded-2xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-serif text-xl font-semibold text-[#34312F]">
              Clicks by Network &amp; Channel
            </h3>
            <p className="text-xs text-[#7B736C] mt-0.5">
              Affiliate networks resolved from product metadata and destination URLs alongside Direct Ads.
            </p>
          </div>
          <div className="flex items-center gap-1.5 text-xs">
            {(
              [
                { id: 'all', label: 'All Channels' },
                { id: 'affiliate', label: 'Affiliate' },
                { id: 'direct_ad', label: 'Direct Ads' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setChannelFilter(opt.id)}
                className={`px-3 py-1.5 rounded-full border font-medium cursor-pointer transition-colors ${
                  channelFilter === opt.id
                    ? 'bg-[#34312F] text-white border-[#34312F]'
                    : 'bg-[#FAF7F4] text-[#5E5751] border-[#E5DBD1] hover:border-[#C9A98F]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Chart */}
          <div className="lg:col-span-5 bg-[#FAF7F4] border border-[#EFE8E1] rounded-xl p-4">
            {chartData.length > 0 && chartData.some((d) => d.clicks > 0) ? (
              <div className="h-[240px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={chartData}
                    layout="vertical"
                    margin={{ top: 4, right: 20, left: 4, bottom: 4 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#E9E0D6" horizontal={false} />
                    <XAxis
                      type="number"
                      allowDecimals={false}
                      tick={{ fontSize: 11, fill: '#7B736C' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      type="category"
                      dataKey="name"
                      width={96}
                      tick={{ fontSize: 11, fill: '#34312F' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      cursor={{ fill: 'rgba(165, 101, 114, 0.08)' }}
                      contentStyle={{
                        backgroundColor: '#FFFFFF',
                        borderColor: '#E5DBD1',
                        borderRadius: '10px',
                        fontSize: '12px',
                        color: '#34312F',
                      }}
                      formatter={(value: unknown, _name: unknown, item: { payload?: { sharePct?: number } }) => [
                        `${Number(value || 0).toLocaleString()} clicks (${item?.payload?.sharePct ?? 0}%)`,
                        'Outbound',
                      ]}
                    />
                    <Bar dataKey="clicks" radius={[0, 6, 6, 0]} maxBarSize={24}>
                      {chartData.map((entry, idx) => (
                        <Cell
                          key={entry.name}
                          fill={
                            entry.type === 'direct_ad'
                              ? DIRECT_AD_COLOR
                              : AFFILIATE_BAR_COLORS[idx % AFFILIATE_BAR_COLORS.length]
                          }
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <div className="h-[200px] flex flex-col items-center justify-center text-center px-4">
                <MousePointerClick className="w-6 h-6 text-[#C9A98F] mb-2" />
                <p className="text-xs font-medium text-[#5E5751]">No channel clicks recorded yet</p>
                <p className="text-[11px] text-[#7B736C] mt-1">
                  Click comparisons will appear automatically once readers click affiliate links or direct ads.
                </p>
              </div>
            )}
          </div>

          {/* Table */}
          <div className="lg:col-span-7 overflow-x-auto">
            <table className="w-full text-xs text-left min-w-[480px]">
              <thead>
                <tr className="border-b border-[#EFE8E1] text-[11px] uppercase tracking-wider text-[#7B736C]">
                  <th className="py-2.5 pr-3">Network / Channel</th>
                  <th className="py-2.5 pr-3">Type</th>
                  <th className="py-2.5 pr-3 text-right">Items</th>
                  <th className="py-2.5 pr-3 text-right">Impr.</th>
                  <th className="py-2.5 pr-3 text-right">Clicks</th>
                  <th className="py-2.5 pr-3 text-right">CTR</th>
                  <th className="py-2.5 text-right">Share</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F3ECE6] tabular-nums">
                {filteredNetworks.map((row: NetworkClickRow) => (
                  <tr key={row.id} className="hover:bg-[#FAF7F4]/70">
                    <td className="py-3 pr-3 font-medium text-[#34312F]">
                      <div className="flex items-center gap-2">
                        <span
                          className={`w-2 h-2 rounded-full shrink-0 ${
                            row.type === 'direct_ad' ? 'bg-[#A56572]' : 'bg-[#8C715B]'
                          }`}
                        />
                        <span>{row.name}</span>
                      </div>
                    </td>
                    <td className="py-3 pr-3">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-medium border ${
                          row.type === 'direct_ad'
                            ? 'bg-[#F4E8E5] text-[#8E4C59] border-[#E6CFD4]'
                            : 'bg-[#FAF7F4] text-[#6B645E] border-[#EAE1D8]'
                        }`}
                      >
                        {row.type === 'direct_ad' ? 'Direct Ad' : 'Affiliate'}
                      </span>
                    </td>
                    <td className="py-3 pr-3 text-right text-[#5E5751]">{row.itemsCount}</td>
                    <td className="py-3 pr-3 text-right text-[#5E5751]">
                      {row.type === 'direct_ad' ? row.impressions.toLocaleString() : '—'}
                    </td>
                    <td className="py-3 pr-3 text-right font-semibold text-[#34312F]">
                      {row.clicks.toLocaleString()}
                    </td>
                    <td className="py-3 pr-3 text-right text-[#A56572] font-medium">
                      {row.type === 'direct_ad' ? formatCtr(row.ctrPct) : '—'}
                    </td>
                    <td className="py-3 text-right">
                      <div className="flex items-center justify-end gap-2">
                        <div className="w-12 h-1.5 rounded-full bg-[#EFE8E1] overflow-hidden hidden sm:block">
                          <div
                            className={`h-full rounded-full ${
                              row.type === 'direct_ad' ? 'bg-[#A56572]' : 'bg-[#8C715B]'
                            }`}
                            style={{ width: `${Math.min(100, Math.max(0, row.sharePct))}%` }}
                          />
                        </div>
                        <span className="text-[#5E5751] w-10 text-right">{row.sharePct.toFixed(1)}%</span>
                      </div>
                    </td>
                  </tr>
                ))}
                {filteredNetworks.length === 0 && (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-[#7B736C]">
                      No monetization channels match this filter yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Article Click Breakdown */}
      <div className="bg-white border border-[#E5DBD1] rounded-2xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h3 className="font-serif text-xl font-semibold text-[#34312F]">
              Affiliate Clicks by Article
            </h3>
            <p className="text-xs text-[#7B736C] mt-0.5">
              See which reviews and blog guides drive the most outbound clicks, paired with page views and click-through rate.
            </p>
          </div>
          {!showHeader && (
            <button
              type="button"
              onClick={handleExport}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white border border-[#DFD5CA] text-xs font-medium text-[#34312F] hover:border-[#A56572] cursor-pointer self-start md:self-auto"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export Unified CSV</span>
            </button>
          )}
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-3.5 h-3.5 text-[#8C715B] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={articleSearch}
              onChange={(e) => setArticleSearch(e.target.value)}
              placeholder="Filter by article, category, network..."
              className="w-full pl-9 pr-3 py-2 bg-[#FAF7F4] border border-[#E5DBD1] rounded-lg text-xs text-[#34312F] placeholder:text-[#9A9086] focus:outline-none focus:border-[#A56572]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="flex items-center gap-1 bg-[#FAF7F4] border border-[#E5DBD1] rounded-lg p-0.5">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'reviews', label: 'Reviews' },
                  { id: 'guides', label: 'Guides' },
                ] as const
              ).map((k) => (
                <button
                  key={k.id}
                  type="button"
                  onClick={() => setArticleKindFilter(k.id)}
                  className={`px-2.5 py-1 rounded-md font-medium cursor-pointer transition-colors ${
                    articleKindFilter === k.id
                      ? 'bg-white text-[#34312F] shadow-2xs'
                      : 'text-[#6B645E] hover:text-[#34312F]'
                  }`}
                >
                  {k.label}
                </button>
              ))}
            </div>

            <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#E5DBD1] bg-[#FAF7F4] text-[#5E5751] cursor-pointer">
              <input
                type="checkbox"
                checked={onlyWithClicks}
                onChange={(e) => setOnlyWithClicks(e.target.checked)}
                className="accent-[#A56572]"
              />
              <span>With clicks only</span>
            </label>

            <div className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#E5DBD1] bg-[#FAF7F4] text-[#5E5751]">
              <ArrowUpDown className="w-3 h-3 text-[#8C715B]" />
              <select
                value={articleSort}
                onChange={(e) => setArticleSort(e.target.value as 'clicks' | 'ctr' | 'views')}
                className="bg-transparent text-xs font-medium text-[#34312F] focus:outline-none cursor-pointer"
                aria-label="Sort articles"
              >
                <option value="clicks">Sort: Clicks</option>
                <option value="ctr">Sort: CTR</option>
                <option value="views">Sort: Views</option>
              </select>
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left min-w-[680px]">
            <thead>
              <tr className="border-b border-[#EFE8E1] text-[11px] uppercase tracking-wider text-[#7B736C]">
                <th className="py-2.5 pr-4">Article</th>
                <th className="py-2.5 pr-4">Top Networks</th>
                <th className="py-2.5 pr-4">Top Product</th>
                <th className="py-2.5 pr-4 text-right">Views</th>
                <th className="py-2.5 pr-4 text-right">Clicks</th>
                <th className="py-2.5 text-right">Affiliate CTR</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F3ECE6] tabular-nums">
              {filteredArticles.slice(0, 25).map((row) => (
                <tr key={row.key} className="hover:bg-[#FAF7F4]/70">
                  <td className="py-3 pr-4 max-w-[260px]">
                    <div className="flex items-start gap-2">
                      <div className="min-w-0">
                        {row.slug && row.key !== 'unattributed' ? (
                          <a
                            href={`/reviews/${row.slug}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-medium text-[#34312F] hover:text-[#A56572] hover:underline"
                          >
                            <span className="truncate max-w-[220px]">{row.title}</span>
                            <ExternalLink className="w-3 h-3 shrink-0 text-[#8C715B]" />
                          </a>
                        ) : (
                          <span className="font-medium text-[#34312F]">{row.title}</span>
                        )}
                        <div className="flex flex-wrap items-center gap-1.5 mt-0.5 text-[10px] text-[#7B736C]">
                          {row.key !== 'unattributed' && (
                            <span className="uppercase tracking-wide font-medium text-[#8C715B]">
                              {row.isReview ? 'Review' : 'Guide'}
                            </span>
                          )}
                          {row.categorySlug && row.categorySlug !== 'site' && (
                            <span>· {row.categorySlug}</span>
                          )}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="py-3 pr-4">
                    {row.topNetworks.length > 0 ? (
                      <div className="flex flex-wrap gap-1">
                        {row.topNetworks.map((net) => (
                          <span
                            key={net.name}
                            className="px-2 py-0.5 rounded-full bg-[#FAF7F4] border border-[#EAE1D8] text-[#5E5751] text-[10px] font-medium"
                          >
                            {net.name} ({net.clicks})
                          </span>
                        ))}
                      </div>
                    ) : (
                      <span className="text-[#9A9086]">—</span>
                    )}
                  </td>
                  <td className="py-3 pr-4 text-[#5E5751] max-w-[180px] truncate" title={row.topProducts[0]?.name || ''}>
                    {row.topProducts[0]?.name || '—'}
                  </td>
                  <td className="py-3 pr-4 text-right text-[#5E5751]">{row.views.toLocaleString()}</td>
                  <td className="py-3 pr-4 text-right font-semibold text-[#34312F]">
                    {row.affiliateClicks.toLocaleString()}
                  </td>
                  <td className="py-3 text-right font-medium text-[#A56572]">
                    {row.views > 0 ? formatCtr(row.ctrPct) : '—'}
                  </td>
                </tr>
              ))}
              {filteredArticles.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-[#7B736C]">
                    {!hasAnyArticleClicks && onlyWithClicks
                      ? 'No article-attributed affiliate clicks logged yet. Uncheck "With clicks only" to view articles with reader views.'
                      : 'No articles match the current filters.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {filteredArticles.length > 25 && (
          <p className="text-[11px] text-[#7B736C] text-right">
            Showing top 25 of {filteredArticles.length} matching articles. Export CSV for the full breakdown.
          </p>
        )}
      </div>

      {/* Direct Ad Placement Surface Summary */}
      {totalAdSurfaceActivity && (
        <div className="bg-white border border-[#E5DBD1] rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="font-serif text-lg font-semibold text-[#34312F] flex items-center gap-2">
                <Layers className="w-4 h-4 text-[#A56572]" />
                <span>Direct Ad Performance by Surface</span>
              </h3>
              <p className="text-xs text-[#7B736C] mt-0.5">
                Direct ad stats are tracked at the page-surface / placement level rather than individual article slugs.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            {adSurfaceRows.map((surface) => (
              <div
                key={surface.group}
                className="p-3.5 rounded-xl bg-[#FAF7F4] border border-[#EFE8E1] space-y-1.5"
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[11px] font-semibold text-[#34312F] truncate">
                    {surface.group}
                  </span>
                  <span className="text-[10px] text-[#7B736C] tabular-nums">
                    {surface.activeSlots} {surface.activeSlots === 1 ? 'slot' : 'slots'}
                  </span>
                </div>
                <p className="font-serif text-xl font-semibold text-[#A56572] tabular-nums">
                  {surface.clicks.toLocaleString()}
                  <span className="font-sans text-[10px] font-normal text-[#7B736C] ml-1">clicks</span>
                </p>
                <p className="text-[11px] text-[#6B645E] tabular-nums">
                  {surface.impressions.toLocaleString()} impr. · {formatCtr(surface.ctrPct)}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
