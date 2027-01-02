import { useEffect, useMemo, useState } from 'react';
import {
  BookmarkPlus,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  Globe,
  History,
  Layers,
  Link2,
  RotateCcw,
  Share2,
  Trash2,
  Wand2,
} from 'lucide-react';
import { buildLandingPageUrl } from '../../lib/landingPageService';
import { buildResponsiveImageAttrs } from '../../lib/responsiveImages';
import {
  buildUtmUrl,
  formatAttributedClickSource,
  sanitizeUtmValue,
  UTM_CHANNEL_PRESETS,
  type UtmParams,
} from '../../lib/utmTracking';
import type { AffiliateLink } from '../../types/cms';
import type { LandingPage } from '../../types/landingPage';

const UTM_HISTORY_KEY = 'slp_utm_history_v1';
const MAX_HISTORY_ITEMS = 15;

interface SocialPreset {
  id: string;
  label: string;
  source: string;
  medium: string;
  badgeColor: string;
}

const SOCIAL_PRESETS: SocialPreset[] = [
  ...UTM_CHANNEL_PRESETS.map((p) => ({
    ...p,
    badgeColor:
      p.id === 'meta-ads'
        ? 'bg-[#FDF2F6] text-[#A56572] border-[#ECD5DC]'
        : p.id === 'pinterest'
          ? 'bg-[#FDF2F2] text-[#9E3535] border-[#F1D5D5]'
          : p.id === 'tiktok'
            ? 'bg-[#F4F3F2] text-[#34312F] border-[#DFD5CA]'
            : p.id === 'email'
              ? 'bg-[#F4F8F4] text-[#2D5F36] border-[#D4E4D4]'
              : p.id === 'youtube'
                ? 'bg-[#FDF2F2] text-[#9E3535] border-[#F1D5D5]'
                : 'bg-[#FFFBF2] text-[#6B4F1D] border-[#EAD7B1]',
  })),
  {
    id: 'ig-bio',
    label: 'IG Bio Link',
    source: 'instagram',
    medium: 'bio',
    badgeColor: 'bg-[#FDF2F6] text-[#A56572] border-[#ECD5DC]',
  },
  {
    id: 'facebook',
    label: 'Facebook',
    source: 'facebook',
    medium: 'social',
    badgeColor: 'bg-[#F4F6FB] text-[#34507D] border-[#D6DFEE]',
  },
  {
    id: 'threads',
    label: 'Threads',
    source: 'threads',
    medium: 'social',
    badgeColor: 'bg-[#F4F3F2] text-[#34312F] border-[#DFD5CA]',
  },
  {
    id: 'x-twitter',
    label: 'X / Twitter',
    source: 'x',
    medium: 'social',
    badgeColor: 'bg-[#F4F3F2] text-[#34312F] border-[#DFD5CA]',
  },
];

const BATCH_PACK_CHANNELS = [
  { label: 'Instagram Story / Reel', source: 'instagram', medium: 'social', content: 'story' },
  { label: 'Instagram Bio Link', source: 'instagram', medium: 'bio', content: 'link_in_bio' },
  { label: 'Pinterest Pin', source: 'pinterest', medium: 'social', content: 'pin' },
  { label: 'TikTok Bio / Post', source: 'tiktok', medium: 'social', content: 'post' },
  { label: 'YouTube Description', source: 'youtube', medium: 'video', content: 'description' },
  { label: 'Facebook Post', source: 'facebook', medium: 'social', content: 'post' },
  { label: 'Email Newsletter', source: 'newsletter', medium: 'email', content: 'cta_button' },
];

interface SavedUtmEntry {
  id: string;
  label: string;
  url: string;
  baseUrl: string;
  params: UtmParams;
  createdAt: number;
}

type DestinationMode = 'landing' | 'affiliate' | 'custom';

interface UtmLinkBuilderToolProps {
  /** All campaign landing pages for the selector dropdown. */
  pages?: LandingPage[];
  /** Saved affiliate links for quick selection. */
  affiliateLinks?: AffiliateLink[];
  /** When embedded inside a specific landing page editor, pre-targets that page. */
  lockedLandingPage?: {
    slug: string;
    title: string;
    campaignLabel?: string;
    metaDescription?: string;
    ogImage?: string;
  };
  /** Compact styling for embedding inside the Settings & URL tab. */
  compact?: boolean;
  /** Optional close button handler when opened from the main toolbar. */
  onClose?: () => void;
}

