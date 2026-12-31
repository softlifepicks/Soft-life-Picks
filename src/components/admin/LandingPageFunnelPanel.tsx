import { useMemo, useState } from 'react';
import {
  BarChart3,
  ExternalLink,
  Eye,
  Layers,
  Monitor,
  MousePointerClick,
  RefreshCw,
  Smartphone,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import { parseClickSourceAttribution } from '../../lib/utmTracking';
import type { AffiliateClick } from '../../types/cms';
import type {
  LandingPage,
  LandingPageAbStat,
  LandingPageHeatmapClick,
} from '../../types/landingPage';

interface LandingPageFunnelPanelProps {
  pages: LandingPage[];
  abStatsMap: Record<string, LandingPageAbStat>;
  affiliateClicks: AffiliateClick[];
  heatmapClicks?: LandingPageHeatmapClick[];
  focusSlug?: string;
  loading?: boolean;
  onRefresh?: () => void;
}

const SOURCE_LABELS: Record<string, string> = {
  google: 'Google Ads / Search',
  instagram: 'Instagram / Meta',
  pinterest: 'Pinterest',
  tiktok: 'TikTok',
  newsletter: 'Email Newsletter',
  youtube: 'YouTube',
  direct: 'Direct / Untagged',
};

function formatSourceLabel(raw: string): string {
  const key = (raw || 'direct').toLowerCase();
  if (SOURCE_LABELS[key]) return SOURCE_LABELS[key];
  return key
    .split(/[-_]+/)
    .filter(Boolean)
    .map((s) => s.charAt(0).toUpperCase() + s.slice(1))
    .join(' ');
}

function formatPct(num: number, denom: number): string {
  if (denom <= 0) return '0.0%';
  return `${Math.min(100, (num / denom) * 100).toFixed(1)}%`;
}

export function LandingPageFunnelPanel({
  pages,
  abStatsMap,
  affiliateClicks,
  heatmapClicks = [],
  focusSlug,
  loading = false,
  onRefresh,
}: LandingPageFunnelPanelProps) {
  const [selectedSlug, setSelectedSlug] = useState<string>(focusSlug || 'all');
  const activeSlug = focusSlug || selectedSlug;

  const summary = useMemo(() => {
    const scopedPages = activeSlug === 'all' ? pages : pages.filter((p) => p.slug === activeSlug);
    const slugSet = new Set(scopedPages.map((p) => p.slug.toLowerCase()));

    let views = 0;
    let ctaClicks = 0;
    for (const p of scopedPages) {
      const s = abStatsMap[p.slug];
      if (!s) continue;
      views += Math.max(0, Math.floor((s.viewsA || 0) + (s.viewsB || 0)));
      ctaClicks += Math.max(0, Math.floor((s.conversionsA || 0) + (s.conversionsB || 0)));
    }

    const scopedHeatmap =
      activeSlug === 'all'
        ? heatmapClicks
        : heatmapClicks.filter((c) => c.slug.toLowerCase() === activeSlug.toLowerCase());

    const engagedClicks = Math.max(ctaClicks, scopedHeatmap.length);
    let mobileClicks = 0;
    let desktopClicks = 0;
    const sectionMap = new Map<string, number>();

    for (const h of scopedHeatmap) {
      if (h.device === 'mobile') mobileClicks += 1;
      else desktopClicks += 1;
      const bKey = h.blockType || 'other';
      sectionMap.set(bKey, (sectionMap.get(bKey) || 0) + 1);
    }

    const topSections = [...sectionMap.entries()]
      .map(([type, count]) => ({ type, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);

    // Filter outbound affiliate clicks attributed to landing pages
    const sourceMap = new Map<string, { source: string; medium: string; campaign: string; clicks: number }>();
    let affiliateTotal = 0;

    for (const clk of affiliateClicks) {
      const attr = parseClickSourceAttribution(clk.source || '', clk.articleSlug || '');
      if (!attr.isLandingPage) continue;
      if (activeSlug !== 'all') {
        const cleanSlug = (clk.articleSlug || '').toLowerCase();
        const matchesSlug =
          cleanSlug === `lp-${activeSlug.toLowerCase()}` ||
          cleanSlug === `lp-${activeSlug.toLowerCase()}-a` ||
          cleanSlug === `lp-${activeSlug.toLowerCase()}-b`;
        if (!matchesSlug) continue;
      } else if (slugSet.size > 0 && clk.articleSlug) {
        const normalizedArt = clk.articleSlug.toLowerCase().replace(/^lp-/, '').replace(/-[ab]$/, '');
        if (!slugSet.has(normalizedArt) && !clk.articleSlug.toLowerCase().startsWith('lp-')) {
          continue;
        }
      }

      affiliateTotal += 1;
      const key = `${attr.utmSource}|${attr.utmMedium}|${attr.utmCampaign}`;
      const prev = sourceMap.get(key);
      if (prev) {
        prev.clicks += 1;
      } else {
        sourceMap.set(key, {
          source: attr.utmSource,
          medium: attr.utmMedium,
          campaign: attr.utmCampaign,
          clicks: 1,
        });
      }
    }

    const sources = [...sourceMap.values()].sort((a, b) => b.clicks - a.clicks).slice(0, 6);

    const maxStage = Math.max(1, views, engagedClicks, ctaClicks, affiliateTotal);
    return {
      views,
      engagedClicks,
      ctaClicks,
      affiliateTotal,
      maxStage,
      mobileClicks,
      desktopClicks,
      topSections,
      sources,
    };
  }, [pages, abStatsMap, affiliateClicks, heatmapClicks, activeSlug]);

  const stages = [
    {
      label: '1. Page Views',
      value: summary.views,
      rateLabel: '100% entry traffic',
      barColor: '#34312F',
      icon: Eye,
    },
    {
      label: '2. Engaged Clicks',
      value: summary.engagedClicks,
      rateLabel: summary.views > 0 ? `${formatPct(summary.engagedClicks, summary.views)} of views` : 'Heatmap + CTA',
      barColor: '#8C715B',
      icon: Sparkles,
    },
    {
      label: '3. CTA Clicks',
      value: summary.ctaClicks,
      rateLabel: summary.views > 0 ? `${formatPct(summary.ctaClicks, summary.views)} CTR` : 'Conversion goal',
      barColor: '#A56572',
      icon: MousePointerClick,
    },
    {
      label: '4. Retail Affiliate Clicks',
      value: summary.affiliateTotal,
      rateLabel:
        summary.ctaClicks > 0
          ? `${formatPct(summary.affiliateTotal, summary.ctaClicks)} of CTAs`
          : 'Tracked outbound clicks',
      barColor: '#2D5F36',
      icon: ExternalLink,
    },
  ];

  const totalDeviceClicks = summary.mobileClicks + summary.desktopClicks;

  return (
    <div className="bg-white border border-[#EAE1D8] rounded-2xl overflow-hidden">
      <div className="px-5 py-3.5 border-b border-[#EAE1D8] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <BarChart3 className="w-4 h-4 text-[#A56572]" />
          <div>
            <h2 className="font-serif text-lg font-semibold text-[#34312F] leading-tight">
              Campaign Click &amp; Conversion Funnel
            </h2>
            <p className="text-[11px] text-[#7B736C]">
              Live funnel from visits to outbound retail clicks, with UTM source attribution.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {!focusSlug && pages.length > 1 && (
            <select
              value={selectedSlug}
              onChange={(e) => setSelectedSlug(e.target.value)}
              aria-label="Filter funnel by landing page"
              className="px-3 py-1.5 rounded-full border border-[#DFD5CA] bg-[#FAF7F4] text-xs text-[#34312F] focus:outline-none focus:border-[#A56572]"
            >
              <option value="all">All landing pages ({pages.length})</option>
              {pages.map((p) => (
                <option key={p.slug} value={p.slug}>
                  /lp/{p.slug}
                </option>
              ))}
            </select>
          )}
          {onRefresh && (
            <button
              type="button"
              onClick={onRefresh}
              disabled={loading}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full border border-[#DFD5CA] bg-white text-[11px] font-medium text-[#5E5751] hover:text-[#34312F] disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          )}
        </div>
      </div>

      <div className="p-5 space-y-6">
        {/* Funnel Bars */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {stages.map((stage) => {
            const Icon = stage.icon;
            const widthPct = stage.value > 0 ? Math.max(8, (stage.value / summary.maxStage) * 100) : 0;
            return (
              <div
                key={stage.label}
                className="p-3.5 rounded-xl bg-[#FAF7F4] border border-[#EAE1D8] flex flex-col justify-between gap-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-[#5E5751]">{stage.label}</span>
                  <Icon className="w-3.5 h-3.5 shrink-0" style={{ color: stage.barColor }} />
                </div>
                <div className="font-serif text-2xl font-semibold text-[#34312F] tabular-nums">
                  {stage.value.toLocaleString()}
                </div>
                <div className="w-full h-2 rounded-full bg-[#EFE7DF] overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-500"
                    style={{ width: `${widthPct}%`, backgroundColor: stage.barColor }}
                  />
                </div>
                <div className="text-[10.5px] text-[#7B736C] tabular-nums">{stage.rateLabel}</div>
              </div>
            );
          })}
        </div>

        {/* Attribution + Device / Section Breakdown */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-7 p-4 rounded-xl bg-[#FAF7F4]/70 border border-[#EAE1D8]">
            <div className="flex items-center justify-between gap-2 mb-3">
              <div className="text-xs font-semibold text-[#34312F] flex items-center gap-1.5">
                <TrendingUp className="w-3.5 h-3.5 text-[#A56572]" />
                UTM Source Attribution (Outbound Clicks)
              </div>
              <span className="text-[10.5px] text-[#7B736C] tabular-nums">
                {summary.affiliateTotal} tracked
              </span>
            </div>

            {summary.sources.length === 0 ? (
              <p className="text-xs text-[#7B736C] py-3 leading-relaxed">
                No UTM-tagged outbound affiliate clicks yet. Generate tagged URLs in <strong>Settings &amp; URL</strong> (e.g. <span className="font-mono">?utm_source=google&amp;utm_medium=cpc</span>) to see which channel converts best.
              </p>
            ) : (
              <div className="space-y-2.5">
                {summary.sources.map((row, idx) => {
                  const share = summary.affiliateTotal > 0 ? (row.clicks / summary.affiliateTotal) * 100 : 0;
                  return (
                    <div key={`${row.source}-${row.medium}-${row.campaign}-${idx}`} className="space-y-1">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0 truncate">
                          <span className="font-medium text-[#34312F]">
                            {formatSourceLabel(row.source)}
                          </span>
                          {(row.medium || row.campaign) && (
                            <span className="text-[10.5px] text-[#7B736C] ml-1.5 font-mono">
                              {[row.medium, row.campaign].filter(Boolean).join(' · ')}
                            </span>
                          )}
                        </div>
                        <span className="tabular-nums font-medium text-[#34312F] shrink-0">
                          {row.clicks} <span className="text-[10.5px] text-[#7B736C]">({share.toFixed(0)}%)</span>
                        </span>
                      </div>
                      <div className="w-full h-1.5 rounded-full bg-[#EFE7DF] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#A56572]"
                          style={{ width: `${Math.max(6, share)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="lg:col-span-5 p-4 rounded-xl bg-[#FAF7F4]/70 border border-[#EAE1D8] space-y-4">
            <div>
              <div className="text-xs font-semibold text-[#34312F] mb-2">Device Split</div>
              {totalDeviceClicks === 0 ? (
                <p className="text-[11px] text-[#7B736C]">
                  Mobile vs desktop engagement appears once visitors interact with A/B pages.
                </p>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  <div className="p-2.5 rounded-lg bg-white border border-[#EAE1D8] flex items-center gap-2">
                    <Smartphone className="w-4 h-4 text-[#A56572] shrink-0" />
                    <div>
                      <div className="text-[10px] text-[#7B736C]">Mobile</div>
                      <div className="text-xs font-semibold text-[#34312F] tabular-nums">
                        {formatPct(summary.mobileClicks, totalDeviceClicks)}
                      </div>
                    </div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-white border border-[#EAE1D8] flex items-center gap-2">
                    <Monitor className="w-4 h-4 text-[#8C715B] shrink-0" />
                    <div>
                      <div className="text-[10px] text-[#7B736C]">Desktop</div>
                      <div className="text-xs font-semibold text-[#34312F] tabular-nums">
                        {formatPct(summary.desktopClicks, totalDeviceClicks)}
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {summary.topSections.length > 0 && (
              <div>
                <div className="text-xs font-semibold text-[#34312F] mb-2 flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5 text-[#8C715B]" />
                  Top Clicked Sections
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {summary.topSections.map((sec) => (
                    <span
                      key={sec.type}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white border border-[#EAE1D8] text-[10.5px] text-[#34312F] capitalize tabular-nums"
                    >
                      {sec.type.replace('-', ' ')}
                      <strong className="text-[#A56572]">{sec.count}</strong>
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
