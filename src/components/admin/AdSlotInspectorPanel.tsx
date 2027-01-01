import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Columns2,
  Eye,
  FlaskConical,
  LayoutGrid,
  Monitor,
  MousePointerClick,
  Smartphone,
  Tablet,
  XCircle,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AdCreativeRenderer } from '../ads/AdSlot';
import { useSiteData } from '../../context/SiteDataContext';
import {
  HUB_PLACEMENTS,
  NON_SUBCATEGORY_PLACEMENTS,
  getAdUtcDateKey,
  getCampaignCreativeUrl,
  getCampaignDeliveryState,
  isCampaignScheduledActive,
  matchesDeviceTargeting,
  matchesSubcategoryTargeting,
} from '../../lib/adService';
import {
  AD_FORMATS,
  AD_PLACEMENTS,
  getPlacementMeta,
  type AdCampaign,
  type AdDailyStat,
  type AdDeviceTargeting,
  type AdFormat,
  type AdPlacementId,
  type AdPlacementStat,
  type AdSettingsData,
  type AdStat,
} from '../../types/ads';

interface AdSlotInspectorPanelProps {
  campaigns: AdCampaign[];
  stats?: AdStat[];
  placementStats?: AdPlacementStat[];
  dailyStats?: AdDailyStat[];
  settings: AdSettingsData;
  onEditCampaign?: (campaign: AdCampaign) => void;
}

type InspectorViewTab = 'validator' | 'metrics';
type InspectorDevice = Exclude<AdDeviceTargeting, 'all'>;
type ContainerMode = 'stream' | 'article' | 'sidebar';
type ValidationStatus = 'pass' | 'warn' | 'fail';

interface ValidationCheck {
  id: string;
  label: string;
  status: ValidationStatus;
  detail: string;
}

const CORE_COMPARE_FORMATS: AdFormat[] = ['banner', 'native', 'rectangle', 'sidebar'];

const FORMAT_EXPECTED_RATIO: Record<AdFormat, { desktop: number; mobile: number; label: string }> = {
  banner: { desktop: 5 / 1, mobile: 3 / 1, label: '5:1 wide (1200×240)' },
  native: { desktop: 16 / 10, mobile: 16 / 10, label: '16:10 (800×500)' },
  rectangle: { desktop: 6 / 5, mobile: 6 / 5, label: '6:5 (600×500)' },
  sidebar: { desktop: 4 / 5, mobile: 16 / 10, label: '4:5 desktop / 16:10 mobile' },
  'in-content': { desktop: 16 / 5, mobile: 2 / 1, label: '~3:1 desktop / 2:1 mobile' },
  responsive: { desktop: 3 / 1, mobile: 16 / 10, label: '3:1 desktop / 16:10 mobile' },
};

