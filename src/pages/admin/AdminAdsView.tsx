import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { buildResponsiveImageAttrs } from '../../lib/responsiveImages';
import {
  BarChart,
  Bar,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  Cell,
} from 'recharts';
import {
  Activity,
  BarChart3,
  Download,
  Eye,
  FlaskConical,
  Image as ImageIcon,
  Layers,
  LayoutGrid,
  Megaphone,
  MousePointerClick,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  deleteAdCampaign,
  deleteAdCreative,
  fetchAllAdAdminData,
  getCampaignDeliveryState,
  saveAdCreative,
  saveAdSettings,
  updateAdCampaignPriority,
  updateAdCampaignStatus,
  type CampaignDeliveryState,
} from '../../lib/adService';
import {
  IMAGE_FILE_INPUT_ACCEPT,
  inferImageMimeType,
  validateImageFileForUpload,
} from '../../lib/imageFormats';
import { uploadImageFile } from '../../lib/mediaUpload';
import { fetchAffiliateClicks, makeId } from '../../lib/cmsService';
import { useAds } from '../../context/AdContext';
import { ConfirmDialog } from '../../components/admin/ConfirmDialog';
import { MonetizationBreakdownPanel } from '../../components/admin/MonetizationBreakdownPanel';
import { AdCreativeRenderer } from '../../components/ads/AdSlot';
import { AdSlotInspectorPanel } from '../../components/admin/AdSlotInspectorPanel';
import { AdCampaignEditor } from './AdCampaignEditor';
import {
  AD_FORMATS,
  AD_PLACEMENTS,
  DEFAULT_AD_SETTINGS,
  getPlacementMeta,
  type AdCampaign,
  type AdCreative,
  type AdDailyStat,
  type AdDeviceTargeting,
  type AdFormat,
  type AdPlacementGroup,
  type AdPlacementId,
  type AdPlacementStat,
  type AdRotationMode,
  type AdSettingsData,
  type AdStat,
} from '../../types/ads';
import type {
  AffiliateClick,
  AffiliateLink,
  Article,
  ArticleStat,
  Product,
  UserRole,
} from '../../types/cms';

type AdsTab =
  | 'overview'
  | 'campaigns'
  | 'creatives'
  | 'placements'
  | 'inspector'
  | 'rotation'
  | 'analytics'
  | 'settings';

const STATE_BADGES: Record<CampaignDeliveryState, { label: string; cls: string }> = {
  live: { label: 'Live', cls: 'bg-[#E9F3EC] text-[#2F6844] border-[#CCE2D3]' },
  scheduled: { label: 'Scheduled', cls: 'bg-[#ECEFF5] text-[#405375] border-[#D5DCE8]' },
  expired: { label: 'Expired', cls: 'bg-[#F4EEEA] text-[#7D6C5E] border-[#E4DAD2]' },
  paused: { label: 'Paused', cls: 'bg-[#FDF4E7] text-[#8C5B1A] border-[#F0DFC2]' },
  draft: { label: 'Draft', cls: 'bg-[#F4F2F0] text-[#6B645E] border-[#E3DDD7]' },
  'awaiting-approval': { label: 'Needs Approval', cls: 'bg-[#FDF2F2] text-[#9E3535] border-[#F1D5D5]' },
  archived: { label: 'Archived', cls: 'bg-[#EFECE9] text-[#7B736C] border-[#DFD8D2]' },
};

const PLACEMENT_GROUPS: AdPlacementGroup[] = [
  'Homepage',
  'Categories',
  'Product Reviews',
  'Blog',
  'Authors & Global',
];

function formatCtr(impressions: number, clicks: number): string {
  if (!impressions || impressions <= 0) return '0.00%';
  return `${((clicks / impressions) * 100).toFixed(2)}%`;
}