function loadHistory(): SavedUtmEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(UTM_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.slice(0, MAX_HISTORY_ITEMS);
  } catch {
    return [];
  }
}

function saveHistory(list: SavedUtmEntry[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(UTM_HISTORY_KEY, JSON.stringify(list.slice(0, MAX_HISTORY_ITEMS)));
  } catch {
    // Ignore storage quota errors
  }
}

function getSafeHostname(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return 'softlifepicks.com';
  }
}

function isSafeHttpUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

export function UtmLinkBuilderTool({
  pages = [],
  affiliateLinks = [],
  lockedLandingPage,
  compact = false,
  onClose,
}: UtmLinkBuilderToolProps) {
  const [destMode, setDestMode] = useState<DestinationMode>(() => {
    if (lockedLandingPage) return 'landing';
    if (pages.length > 0) return 'landing';
    if (affiliateLinks.length > 0) return 'affiliate';
    return 'custom';
  });

  const [selectedPageSlug, setSelectedPageSlug] = useState<string>(
    lockedLandingPage?.slug || pages[0]?.slug || ''
  );
  const [selectedAffiliateId, setSelectedAffiliateId] = useState<string>(
    affiliateLinks.find((l) => l.active)?.id || affiliateLinks[0]?.id || ''
  );
  const [customUrl, setCustomUrl] = useState<string>('https://softlifepicks.com/');

  const [source, setSource] = useState<string>('instagram');
  const [medium, setMedium] = useState<string>('social');
  const [campaign, setCampaign] = useState<string>(() =>
    sanitizeUtmValue(lockedLandingPage?.slug || lockedLandingPage?.campaignLabel || '', 22)
  );
  const [content, setContent] = useState<string>('');
  const [term, setTerm] = useState<string>('');

  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [showBatchPack, setShowBatchPack] = useState<boolean>(false);
  const [showHistory, setShowHistory] = useState<boolean>(false);
  const [history, setHistory] = useState<SavedUtmEntry[]>(() => loadHistory());

  useEffect(() => {
    if (lockedLandingPage?.slug) {
      setSelectedPageSlug(lockedLandingPage.slug);
    }
  }, [lockedLandingPage?.slug]);

  useEffect(() => {
    if (!lockedLandingPage && destMode === 'landing' && !selectedPageSlug && pages.length > 0) {
      setSelectedPageSlug(pages[0].slug);
    }
  }, [lockedLandingPage, destMode, selectedPageSlug, pages]);

  const activeLandingPage = useMemo(() => {
    if (lockedLandingPage && destMode === 'landing') {
      return lockedLandingPage;
    }
    return pages.find((p) => p.slug === selectedPageSlug) || null;
  }, [lockedLandingPage, destMode, pages, selectedPageSlug]);

  const activeAffiliateLink = useMemo(
    () => affiliateLinks.find((l) => l.id === selectedAffiliateId) || null,
    [affiliateLinks, selectedAffiliateId]
  );

  const baseUrl = useMemo(() => {
    if (destMode === 'landing') {
      const slug = lockedLandingPage?.slug || selectedPageSlug;
      return slug ? buildLandingPageUrl(slug) : 'https://softlifepicks.com/';
    }
    if (destMode === 'affiliate') {
      return (activeAffiliateLink?.destinationUrl || '').trim();
    }
    return customUrl.trim();
  }, [destMode, lockedLandingPage?.slug, selectedPageSlug, activeAffiliateLink, customUrl]);

  const cleanParams: UtmParams = useMemo(
    () => ({
      utm_source: sanitizeUtmValue(source, 40),
      utm_medium: sanitizeUtmValue(medium, 40),
      utm_campaign: sanitizeUtmValue(campaign, 40),
      utm_content: sanitizeUtmValue(content, 40),
      utm_term: sanitizeUtmValue(term, 40),
    }),
    [source, medium, campaign, content, term]
  );

  const finalUrl = useMemo(() => buildUtmUrl(baseUrl, cleanParams), [baseUrl, cleanParams]);
  const validFinalUrl = useMemo(() => isSafeHttpUrl(finalUrl), [finalUrl]);

  const urlSegments = useMemo(() => {
    if (!finalUrl) return null;
    try {
      const parsed = new URL(finalUrl);
      const base = `${parsed.origin}${parsed.pathname}`;
      const existingExtras: Array<{ key: string; val: string }> = [];
      const utmEntries: Array<{ key: string; val: string; color: string }> = [];
      const colorMap: Record<string, string> = {
        utm_source: 'bg-[#FDF2F6] text-[#8E4B5A] border-[#E8CFD7]',
        utm_medium: 'bg-[#FFFBF2] text-[#6B4F1D] border-[#EAD7B1]',
        utm_campaign: 'bg-[#F4F8F4] text-[#2D5F36] border-[#D4E4D4]',
        utm_content: 'bg-[#F4F6FB] text-[#34507D] border-[#D6DFEE]',
        utm_term: 'bg-[#F4F3F2] text-[#4E4843] border-[#DFD5CA]',
      };
      parsed.searchParams.forEach((val, key) => {
        if (key in colorMap) {
          utmEntries.push({ key, val, color: colorMap[key] });
        } else {
          existingExtras.push({ key, val });
        }
      });
      return { base, existingExtras, utmEntries, hash: parsed.hash };
    } catch {
      return null;
    }
  }, [finalUrl]);

  const funnelAttributionPreview = useMemo(() => {
    const slugBase = destMode === 'landing' ? (lockedLandingPage?.slug || selectedPageSlug || 'lp') : 'aff';
    return formatAttributedClickSource(slugBase, cleanParams);
  }, [destMode, lockedLandingPage?.slug, selectedPageSlug, cleanParams]);

  const previewMeta = useMemo(() => {
    if (destMode === 'landing' && activeLandingPage) {
      return {
        domain: getSafeHostname(baseUrl),
        title: activeLandingPage.title || 'Soft Life Picks Campaign',
        description:
          activeLandingPage.metaDescription ||
          'Curated editorial picks and product recommendations from Soft Life Picks.',
        image: activeLandingPage.ogImage || '',
      };
    }
    if (destMode === 'affiliate' && activeAffiliateLink) {
      return {
        domain: getSafeHostname(baseUrl),
        title: activeAffiliateLink.productName || activeAffiliateLink.label || 'Affiliate Offer',
        description: `Direct tracked offer link for ${activeAffiliateLink.label}.`,
        image: '',
      };
    }
    return {
      domain: getSafeHostname(baseUrl),
      title: 'Soft Life Picks Tracked Link',
      description: 'Custom campaign destination with live UTM attribution parameters.',
      image: '',
    };
  }, [destMode, activeLandingPage, activeAffiliateLink, baseUrl]);

  const batchPack = useMemo(() => {
    if (!baseUrl) return [];
    return BATCH_PACK_CHANNELS.map((ch) => ({
      ...ch,
      url: buildUtmUrl(baseUrl, {
        utm_source: ch.source,
        utm_medium: ch.medium,
        utm_campaign: cleanParams.utm_campaign || sanitizeUtmValue(previewMeta.title, 22),
        utm_content: ch.content,
      }),
    }));
  }, [baseUrl, cleanParams.utm_campaign, previewMeta.title]);

  const handleCopy = async (text: string, key: string) => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800);
  };

  const handleSaveToHistory = () => {
    if (!validFinalUrl) return;
    const label =
      destMode === 'landing'
        ? activeLandingPage?.title || selectedPageSlug || 'Campaign Page'
        : destMode === 'affiliate'
          ? activeAffiliateLink?.label || 'Affiliate Link'
          : getSafeHostname(baseUrl);
    const entry: SavedUtmEntry = {
      id: `utm-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      label,
      url: finalUrl,
      baseUrl,
      params: { ...cleanParams },
      createdAt: Date.now(),
    };
    const next = [entry, ...history.filter((h) => h.url !== finalUrl)].slice(0, MAX_HISTORY_ITEMS);
    setHistory(next);
    saveHistory(next);
    setShowHistory(true);
    setCopiedKey('saved');
    window.setTimeout(() => setCopiedKey((prev) => (prev === 'saved' ? null : prev)), 1800);
  };

  const handleDeleteHistory = (id: string) => {
    const next = history.filter((h) => h.id !== id);
    setHistory(next);
    saveHistory(next);
  };

  const handleReloadHistory = (entry: SavedUtmEntry) => {
    setSource(entry.params.utm_source || '');
    setMedium(entry.params.utm_medium || '');
    setCampaign(entry.params.utm_campaign || '');
    setContent(entry.params.utm_content || '');
    setTerm(entry.params.utm_term || '');
    if (!lockedLandingPage) {
      const matchedPage = pages.find((p) => buildLandingPageUrl(p.slug) === entry.baseUrl);
      const matchedAff = affiliateLinks.find((l) => l.destinationUrl.trim() === entry.baseUrl);
      if (matchedPage) {
        setDestMode('landing');
        setSelectedPageSlug(matchedPage.slug);
      } else if (matchedAff) {
        setDestMode('affiliate');
        setSelectedAffiliateId(matchedAff.id);
      } else {
        setDestMode('custom');
        setCustomUrl(entry.baseUrl);
      }
    }
  };

  const handleReset = () => {
    setSource('instagram');
    setMedium('social');
    setCampaign(sanitizeUtmValue(lockedLandingPage?.slug || '', 22));
    setContent('');
    setTerm('');
  };

  const activeSourceLong = (cleanParams.utm_source || '').length > 16;
  const activeMediumLong = (cleanParams.utm_medium || '').length > 14;
  const activeCampaignLong = (cleanParams.utm_campaign || '').length > 22;

  return (
    <div
      className={`rounded-2xl border border-[#EAE1D8] ${
        compact ? 'bg-[#FAF7F4] p-4 space-y-4' : 'bg-white p-5 sm:p-6 space-y-5 shadow-xs'
      }`}
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Share2 className="w-4 h-4 text-[#A56572]" />
            <h2 className={`font-serif font-semibold text-[#34312F] ${compact ? 'text-base' : 'text-xl'}`}>
              UTM Link Builder &amp; Social Preview
            </h2>
          </div>
          <p className="text-[11px] text-[#6E665F] mt-0.5 max-w-2xl">
            Build clean, trackable affiliate and campaign URLs formatted for Soft Life Picks funnel attribution.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-white border border-[#DFD5CA] text-[11px] font-medium text-[#5E5751] hover:border-[#8C715B] cursor-pointer"
            title="Reset UTM fields"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Reset</span>
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-full bg-white border border-[#DFD5CA] text-[11px] font-medium text-[#5E5751] hover:border-[#8C715B] cursor-pointer"
            >
              Hide
            </button>
          )}
        </div>
      </div>

      {/* Destination Selector */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] uppercase tracking-wider font-medium text-[#7B736C]">
            1. Destination Link
          </span>
          <div className="inline-flex items-center gap-1 bg-white border border-[#EAE1D8] rounded-full p-0.5">
            {(
              [
                { id: 'landing', label: lockedLandingPage ? 'This Campaign' : 'Campaign Page' },
                { id: 'affiliate', label: `Affiliate Link (${affiliateLinks.length})` },
                { id: 'custom', label: 'Custom URL' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setDestMode(opt.id)}
                className={`px-2.5 py-1 rounded-full text-[11px] font-medium transition-colors cursor-pointer ${
                  destMode === opt.id
                    ? 'bg-[#34312F] text-white'
                    : 'text-[#5E5751] hover:text-[#34312F]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {destMode === 'landing' && !lockedLandingPage && (
          <select
            value={selectedPageSlug}
            onChange={(e) => {
              const slug = e.target.value;
              setSelectedPageSlug(slug);
              if (!campaign.trim()) setCampaign(sanitizeUtmValue(slug, 22));
            }}
            className="w-full px-3 py-2 text-xs bg-[#FAF7F4] border border-[#DFD5CA] rounded-lg focus:outline-none focus:border-[#A56572]"
          >
            {pages.length === 0 ? (
              <option value="">No landing pages yet — switch to Affiliate or Custom URL</option>
            ) : (
              pages.map((p) => (
                <option key={p.slug} value={p.slug}>
                  {p.title || p.slug} (/lp/{p.slug}) · {p.status}
                </option>
              ))
            )}
          </select>
        )}

        {destMode === 'landing' && lockedLandingPage && (
          <div className="px-3 py-2 rounded-lg bg-white border border-[#DFD5CA] text-xs font-mono text-[#34312F] truncate">
            {baseUrl}
          </div>
        )}

        {destMode === 'affiliate' && (
          <select
            value={selectedAffiliateId}
            onChange={(e) => setSelectedAffiliateId(e.target.value)}
            className="w-full px-3 py-2 text-xs bg-white border border-[#DFD5CA] rounded-lg focus:outline-none focus:border-[#A56572]"
          >
            {affiliateLinks.length === 0 ? (
              <option value="">No saved affiliate links yet</option>
            ) : (
              affiliateLinks.map((link) => (
                <option key={link.id} value={link.id}>
                  {link.label} — {link.productName ? `${link.productName} · ` : ''}
                  {link.clicks} clicks{!link.active ? ' (paused)' : ''}
                </option>
              ))
            )}
          </select>
        )}

        {destMode === 'custom' && (
          <input
            type="url"
            value={customUrl}
            onChange={(e) => setCustomUrl(e.target.value)}
            placeholder="https://softlifepicks.com/reviews/..."
            className="w-full px-3 py-2 text-xs font-mono bg-white border border-[#DFD5CA] rounded-lg focus:outline-none focus:border-[#A56572]"
          />
        )}
      </div>

      {/* Social Channel Presets */}
      <div className="space-y-2">
        <span className="text-[11px] uppercase tracking-wider font-medium text-[#7B736C] block">
          2. Quick Social Channel Preset
        </span>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
          {SOCIAL_PRESETS.map((preset) => {
            const isActive =
              cleanParams.utm_source === preset.source &&
              cleanParams.utm_medium === preset.medium;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => {
                  setSource(preset.source);
                  setMedium(preset.medium);
                }}
                className={`text-left px-3 py-2 rounded-xl border transition-all cursor-pointer ${
                  isActive
                    ? 'border-[#A56572] bg-[#FDF2F6]/60 ring-1 ring-[#A56572]/30'
                    : 'border-[#EAE1D8] bg-white hover:border-[#C9B8A7]'
                }`}
              >
                <div className="text-xs font-semibold text-[#34312F] truncate">{preset.label}</div>
                <div className="text-[10px] font-mono text-[#7B736C] truncate mt-0.5">
                  {preset.source} / {preset.medium}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Parameter Inputs + Live Previews */}
      <div className={`grid grid-cols-1 ${compact ? 'gap-4' : 'lg:grid-cols-12 gap-5'}`}>
        {/* Form Inputs */}
        <div className={`${compact ? '' : 'lg:col-span-6'} space-y-3`}>
          <span className="text-[11px] uppercase tracking-wider font-medium text-[#7B736C] block">
            3. Campaign Parameters
          </span>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-[11px] font-medium text-[#5E5751]">
                  Source <span className="text-[#A56572]">*</span>
                </label>
                <span className={`text-[10px] tabular-nums ${activeSourceLong ? 'text-[#9E3535]' : 'text-[#7B736C]'}`}>
                  {(cleanParams.utm_source || '').length}/16
                </span>
              </div>
              <input
                type="text"
                value={source}
                onChange={(e) => setSource(e.target.value)}
                placeholder="instagram"
                className="w-full px-3 py-2 text-xs font-mono bg-white border border-[#DFD5CA] rounded-lg focus:outline-none focus:border-[#A56572]"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-[11px] font-medium text-[#5E5751]">
                  Medium <span className="text-[#A56572]">*</span>
                </label>
                <span className={`text-[10px] tabular-nums ${activeMediumLong ? 'text-[#9E3535]' : 'text-[#7B736C]'}`}>
                  {(cleanParams.utm_medium || '').length}/14
                </span>
              </div>
              <input
                type="text"
                value={medium}
                onChange={(e) => setMedium(e.target.value)}
                placeholder="social"
                className="w-full px-3 py-2 text-xs font-mono bg-white border border-[#DFD5CA] rounded-lg focus:outline-none focus:border-[#A56572]"
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-[11px] font-medium text-[#5E5751]">Campaign Name</label>
              <div className="flex items-center gap-2">
                {destMode === 'landing' && (lockedLandingPage?.slug || selectedPageSlug) && (
                  <button
                    type="button"
                    onClick={() =>
                      setCampaign(
                        sanitizeUtmValue(lockedLandingPage?.slug || selectedPageSlug, 22)
                      )
                    }
                    className="inline-flex items-center gap-1 text-[10px] font-medium text-[#A56572] hover:underline cursor-pointer"
                  >
                    <Wand2 className="w-3 h-3" />
                    <span>From Slug</span>
                  </button>
                )}
                <span className={`text-[10px] tabular-nums ${activeCampaignLong ? 'text-[#9E3535]' : 'text-[#7B736C]'}`}>
                  {(cleanParams.utm_campaign || '').length}/22
                </span>
              </div>
            </div>
            <input
              type="text"
              value={campaign}
              onChange={(e) => setCampaign(e.target.value)}
              placeholder="spring-glow-edit"
              className="w-full px-3 py-2 text-xs font-mono bg-white border border-[#DFD5CA] rounded-lg focus:outline-none focus:border-[#A56572]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-[#5E5751] mb-1">
                Content <span className="text-[#7B736C] font-normal">(optional)</span>
              </label>
              <input
                type="text"
                value={content}
                onChange={(e) => setContent(e.target.value)}
                placeholder="story-cta / carousel-1"
                className="w-full px-3 py-2 text-xs font-mono bg-white border border-[#DFD5CA] rounded-lg focus:outline-none focus:border-[#A56572]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-[#5E5751] mb-1">
                Term / Audience <span className="text-[#7B736C] font-normal">(optional)</span>
              </label>
              <input
                type="text"
                value={term}
                onChange={(e) => setTerm(e.target.value)}
                placeholder="skincare-lovers"
                className="w-full px-3 py-2 text-xs font-mono bg-white border border-[#DFD5CA] rounded-lg focus:outline-none focus:border-[#A56572]"
              />
            </div>
          </div>

          {(activeSourceLong || activeMediumLong || activeCampaignLong) && (
            <p className="text-[11px] text-[#6B4F1D] bg-[#FFFBF2] border border-[#EAD7B1] rounded-lg px-3 py-2">
              Note: Values longer than 16/14/22 characters still work in analytics URLs, but the built-in funnel badge truncates them for compact tracking.
            </p>
          )}
        </div>

        {/* Live Color-Coded Preview & Social Card */}
        <div className={`${compact ? '' : 'lg:col-span-6'} space-y-3`}>
          <span className="text-[11px] uppercase tracking-wider font-medium text-[#7B736C] block">
            4. Live Trackable URL &amp; Social Preview
          </span>

          {/* Color-coded URL breakdown */}
          <div className="rounded-xl border border-[#DFD5CA] bg-[#FAF7F4] p-3 space-y-2.5">
            {urlSegments ? (
              <div className="font-mono text-[11px] leading-relaxed break-all flex flex-wrap items-center gap-1">
                <span className="text-[#34312F] font-medium">{urlSegments.base}</span>
                {urlSegments.existingExtras.map((ex, i) => (
                  <span
                    key={`${ex.key}-${i}`}
                    className="px-1.5 py-0.5 rounded bg-white border border-[#EAE1D8] text-[#5E5751]"
                  >
                    {i === 0 ? '?' : '&'}
                    {ex.key}={ex.val}
                  </span>
                ))}
                {urlSegments.utmEntries.map((entry, idx) => (
                  <span
                    key={entry.key}
                    className={`px-1.5 py-0.5 rounded border ${entry.color}`}
                  >
                    {urlSegments.existingExtras.length === 0 && idx === 0 ? '?' : '&'}
                    {entry.key}={entry.val}
                  </span>
                ))}
                {urlSegments.hash && <span className="text-[#7B736C]">{urlSegments.hash}</span>}
              </div>
            ) : (
              <div className="text-xs text-[#9E3535]">Enter a valid http:// or https:// destination URL.</div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#EAE1D8]">
              <div className="text-[10px] text-[#6E665F] flex items-center gap-1.5 min-w-0">
                <Link2 className="w-3 h-3 text-[#A56572] shrink-0" />
                <span>Funnel tag:</span>
                <code className="px-1.5 py-0.5 rounded bg-white border border-[#EAE1D8] text-[#34312F] truncate">
                  {funnelAttributionPreview}
                </code>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void handleCopy(finalUrl, 'main')}
                  disabled={!validFinalUrl}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#34312F] hover:bg-[#4B4643] text-white text-[11px] font-medium disabled:opacity-50 cursor-pointer"
                >
                  {copiedKey === 'main' ? (
                    <Check className="w-3 h-3" />
                  ) : (
                    <Copy className="w-3 h-3" />
                  )}
                  <span>{copiedKey === 'main' ? 'Copied' : 'Copy Link'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleSaveToHistory}
                  disabled={!validFinalUrl}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-white border border-[#DFD5CA] text-[11px] font-medium text-[#34312F] hover:border-[#8C715B] disabled:opacity-50 cursor-pointer"
                >
                  {copiedKey === 'saved' ? (
                    <Check className="w-3 h-3 text-[#2D5F36]" />
                  ) : (
                    <BookmarkPlus className="w-3 h-3 text-[#8C715B]" />
                  )}
                  <span>{copiedKey === 'saved' ? 'Saved' : 'Save'}</span>
                </button>
                {validFinalUrl && (
                  <a
                    href={finalUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-white border border-[#DFD5CA] text-[11px] font-medium text-[#34312F] hover:border-[#8C715B]"
                  >
                    <ExternalLink className="w-3 h-3 text-[#8C715B]" />
                    <span>Test</span>
                  </a>
                )}
              </div>
            </div>
          </div>

          {/* Visual Social Feed Share Card Preview */}
          <div className="rounded-xl border border-[#EAE1D8] bg-white overflow-hidden">
            <div className="px-3 py-1.5 bg-[#FAF7F4] border-b border-[#EAE1D8] flex items-center justify-between text-[10px] text-[#7B736C]">
              <span className="inline-flex items-center gap-1 font-medium">
                <Globe className="w-3 h-3" />
                Social Link Card Preview
              </span>
              <span className="font-mono">
                {cleanParams.utm_source || 'direct'} · {cleanParams.utm_medium || 'none'}
              </span>
            </div>
            <div className="flex flex-col sm:flex-row">
              {previewMeta.image ? (() => {
                const imgAttrs = buildResponsiveImageAttrs(previewMeta.image, '(max-width: 640px) 100vw, 112px', [224, 420]);
                return (
                  <img
                    src={imgAttrs.src}
                    srcSet={imgAttrs.srcSet}
                    sizes={imgAttrs.sizes}
                    alt={previewMeta.title}
                    loading="lazy"
                    decoding="async"
                    className="w-full sm:w-28 h-24 sm:h-auto object-cover bg-[#F3ECE6] shrink-0"
                  />
                );
              })() : (
                <div className="w-full sm:w-24 h-16 sm:h-auto bg-[#F5EFE9] flex items-center justify-center shrink-0">
                  <Share2 className="w-5 h-5 text-[#A56572]/60" />
                </div>
              )}
              <div className="p-3 min-w-0 flex-1 space-y-0.5">
                <div className="text-[10px] uppercase tracking-wider text-[#7B736C] truncate">
                  {previewMeta.domain}
                </div>
                <div className="text-xs font-semibold text-[#34312F] line-clamp-1">
                  {previewMeta.title}
                </div>
                <p className="text-[11px] text-[#6E665F] line-clamp-2 leading-snug">
                  {previewMeta.description}
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Expandable Batch Social Pack & History Toggles */}
      <div className="pt-3 border-t border-[#EAE1D8] flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setShowBatchPack((prev) => !prev)}
          disabled={!validFinalUrl}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white border border-[#DFD5CA] text-[11px] font-medium text-[#34312F] hover:border-[#A56572] disabled:opacity-50 cursor-pointer"
        >
          <Layers className="w-3.5 h-3.5 text-[#A56572]" />
          <span>Batch Social Pack ({batchPack.length} links)</span>
          {showBatchPack ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
        </button>

        {history.length > 0 && (
          <button
            type="button"
            onClick={() => setShowHistory((prev) => !prev)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white border border-[#DFD5CA] text-[11px] font-medium text-[#34312F] hover:border-[#8C715B] cursor-pointer"
          >
            <History className="w-3.5 h-3.5 text-[#8C715B]" />
            <span>Saved Links ({history.length})</span>
            {showHistory ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
          </button>
        )}
      </div>

      {/* Batch Social Pack List */}
      {showBatchPack && batchPack.length > 0 && (
        <div className="rounded-xl border border-[#EAE1D8] bg-[#FAF7F4] p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#34312F]">
              Ready-to-Post Social Pack
            </span>
            <button
              type="button"
              onClick={() =>
                void handleCopy(
                  batchPack.map((b) => `${b.label}: ${b.url}`).join('\n'),
                  'batch-all'
                )
              }
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#34312F] text-white text-[10px] font-medium cursor-pointer hover:bg-[#4B4643]"
            >
              {copiedKey === 'batch-all' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
              <span>{copiedKey === 'batch-all' ? 'Copied All' : 'Copy All'}</span>
            </button>
          </div>
          <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
            {batchPack.map((row) => (
              <div
                key={row.label}
                className="flex items-center gap-2 rounded-lg bg-white border border-[#EAE1D8] px-2.5 py-1.5"
              >
                <span className="text-[11px] font-medium text-[#34312F] w-36 shrink-0 truncate">
                  {row.label}
                </span>
                <code className="flex-1 min-w-0 text-[10px] font-mono text-[#6E665F] truncate">
                  {row.url}
                </code>
                <button
                  type="button"
                  onClick={() => void handleCopy(row.url, `batch-${row.label}`)}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-full border border-[#DFD5CA] text-[10px] font-medium text-[#34312F] hover:border-[#A56572] cursor-pointer shrink-0"
                >
                  {copiedKey === `batch-${row.label}` ? (
                    <Check className="w-3 h-3 text-[#2D5F36]" />
                  ) : (
                    <Copy className="w-3 h-3" />
                  )}
                  <span>{copiedKey === `batch-${row.label}` ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Saved History */}
      {showHistory && history.length > 0 && (
        <div className="rounded-xl border border-[#EAE1D8] bg-[#FAF7F4] p-3.5 space-y-2">
          <div className="text-xs font-semibold text-[#34312F]">Recent Saved UTM Links</div>
          <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
            {history.map((entry) => (
              <div
                key={entry.id}
                className="flex items-center gap-2 rounded-lg bg-white border border-[#EAE1D8] px-2.5 py-1.5"
              >
                <button
                  type="button"
                  onClick={() => handleReloadHistory(entry)}
                  className="text-left min-w-0 flex-1 cursor-pointer group"
                  title="Reload into builder"
                >
                  <div className="text-[11px] font-medium text-[#34312F] group-hover:text-[#A56572] truncate">
                    {entry.label}{' '}
                    <span className="font-mono text-[10px] text-[#7B736C]">
                      ({entry.params.utm_source}/{entry.params.utm_medium}
                      {entry.params.utm_campaign ? `/${entry.params.utm_campaign}` : ''})
                    </span>
                  </div>
                  <div className="text-[10px] font-mono text-[#7B736C] truncate">{entry.url}</div>
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopy(entry.url, entry.id)}
                  className="p-1.5 rounded-full border border-[#DFD5CA] text-[#34312F] hover:border-[#A56572] cursor-pointer shrink-0"
                  title="Copy link"
                >
                  {copiedKey === entry.id ? (
                    <Check className="w-3 h-3 text-[#2D5F36]" />
                  ) : (
                    <Copy className="w-3 h-3" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteHistory(entry.id)}
                  className="p-1.5 rounded-full border border-[#DFD5CA] text-[#7B736C] hover:text-[#9E3535] hover:border-[#F1D5D5] cursor-pointer shrink-0"
                  title="Remove saved link"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