function isValidDestinationUrl(url?: string): boolean {
  const trimmed = (url || '').trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return true;
  if (/^https?:\/\//i.test(trimmed)) return true;
  if (/^[a-z0-9][a-z0-9.-]*\.[a-z]{2,}(\/.*)?$/i.test(trimmed)) return true;
  return false;
}

function getBlockedReason(
  campaign: AdCampaign,
  placement: AdPlacementId,
  device: InspectorDevice,
  subcategoryKey: string | undefined,
  settings: AdSettingsData
): string | null {
  if (!settings.enabled) return 'Global ad system is turned off';
  if (settings.disabledPlacements.includes(placement)) return 'Placement disabled in Ad Settings';
  if (campaign.status !== 'active') return `Status is ${campaign.status}`;
  if (!campaign.ownerApproved) return 'Awaiting owner approval';
  if (!Array.isArray(campaign.placements) || !campaign.placements.includes(placement)) {
    return 'Placement not assigned';
  }
  if (!isCampaignScheduledActive(campaign)) {
    const st = getCampaignDeliveryState(campaign);
    return st === 'scheduled' ? `Scheduled for ${campaign.startDate}` : `Expired on ${campaign.endDate}`;
  }
  if (!matchesDeviceTargeting(campaign, device)) {
    return `Restricted to ${campaign.deviceTargeting}`;
  }
  if (!matchesSubcategoryTargeting(campaign, subcategoryKey, placement)) {
    return subcategoryKey
      ? `Targeted subcategories exclude ${subcategoryKey}`
      : 'Requires matching subcategory page';
  }
  if (!isValidDestinationUrl(campaign.destinationUrl)) return 'Invalid destination URL';
  if (!getCampaignCreativeUrl(campaign, device) && !(campaign.headline || '').trim()) {
    return 'Missing image and headline';
  }
  return null;
}

function StatusIcon({ status }: { status: ValidationStatus }) {
  if (status === 'pass') {
    return <CheckCircle2 className="w-4 h-4 text-[#2F6844] shrink-0" aria-hidden="true" />;
  }
  if (status === 'warn') {
    return <AlertTriangle className="w-4 h-4 text-[#B07A1F] shrink-0" aria-hidden="true" />;
  }
  return <XCircle className="w-4 h-4 text-[#9E3535] shrink-0" aria-hidden="true" />;
}

export function AdSlotInspectorPanel({
  campaigns,
  stats = [],
  placementStats = [],
  dailyStats = [],
  settings,
  onEditCampaign,
}: AdSlotInspectorPanelProps) {
  const { categories } = useSiteData();

  const [inspectorTab, setInspectorTab] = useState<InspectorViewTab>('validator');
  const [metricsChartMode, setMetricsChartMode] = useState<'ctr' | 'impressions' | 'viewability'>('ctr');
  const [trendRange, setTrendRange] = useState<'7d' | '14d' | '30d'>('14d');
  const [trendMode, setTrendMode] = useState<'volume' | 'rates'>('volume');
  const [trendFormatFilter, setTrendFormatFilter] = useState<'all' | AdFormat>('all');
  const [selectedCampaignId, setSelectedCampaignId] = useState<string>(
    () => campaigns[0]?.id || ''
  );
  const [format, setFormat] = useState<AdFormat>(
    () => campaigns[0]?.format || 'banner'
  );
  const [device, setDevice] = useState<InspectorDevice>('desktop');
  const [placement, setPlacement] = useState<AdPlacementId>('blog-home-mid');
  const [contextKey, setContextKey] = useState<string>('');
  const [containerMode, setContainerMode] = useState<ContainerMode>('stream');
  const [compareAllCore, setCompareAllCore] = useState(false);

  // Live sandbox overrides (never written to Firestore)
  const [overrideHeadline, setOverrideHeadline] = useState<string>('');
  const [overrideDescription, setOverrideDescription] = useState<string>('');
  const [overrideCta, setOverrideCta] = useState<string>('');
  const [overrideDesktopUrl, setOverrideDesktopUrl] = useState<string>('');
  const [overrideMobileUrl, setOverrideMobileUrl] = useState<string>('');
  const [overrideDestinationUrl, setOverrideDestinationUrl] = useState<string>('');
  const [overrideAlt, setOverrideAlt] = useState<string>('');
  const [overrideAdvertiser, setOverrideAdvertiser] = useState<string>('');

  const [imgProbe, setImgProbe] = useState<{
    url: string;
    state: 'idle' | 'loading' | 'loaded' | 'error';
    width: number;
    height: number;
  }>({ url: '', state: 'idle', width: 0, height: 0 });

  const selectedCampaign = useMemo(
    () => campaigns.find((c) => c.id === selectedCampaignId) || campaigns[0] || null,
    [campaigns, selectedCampaignId]
  );

  // Sync sandbox inputs whenever admin switches inspected campaign
  useEffect(() => {
    if (!selectedCampaign) return;
    setFormat(selectedCampaign.format);
    setOverrideHeadline(selectedCampaign.headline || '');
    setOverrideDescription(selectedCampaign.description || '');
    setOverrideCta(selectedCampaign.ctaText || 'Learn More');
    setOverrideDesktopUrl(selectedCampaign.desktopImageUrl || '');
    setOverrideMobileUrl(selectedCampaign.mobileImageUrl || '');
    setOverrideDestinationUrl(selectedCampaign.destinationUrl || '');
    setOverrideAlt(selectedCampaign.imageAlt || '');
    setOverrideAdvertiser(selectedCampaign.advertiserName || '');
    if (selectedCampaign.placements?.length) {
      setPlacement(selectedCampaign.placements[0]);
    }
  }, [selectedCampaign?.id]);

  // Auto-align container preview when switching to sidebar placement/format
  useEffect(() => {
    if (placement === 'blog-article-sidebar' || placement === 'product-details-sidebar') {
      setContainerMode('sidebar');
    } else if (placement === 'blog-article-in-content' || placement === 'product-details-in-content') {
      setContainerMode('article');
    }
  }, [placement]);

  const contextOptions = useMemo(() => {
    const parents = categories
      .filter((c) => !c.parentSlug)
      .sort((a, b) => a.sortOrder - b.sortOrder);
    const items: Array<{ key: string; label: string }> = [
      { key: '', label: 'Unfiltered / Global page' },
    ];
    for (const parent of parents) {
      items.push({ key: parent.slug, label: `${parent.name} (Top-level)` });
      const subs = categories
        .filter((c) => c.parentSlug === parent.slug)
        .sort((a, b) => a.sortOrder - b.sortOrder);
      for (const sub of subs) {
        items.push({
          key: `${parent.slug}/${sub.slug}`.toLowerCase(),
          label: `${parent.name} / ${sub.name}`,
        });
      }
    }
    return items;
  }, [categories]);

  const sandboxCampaign: Partial<AdCampaign> = useMemo(() => {
    const base = selectedCampaign || {
      id: 'sandbox',
      name: 'Inspector Test',
      status: 'active' as const,
      ownerApproved: true,
      deviceTargeting: 'all' as const,
      placements: [placement],
      priority: 50,
      rotationWeight: 1,
      createdBy: '',
    };
    return {
      ...base,
      format,
      advertiserName: overrideAdvertiser,
      headline: overrideHeadline,
      description: overrideDescription,
      ctaText: overrideCta || 'Learn More',
      desktopImageUrl: overrideDesktopUrl,
      mobileImageUrl: overrideMobileUrl,
      destinationUrl: overrideDestinationUrl,
      imageAlt: overrideAlt,
    };
  }, [
    selectedCampaign,
    placement,
    format,
    overrideAdvertiser,
    overrideHeadline,
    overrideDescription,
    overrideCta,
    overrideDesktopUrl,
    overrideMobileUrl,
    overrideDestinationUrl,
    overrideAlt,
  ]);

  const activeImageUrl = useMemo(
    () =>
      getCampaignCreativeUrl(
        {
          desktopImageUrl: overrideDesktopUrl,
          mobileImageUrl: overrideMobileUrl,
        } as AdCampaign,
        device
      ),
    [overrideDesktopUrl, overrideMobileUrl, device]
  );

  // Real browser image probe for actual dimensions & reachability
  useEffect(() => {
    if (!activeImageUrl) {
      setImgProbe({ url: '', state: 'idle', width: 0, height: 0 });
      return;
    }
    let cancelled = false;
    setImgProbe({ url: activeImageUrl, state: 'loading', width: 0, height: 0 });
    const img = new Image();
    img.referrerPolicy = 'no-referrer';
    img.onload = () => {
      if (cancelled) return;
      setImgProbe({
        url: activeImageUrl,
        state: 'loaded',
        width: img.naturalWidth,
        height: img.naturalHeight,
      });
    };
    img.onerror = () => {
      if (cancelled) return;
      setImgProbe({ url: activeImageUrl, state: 'error', width: 0, height: 0 });
    };
    img.src = activeImageUrl;
    return () => {
      cancelled = true;
    };
  }, [activeImageUrl]);

  const checks = useMemo<ValidationCheck[]>(() => {
    const list: ValidationCheck[] = [];
    const expectedRatio = FORMAT_EXPECTED_RATIO[format];
    const targetRatio = device === 'mobile' ? expectedRatio.mobile : expectedRatio.desktop;
    const isPlacementDisabled = settings.disabledPlacements.includes(placement);
    const ignoresSubs = NON_SUBCATEGORY_PLACEMENTS.has(placement);
    const isHub = HUB_PLACEMENTS.has(placement);

    list.push({
      id: 'system-enabled',
      label: 'Global Ad Delivery',
      status: settings.enabled ? 'pass' : 'fail',
      detail: settings.enabled
        ? `Enabled (${settings.rotationMode} rotation)`
        : 'Global ad delivery is turned off in Global Settings.',
    });

    list.push({
      id: 'placement-enabled',
      label: 'Placement Active',
      status: isPlacementDisabled ? 'fail' : 'pass',
      detail: isPlacementDisabled
        ? `${placement} is disabled globally in Ad Settings.`
        : `${placement} is enabled and accepting campaigns.`,
    });

    const destValid = isValidDestinationUrl(overrideDestinationUrl);
    list.push({
      id: 'dest-url',
      label: 'Destination URL',
      status: destValid ? 'pass' : 'fail',
      detail: destValid
        ? overrideDestinationUrl.trim()
        : 'Enter a valid https:// URL or /relative-path so clicks work.',
    });

    if (!activeImageUrl) {
      list.push({
        id: 'image-status',
        label: 'Creative Image',
        status: overrideHeadline.trim() || overrideDescription.trim() ? 'warn' : 'fail',
        detail:
          overrideHeadline.trim() || overrideDescription.trim()
            ? 'Text-only ad (no image URL set). Copy and CTA will still render.'
            : 'Missing both image URL and headline/description — this ad will be hidden.',
      });
    } else if (imgProbe.state === 'loading') {
      list.push({
        id: 'image-status',
        label: 'Creative Image',
        status: 'warn',
        detail: 'Checking image reachability and dimensions...',
      });
    } else if (imgProbe.state === 'error') {
      list.push({
        id: 'image-status',
        label: 'Creative Image',
        status: overrideHeadline.trim() || overrideDescription.trim() ? 'warn' : 'fail',
        detail:
          overrideHeadline.trim() || overrideDescription.trim()
            ? 'Image failed to load — live site falls back to copy/CTA card.'
            : 'Image failed to load and there is no fallback copy — slot will collapse.',
      });
    } else if (imgProbe.state === 'loaded') {
      const actualRatio = imgProbe.height > 0 ? imgProbe.width / imgProbe.height : 0;
      const diffPct = targetRatio > 0 ? Math.abs(actualRatio - targetRatio) / targetRatio : 0;
      list.push({
        id: 'image-status',
        label: 'Creative Image',
        status: imgProbe.width < 320 ? 'warn' : diffPct > 0.55 ? 'warn' : 'pass',
        detail:
          imgProbe.width < 320
            ? `Loaded (${imgProbe.width}×${imgProbe.height}px) — resolution looks low for ${format}.`
            : diffPct > 0.55
            ? `Loaded (${imgProbe.width}×${imgProbe.height}px) — aspect ratio differs from recommended ${expectedRatio.label}; image will crop with object-cover.`
            : `Loaded cleanly (${imgProbe.width}×${imgProbe.height}px, matches ${format}).`,
      });
    }

    list.push({
      id: 'mobile-override',
      label: 'Mobile Creative',
      status: overrideMobileUrl.trim() ? 'pass' : 'warn',
      detail: overrideMobileUrl.trim()
        ? 'Dedicated mobile image configured.'
        : 'No mobile-specific image; desktop image will be reused on phones.',
    });

    list.push({
      id: 'alt-text',
      label: 'Accessibility Alt Text',
      status: !activeImageUrl || overrideAlt.trim() ? 'pass' : 'warn',
      detail: !activeImageUrl
        ? 'Not required for text-only ads.'
        : overrideAlt.trim()
        ? `Alt text set (“${overrideAlt.trim().slice(0, 60)}”).`
        : 'Missing alt text; falls back to headline or advertiser name.',
    });

    if (selectedCampaign) {
      const st = getCampaignDeliveryState(selectedCampaign);
      list.push({
        id: 'approval-schedule',
        label: 'Campaign Approval & Schedule',
        status: st === 'live' ? 'pass' : st === 'scheduled' ? 'warn' : 'fail',
        detail:
          st === 'live'
            ? 'Active, owner-approved, and within schedule dates.'
            : st === 'scheduled'
            ? `Scheduled to start on ${selectedCampaign.startDate}.`
            : st === 'expired'
            ? `Expired on ${selectedCampaign.endDate}.`
            : st === 'awaiting-approval'
            ? 'Needs owner approval before public delivery.'
            : `Current campaign status is “${selectedCampaign.status}”.`,
      });
    }

    if (ignoresSubs) {
      list.push({
        id: 'targeting-note',
        label: 'Subcategory Behavior',
        status: 'warn',
        detail: 'This global placement always ignores subcategory restrictions and shows sitewide.',
      });
    } else if (isHub && !contextKey) {
      list.push({
        id: 'targeting-note',
        label: 'Subcategory Behavior',
        status: 'pass',
        detail: 'Unfiltered hub page allows active campaigns assigned here even if subcategory-targeted.',
      });
    } else if (selectedCampaign) {
      const matches = matchesSubcategoryTargeting(
        selectedCampaign,
        contextKey || undefined,
        placement
      );
      list.push({
        id: 'targeting-note',
        label: 'Subcategory Match',
        status: matches ? 'pass' : 'fail',
        detail: matches
          ? contextKey
            ? `Matches context “${contextKey}”.`
            : 'No subcategory restriction — matches everywhere.'
          : contextKey
          ? `Blocked on “${contextKey}” by campaign subcategory targeting.`
          : 'Campaign requires a matching subcategory page.',
      });
    }

    return list;
  }, [
    format,
    device,
    settings,
    placement,
    overrideDestinationUrl,
    activeImageUrl,
    overrideHeadline,
    overrideDescription,
    imgProbe,
    overrideMobileUrl,
    overrideAlt,
    selectedCampaign,
    contextKey,
  ]);

  const summaryCounts = useMemo(() => {
    return checks.reduce(
      (acc, c) => {
        acc[c.status] += 1;
        return acc;
      },
      { pass: 0, warn: 0, fail: 0 }
    );
  }, [checks]);

  const matchingMatrix = useMemo(() => {
    const eligible: AdCampaign[] = [];
    const blocked: Array<{ campaign: AdCampaign; reason: string }> = [];
    for (const c of campaigns) {
      const reason = getBlockedReason(c, placement, device, contextKey || undefined, settings);
      if (reason) blocked.push({ campaign: c, reason });
      else eligible.push(c);
    }
    return { eligible, blocked };
  }, [campaigns, placement, device, contextKey, settings]);

  const formatMetrics = useMemo(() => {
    const statsByCampaign = new Map<string, AdStat>();
    for (const s of stats) statsByCampaign.set(s.campaignId || s.id, s);

    const campaignById = new Map<string, AdCampaign>();
    for (const c of campaigns) campaignById.set(c.id, c);

    const colors: Record<AdFormat, string> = {
      banner: '#A56572',
      native: '#8C715B',
      rectangle: '#C9A98F',
      sidebar: '#6E5A4F',
      'in-content': '#B8848E',
      responsive: '#34312F',
    };

    const rows = AD_FORMATS.map((fmt) => {
      const fmtCampaigns = campaigns.filter((c) => c.format === fmt.id);
      let liveCount = 0;
      let rendered = 0;
      let impressions = 0;
      let clicks = 0;
      let desktopImp = 0;
      let mobileImp = 0;
      let tabletImp = 0;
      let desktopClk = 0;
      let mobileClk = 0;
      let tabletClk = 0;

      for (const c of fmtCampaigns) {
        if (getCampaignDeliveryState(c) === 'live') liveCount += 1;
        const st = statsByCampaign.get(c.id);
        if (!st) continue;
        rendered += Number(st.rendered) || 0;
        impressions += Number(st.impressions) || 0;
        clicks += Number(st.clicks) || 0;
        desktopImp += Number(st.desktopImpressions) || 0;
        mobileImp += Number(st.mobileImpressions) || 0;
        tabletImp += Number(st.tabletImpressions) || 0;
        desktopClk += Number(st.desktopClicks) || 0;
        mobileClk += Number(st.mobileClicks) || 0;
        tabletClk += Number(st.tabletClicks) || 0;
      }

      const ctr = impressions > 0 ? (clicks / impressions) * 100 : 0;
      const viewabilityPct =
        rendered > 0 ? Math.min(100, (impressions / rendered) * 100) : null;
      const topPlacementsMap = new Map<
        AdPlacementId,
        { rendered: number; impressions: number; clicks: number }
      >();
      for (const ps of placementStats) {
        const owner = campaignById.get(ps.campaignId);
        if (!owner || owner.format !== fmt.id) continue;
        const prev = topPlacementsMap.get(ps.placement) || {
          rendered: 0,
          impressions: 0,
          clicks: 0,
        };
        prev.rendered += Number(ps.rendered) || 0;
        prev.impressions += Number(ps.impressions) || 0;
        prev.clicks += Number(ps.clicks) || 0;
        topPlacementsMap.set(ps.placement, prev);
      }

      const placementsBreakdown = Array.from(topPlacementsMap.entries())
        .map(([pid, vals]) => ({
          placement: pid,
          label: getPlacementMeta(pid)?.label || pid,
          rendered: vals.rendered,
          impressions: vals.impressions,
          clicks: vals.clicks,
          ctr: vals.impressions > 0 ? (vals.clicks / vals.impressions) * 100 : 0,
          viewabilityPct:
            vals.rendered > 0
              ? Math.min(100, (vals.impressions / vals.rendered) * 100)
              : null,
        }))
        .sort((a, b) => b.impressions - a.impressions || b.clicks - a.clicks);

      return {
        format: fmt.id,
        label: fmt.label,
        color: colors[fmt.id],
        campaignCount: fmtCampaigns.length,
        liveCount,
        rendered,
        impressions,
        clicks,
        ctr: Number(ctr.toFixed(2)),
        viewabilityPct:
          viewabilityPct !== null ? Number(viewabilityPct.toFixed(1)) : null,
        viewabilityChartValue:
          viewabilityPct !== null ? Number(viewabilityPct.toFixed(1)) : 0,
        desktopImp,
        mobileImp,
        tabletImp,
        desktopClk,
        mobileClk,
        tabletClk,
        desktopShare: impressions > 0 ? Math.round((desktopImp / impressions) * 100) : 0,
        mobileShare: impressions > 0 ? Math.round((mobileImp / impressions) * 100) : 0,
        tabletShare: impressions > 0 ? Math.round((tabletImp / impressions) * 100) : 0,
        placementsBreakdown,
      };
    });

    const totalRendered = rows.reduce((s, r) => s + r.rendered, 0);
    const totalImpressions = rows.reduce((s, r) => s + r.impressions, 0);
    const totalClicks = rows.reduce((s, r) => s + r.clicks, 0);
    const overallCtr = totalImpressions > 0 ? (totalClicks / totalImpressions) * 100 : 0;
    const overallViewabilityPct =
      totalRendered > 0 ? Math.min(100, (totalImpressions / totalRendered) * 100) : null;
    const withData = rows.filter((r) => r.impressions > 0);
    const bestCtrRow = [...withData].sort((a, b) => b.ctr - a.ctr || b.clicks - a.clicks)[0] || null;
    const topImpressionsRow = [...withData].sort((a, b) => b.impressions - a.impressions)[0] || null;

    // Daily time series from real Firestore adDailyStats documents
    const dayCount = trendRange === '7d' ? 7 : trendRange === '30d' ? 30 : 14;
    const dateBuckets = new Map<
      string,
      { rendered: number; impressions: number; clicks: number }
    >();
    const today = new Date();
    for (let i = dayCount - 1; i >= 0; i -= 1) {
      const dt = new Date(
        Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - i)
      );
      dateBuckets.set(getAdUtcDateKey(dt), { rendered: 0, impressions: 0, clicks: 0 });
    }

    for (const ds of dailyStats) {
      if (!ds?.date || !dateBuckets.has(ds.date)) continue;
      if (trendFormatFilter !== 'all') {
        const owner = campaignById.get(ds.campaignId);
        if (!owner || owner.format !== trendFormatFilter) continue;
      }
      const bucket = dateBuckets.get(ds.date)!;
      bucket.rendered += Number(ds.rendered) || 0;
      bucket.impressions += Number(ds.impressions) || 0;
      bucket.clicks += Number(ds.clicks) || 0;
    }

    const dailySeries = Array.from(dateBuckets.entries()).map(([dateKey, vals]) => {
      const shortDate = `${Number(dateKey.slice(5, 7))}/${Number(dateKey.slice(8, 10))}`;
      const viewability =
        vals.rendered > 0
          ? Number(Math.min(100, (vals.impressions / vals.rendered) * 100).toFixed(1))
          : 0;
      const ctr =
        vals.impressions > 0
          ? Number(((vals.clicks / vals.impressions) * 100).toFixed(2))
          : 0;
      return {
        date: dateKey,
        label: shortDate,
        rendered: vals.rendered,
        impressions: vals.impressions,
        clicks: vals.clicks,
        viewability,
        ctr,
      };
    });

    const dailyHasData = dailySeries.some(
      (pt) => pt.rendered > 0 || pt.impressions > 0 || pt.clicks > 0
    );

    const periodRendered = dailySeries.reduce((s, d) => s + d.rendered, 0);
    const periodImpressions = dailySeries.reduce((s, d) => s + d.impressions, 0);
    const periodClicks = dailySeries.reduce((s, d) => s + d.clicks, 0);
    const periodViewabilityPct =
      periodRendered > 0
        ? Number(Math.min(100, (periodImpressions / periodRendered) * 100).toFixed(1))
        : null;

    return {
      rows,
      totalRendered,
      totalImpressions,
      totalClicks,
      overallCtr: Number(overallCtr.toFixed(2)),
      overallViewabilityPct:
        overallViewabilityPct !== null ? Number(overallViewabilityPct.toFixed(1)) : null,
      bestCtrRow,
      topImpressionsRow,
      hasAnyData: totalRendered > 0 || totalImpressions > 0 || totalClicks > 0,
      dailySeries,
      dailyHasData,
      periodRendered,
      periodImpressions,
      periodClicks,
      periodViewabilityPct,
    };
  }, [campaigns, stats, placementStats, dailyStats, trendRange, trendFormatFilter]);

  const preferVertical =
    containerMode === 'sidebar' ||
    (device === 'desktop' &&
      (placement === 'blog-article-sidebar' || placement === 'product-details-sidebar'));

  const frameWidthClass =
    device === 'mobile'
      ? 'max-w-[375px]'
      : device === 'tablet'
      ? 'max-w-[768px]'
      : containerMode === 'sidebar'
      ? 'max-w-[340px]'
      : containerMode === 'article'
      ? 'max-w-[720px]'
      : 'w-full';

  const activeFormatMeta = AD_FORMATS.find((f) => f.id === format) || AD_FORMATS[0];

  return (
    <div className="space-y-6">
      {/* Header & Sub-Tab Switcher */}
      <div className="bg-white border border-[#E5DBD1] rounded-3xl p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="inline-flex items-center gap-1.5 text-[11px] uppercase tracking-[0.18em] font-medium text-[#A56572] mb-1">
              {inspectorTab === 'validator' ? (
                <FlaskConical className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <BarChart3 className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>
                {inspectorTab === 'validator' ? 'Real-Time Validation' : 'Format Performance'}
              </span>
            </p>
            <h2 className="font-serif text-2xl font-semibold text-[#34312F]">
              Ad Slot Validation Inspector
            </h2>
            <p className="text-xs text-[#7B736C] mt-1">
              {inspectorTab === 'validator'
                ? 'Test banner, native, rectangle, sidebar, in-content, and responsive formats using your live ad renderer and targeting rules. Changes here are sandbox-only and do not alter live campaigns.'
                : 'Live click-through rate and viewable impression metrics grouped by ad format. Every counted impression meets the active viewability rule (at least 25% visible for 750ms).'}
            </p>
          </div>

          <div className="inline-flex items-center gap-1 p-1 rounded-full bg-[#FAF7F4] border border-[#E5DBD1] shrink-0">
            <button
              type="button"
              onClick={() => setInspectorTab('validator')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium transition-colors cursor-pointer ${
                inspectorTab === 'validator'
                  ? 'bg-white text-[#34312F] shadow-xs'
                  : 'text-[#6B645E] hover:text-[#34312F]'
              }`}
            >
              <FlaskConical className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Live Validator</span>
            </button>
            <button
              type="button"
              onClick={() => setInspectorTab('metrics')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium transition-colors cursor-pointer ${
                inspectorTab === 'metrics'
                  ? 'bg-white text-[#34312F] shadow-xs'
                  : 'text-[#6B645E] hover:text-[#34312F]'
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Performance Metrics</span>
            </button>
          </div>
        </div>

        {inspectorTab === 'validator' && (
          <>
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#EFE8E1]">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-1 p-1 rounded-full bg-[#FAF7F4] border border-[#E5DBD1]">
              {(
                [
                  { id: 'desktop' as const, label: 'Desktop', icon: Monitor },
                  { id: 'tablet' as const, label: 'Tablet', icon: Tablet },
                  { id: 'mobile' as const, label: 'Mobile', icon: Smartphone },
                ] as const
              ).map((vp) => {
                const Icon = vp.icon;
                const active = device === vp.id;
                return (
                  <button
                    key={vp.id}
                    type="button"
                    onClick={() => setDevice(vp.id)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium cursor-pointer transition-colors ${
                      active
                        ? 'bg-white text-[#34312F] shadow-xs'
                        : 'text-[#6B645E] hover:text-[#34312F]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{vp.label}</span>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => setCompareAllCore((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border text-xs font-medium transition-colors cursor-pointer ${
                compareAllCore
                  ? 'bg-[#A56572] border-[#A56572] text-white'
                  : 'bg-white border-[#DFD5CA] text-[#34312F] hover:border-[#A56572]'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{compareAllCore ? 'Single Format View' : 'Compare 4 Core Formats'}</span>
            </button>
          </div>
        </div>

        {/* Format Selector */}
        <div className="space-y-2">
          <p className="text-[11px] uppercase tracking-[0.16em] font-semibold text-[#7B736C]">
            Format Under Test
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
            {AD_FORMATS.map((fmt) => {
              const active = !compareAllCore && format === fmt.id;
              return (
                <button
                  key={fmt.id}
                  type="button"
                  onClick={() => {
                    setCompareAllCore(false);
                    setFormat(fmt.id);
                    if (fmt.id === 'sidebar') setContainerMode('sidebar');
                    else if (fmt.id === 'in-content') setContainerMode('article');
                    else setContainerMode('stream');
                  }}
                  className={`px-3 py-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#F4E8E5] border-[#A56572]'
                      : 'bg-[#FAF7F4] border-[#EAE1D8] hover:border-[#C9A98F]'
                  }`}
                >
                  <p className="text-xs font-semibold text-[#34312F]">{fmt.label}</p>
                  <p className="text-[10px] text-[#7B736C] mt-0.5 truncate">
                    {device === 'mobile' ? fmt.recommendedMobile : fmt.recommendedDesktop}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        {/* Campaign, Placement & Context Controls */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3 pt-2 border-t border-[#EFE8E1]">
          <div>
            <label className="block text-[11px] font-medium text-[#5E5751] mb-1">
              Campaign Source
            </label>
            <select
              value={selectedCampaign?.id || ''}
              onChange={(e) => setSelectedCampaignId(e.target.value)}
              className="w-full px-3 py-2 bg-white border border-[#E5DBD1] rounded-xl text-xs text-[#34312F] focus:outline-none focus:border-[#A56572]"
            >
              {campaigns.length === 0 ? (
                <option value="">No campaigns yet (sandbox)</option>
              ) : (
                campaigns.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.status})
                  </option>
                ))
              )}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-[#5E5751] mb-1">
              Placement Slot
            </label>
            <select
              value={placement}
              onChange={(e) => setPlacement(e.target.value as AdPlacementId)}
              className="w-full px-3 py-2 bg-white border border-[#E5DBD1] rounded-xl text-xs text-[#34312F] focus:outline-none focus:border-[#A56572]"
            >
              {AD_PLACEMENTS.map((pl) => (
                <option key={pl.id} value={pl.id}>
                  {pl.label} ({pl.id})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-[#5E5751] mb-1">
              Page / Category Context
            </label>
            <select
              value={contextKey}
              onChange={(e) => setContextKey(e.target.value)}
              className="w-full px-3 py-2 bg-white border border-[#E5DBD1] rounded-xl text-xs text-[#34312F] focus:outline-none focus:border-[#A56572]"
            >
              {contextOptions.map((opt) => (
                <option key={opt.key || 'global'} value={opt.key}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-[#5E5751] mb-1">
              Container Frame
            </label>
            <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#FAF7F4] border border-[#E5DBD1]">
              {(
                [
                  { id: 'stream' as const, label: 'Wide' },
                  { id: 'article' as const, label: 'Article' },
                  { id: 'sidebar' as const, label: 'Rail' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setContainerMode(m.id)}
                  className={`py-1 rounded-lg text-[11px] font-medium cursor-pointer transition-colors ${
                    containerMode === m.id
                      ? 'bg-white text-[#34312F] shadow-xs'
                      : 'text-[#6B645E] hover:text-[#34312F]'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>
          </div>
          </>
        )}
      </div>

      {/* PERFORMANCE METRICS OVERVIEW TAB */}
      {inspectorTab === 'metrics' && (
        <div className="space-y-6">
          {/* KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-[#E5DBD1] rounded-2xl p-5">
              <div className="flex items-center justify-between text-[#7B736C] mb-2">
                <span className="text-[11px] uppercase tracking-[0.14em] font-semibold">
                  Viewable Impressions
                </span>
                <Eye className="w-4 h-4 text-[#A56572]" aria-hidden="true" />
              </div>
              <p className="font-serif text-3xl font-semibold text-[#34312F] tabular-nums">
                {formatMetrics.totalImpressions.toLocaleString()}
              </p>
              <p className="text-[11px] text-[#7B736C] mt-1 tabular-nums">
                {formatMetrics.totalRendered > 0
                  ? `${formatMetrics.totalRendered.toLocaleString()} rendered slots tracked`
                  : 'Rule: >=25% in view for 750ms'}
              </p>
            </div>

            <div className="bg-white border border-[#E5DBD1] rounded-2xl p-5">
              <div className="flex items-center justify-between text-[#7B736C] mb-2">
                <span className="text-[11px] uppercase tracking-[0.14em] font-semibold">
                  True Viewability Rate
                </span>
                <CheckCircle2 className="w-4 h-4 text-[#2F6844]" aria-hidden="true" />
              </div>
              <p className="font-serif text-3xl font-semibold text-[#34312F] tabular-nums">
                {formatMetrics.periodViewabilityPct !== null
                  ? `${formatMetrics.periodViewabilityPct.toFixed(1)}%`
                  : formatMetrics.overallViewabilityPct !== null
                  ? `${formatMetrics.overallViewabilityPct.toFixed(1)}%`
                  : '—'}
              </p>
              <p className="text-[11px] text-[#7B736C] mt-1 tabular-nums">
                {formatMetrics.periodViewabilityPct !== null
                  ? `${formatMetrics.periodImpressions.toLocaleString()} / ${formatMetrics.periodRendered.toLocaleString()} (${trendRange})`
                  : 'Starts calculating on new ad renders'}
              </p>
            </div>

            <div className="bg-white border border-[#E5DBD1] rounded-2xl p-5">
              <div className="flex items-center justify-between text-[#7B736C] mb-2">
                <span className="text-[11px] uppercase tracking-[0.14em] font-semibold">
                  Total Clicks
                </span>
                <MousePointerClick className="w-4 h-4 text-[#A56572]" aria-hidden="true" />
              </div>
              <p className="font-serif text-3xl font-semibold text-[#34312F] tabular-nums">
                {formatMetrics.totalClicks.toLocaleString()}
              </p>
              <p className="text-[11px] text-[#7B736C] mt-1">
                Across {campaigns.length} {campaigns.length === 1 ? 'campaign' : 'campaigns'}
              </p>
            </div>

            <div className="bg-white border border-[#E5DBD1] rounded-2xl p-5">
              <div className="flex items-center justify-between text-[#7B736C] mb-2">
                <span className="text-[11px] uppercase tracking-[0.14em] font-semibold">
                  Overall CTR
                </span>
                <BarChart3 className="w-4 h-4 text-[#A56572]" aria-hidden="true" />
              </div>
              <p className="font-serif text-3xl font-semibold text-[#34312F] tabular-nums">
                {formatMetrics.overallCtr.toFixed(2)}%
              </p>
              <p className="text-[11px] text-[#7B736C] mt-1 tabular-nums">
                {formatMetrics.bestCtrRow
                  ? `Best: ${formatMetrics.bestCtrRow.label} (${formatMetrics.bestCtrRow.ctr.toFixed(2)}%)`
                  : 'Waiting for traffic'}
              </p>
            </div>
          </div>

          {/* Daily Trend Chart */}
          <div className="bg-white border border-[#E5DBD1] rounded-3xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-serif text-xl font-semibold text-[#34312F]">
                  {trendMode === 'volume'
                    ? 'Daily Ad Reach & Engagement Trend'
                    : 'Daily Viewability Rate & CTR Trend'}
                </h3>
                <p className="text-xs text-[#7B736C] mt-0.5">
                  Powered by daily UTC ad stat rollups across rendered, viewable, and click events.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Filter daily trend by ad format"
                  value={trendFormatFilter}
                  onChange={(e) => setTrendFormatFilter(e.target.value as 'all' | AdFormat)}
                  className="px-3 py-1.5 bg-[#FAF7F4] border border-[#E5DBD1] rounded-full text-xs text-[#34312F] focus:outline-none focus:border-[#A56572]"
                >
                  <option value="all">All Formats</option>
                  {AD_FORMATS.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.label}
                    </option>
                  ))}
                </select>
                <div className="inline-flex items-center gap-1 p-1 rounded-full bg-[#FAF7F4] border border-[#E5DBD1]">
                  {(['7d', '14d', '30d'] as const).map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setTrendRange(r)}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-medium cursor-pointer transition-colors ${
                        trendRange === r
                          ? 'bg-white text-[#34312F] shadow-xs'
                          : 'text-[#6B645E] hover:text-[#34312F]'
                      }`}
                    >
                      {r.toUpperCase()}
                    </button>
                  ))}
                </div>
                <div className="inline-flex items-center gap-1 p-1 rounded-full bg-[#FAF7F4] border border-[#E5DBD1]">
                  <button
                    type="button"
                    onClick={() => setTrendMode('volume')}
                    className={`px-3 py-1 rounded-full text-xs font-medium cursor-pointer transition-colors ${
                      trendMode === 'volume'
                        ? 'bg-white text-[#34312F] shadow-xs'
                        : 'text-[#6B645E] hover:text-[#34312F]'
                    }`}
                  >
                    Volume
                  </button>
                  <button
                    type="button"
                    onClick={() => setTrendMode('rates')}
                    className={`px-3 py-1 rounded-full text-xs font-medium cursor-pointer transition-colors ${
                      trendMode === 'rates'
                        ? 'bg-white text-[#34312F] shadow-xs'
                        : 'text-[#6B645E] hover:text-[#34312F]'
                    }`}
                  >
                    Rates (%)
                  </button>
                </div>
              </div>
            </div>

            {formatMetrics.dailyHasData ? (
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart
                    data={formatMetrics.dailySeries}
                    margin={{ top: 10, right: 16, left: 0, bottom: 8 }}
                  >
                    <defs>
                      <linearGradient id="adTrendPrimary" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#A56572" stopOpacity={0.28} />
                        <stop offset="95%" stopColor="#A56572" stopOpacity={0.02} />
                      </linearGradient>
                      <linearGradient id="adTrendSecondary" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#8C715B" stopOpacity={0.22} />
                        <stop offset="95%" stopColor="#8C715B" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#EFE8E1" vertical={false} />
                    <XAxis
                      dataKey="label"
                      tick={{ fill: '#5E5751', fontSize: 11 }}
                      axisLine={{ stroke: '#E5DBD1' }}
                      tickLine={false}
                    />
                    <YAxis
                      tick={{ fill: '#7B736C', fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      tickFormatter={(v) =>
                        trendMode === 'rates' ? `${v}%` : Number(v).toLocaleString()
                      }
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#FFFDFA',
                        border: '1px solid #E5DBD1',
                        borderRadius: '14px',
                        fontSize: '12px',
                      }}
                      formatter={(val, name) => {
                        const num = Number(val ?? 0);
                        if (trendMode === 'rates') {
                          return [
                            `${num.toFixed(name === 'CTR' ? 2 : 1)}%`,
                            String(name ?? ''),
                          ];
                        }
                        return [num.toLocaleString(), String(name ?? '')];
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: '11px' }} />
                    {trendMode === 'volume' ? (
                      <>
                        <Area
                          type="monotone"
                          dataKey="rendered"
                          name="Rendered"
                          stroke="#C9A98F"
                          strokeWidth={1.75}
                          fill="transparent"
                          dot={false}
                        />
                        <Area
                          type="monotone"
                          dataKey="impressions"
                          name="Viewable Impr."
                          stroke="#A56572"
                          strokeWidth={2.25}
                          fill="url(#adTrendPrimary)"
                          dot={{ r: 2.5 }}
                        />
                        <Area
                          type="monotone"
                          dataKey="clicks"
                          name="Clicks"
                          stroke="#34312F"
                          strokeWidth={2}
                          fill="url(#adTrendSecondary)"
                          dot={false}
                        />
                      </>
                    ) : (
                      <>
                        <Area
                          type="monotone"
                          dataKey="viewability"
                          name="Viewability %"
                          stroke="#2F6844"
                          strokeWidth={2.25}
                          fill="transparent"
                          dot={{ r: 2.5 }}
                        />
                        <Area
                          type="monotone"
                          dataKey="ctr"
                          name="CTR"
                          stroke="#A56572"
                          strokeWidth={2.25}
                          fill="url(#adTrendPrimary)"
                          dot={{ r: 2.5 }}
                        />
                      </>
                    )}
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <div className="rounded-2xl border border-dashed border-[#DFD5CA] bg-[#FAF7F4] p-8 text-center space-y-1.5">
                <p className="font-serif text-lg text-[#34312F]">
                  Daily trend data is collecting
                </p>
                <p className="text-xs text-[#7B736C] max-w-md mx-auto">
                  As live ads render, meet viewability (&ge;25% in view for 750ms), or earn clicks today and onward, daily points will plot automatically for the last {trendRange.toUpperCase()}.
                </p>
              </div>
            )}
          </div>

          {/* Chart comparing formats */}
          <div className="bg-white border border-[#E5DBD1] rounded-3xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-serif text-xl font-semibold text-[#34312F]">
                  {metricsChartMode === 'ctr'
                    ? 'Click-Through Rate (CTR) by Format'
                    : metricsChartMode === 'viewability'
                    ? 'True Viewability Rate by Format'
                    : 'Viewable Impressions by Format'}
                </h3>
                <p className="text-xs text-[#7B736C] mt-0.5">
                  Calculated directly from recorded campaign stats, rendered slots, and verified viewability events.
                </p>
              </div>
              <div className="inline-flex items-center gap-1 p-1 rounded-full bg-[#FAF7F4] border border-[#E5DBD1]">
                <button
                  type="button"
                  onClick={() => setMetricsChartMode('ctr')}
                  className={`px-3 py-1 rounded-full text-xs font-medium cursor-pointer transition-colors ${
                    metricsChartMode === 'ctr'
                      ? 'bg-white text-[#34312F] shadow-xs'
                      : 'text-[#6B645E] hover:text-[#34312F]'
                  }`}
                >
                  CTR (%)
                </button>
                <button
                  type="button"
                  onClick={() => setMetricsChartMode('viewability')}
                  className={`px-3 py-1 rounded-full text-xs font-medium cursor-pointer transition-colors ${
                    metricsChartMode === 'viewability'
                      ? 'bg-white text-[#34312F] shadow-xs'
                      : 'text-[#6B645E] hover:text-[#34312F]'
                  }`}
                >
                  Viewability (%)
                </button>
                <button
                  type="button"
                  onClick={() => setMetricsChartMode('impressions')}
                  className={`px-3 py-1 rounded-full text-xs font-medium cursor-pointer transition-colors ${
                    metricsChartMode === 'impressions'
                      ? 'bg-white text-[#34312F] shadow-xs'
                      : 'text-[#6B645E] hover:text-[#34312F]'
                  }`}
                >
                  Viewable Impr.
                </button>
              </div>
            </div>

            {formatMetrics.hasAnyData ? (
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={formatMetrics.rows}
                    margin={{ top: 10, right: 16, left: 0, bottom: 8 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#EFE8E1" vertical={false} />
                    <XAxis
                      dataKey="label"
                      tick={{ fill: '#5E5751', fontSize: 12 }}
                      axisLine={{ stroke: '#E5DBD1' }}
                      tickLine={false}
                    />
                    <YAxis
                      tick={{ fill: '#7B736C', fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      tickFormatter={(v) =>
                        metricsChartMode === 'ctr' || metricsChartMode === 'viewability'
                          ? `${v}%`
                          : Number(v).toLocaleString()
                      }
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#FFFDFA',
                        border: '1px solid #E5DBD1',
                        borderRadius: '14px',
                        fontSize: '12px',
                      }}
                      formatter={(val) => {
                        const num = Number(val ?? 0);
                        if (metricsChartMode === 'ctr') return [`${num.toFixed(2)}%`, 'CTR'];
                        if (metricsChartMode === 'viewability') {
                          return [`${num.toFixed(1)}%`, 'Viewability Rate'];
                        }
                        return [num.toLocaleString(), 'Viewable Impressions'];
                      }}
                    />
                    <Bar
                      dataKey={
                        metricsChartMode === 'ctr'
                          ? 'ctr'
                          : metricsChartMode === 'viewability'
                          ? 'viewabilityChartValue'
                          : 'impressions'
                      }
                      radius={[10, 10, 0, 0]}
                    >
                      {formatMetrics.rows.map((entry) => (
                        <Cell key={entry.format} fill={entry.color} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <div className="rounded-2xl border border-dashed border-[#DFD5CA] bg-[#FAF7F4] p-10 text-center space-y-1.5">
                <p className="font-serif text-xl text-[#34312F]">No ad metrics recorded yet</p>
                <p className="text-xs text-[#7B736C] max-w-md mx-auto">
                  As soon as readers view active campaigns for at least 750ms (&ge;25% in view) or click an ad, real CTR and viewability totals will appear here by format.
                </p>
              </div>
            )}
          </div>

          {/* Detailed Format Breakdown Table */}
          <div className="bg-white border border-[#E5DBD1] rounded-3xl p-6 space-y-4">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div>
                <h3 className="font-serif text-xl font-semibold text-[#34312F]">
                  Format Breakdown &amp; Device Viewability
                </h3>
                <p className="text-xs text-[#7B736C] mt-0.5">
                  Click any format row to open it directly inside the Live Validator.
                </p>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#EAE1D8] text-[11px] uppercase tracking-[0.12em] text-[#7B736C]">
                    <th className="py-2.5 pr-4 font-semibold">Format</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Campaigns</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Rendered</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Viewable</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Viewability</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Clicks</th>
                    <th className="py-2.5 px-3 font-semibold text-right">CTR</th>
                    <th className="py-2.5 pl-4 font-semibold">Device Split (D / T / M)</th>
                  </tr>
                </thead>
                <tbody>
                  {formatMetrics.rows.map((row) => (
                    <tr
                      key={row.format}
                      onClick={() => {
                        setFormat(row.format);
                        setCompareAllCore(false);
                        setInspectorTab('validator');
                        if (row.format === 'sidebar') setContainerMode('sidebar');
                        else if (row.format === 'in-content') setContainerMode('article');
                        else setContainerMode('stream');
                      }}
                      className="border-b border-[#F2ECE6] last:border-b-0 hover:bg-[#FAF7F4] transition-colors cursor-pointer"
                    >
                      <td className="py-3 pr-4">
                        <div className="flex items-center gap-2.5">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: row.color }}
                            aria-hidden="true"
                          />
                          <div>
                            <p className="font-semibold text-[#34312F]">{row.label}</p>
                            <p className="text-[10px] text-[#7B736C]">
                              {row.liveCount} live of {row.campaignCount}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums text-[#5E5751]">
                        {row.campaignCount}
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums text-[#7B736C]">
                        {row.rendered > 0 ? row.rendered.toLocaleString() : '—'}
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums font-medium text-[#34312F]">
                        {row.impressions.toLocaleString()}
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums font-medium text-[#2F6844]">
                        {row.viewabilityPct !== null ? `${row.viewabilityPct.toFixed(1)}%` : '—'}
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums text-[#5E5751]">
                        {row.clicks.toLocaleString()}
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums font-semibold text-[#A56572]">
                        {row.ctr.toFixed(2)}%
                      </td>
                      <td className="py-3 pl-4">
                        {row.impressions > 0 ? (
                          <div className="space-y-1 min-w-[160px]">
                            <div className="flex h-2 rounded-full overflow-hidden bg-[#F2EAE2]">
                              <div
                                className="bg-[#34312F]"
                                style={{ width: `${row.desktopShare}%` }}
                              />
                              <div
                                className="bg-[#C9A98F]"
                                style={{ width: `${row.tabletShare}%` }}
                              />
                              <div
                                className="bg-[#A56572]"
                                style={{ width: `${row.mobileShare}%` }}
                              />
                            </div>
                            <p className="text-[10px] text-[#7B736C] tabular-nums">
                              {row.desktopShare}% · {row.tabletShare}% · {row.mobileShare}%
                            </p>
                          </div>
                        ) : (
                          <span className="text-[11px] text-[#9A9088]">No data</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Placement breakdown per format */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {formatMetrics.rows.map((row) => (
              <div
                key={`pl-${row.format}`}
                className="bg-white border border-[#E5DBD1] rounded-2xl p-5 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: row.color }}
                      aria-hidden="true"
                    />
                    <h4 className="font-serif text-lg font-semibold text-[#34312F]">
                      {row.label}
                    </h4>
                  </div>
                  <span className="text-[11px] font-medium text-[#A56572] tabular-nums">
                    {row.ctr.toFixed(2)}% CTR
                  </span>
                </div>

                {row.placementsBreakdown.length === 0 ? (
                  <p className="text-[11px] text-[#8A8078] bg-[#FAF7F4] rounded-xl px-3 py-2.5 border border-dashed border-[#E5DBD1]">
                    No placement stats recorded for this format yet.
                  </p>
                ) : (
                  <ul className="space-y-2">
                    {row.placementsBreakdown.slice(0, 4).map((pl) => (
                      <li
                        key={`${row.format}-${pl.placement}`}
                        className="flex items-center justify-between gap-2 text-[11px] pb-1.5 border-b border-[#F4EEE8] last:border-b-0 last:pb-0"
                      >
                        <span className="text-[#4A4643] truncate">{pl.label}</span>
                        <span className="text-[#7B736C] tabular-nums whitespace-nowrap shrink-0">
                          {pl.impressions.toLocaleString()}
                          {pl.viewabilityPct !== null ? ` (${pl.viewabilityPct.toFixed(0)}% view)` : ''} · {pl.clicks} ({pl.ctr.toFixed(1)}%)
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Live Preview Stage */}
      {inspectorTab === 'validator' && (
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <div className="xl:col-span-8 space-y-6">
          <div className="bg-[#FCF9F4] border border-[#E5DBD1] rounded-3xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Columns2 className="w-4 h-4 text-[#A56572]" aria-hidden="true" />
                <h3 className="font-serif text-xl font-semibold text-[#34312F]">
                  {compareAllCore
                    ? 'Side-by-Side Core Format Preview'
                    : `${activeFormatMeta.label} Live Stage`}
                </h3>
              </div>
              <span className="text-[11px] text-[#7B736C] tabular-nums">
                {device === 'mobile'
                  ? '375px Mobile Viewport'
                  : device === 'tablet'
                  ? '768px Tablet Viewport'
                  : containerMode === 'sidebar'
                  ? '340px Sidebar Rail'
                  : containerMode === 'article'
                  ? '720px Article Column'
                  : 'Full Content Stream'}
              </span>
            </div>

            {compareAllCore ? (
              <div className="space-y-6">
                {CORE_COMPARE_FORMATS.map((fmtId) => {
                  const meta = AD_FORMATS.find((f) => f.id === fmtId);
                  const isSidebarFmt = fmtId === 'sidebar';
                  return (
                    <div key={fmtId} className="space-y-2 pt-3 border-t border-[#EAE1D6] first:border-t-0 first:pt-0">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="uppercase tracking-[0.16em] font-semibold text-[#7B736C]">
                          {meta?.label || fmtId}
                        </span>
                        <span className="text-[#8A8078]">
                          {device === 'mobile' ? meta?.recommendedMobile : meta?.recommendedDesktop}
                        </span>
                      </div>
                      <div
                        className={`mx-auto transition-all ${
                          isSidebarFmt && device === 'desktop'
                            ? 'max-w-[340px]'
                            : device === 'mobile'
                            ? 'max-w-[375px]'
                            : 'w-full'
                        }`}
                      >
                        <AdCreativeRenderer
                          campaign={sandboxCampaign}
                          format={fmtId}
                          device={device}
                          defaultBadgeLabel={settings.defaultBadgeLabel}
                          preferVertical={isSidebarFmt && device === 'desktop'}
                          interactive={false}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className={`mx-auto transition-all duration-200 ${frameWidthClass}`}>
                <AdCreativeRenderer
                  campaign={sandboxCampaign}
                  format={format}
                  device={device}
                  defaultBadgeLabel={settings.defaultBadgeLabel}
                  preferVertical={preferVertical}
                  interactive={false}
                />
                {!activeImageUrl && !overrideHeadline.trim() && !overrideDescription.trim() && (
                  <div className="rounded-2xl border border-dashed border-[#DFD5CA] bg-white p-8 text-center text-xs text-[#7B736C]">
                    No image, headline, or description provided — live pages will automatically collapse this empty slot.
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Sandbox Field Overrides */}
          <div className="bg-white border border-[#E5DBD1] rounded-3xl p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-serif text-lg font-semibold text-[#34312F]">
                Live Sandbox Creative Inputs
              </h3>
              {selectedCampaign && onEditCampaign && (
                <button
                  type="button"
                  onClick={() => onEditCampaign(selectedCampaign)}
                  className="text-xs font-medium text-[#A56572] hover:underline cursor-pointer"
                >
                  Open in Campaign Editor
                </button>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-[#5E5751] mb-1">
                  Advertiser Name
                </label>
                <input
                  type="text"
                  value={overrideAdvertiser}
                  onChange={(e) => setOverrideAdvertiser(e.target.value)}
                  placeholder="Sponsor brand name"
                  className="w-full px-3 py-2 border border-[#E5DBD1] rounded-xl text-xs text-[#34312F] focus:outline-none focus:border-[#A56572]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-[#5E5751] mb-1">
                  CTA Button Text
                </label>
                <input
                  type="text"
                  value={overrideCta}
                  onChange={(e) => setOverrideCta(e.target.value)}
                  placeholder="Learn More"
                  className="w-full px-3 py-2 border border-[#E5DBD1] rounded-xl text-xs text-[#34312F] focus:outline-none focus:border-[#A56572]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-[#5E5751] mb-1">
                  Headline (clear to test image-only)
                </label>
                <input
                  type="text"
                  value={overrideHeadline}
                  onChange={(e) => setOverrideHeadline(e.target.value)}
                  placeholder="Short editorial headline"
                  className="w-full px-3 py-2 border border-[#E5DBD1] rounded-xl text-xs text-[#34312F] focus:outline-none focus:border-[#A56572]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-[#5E5751] mb-1">
                  Destination URL
                </label>
                <input
                  type="text"
                  value={overrideDestinationUrl}
                  onChange={(e) => setOverrideDestinationUrl(e.target.value)}
                  placeholder="https://example.com or /beauty"
                  className="w-full px-3 py-2 border border-[#E5DBD1] rounded-xl text-xs text-[#34312F] focus:outline-none focus:border-[#A56572]"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-medium text-[#5E5751] mb-1">
                  Description
                </label>
                <textarea
                  rows={2}
                  value={overrideDescription}
                  onChange={(e) => setOverrideDescription(e.target.value)}
                  placeholder="Supporting promo copy (leave blank with blank headline for pure image banner)"
                  className="w-full px-3 py-2 border border-[#E5DBD1] rounded-xl text-xs text-[#34312F] focus:outline-none focus:border-[#A56572]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-[#5E5751] mb-1">
                  Desktop Image URL
                </label>
                <input
                  type="text"
                  value={overrideDesktopUrl}
                  onChange={(e) => setOverrideDesktopUrl(e.target.value)}
                  placeholder="https://..."
                  className="w-full px-3 py-2 border border-[#E5DBD1] rounded-xl text-xs text-[#34312F] focus:outline-none focus:border-[#A56572]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-[#5E5751] mb-1">
                  Mobile Image URL (Optional)
                </label>
                <input
                  type="text"
                  value={overrideMobileUrl}
                  onChange={(e) => setOverrideMobileUrl(e.target.value)}
                  placeholder="https://..."
                  className="w-full px-3 py-2 border border-[#E5DBD1] rounded-xl text-xs text-[#34312F] focus:outline-none focus:border-[#A56572]"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-medium text-[#5E5751] mb-1">
                  Image Alt Text
                </label>
                <input
                  type="text"
                  value={overrideAlt}
                  onChange={(e) => setOverrideAlt(e.target.value)}
                  placeholder="Describe the advertisement image for screen readers"
                  className="w-full px-3 py-2 border border-[#E5DBD1] rounded-xl text-xs text-[#34312F] focus:outline-none focus:border-[#A56572]"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Right: Real-Time Validation Checklist & Slot Eligibility */}
        <div className="xl:col-span-4 space-y-5">
          <div className="bg-white border border-[#E5DBD1] rounded-3xl p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-serif text-xl font-semibold text-[#34312F]">
                Validation Report
              </h3>
              <span className="text-[11px] text-[#7B736C] tabular-nums">
                {summaryCounts.pass} pass · {summaryCounts.warn} warn · {summaryCounts.fail} fail
              </span>
            </div>

            <ul className="space-y-3">
              {checks.map((item) => (
                <li
                  key={item.id}
                  className="flex items-start gap-2.5 pb-3 border-b border-[#F2ECE6] last:border-b-0 last:pb-0"
                >
                  <span className="mt-0.5">
                    <StatusIcon status={item.status} />
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#34312F]">{item.label}</p>
                    <p className="text-[11px] text-[#6B645E] leading-relaxed mt-0.5 break-words">
                      {item.detail}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          </div>

          <div className="bg-white border border-[#E5DBD1] rounded-3xl p-6 space-y-4">
            <div>
              <h3 className="font-serif text-xl font-semibold text-[#34312F]">
                Slot Eligibility
              </h3>
              <p className="text-[11px] text-[#7B736C] mt-0.5">
                Live match results for <span className="font-medium text-[#34312F]">{placement}</span>
                {contextKey ? (
                  <>
                    {' '}
                    on <span className="font-medium text-[#34312F]">{contextKey}</span>
                  </>
                ) : (
                  ' (unfiltered)'
                )}{' '}
                ({device}).
              </p>
            </div>

            <div className="space-y-2">
              <p className="text-[11px] uppercase tracking-[0.14em] font-semibold text-[#2F6844]">
                Eligible Campaigns ({matchingMatrix.eligible.length})
              </p>
              {matchingMatrix.eligible.length === 0 ? (
                <p className="text-xs text-[#7B736C] bg-[#FAF7F4] border border-dashed border-[#DFD5CA] rounded-xl px-3 py-2.5">
                  No active campaigns currently qualify for this slot and context.
                </p>
              ) : (
                <ul className="space-y-1.5">
                  {matchingMatrix.eligible.map((c) => (
                    <li
                      key={`elig-${c.id}`}
                      className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#F2F8F4] border border-[#CFE4D6] text-xs"
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedCampaignId(c.id)}
                        className="font-medium text-[#275639] hover:underline truncate text-left cursor-pointer"
                      >
                        {c.name}
                      </button>
                      <span className="text-[10px] text-[#4C7A5C] uppercase shrink-0">
                        {c.format}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {matchingMatrix.blocked.length > 0 && (
              <div className="space-y-2 pt-2 border-t border-[#EFE8E1]">
                <p className="text-[11px] uppercase tracking-[0.14em] font-semibold text-[#7B736C]">
                  Filtered Out ({matchingMatrix.blocked.length})
                </p>
                <ul className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                  {matchingMatrix.blocked.map(({ campaign: c, reason }) => (
                    <li
                      key={`blk-${c.id}`}
                      className="px-3 py-2 rounded-xl bg-[#FAF7F4] border border-[#EAE1D8] text-[11px]"
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedCampaignId(c.id)}
                        className="font-medium text-[#34312F] hover:text-[#A56572] cursor-pointer text-left"
                      >
                        {c.name}
                      </button>
                      <p className="text-[#7B736C] mt-0.5">{reason}</p>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>
      </div>
      )}
    </div>
  );
}