function escapeCsvCell(val: string | number): string {
  const s = String(val ?? '');
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function AdminAdsView({
  currentUserId,
  role,
  affiliateLinks = [],
  products = [],
  articles = [],
  articleStats = [],
  onNavigateAffiliate,
}: {
  currentUserId: string;
  role: UserRole;
  affiliateLinks?: AffiliateLink[];
  products?: Product[];
  articles?: Article[];
  articleStats?: ArticleStat[];
  onNavigateAffiliate?: () => void;
}) {
  const isOwner = role === 'super_admin';
  const { refreshAds } = useAds();

  const [tab, setTab] = useState<AdsTab>('overview');
  const [campaigns, setCampaigns] = useState<AdCampaign[]>([]);
  const [creatives, setCreatives] = useState<AdCreative[]>([]);
  const [stats, setStats] = useState<AdStat[]>([]);
  const [placementStats, setPlacementStats] = useState<AdPlacementStat[]>([]);
  const [dailyStats, setDailyStats] = useState<AdDailyStat[]>([]);
  const [settings, setSettings] = useState<AdSettingsData>(DEFAULT_AD_SETTINGS);
  const [affiliateClicks, setAffiliateClicks] = useState<AffiliateClick[]>([]);
  const [affiliateClicksLoaded, setAffiliateClicksLoaded] = useState(false);
  const [affiliateClicksLoading, setAffiliateClicksLoading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Campaign list filters & editor
  const [editingCampaign, setEditingCampaign] = useState<AdCampaign | null | undefined>(undefined);
  const [previewCampaign, setPreviewCampaign] = useState<AdCampaign | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AdCampaign | null>(null);
  const [deleteCreativeTarget, setDeleteCreativeTarget] = useState<AdCreative | null>(null);
  const [campaignQuery, setCampaignQuery] = useState('');
  const [campaignStateFilter, setCampaignStateFilter] = useState<'all' | CampaignDeliveryState>('all');
  const [campaignFormatFilter, setCampaignFormatFilter] = useState<'all' | AdFormat>('all');

  // Creative Library upload state
  const [creativeTitle, setCreativeTitle] = useState('');
  const [creativeAdvertiser, setCreativeAdvertiser] = useState('');
  const [creativeFormat, setCreativeFormat] = useState<AdFormat>('banner');
  const [creativeDevice, setCreativeDevice] = useState<AdDeviceTargeting>('all');
  const [creativeAlt, setCreativeAlt] = useState('');
  const [uploadingCreative, setUploadingCreative] = useState(false);

  // Settings draft & save state
  const [settingsDraft, setSettingsDraft] = useState<AdSettingsData>(DEFAULT_AD_SETTINGS);
  const [savingSettings, setSavingSettings] = useState(false);

  // Priority draft map
  const [priorityDrafts, setPriorityDrafts] = useState<
    Record<string, { priority: number; rotationWeight: number }>
  >({});

  const flashNotice = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => {
      setNotice((cur) => (cur === msg ? null : cur));
    }, 3000);
  };

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const bundle = await fetchAllAdAdminData();
      setCampaigns(bundle.campaigns);
      setCreatives(bundle.creatives);
      setStats(bundle.stats);
      setPlacementStats(bundle.placementStats);
      setDailyStats(bundle.dailyStats);
      setSettings(bundle.settings);
      setSettingsDraft(bundle.settings);
      const map: Record<string, { priority: number; rotationWeight: number }> = {};
      bundle.campaigns.forEach((c) => {
        map[c.id] = { priority: c.priority || 50, rotationWeight: c.rotationWeight || 1 };
      });
      setPriorityDrafts(map);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load advertising data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (tab !== 'analytics' || affiliateClicksLoaded) return;
    let active = true;
    setAffiliateClicksLoading(true);
    fetchAffiliateClicks()
      .then((rows) => {
        if (!active) return;
        setAffiliateClicks(rows);
        setAffiliateClicksLoaded(true);
      })
      .catch(() => {
        if (active) setAffiliateClicksLoaded(true);
      })
      .finally(() => {
        if (active) setAffiliateClicksLoading(false);
      });
    return () => {
      active = false;
    };
  }, [tab, affiliateClicksLoaded]);

  useEffect(() => {
    if (!previewCampaign) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPreviewCampaign(null);
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [previewCampaign]);

  const statByCampaign = useMemo(() => {
    const map = new Map<string, AdStat>();
    stats.forEach((s) => map.set(s.campaignId, s));
    return map;
  }, [stats]);

  const totals = useMemo(() => {
    let impressions = 0;
    let clicks = 0;
    let desktopImp = 0;
    let mobileImp = 0;
    let tabletImp = 0;
    let desktopClk = 0;
    let mobileClk = 0;
    let tabletClk = 0;
    stats.forEach((s) => {
      impressions += s.impressions || 0;
      clicks += s.clicks || 0;
      desktopImp += s.desktopImpressions || 0;
      mobileImp += s.mobileImpressions || 0;
      tabletImp += s.tabletImpressions || 0;
      desktopClk += s.desktopClicks || 0;
      mobileClk += s.mobileClicks || 0;
      tabletClk += s.tabletClicks || 0;
    });
    const liveCount = campaigns.filter((c) => getCampaignDeliveryState(c) === 'live').length;
    const scheduledCount = campaigns.filter((c) => getCampaignDeliveryState(c) === 'scheduled').length;
    const pausedCount = campaigns.filter((c) => getCampaignDeliveryState(c) === 'paused').length;
    const needsApproval = campaigns.filter((c) => getCampaignDeliveryState(c) === 'awaiting-approval').length;
    return {
      impressions,
      clicks,
      desktopImp,
      mobileImp,
      tabletImp,
      desktopClk,
      mobileClk,
      tabletClk,
      liveCount,
      scheduledCount,
      pausedCount,
      needsApproval,
    };
  }, [campaigns, stats]);

  const campaignChartData = useMemo(
    () =>
      campaigns.slice(0, 8).map((c) => {
        const st = statByCampaign.get(c.id);
        return {
          name: c.name.length > 18 ? `${c.name.slice(0, 16)}…` : c.name,
          impressions: st?.impressions || 0,
          clicks: st?.clicks || 0,
        };
      }),
    [campaigns, statByCampaign]
  );

  const deviceChartData = useMemo(
    () => [
      { name: 'Desktop', impressions: totals.desktopImp, clicks: totals.desktopClk, fill: '#A56572' },
      { name: 'Mobile', impressions: totals.mobileImp, clicks: totals.mobileClk, fill: '#8C715B' },
      { name: 'Tablet', impressions: totals.tabletImp, clicks: totals.tabletClk, fill: '#C9A98F' },
    ],
    [totals]
  );

  const placementReport = useMemo(() => {
    const map = new Map<AdPlacementId, { impressions: number; clicks: number; campaigns: number }>();
    AD_PLACEMENTS.forEach((p) => map.set(p.id, { impressions: 0, clicks: 0, campaigns: 0 }));
    campaigns.forEach((c) => {
      if (getCampaignDeliveryState(c) === 'live') {
        (c.placements || []).forEach((pid) => {
          const entry = map.get(pid);
          if (entry) entry.campaigns += 1;
        });
      }
    });
    placementStats.forEach((ps) => {
      const entry = map.get(ps.placement);
      if (entry) {
        entry.impressions += ps.impressions || 0;
        entry.clicks += ps.clicks || 0;
      }
    });
    return AD_PLACEMENTS.map((p) => ({
      ...p,
      ...(map.get(p.id) || { impressions: 0, clicks: 0, campaigns: 0 }),
    }));
  }, [campaigns, placementStats]);

  const filteredCampaigns = useMemo(() => {
    const q = campaignQuery.trim().toLowerCase();
    return campaigns.filter((c) => {
      const st = getCampaignDeliveryState(c);
      if (campaignStateFilter !== 'all' && st !== campaignStateFilter) return false;
      if (campaignFormatFilter !== 'all' && c.format !== campaignFormatFilter) return false;
      if (q) {
        const hay = `${c.name} ${c.advertiserName} ${c.destinationUrl} ${(c.placements || []).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [campaigns, campaignQuery, campaignStateFilter, campaignFormatFilter]);

  const handleToggleCampaignStatus = async (c: AdCampaign) => {
    if (!isOwner) return;
    setError(null);
    const nextStatus = c.status === 'active' ? 'paused' : 'active';
    try {
      await updateAdCampaignStatus(c, nextStatus, nextStatus === 'active' ? true : c.ownerApproved);
      await Promise.all([loadData(), refreshAds()]);
      flashNotice(nextStatus === 'active' ? `Activated "${c.name}".` : `Paused "${c.name}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update campaign status.');
    }
  };

  const handleConfirmDeleteCampaign = async () => {
    if (!deleteTarget || !isOwner) return;
    setError(null);
    try {
      await deleteAdCampaign(deleteTarget.id);
      setDeleteTarget(null);
      await Promise.all([loadData(), refreshAds()]);
      flashNotice('Campaign deleted.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete campaign.');
    }
  };

  const handleUploadCreative = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!isOwner) return;
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const validationErr = validateImageFileForUpload(file);
    if (validationErr) {
      setError(validationErr);
      return;
    }
    setError(null);
    setUploadingCreative(true);
    try {
      const uploaded = await uploadImageFile(file);
      const fallbackTitle = creativeTitle.trim() || file.name.replace(/\.[^.]+$/, '');
      await saveAdCreative(
        {
          id: makeId('adcr'),
          title: fallbackTitle,
          advertiserName: creativeAdvertiser.trim(),
          format: creativeFormat,
          deviceType: creativeDevice,
          imageUrl: uploaded.url,
          altText: creativeAlt.trim() || fallbackTitle,
          mimeType: inferImageMimeType(file.name, file.type),
          sizeBytes: file.size || 0,
        },
        currentUserId,
        true
      );
      setCreativeTitle('');
      setCreativeAdvertiser('');
      setCreativeAlt('');
      await loadData();
      flashNotice(`Uploaded "${fallbackTitle}" to Creative Library.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Creative upload failed.');
    } finally {
      setUploadingCreative(false);
    }
  };

  const handleConfirmDeleteCreative = async () => {
    if (!deleteCreativeTarget || !isOwner) return;
    try {
      await deleteAdCreative(deleteCreativeTarget.id);
      setDeleteCreativeTarget(null);
      await loadData();
      flashNotice('Creative removed from library.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete creative.');
    }
  };

  const handleTogglePlacementEnabled = async (placementId: AdPlacementId) => {
    if (!isOwner) return;
    const disabled = settingsDraft.disabledPlacements.includes(placementId)
      ? settingsDraft.disabledPlacements.filter((id) => id !== placementId)
      : [...settingsDraft.disabledPlacements, placementId];
    const next = { ...settingsDraft, disabledPlacements: disabled };
    setSettingsDraft(next);
    try {
      const saved = await saveAdSettings(next);
      setSettings(saved);
      setSettingsDraft(saved);
      await refreshAds();
      flashNotice('Placement setting updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update placement setting.');
    }
  };

  const handleSavePriorityRow = async (campaignId: string) => {
    if (!isOwner) return;
    const draft = priorityDrafts[campaignId];
    if (!draft) return;
    try {
      await updateAdCampaignPriority(campaignId, draft.priority, draft.rotationWeight);
      await Promise.all([loadData(), refreshAds()]);
      flashNotice('Priority & weight saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update priority.');
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOwner) return;
    setSavingSettings(true);
    setError(null);
    try {
      const saved = await saveAdSettings(settingsDraft);
      setSettings(saved);
      setSettingsDraft(saved);
      await refreshAds();
      flashNotice('Global advertising settings saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save settings.');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleExportCsv = () => {
    const headers = [
      'Campaign',
      'Advertiser',
      'Status',
      'Format',
      'Device Targeting',
      'Priority',
      'Impressions',
      'Clicks',
      'CTR',
      'Desktop Impressions',
      'Mobile Impressions',
      'Tablet Impressions',
    ];
    const rows = campaigns.map((c) => {
      const st = statByCampaign.get(c.id);
      const imp = st?.impressions || 0;
      const clk = st?.clicks || 0;
      return [
        c.name,
        c.advertiserName,
        getCampaignDeliveryState(c),
        c.format,
        c.deviceTargeting,
        c.priority,
        imp,
        clk,
        formatCtr(imp, clk),
        st?.desktopImpressions || 0,
        st?.mobileImpressions || 0,
        st?.tabletImpressions || 0,
      ]
        .map(escapeCsvCell)
        .join(',');
    });
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `softlifepicks-ad-report-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  // Campaign Create/Edit Screen
  if (editingCampaign !== undefined) {
    return (
      <AdCampaignEditor
        initialCampaign={editingCampaign}
        creatives={creatives}
        defaultBadgeLabel={settings.defaultBadgeLabel}
        disabledPlacements={settings.disabledPlacements}
        currentUserId={currentUserId}
        onCancel={() => setEditingCampaign(undefined)}
        onSaved={async () => {
          setEditingCampaign(undefined);
          await Promise.all([loadData(), refreshAds()]);
          flashNotice('Campaign saved and synced.');
        }}
      />
    );
  }

  const tabs: Array<{ id: AdsTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'overview', label: 'Dashboard', icon: Activity },
    { id: 'campaigns', label: 'Campaigns', icon: Megaphone },
    { id: 'creatives', label: 'Creative Library', icon: ImageIcon },
    { id: 'placements', label: 'Placements', icon: LayoutGrid },
    { id: 'inspector', label: 'Slot Inspector', icon: FlaskConical },
    { id: 'rotation', label: 'Priority & Rotation', icon: SlidersHorizontal },
    { id: 'analytics', label: 'Analytics', icon: BarChart3 },
    { id: 'settings', label: 'Global Settings', icon: Settings },
  ];

  return (
    <div className="max-w-6xl space-y-6 pb-16">
      {/* Page Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[11px] uppercase tracking-[0.2em] font-medium text-[#A56572] mb-1">
            Owner-Controlled Direct Ads
          </p>
          <h1 className="font-serif text-3xl sm:text-4xl font-semibold text-[#34312F]">
            Advertising Management
          </h1>
          <p className="text-sm text-[#7B736C] mt-1">
            Upload, schedule, target, rotate, and track direct sponsor campaigns across your website.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => void loadData()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white border border-[#E5DBD1] text-xs font-medium text-[#5E5751] hover:border-[#C9A98F] cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          {isOwner && (
            <button
              type="button"
              onClick={() => setEditingCampaign(null)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#A56572] hover:bg-[#925562] text-white text-xs font-medium transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New Campaign</span>
            </button>
          )}
        </div>
      </div>

      {/* Notices / Errors */}
      {!isOwner && (
        <div className="p-3.5 rounded-2xl bg-[#FAF6F1] border border-[#E5DBD1] text-xs text-[#6B645E] flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-[#A56572] shrink-0" />
          <span>Read-only view. Only the website owner (Super Admin) can create, approve, edit, or delete direct advertising campaigns.</span>
        </div>
      )}
      {error && (
        <div className="p-3.5 rounded-2xl bg-[#FDF2F2] border border-[#F1D5D5] text-xs text-[#9E3535] flex items-center justify-between gap-2">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
      {notice && (
        <div className="p-3.5 rounded-2xl bg-[#E9F3EC] border border-[#CCE2D3] text-xs text-[#2F6844]">
          {notice}
        </div>
      )}

      {/* Module Tabs */}
      <div className="flex flex-wrap gap-1.5 p-1.5 bg-white border border-[#E5DBD1] rounded-2xl">
        {tabs.map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                active
                  ? 'bg-[#F4E8E5] text-[#34312F]'
                  : 'text-[#6B645E] hover:bg-[#FAF7F4] hover:text-[#34312F]'
              }`}
            >
              <Icon className={`w-3.5 h-3.5 ${active ? 'text-[#A56572]' : 'text-[#8C715B]'}`} />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* 1. OVERVIEW / ADVERTISING DASHBOARD */}
      {tab === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              { label: 'Live Campaigns', value: totals.liveCount, sub: `${totals.scheduledCount} scheduled · ${totals.pausedCount} paused`, icon: Megaphone },
              { label: 'Total Impressions', value: totals.impressions.toLocaleString(), sub: 'Viewport-validated views', icon: Eye },
              { label: 'Total Clicks', value: totals.clicks.toLocaleString(), sub: `CTR: ${formatCtr(totals.impressions, totals.clicks)}`, icon: MousePointerClick },
              { label: 'Creative Assets', value: creatives.length, sub: `Delivery: ${settings.enabled ? 'Enabled' : 'Paused Globally'}`, icon: Layers },
            ].map((card) => {
              const Icon = card.icon;
              return (
                <div key={card.label} className="bg-white border border-[#E5DBD1] rounded-2xl p-5 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] uppercase tracking-wider font-medium text-[#7B736C]">
                      {card.label}
                    </span>
                    <Icon className="w-4 h-4 text-[#A56572]" />
                  </div>
                  <p className="font-serif text-3xl font-semibold text-[#34312F] tabular-nums">
                    {card.value}
                  </p>
                  <p className="text-[11px] text-[#8A8078]">{card.sub}</p>
                </div>
              );
            })}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-8 bg-white border border-[#E5DBD1] rounded-3xl p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-serif text-xl font-semibold text-[#34312F]">
                  Campaign Performance
                </h2>
                <button
                  type="button"
                  onClick={() => setTab('analytics')}
                  className="text-xs font-medium text-[#A56572] hover:underline cursor-pointer"
                >
                  Full Report
                </button>
              </div>
              {campaignChartData.length > 0 ? (
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={campaignChartData} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#EFE8E1" />
                      <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#7B736C' }} />
                      <YAxis tick={{ fontSize: 11, fill: '#7B736C' }} />
                      <Tooltip
                        contentStyle={{
                          borderRadius: '12px',
                          borderColor: '#EAE1D6',
                          fontSize: '12px',
                        }}
                      />
                      <Bar dataKey="impressions" name="Impressions" fill="#A56572" radius={[6, 6, 0, 0]} />
                      <Bar dataKey="clicks" name="Clicks" fill="#8C715B" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <div className="h-56 flex flex-col items-center justify-center text-center bg-[#FAF7F4] rounded-2xl border border-dashed border-[#E5DBD1] p-6">
                  <Megaphone className="w-6 h-6 text-[#C9A98F] mb-2" />
                  <p className="text-sm font-medium text-[#34312F]">No direct ad campaigns yet</p>
                  <p className="text-xs text-[#7B736C] mt-1 mb-4">
                    Create your first owner-approved campaign to start delivering ads on your site.
                  </p>
                  {isOwner && (
                    <button
                      type="button"
                      onClick={() => setEditingCampaign(null)}
                      className="px-4 py-2 rounded-full bg-[#A56572] text-white text-xs font-medium cursor-pointer"
                    >
                      Create First Campaign
                    </button>
                  )}
                </div>
              )}
            </div>

            <div className="lg:col-span-4 bg-white border border-[#E5DBD1] rounded-3xl p-6 space-y-4">
              <h2 className="font-serif text-xl font-semibold text-[#34312F]">
                Device Reach
              </h2>
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={deviceChartData} layout="vertical" margin={{ top: 4, right: 12, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#EFE8E1" />
                    <XAxis type="number" tick={{ fontSize: 11, fill: '#7B736C' }} />
                    <YAxis dataKey="name" type="category" width={60} tick={{ fontSize: 11, fill: '#5E5751' }} />
                    <Tooltip
                      contentStyle={{
                        borderRadius: '12px',
                        borderColor: '#EAE1D6',
                        fontSize: '12px',
                      }}
                    />
                    <Bar dataKey="impressions" name="Impressions" radius={[0, 6, 6, 0]}>
                      {deviceChartData.map((entry) => (
                        <Cell key={entry.name} fill={entry.fill} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <div className="pt-2 border-t border-[#EFE8E1] text-xs text-[#6B645E] flex items-center justify-between">
                <span>Rotation mode</span>
                <span className="font-medium text-[#34312F] capitalize">{settings.rotationMode}</span>
              </div>
              <div className="text-xs text-[#6B645E] flex items-center justify-between">
                <span>Active placements</span>
                <span className="font-medium text-[#34312F] tabular-nums">
                  {AD_PLACEMENTS.length - settings.disabledPlacements.length} / {AD_PLACEMENTS.length}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 2. CAMPAIGNS */}
      {tab === 'campaigns' && (
        <div className="space-y-4">
          <div className="bg-white border border-[#E5DBD1] rounded-2xl p-4 flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-3.5 h-3.5 text-[#8A8078] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={campaignQuery}
                onChange={(e) => setCampaignQuery(e.target.value)}
                placeholder="Search campaigns, advertisers, placements..."
                className="w-full pl-8 pr-3 py-2 bg-[#FAF7F4] border border-[#E5DBD1] rounded-full text-xs text-[#34312F] focus:outline-none focus:border-[#A56572]"
              />
            </div>
            <select
              value={campaignStateFilter}
              onChange={(e) => setCampaignStateFilter(e.target.value as 'all' | CampaignDeliveryState)}
              className="px-3 py-2 bg-[#FAF7F4] border border-[#E5DBD1] rounded-full text-xs text-[#34312F]"
            >
              <option value="all">All States</option>
              <option value="live">Live</option>
              <option value="scheduled">Scheduled</option>
              <option value="paused">Paused</option>
              <option value="draft">Draft</option>
              <option value="awaiting-approval">Needs Approval</option>
              <option value="expired">Expired</option>
            </select>
            <select
              value={campaignFormatFilter}
              onChange={(e) => setCampaignFormatFilter(e.target.value as 'all' | AdFormat)}
              className="px-3 py-2 bg-[#FAF7F4] border border-[#E5DBD1] rounded-full text-xs text-[#34312F]"
            >
              <option value="all">All Formats</option>
              {AD_FORMATS.map((f) => (
                <option key={f.id} value={f.id}>{f.label}</option>
              ))}
            </select>
          </div>

          {filteredCampaigns.length > 0 ? (
            <div className="space-y-3">
              {filteredCampaigns.map((c) => {
                const state = getCampaignDeliveryState(c);
                const badge = STATE_BADGES[state];
                const st = statByCampaign.get(c.id);
                const imp = st?.impressions || 0;
                const clk = st?.clicks || 0;
                return (
                  <div
                    key={c.id}
                    className="bg-white border border-[#E5DBD1] rounded-2xl p-4 sm:p-5 flex flex-col md:flex-row md:items-center gap-4"
                  >
                    <div className="w-full md:w-28 aspect-[16/10] rounded-xl bg-[#F2EAE2] overflow-hidden shrink-0 border border-[#EAE1D6]">
                      {c.desktopImageUrl || c.mobileImageUrl ? (() => {
                        const imgAttrs = buildResponsiveImageAttrs(c.desktopImageUrl || c.mobileImageUrl || '', '(max-width: 768px) 100vw, 112px');
                        return (
                          <img
                            src={imgAttrs.src}
                            srcSet={imgAttrs.srcSet}
                            sizes={imgAttrs.sizes}
                            alt={c.imageAlt || c.name}
                            loading="lazy"
                            decoding="async"
                            className="w-full h-full object-cover"
                            referrerPolicy="no-referrer"
                          />
                        );
                      })() : (
                        <div className="w-full h-full flex items-center justify-center text-[10px] text-[#8A8078]">
                          Native Copy
                        </div>
                      )}
                    </div>

                    <div className="flex-1 min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-serif text-lg font-semibold text-[#34312F] truncate">
                          {c.name}
                        </h3>
                        <span className={`px-2 py-0.5 rounded-full border text-[10px] font-medium ${badge.cls}`}>
                          {badge.label}
                        </span>
                        <span className="px-2 py-0.5 rounded-full bg-[#FAF6F1] border border-[#E5DBD1] text-[10px] text-[#5E5751] capitalize">
                          {c.format}
                        </span>
                      </div>
                      <p className="text-xs text-[#6B645E]">
                        {c.advertiserName} · Device: <span className="capitalize">{c.deviceTargeting}</span> · Priority {c.priority} · Weight {c.rotationWeight}
                      </p>
                      <p className="text-[11px] text-[#8A8078] truncate">
                        Placements: {(c.placements || []).map((id) => getPlacementMeta(id)?.label || id).join(', ') || 'None'}
                      </p>
                      {Array.isArray(c.targetSubcategories) && c.targetSubcategories.length > 0 && (
                        <p className="text-[11px] text-[#A56572] truncate">
                          Subcategories: {c.targetSubcategories.join(', ')}
                        </p>
                      )}
                      {(() => {
                        const blockers: string[] = [];
                        if (!settings.enabled) blockers.push('Global advertising is paused');
                        if (c.status === 'active' && !c.ownerApproved) blockers.push('Needs owner approval');
                        if (!c.desktopImageUrl && !c.mobileImageUrl && !c.headline) blockers.push('Missing image or headline');
                        if (!c.destinationUrl) blockers.push('Missing destination URL');
                        const enabledPlaces = (c.placements || []).filter(
                          (pid) => !settings.disabledPlacements.includes(pid)
                        );
                        if ((c.placements || []).length > 0 && enabledPlaces.length === 0) {
                          blockers.push('Assigned placements are disabled');
                        }
                        if (blockers.length === 0) return null;
                        return (
                          <p className="text-[11px] text-[#8C5B1A] bg-[#FBF2E4] border border-[#F0DDBA] rounded-lg px-2.5 py-1 inline-block">
                            {blockers.join(' · ')}
                          </p>
                        );
                      })()}
                    </div>

                    <div className="flex items-center gap-4 text-xs tabular-nums shrink-0 border-t md:border-t-0 pt-3 md:pt-0 border-[#EFE8E1]">
                      <div>
                        <p className="text-[10px] uppercase tracking-wider text-[#8A8078]">Views</p>
                        <p className="font-semibold text-[#34312F]">{imp.toLocaleString()}</p>
                      </div>
                      <div>
                        <p className="text-[10px] uppercase tracking-wider text-[#8A8078]">Clicks</p>
                        <p className="font-semibold text-[#34312F]">{clk.toLocaleString()}</p>
                      </div>
                      <div>
                        <p className="text-[10px] uppercase tracking-wider text-[#8A8078]">CTR</p>
                        <p className="font-semibold text-[#A56572]">{formatCtr(imp, clk)}</p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => setPreviewCampaign(c)}
                        title="Preview ad"
                        className="p-2 rounded-xl border border-[#E5DBD1] text-[#5E5751] hover:border-[#A56572] hover:text-[#34312F] cursor-pointer"
                      >
                        <Eye className="w-4 h-4" />
                      </button>
                      {isOwner && (
                        <>
                          <button
                            type="button"
                            onClick={() => void handleToggleCampaignStatus(c)}
                            title={c.status === 'active' ? 'Pause campaign' : 'Activate campaign'}
                            className="p-2 rounded-xl border border-[#E5DBD1] text-[#5E5751] hover:border-[#A56572] hover:text-[#34312F] cursor-pointer"
                          >
                            {c.status === 'active' ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingCampaign(c)}
                            title="Edit campaign"
                            className="p-2 rounded-xl border border-[#E5DBD1] text-[#5E5751] hover:border-[#A56572] hover:text-[#34312F] cursor-pointer"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(c)}
                            title="Delete campaign"
                            className="p-2 rounded-xl border border-[#EED2D2] text-[#B84A4A] hover:bg-[#FDF2F2] cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="bg-white border border-dashed border-[#DFD5CA] rounded-3xl p-12 text-center">
              <p className="font-serif text-xl text-[#34312F] mb-1">No matching campaigns</p>
              <p className="text-xs text-[#7B736C] mb-4">
                Try clearing filters or create a new direct advertising campaign.
              </p>
              {isOwner && (
                <button
                  type="button"
                  onClick={() => setEditingCampaign(null)}
                  className="px-5 py-2 rounded-full bg-[#A56572] text-white text-xs font-medium cursor-pointer"
                >
                  + New Campaign
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* 3. CREATIVE LIBRARY */}
      {tab === 'creatives' && (
        <div className="space-y-6">
          {isOwner && (
            <div className="bg-white border border-[#E5DBD1] rounded-3xl p-6 space-y-4">
              <h2 className="font-serif text-xl font-semibold text-[#34312F]">
                Upload Creative Asset
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <input
                  type="text"
                  value={creativeTitle}
                  onChange={(e) => setCreativeTitle(e.target.value)}
                  placeholder="Creative title"
                  className="px-3.5 py-2 border border-[#E5DBD1] rounded-xl text-xs text-[#34312F]"
                />
                <input
                  type="text"
                  value={creativeAdvertiser}
                  onChange={(e) => setCreativeAdvertiser(e.target.value)}
                  placeholder="Advertiser name"
                  className="px-3.5 py-2 border border-[#E5DBD1] rounded-xl text-xs text-[#34312F]"
                />
                <select
                  value={creativeFormat}
                  onChange={(e) => setCreativeFormat(e.target.value as AdFormat)}
                  className="px-3.5 py-2 border border-[#E5DBD1] rounded-xl text-xs text-[#34312F] bg-white"
                >
                  {AD_FORMATS.map((f) => (
                    <option key={f.id} value={f.id}>{f.label}</option>
                  ))}
                </select>
                <select
                  value={creativeDevice}
                  onChange={(e) => setCreativeDevice(e.target.value as AdDeviceTargeting)}
                  className="px-3.5 py-2 border border-[#E5DBD1] rounded-xl text-xs text-[#34312F] bg-white"
                >
                  <option value="all">All Devices</option>
                  <option value="desktop">Desktop</option>
                  <option value="mobile">Mobile</option>
                  <option value="tablet">Tablet</option>
                </select>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <input
                  type="text"
                  value={creativeAlt}
                  onChange={(e) => setCreativeAlt(e.target.value)}
                  placeholder="Image alt text (accessibility)"
                  className="flex-1 min-w-[220px] px-3.5 py-2 border border-[#E5DBD1] rounded-xl text-xs text-[#34312F]"
                />
                <label className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#A56572] hover:bg-[#925562] text-white text-xs font-medium cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{uploadingCreative ? 'Uploading...' : 'Upload Ad Image'}</span>
                  <input
                    type="file"
                    accept={IMAGE_FILE_INPUT_ACCEPT}
                    onChange={handleUploadCreative}
                    disabled={uploadingCreative}
                    className="hidden"
                  />
                </label>
              </div>
            </div>
          )}

          {creatives.length > 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {creatives.map((cr) => (
                <div key={cr.id} className="bg-white border border-[#E5DBD1] rounded-2xl overflow-hidden flex flex-col">
                  <div className="aspect-[16/10] bg-[#F2EAE2] overflow-hidden">
                    {(() => {
                      const imgAttrs = buildResponsiveImageAttrs(cr.imageUrl, '(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw');
                      return (
                        <img
                          src={imgAttrs.src}
                          srcSet={imgAttrs.srcSet}
                          sizes={imgAttrs.sizes}
                          alt={cr.altText || cr.title}
                          loading="lazy"
                          decoding="async"
                          className="w-full h-full object-cover"
                          referrerPolicy="no-referrer"
                        />
                      );
                    })()}
                  </div>
                  <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                    <div>
                      <p className="text-sm font-medium text-[#34312F] truncate">{cr.title}</p>
                      <p className="text-xs text-[#7B736C] capitalize mt-0.5">
                        {cr.advertiserName ? `${cr.advertiserName} · ` : ''}
                        {cr.format} · {cr.deviceType}
                      </p>
                    </div>
                    {isOwner && (
                      <div className="flex items-center justify-between pt-2 border-t border-[#EFE8E1]">
                        <span className="text-[10px] text-[#8A8078] tabular-nums">
                          {cr.sizeBytes > 0 ? `${Math.round(cr.sizeBytes / 1024)} KB` : 'Hosted asset'}
                        </span>
                        <button
                          type="button"
                          onClick={() => setDeleteCreativeTarget(cr)}
                          className="inline-flex items-center gap-1 text-[11px] text-[#B84A4A] hover:underline cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>Delete</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="bg-white border border-dashed border-[#DFD5CA] rounded-3xl p-12 text-center text-xs text-[#7B736C]">
              No ad creatives uploaded yet. Upload banners or native images above to reuse them across campaigns.
            </div>
          )}
        </div>
      )}

      {/* 4. PLACEMENT MANAGEMENT */}
      {tab === 'placements' && (
        <div className="space-y-6">
          {PLACEMENT_GROUPS.map((group) => {
            const items = placementReport.filter((p) => p.group === group);
            return (
              <section key={group} className="bg-white border border-[#E5DBD1] rounded-3xl p-6 space-y-4">
                <h2 className="font-serif text-xl font-semibold text-[#34312F]">{group}</h2>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {items.map((pl) => {
                    const isDisabled = settingsDraft.disabledPlacements.includes(pl.id);
                    return (
                      <div
                        key={pl.id}
                        className={`p-4 rounded-2xl border flex items-start justify-between gap-4 ${
                          isDisabled
                            ? 'bg-[#F6F4F2] border-[#E3DDD7] opacity-75'
                            : 'bg-[#FAF7F4] border-[#EAE1D8]'
                        }`}
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="text-sm font-semibold text-[#34312F]">{pl.label}</p>
                            <span className="text-[10px] px-2 py-0.5 rounded-full bg-white border border-[#E5DBD1] text-[#6B645E] capitalize">
                              {pl.defaultFormat}
                            </span>
                          </div>
                          <p className="text-xs text-[#7B736C]">{pl.description}</p>
                          <p className="text-[11px] text-[#8A8078] tabular-nums">
                            {pl.recommendedSize} · {pl.campaigns} live · {pl.impressions.toLocaleString()} views · {pl.clicks.toLocaleString()} clicks
                          </p>
                        </div>

                        {isOwner && (
                          <button
                            type="button"
                            onClick={() => void handleTogglePlacementEnabled(pl.id)}
                            className={`px-3 py-1.5 rounded-full text-[11px] font-medium shrink-0 cursor-pointer transition-colors ${
                              isDisabled
                                ? 'bg-white border border-[#DFD5CA] text-[#5E5751]'
                                : 'bg-[#A56572] text-white'
                            }`}
                          >
                            {isDisabled ? 'Disabled' : 'Enabled'}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {/* 4b. INTERACTIVE AD SLOT VALIDATION INSPECTOR */}
      {tab === 'inspector' && (
        <AdSlotInspectorPanel
          campaigns={campaigns}
          stats={stats}
          placementStats={placementStats}
          dailyStats={dailyStats}
          settings={settings}
          onEditCampaign={(c) => {
            if (!isOwner) return;
            setEditingCampaign(c);
          }}
        />
      )}

      {/* 5. PRIORITY, ROTATION & SCHEDULING */}
      {tab === 'rotation' && (
        <div className="space-y-6">
          <div className="bg-white border border-[#E5DBD1] rounded-3xl p-6 space-y-4">
            <h2 className="font-serif text-xl font-semibold text-[#34312F]">
              Rotation Strategy
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {(
                [
                  {
                    id: 'fair' as AdRotationMode,
                    title: 'Fair Rotation',
                    desc: 'Serves eligible campaigns evenly in session order, breaking ties by priority.',
                  },
                  {
                    id: 'weighted' as AdRotationMode,
                    title: 'Weighted Rotation',
                    desc: 'Distributes impressions proportionally based on each campaign’s rotation weight (1–10).',
                  },
                  {
                    id: 'priority' as AdRotationMode,
                    title: 'Strict Priority',
                    desc: 'Always prefers the highest-priority eligible campaign (1–100) for each slot.',
                  },
                ]
              ).map((mode) => {
                const active = settingsDraft.rotationMode === mode.id;
                return (
                  <button
                    key={mode.id}
                    type="button"
                    disabled={!isOwner}
                    onClick={async () => {
                      if (!isOwner) return;
                      const next = { ...settingsDraft, rotationMode: mode.id };
                      setSettingsDraft(next);
                      const saved = await saveAdSettings(next);
                      setSettings(saved);
                      await refreshAds();
                      flashNotice(`Rotation mode set to ${mode.title}.`);
                    }}
                    className={`p-4 rounded-2xl border text-left transition-colors ${
                      isOwner ? 'cursor-pointer' : 'cursor-default'
                    } ${
                      active
                        ? 'bg-[#F4E8E5] border-[#A56572]'
                        : 'bg-[#FAF7F4] border-[#EAE1D8] hover:border-[#C9A98F]'
                    }`}
                  >
                    <p className="text-sm font-semibold text-[#34312F]">{mode.title}</p>
                    <p className="text-xs text-[#6B645E] mt-1 leading-relaxed">{mode.desc}</p>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="bg-white border border-[#E5DBD1] rounded-3xl p-6 space-y-4 overflow-x-auto">
            <h2 className="font-serif text-xl font-semibold text-[#34312F]">
              Campaign Priority, Weights &amp; Schedule
            </h2>
            {campaigns.length > 0 ? (
              <table className="w-full text-xs text-left min-w-[680px]">
                <thead>
                  <tr className="border-b border-[#EFE8E1] text-[11px] uppercase tracking-wider text-[#7B736C]">
                    <th className="py-2.5 pr-4">Campaign</th>
                    <th className="py-2.5 pr-4">State</th>
                    <th className="py-2.5 pr-4">Device</th>
                    <th className="py-2.5 pr-4">Schedule</th>
                    <th className="py-2.5 pr-4">Priority (1–100)</th>
                    <th className="py-2.5 pr-4">Weight (1–10)</th>
                    {isOwner && <th className="py-2.5 text-right">Action</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F3ECE6]">
                  {campaigns.map((c) => {
                    const state = getCampaignDeliveryState(c);
                    const draft = priorityDrafts[c.id] || {
                      priority: c.priority,
                      rotationWeight: c.rotationWeight,
                    };
                    return (
                      <tr key={c.id}>
                        <td className="py-3 pr-4 font-medium text-[#34312F]">{c.name}</td>
                        <td className="py-3 pr-4">
                          <span className={`px-2 py-0.5 rounded-full border text-[10px] font-medium ${STATE_BADGES[state].cls}`}>
                            {STATE_BADGES[state].label}
                          </span>
                        </td>
                        <td className="py-3 pr-4 capitalize text-[#5E5751]">{c.deviceTargeting}</td>
                        <td className="py-3 pr-4 text-[#6B645E] tabular-nums">
                          {c.startDate || 'Now'} → {c.endDate || 'Ongoing'}
                        </td>
                        <td className="py-3 pr-4">
                          <input
                            type="number"
                            min={1}
                            max={100}
                            disabled={!isOwner}
                            value={draft.priority}
                            onChange={(e) =>
                              setPriorityDrafts((prev) => ({
                                ...prev,
                                [c.id]: {
                                  ...draft,
                                  priority: Math.max(1, Math.min(100, Number(e.target.value) || 50)),
                                },
                              }))
                            }
                            className="w-20 px-2.5 py-1 border border-[#E5DBD1] rounded-lg tabular-nums bg-white"
                          />
                        </td>
                        <td className="py-3 pr-4">
                          <input
                            type="number"
                            min={1}
                            max={10}
                            disabled={!isOwner}
                            value={draft.rotationWeight}
                            onChange={(e) =>
                              setPriorityDrafts((prev) => ({
                                ...prev,
                                [c.id]: {
                                  ...draft,
                                  rotationWeight: Math.max(1, Math.min(10, Number(e.target.value) || 1)),
                                },
                              }))
                            }
                            className="w-16 px-2.5 py-1 border border-[#E5DBD1] rounded-lg tabular-nums bg-white"
                          />
                        </td>
                        {isOwner && (
                          <td className="py-3 text-right">
                            <button
                              type="button"
                              onClick={() => void handleSavePriorityRow(c.id)}
                              className="px-3 py-1 rounded-full bg-[#34312F] hover:bg-[#A56572] text-white text-[11px] font-medium cursor-pointer"
                            >
                              Save
                            </button>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ) : (
              <p className="text-xs text-[#7B736C] py-6 text-center">No campaigns created yet.</p>
            )}
          </div>
        </div>
      )}

      {/* 6. ANALYTICS & REPORTING */}
      {tab === 'analytics' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-serif text-2xl font-semibold text-[#34312F]">
              Performance Reporting
            </h2>
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white border border-[#DFD5CA] text-xs font-medium text-[#34312F] hover:border-[#A56572] cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export Ads CSV</span>
            </button>
          </div>

          <MonetizationBreakdownPanel
            links={affiliateLinks}
            products={products}
            articles={articles}
            articleStats={articleStats}
            clicks={affiliateClicks}
            adCampaigns={campaigns}
            adStats={stats}
            adPlacementStats={placementStats}
            loading={loading || affiliateClicksLoading}
            showHeader={false}
            onNavigateAffiliate={onNavigateAffiliate}
          />

          <div className="bg-white border border-[#E5DBD1] rounded-3xl p-6 overflow-x-auto space-y-4">
            <h3 className="font-serif text-lg font-semibold text-[#34312F]">By Campaign</h3>
            <table className="w-full text-xs text-left min-w-[680px]">
              <thead>
                <tr className="border-b border-[#EFE8E1] text-[11px] uppercase tracking-wider text-[#7B736C]">
                  <th className="py-2 pr-4">Campaign</th>
                  <th className="py-2 pr-4">Advertiser</th>
                  <th className="py-2 pr-4 text-right">Impressions</th>
                  <th className="py-2 pr-4 text-right">Clicks</th>
                  <th className="py-2 pr-4 text-right">CTR</th>
                  <th className="py-2 pr-4 text-right">Desktop</th>
                  <th className="py-2 pr-4 text-right">Mobile</th>
                  <th className="py-2 text-right">Tablet</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F3ECE6] tabular-nums">
                {campaigns.map((c) => {
                  const st = statByCampaign.get(c.id);
                  const imp = st?.impressions || 0;
                  const clk = st?.clicks || 0;
                  return (
                    <tr key={c.id}>
                      <td className="py-3 pr-4 font-medium text-[#34312F]">{c.name}</td>
                      <td className="py-3 pr-4 text-[#6B645E]">{c.advertiserName}</td>
                      <td className="py-3 pr-4 text-right">{imp.toLocaleString()}</td>
                      <td className="py-3 pr-4 text-right">{clk.toLocaleString()}</td>
                      <td className="py-3 pr-4 text-right font-medium text-[#A56572]">
                        {formatCtr(imp, clk)}
                      </td>
                      <td className="py-3 pr-4 text-right">{(st?.desktopImpressions || 0).toLocaleString()}</td>
                      <td className="py-3 pr-4 text-right">{(st?.mobileImpressions || 0).toLocaleString()}</td>
                      <td className="py-3 text-right">{(st?.tabletImpressions || 0).toLocaleString()}</td>
                    </tr>
                  );
                })}
                {campaigns.length === 0 && (
                  <tr>
                    <td colSpan={8} className="py-6 text-center text-[#7B736C]">
                      No campaign analytics recorded yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="bg-white border border-[#E5DBD1] rounded-3xl p-6 overflow-x-auto space-y-4">
            <h3 className="font-serif text-lg font-semibold text-[#34312F]">By Placement</h3>
            <table className="w-full text-xs text-left min-w-[560px]">
              <thead>
                <tr className="border-b border-[#EFE8E1] text-[11px] uppercase tracking-wider text-[#7B736C]">
                  <th className="py-2 pr-4">Placement</th>
                  <th className="py-2 pr-4">Page</th>
                  <th className="py-2 pr-4 text-right">Live Campaigns</th>
                  <th className="py-2 pr-4 text-right">Impressions</th>
                  <th className="py-2 pr-4 text-right">Clicks</th>
                  <th className="py-2 text-right">CTR</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F3ECE6] tabular-nums">
                {placementReport.map((p) => (
                  <tr key={p.id}>
                    <td className="py-2.5 pr-4 font-medium text-[#34312F]">{p.label}</td>
                    <td className="py-2.5 pr-4 text-[#6B645E]">{p.pageLabel}</td>
                    <td className="py-2.5 pr-4 text-right">{p.campaigns}</td>
                    <td className="py-2.5 pr-4 text-right">{p.impressions.toLocaleString()}</td>
                    <td className="py-2.5 pr-4 text-right">{p.clicks.toLocaleString()}</td>
                    <td className="py-2.5 text-right font-medium text-[#A56572]">
                      {formatCtr(p.impressions, p.clicks)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 7. GLOBAL ADVERTISING SETTINGS */}
      {tab === 'settings' && (
        <form onSubmit={handleSaveSettings} className="bg-white border border-[#E5DBD1] rounded-3xl p-6 sm:p-8 space-y-6 max-w-3xl">
          <div>
            <h2 className="font-serif text-2xl font-semibold text-[#34312F]">
              Global Advertising Settings
            </h2>
            <p className="text-xs text-[#7B736C] mt-1">
              Control delivery behavior across all direct advertising slots on SoftLifePicks.
            </p>
          </div>

          <div className="space-y-3">
            {[
              {
                key: 'enabled' as const,
                title: 'Enable Direct Advertising Globally',
                desc: 'Master switch to show or pause all direct ads across the entire website.',
              },
              {
                key: 'preventAdjacentDuplicates' as const,
                title: 'Prevent Duplicate Adjacent Ads',
                desc: 'Avoid displaying the exact same campaign in multiple placements on the same page.',
              },
              {
                key: 'hideEmptyPlacements' as const,
                title: 'Automatically Hide Empty Placements',
                desc: 'Collapse ad slots cleanly with zero blank space when no eligible campaign matches.',
              },
              {
                key: 'openLinksInNewTab' as const,
                title: 'Open External Ad Links in New Tab',
                desc: 'Keep readers on your website when they click an external advertiser link.',
              },
            ].map((item) => (
              <label
                key={item.key}
                className="flex items-start justify-between gap-4 p-4 rounded-2xl bg-[#FAF7F4] border border-[#EAE1D8] cursor-pointer"
              >
                <div>
                  <p className="text-sm font-medium text-[#34312F]">{item.title}</p>
                  <p className="text-xs text-[#7B736C] mt-0.5">{item.desc}</p>
                </div>
                <input
                  type="checkbox"
                  disabled={!isOwner}
                  checked={settingsDraft[item.key]}
                  onChange={(e) =>
                    setSettingsDraft((prev) => ({ ...prev, [item.key]: e.target.checked }))
                  }
                  className="mt-1 w-4 h-4 accent-[#A56572]"
                />
              </label>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#5E5751] mb-1.5">
                Default Disclosure Badge
              </label>
              <input
                type="text"
                disabled={!isOwner}
                value={settingsDraft.defaultBadgeLabel}
                onChange={(e) =>
                  setSettingsDraft((prev) => ({ ...prev, defaultBadgeLabel: e.target.value }))
                }
                className="w-full px-3.5 py-2.5 border border-[#E5DBD1] rounded-xl text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#5E5751] mb-1.5">
                Impression Cooldown (minutes)
              </label>
              <input
                type="number"
                min={0}
                max={1440}
                disabled={!isOwner}
                value={settingsDraft.impressionCooldownMinutes}
                onChange={(e) =>
                  setSettingsDraft((prev) => ({
                    ...prev,
                    impressionCooldownMinutes: Math.max(0, Math.min(1440, Number(e.target.value) || 0)),
                  }))
                }
                className="w-full px-3.5 py-2.5 border border-[#E5DBD1] rounded-xl text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#5E5751] mb-1.5">
                Rotation Mode
              </label>
              <select
                disabled={!isOwner}
                value={settingsDraft.rotationMode}
                onChange={(e) =>
                  setSettingsDraft((prev) => ({
                    ...prev,
                    rotationMode: e.target.value as AdRotationMode,
                  }))
                }
                className="w-full px-3.5 py-2.5 border border-[#E5DBD1] rounded-xl text-sm bg-white"
              >
                <option value="fair">Fair Rotation (Round-Robin)</option>
                <option value="weighted">Weighted Rotation</option>
                <option value="priority">Strict Priority</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#5E5751] mb-1.5">
                External Link Rel Attribute
              </label>
              <select
                disabled={!isOwner}
                value={settingsDraft.relAttribute}
                onChange={(e) =>
                  setSettingsDraft((prev) => ({
                    ...prev,
                    relAttribute: e.target.value as 'sponsored' | 'nofollow sponsored',
                  }))
                }
                className="w-full px-3.5 py-2.5 border border-[#E5DBD1] rounded-xl text-sm bg-white"
              >
                <option value="nofollow sponsored">nofollow sponsored (Recommended)</option>
                <option value="sponsored">sponsored</option>
              </select>
            </div>
          </div>

          {isOwner && (
            <button
              type="submit"
              disabled={savingSettings}
              className="px-6 py-2.5 rounded-full bg-[#A56572] hover:bg-[#925562] text-white text-xs font-medium disabled:opacity-60 cursor-pointer"
            >
              {savingSettings ? 'Saving Settings...' : 'Save Global Ad Settings'}
            </button>
          )}
        </form>
      )}

      {/* Preview Modal (portaled to body so it is always viewport-centered and closeable) */}
      {previewCampaign &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[100] flex items-center justify-center p-4 sm:p-6 bg-[#1F1A17]/55 backdrop-blur-[2px]"
            role="dialog"
            aria-modal="true"
            aria-label="Preview advertisement"
            onClick={() => setPreviewCampaign(null)}
          >
            <div
              className="bg-[#FCF9F4] border border-[#E5DBD1] rounded-3xl max-w-2xl w-full max-h-[88vh] flex flex-col overflow-hidden shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-5 sm:px-6 py-4 border-b border-[#EAE1D6] flex items-center justify-between gap-3 shrink-0 bg-[#FCF9F4]">
                <h3 className="font-serif text-xl font-semibold text-[#34312F] truncate">
                  Preview: {previewCampaign.name}
                </h3>
                <button
                  type="button"
                  onClick={() => setPreviewCampaign(null)}
                  aria-label="Close preview"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-[#DFD5CA] bg-white hover:bg-[#EFE8E1] text-xs font-medium text-[#34312F] shrink-0 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Close</span>
                </button>
              </div>
              <div className="p-5 sm:p-6 overflow-y-auto flex-1">
                <AdCreativeRenderer
                  campaign={previewCampaign}
                  defaultBadgeLabel={settings.defaultBadgeLabel}
                  interactive={false}
                />
              </div>
            </div>
          </div>,
          document.body
        )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete campaign?"
        description={`This permanently removes "${deleteTarget?.name || ''}".`}
        confirmLabel="Delete Campaign"
        onConfirm={() => void handleConfirmDeleteCampaign()}
        onCancel={() => setDeleteTarget(null)}
      />

      <ConfirmDialog
        open={Boolean(deleteCreativeTarget)}
        title="Remove creative from library?"
        description={`This removes "${deleteCreativeTarget?.title || ''}" from your creative library. Existing campaigns using its URL keep displaying until edited.`}
        confirmLabel="Remove Creative"
        onConfirm={() => void handleConfirmDeleteCreative()}
        onCancel={() => setDeleteCreativeTarget(null)}
      />
    </div>
  );
}
