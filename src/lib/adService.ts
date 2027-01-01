import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import { makeId } from './cmsService';
import {
  ALL_AD_PLACEMENT_IDS,
  DEFAULT_AD_SETTINGS,
  type AdCampaign,
  type AdCampaignStatus,
  type AdCreative,
  type AdDailyStat,
  type AdDeviceTargeting,
  type AdFormat,
  type AdPlacementId,
  type AdPlacementStat,
  type AdRotationMode,
  type AdSettingsData,
  type AdStat,
} from '../types/ads';

const VALID_FORMATS = new Set<AdFormat>([
  'banner',
  'native',
  'rectangle',
  'sidebar',
  'in-content',
  'responsive',
]);

const VALID_DEVICES = new Set<AdDeviceTargeting>(['all', 'desktop', 'mobile', 'tablet']);
const VALID_STATUSES = new Set<AdCampaignStatus>(['draft', 'active', 'paused', 'archived']);
const VALID_PLACEMENTS = new Set<string>(ALL_AD_PLACEMENT_IDS);
const VALID_ROTATION_MODES = new Set<AdRotationMode>(['fair', 'weighted', 'priority']);

function cleanId(val: string, prefix: string): string {
  const sanitized = (val || '').replace(/[^a-zA-Z0-9_-]/g, '');
  return sanitized.length >= 1 && sanitized.length <= 128 ? sanitized : makeId(prefix);
}

function normalizeUrl(raw?: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return trimmed.slice(0, 2000);
  if (/^https?:\/\//i.test(trimmed)) return trimmed.slice(0, 2000);
  if (/^[a-z0-9][a-z0-9.-]*\.[a-z]{2,}(\/.*)?$/i.test(trimmed)) {
    return `https://${trimmed}`.slice(0, 2000);
  }
  return '';
}

function clampInt(val: unknown, min: number, max: number, fallback: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

export function normalizeAdSettings(raw?: Partial<AdSettingsData> | null): AdSettingsData {
  const mode = raw?.rotationMode && VALID_ROTATION_MODES.has(raw.rotationMode)
    ? raw.rotationMode
    : DEFAULT_AD_SETTINGS.rotationMode;
  const disabled = Array.isArray(raw?.disabledPlacements)
    ? raw!.disabledPlacements.filter((p): p is AdPlacementId => VALID_PLACEMENTS.has(p))
    : [];
  return {
    enabled: typeof raw?.enabled === 'boolean' ? raw.enabled : DEFAULT_AD_SETTINGS.enabled,
    rotationMode: mode,
    defaultBadgeLabel: (raw?.defaultBadgeLabel || DEFAULT_AD_SETTINGS.defaultBadgeLabel).trim().slice(0, 40) || 'Sponsored',
    preventAdjacentDuplicates:
      typeof raw?.preventAdjacentDuplicates === 'boolean'
        ? raw.preventAdjacentDuplicates
        : DEFAULT_AD_SETTINGS.preventAdjacentDuplicates,
    hideEmptyPlacements:
      typeof raw?.hideEmptyPlacements === 'boolean'
        ? raw.hideEmptyPlacements
        : DEFAULT_AD_SETTINGS.hideEmptyPlacements,
    impressionCooldownMinutes: clampInt(
      raw?.impressionCooldownMinutes,
      0,
      1440,
      DEFAULT_AD_SETTINGS.impressionCooldownMinutes
    ),
    disabledPlacements: Array.from(new Set(disabled)),
    openLinksInNewTab:
      typeof raw?.openLinksInNewTab === 'boolean'
        ? raw.openLinksInNewTab
        : DEFAULT_AD_SETTINGS.openLinksInNewTab,
    relAttribute:
      raw?.relAttribute === 'sponsored' ? 'sponsored' : 'nofollow sponsored',
  };
}

export function detectDeviceType(width?: number): Exclude<AdDeviceTargeting, 'all'> {
  const w = typeof width === 'number'
    ? width
    : typeof window !== 'undefined'
    ? window.innerWidth
    : 1280;
  if (w < 640) return 'mobile';
  if (w < 1024) return 'tablet';
  return 'desktop';
}

export type CampaignDeliveryState =
  | 'live'
  | 'scheduled'
  | 'expired'
  | 'paused'
  | 'draft'
  | 'awaiting-approval'
  | 'archived';

function parseDateBound(val: string | undefined, endOfDay: boolean): number | null {
  if (!val) return null;
  const trimmed = val.trim();
  if (!trimmed) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const parsed = Date.parse(`${trimmed}T${endOfDay ? '23:59:59.999' : '00:00:00.000'}`);
    return Number.isFinite(parsed) ? parsed : null;
  }
  const parsed = Date.parse(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

export function isCampaignScheduledActive(campaign: AdCampaign, nowMs = Date.now()): boolean {
  const startMs = parseDateBound(campaign.startDate, false);
  if (startMs !== null && nowMs < startMs) return false;
  const endMs = parseDateBound(campaign.endDate, true);
  if (endMs !== null && nowMs > endMs) return false;
  return true;
}

export function getCampaignDeliveryState(campaign: AdCampaign, nowMs = Date.now()): CampaignDeliveryState {
  if (campaign.status === 'archived') return 'archived';
  if (campaign.status === 'draft') return 'draft';
  if (campaign.status === 'paused') return 'paused';
  if (!campaign.ownerApproved) return 'awaiting-approval';
  const startMs = parseDateBound(campaign.startDate, false);
  if (startMs !== null && nowMs < startMs) return 'scheduled';
  const endMs = parseDateBound(campaign.endDate, true);
  if (endMs !== null && nowMs > endMs) return 'expired';
  return 'live';
}

export function matchesDeviceTargeting(
  campaign: AdCampaign,
  device: Exclude<AdDeviceTargeting, 'all'>
): boolean {
  return campaign.deviceTargeting === 'all' || campaign.deviceTargeting === device;
}

export function normalizeSubcategoryKey(raw?: string): string {
  return (raw || '').trim().toLowerCase();
}

export const NON_SUBCATEGORY_PLACEMENTS = new Set<AdPlacementId>([
  'home-top',
  'home-mid',
  'author-page-banner',
  'global-footer',
]);

export const HUB_PLACEMENTS = new Set<AdPlacementId>([
  'blog-home-top',
  'blog-home-mid',
  'reviews-top',
]);

export function matchesSubcategoryTargeting(
  campaign: AdCampaign,
  subcategoryKey?: string,
  placement?: AdPlacementId
): boolean {
  const targets = campaign.targetSubcategories;
  if (!Array.isArray(targets) || targets.length === 0) return true;
  if (placement && NON_SUBCATEGORY_PLACEMENTS.has(placement)) return true;
  const current = normalizeSubcategoryKey(subcategoryKey);
  if (!current) {
    return Boolean(placement && HUB_PLACEMENTS.has(placement));
  }
  if (!current.includes('/')) {
    return targets.some((t) => {
      const norm = normalizeSubcategoryKey(t);
      return norm === current || norm.startsWith(`${current}/`);
    });
  }
  return targets.some((t) => normalizeSubcategoryKey(t) === current);
}

export function getCampaignCreativeUrl(
  campaign: AdCampaign,
  device: Exclude<AdDeviceTargeting, 'all'>
): string {
  if (device === 'mobile' && campaign.mobileImageUrl) return campaign.mobileImageUrl;
  return campaign.desktopImageUrl || campaign.mobileImageUrl || '';
}

const FAIR_ROTATION_KEY = 'slp_ad_rotation_counters_v1';

function readRotationCounters(): Record<string, number> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.sessionStorage.getItem(FAIR_ROTATION_KEY);
    return raw ? (JSON.parse(raw) as Record<string, number>) : {};
  } catch {
    return {};
  }
}

function bumpRotationCounter(placement: AdPlacementId, campaignId: string): void {
  if (typeof window === 'undefined') return;
  try {
    const map = readRotationCounters();
    const key = `${placement}:${campaignId}`;
    map[key] = (map[key] || 0) + 1;
    window.sessionStorage.setItem(FAIR_ROTATION_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

export function selectAdForPlacement(params: {
  campaigns: AdCampaign[];
  settings: AdSettingsData;
  placement: AdPlacementId;
  device: Exclude<AdDeviceTargeting, 'all'>;
  subcategoryKey?: string;
  excludedCampaignIds?: string[];
  slotSeed?: string;
  nowMs?: number;
}): AdCampaign | null {
  const {
    campaigns,
    settings,
    placement,
    device,
    subcategoryKey,
    excludedCampaignIds = [],
    slotSeed = placement,
    nowMs = Date.now(),
  } = params;

  if (!settings.enabled) return null;
  if (settings.disabledPlacements.includes(placement)) return null;

  const eligible = campaigns.filter(
    (c) =>
      c.status === 'active' &&
      c.ownerApproved === true &&
      Array.isArray(c.placements) &&
      c.placements.includes(placement) &&
      matchesSubcategoryTargeting(c, subcategoryKey, placement) &&
      matchesDeviceTargeting(c, device) &&
      isCampaignScheduledActive(c, nowMs) &&
      Boolean(normalizeUrl(c.destinationUrl)) &&
      Boolean(getCampaignCreativeUrl(c, device) || c.headline)
  );

  if (eligible.length === 0) return null;

  let pool = eligible;
  if (settings.preventAdjacentDuplicates && excludedCampaignIds.length > 0) {
    const excluded = new Set(excludedCampaignIds);
    const nonDuplicate = eligible.filter((c) => !excluded.has(c.id));
    if (nonDuplicate.length > 0) {
      pool = nonDuplicate;
    } else if (eligible.length === 1 && settings.hideEmptyPlacements) {
      // If only 1 campaign matches and it was just displayed adjacently, keep it only when strictly needed
      pool = eligible;
    }
  }

  if (pool.length === 1) {
    bumpRotationCounter(placement, pool[0].id);
    return pool[0];
  }

  const mode = settings.rotationMode;

  if (mode === 'priority') {
    const counters = readRotationCounters();
    const sorted = [...pool].sort((a, b) => {
      if (b.priority !== a.priority) return b.priority - a.priority;
      const aShown = counters[`${placement}:${a.id}`] || 0;
      const bShown = counters[`${placement}:${b.id}`] || 0;
      if (aShown !== bShown) return aShown - bShown;
      return a.name.localeCompare(b.name);
    });
    const chosen = sorted[0];
    bumpRotationCounter(placement, chosen.id);
    return chosen;
  }

  if (mode === 'weighted') {
    const totalWeight = pool.reduce((sum, c) => sum + Math.max(1, c.rotationWeight || 1), 0);
    const pick = hashSeed(`${slotSeed}:${Date.now() % 100000}`) % totalWeight;
    let cursor = 0;
    for (const c of pool) {
      cursor += Math.max(1, c.rotationWeight || 1);
      if (pick < cursor) {
        bumpRotationCounter(placement, c.id);
        return c;
      }
    }
    const chosen = pool[0];
    bumpRotationCounter(placement, chosen.id);
    return chosen;
  }

  // Default: fair rotation (least shown in this session wins, deterministic tie-break by priority then seed)
  const counters = readRotationCounters();
  const sorted = [...pool].sort((a, b) => {
    const aShown = counters[`${placement}:${a.id}`] || 0;
    const bShown = counters[`${placement}:${b.id}`] || 0;
    if (aShown !== bShown) return aShown - bShown;
    if (b.priority !== a.priority) return b.priority - a.priority;
    return hashSeed(`${slotSeed}:${a.id}`) - hashSeed(`${slotSeed}:${b.id}`);
  });
  const chosen = sorted[0];
  bumpRotationCounter(placement, chosen.id);
  return chosen;
}

// =========================================================================
// Public Read Query (Only owner-approved active campaigns + global settings)
// =========================================================================
export async function fetchPublicAdsBundle(): Promise<{
  campaigns: AdCampaign[];
  settings: AdSettingsData;
  ok: boolean;
}> {
  let campOk = true;
  try {
    const [campSnap, settingsSnap] = await Promise.all([
      getDocs(
        query(
          collection(db, 'adCampaigns'),
          where('status', '==', 'active'),
          where('ownerApproved', '==', true),
          limit(80)
        )
      ).catch((err) => {
        campOk = false;
        console.warn('[DirectAds] Unable to load active campaigns:', err);
        return null;
      }),
      getDoc(doc(db, 'siteSettings', 'ads')).catch((err) => {
        console.warn('[DirectAds] Unable to load ad settings:', err);
        return null;
      }),
    ]);

    const campaigns = campSnap
      ? campSnap.docs.map((d) => d.data() as AdCampaign)
      : [];
    const settings = settingsSnap && settingsSnap.exists()
      ? normalizeAdSettings(settingsSnap.data().data as Partial<AdSettingsData>)
      : DEFAULT_AD_SETTINGS;

    return { campaigns, settings, ok: campOk };
  } catch (err) {
    console.warn('[DirectAds] Unexpected ads bundle error:', err);
    return { campaigns: [], settings: DEFAULT_AD_SETTINGS, ok: false };
  }
}

// =========================================================================
// Public Tracking (Zero public reads required; strict +1 atomic writes)
// =========================================================================
const IMPRESSION_CACHE_KEY = 'slp_ad_impressions_v1';
const RENDER_CACHE_KEY = 'slp_ad_rendered_v1';

export function getAdUtcDateKey(date: Date = new Date()): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function canRecordWithCache(
  storageKey: string,
  campaignId: string,
  placement: AdPlacementId,
  cooldownMinutes: number
): boolean {
  if (typeof window === 'undefined') return false;
  if (cooldownMinutes <= 0) return true;
  try {
    const raw = window.sessionStorage.getItem(storageKey);
    const map = raw ? (JSON.parse(raw) as Record<string, number>) : {};
    const key = `${campaignId}:${placement}`;
    const lastTs = map[key] || 0;
    const cooldownMs = cooldownMinutes * 60 * 1000;
    return Date.now() - lastTs >= cooldownMs;
  } catch {
    return true;
  }
}

function markRecordedWithCache(
  storageKey: string,
  campaignId: string,
  placement: AdPlacementId
): void {
  if (typeof window === 'undefined') return;
  try {
    const raw = window.sessionStorage.getItem(storageKey);
    const map = raw ? (JSON.parse(raw) as Record<string, number>) : {};
    map[`${campaignId}:${placement}`] = Date.now();
    window.sessionStorage.setItem(storageKey, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

async function incrementCampaignStat(
  campaignId: string,
  eventType: 'rendered' | 'impression' | 'click',
  device: Exclude<AdDeviceTargeting, 'all'>
): Promise<boolean> {
  const ref = doc(db, 'adStats', campaignId);
  const updatePayload: Record<string, unknown> =
    eventType === 'rendered'
      ? {
          rendered: increment(1),
          updatedAt: serverTimestamp(),
        }
      : {
          [eventType === 'impression' ? 'impressions' : 'clicks']: increment(1),
          [eventType === 'impression'
            ? device === 'mobile'
              ? 'mobileImpressions'
              : device === 'tablet'
              ? 'tabletImpressions'
              : 'desktopImpressions'
            : device === 'mobile'
            ? 'mobileClicks'
            : device === 'tablet'
            ? 'tabletClicks'
            : 'desktopClicks']: increment(1),
          updatedAt: serverTimestamp(),
        };

  try {
    await updateDoc(ref, updatePayload);
    return true;
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (code === 'not-found' || code === 'permission-denied') {
      try {
        await setDoc(ref, {
          id: campaignId,
          campaignId,
          rendered: eventType === 'rendered' ? 1 : 0,
          impressions: eventType === 'impression' ? 1 : 0,
          clicks: eventType === 'click' ? 1 : 0,
          desktopImpressions: eventType === 'impression' && device === 'desktop' ? 1 : 0,
          mobileImpressions: eventType === 'impression' && device === 'mobile' ? 1 : 0,
          tabletImpressions: eventType === 'impression' && device === 'tablet' ? 1 : 0,
          desktopClicks: eventType === 'click' && device === 'desktop' ? 1 : 0,
          mobileClicks: eventType === 'click' && device === 'mobile' ? 1 : 0,
          tabletClicks: eventType === 'click' && device === 'tablet' ? 1 : 0,
          updatedAt: serverTimestamp(),
        });
        return true;
      } catch (createErr) {
        try {
          await updateDoc(ref, updatePayload);
          return true;
        } catch (retryErr) {
          console.warn('[DirectAds] Unable to record campaign stat:', createErr, retryErr);
          return false;
        }
      }
    }
    console.warn('[DirectAds] Unable to update campaign stat:', err);
    return false;
  }
}

async function incrementPlacementStat(
  campaignId: string,
  placement: AdPlacementId,
  eventType: 'rendered' | 'impression' | 'click'
): Promise<boolean> {
  const statId = `${campaignId}__${placement}`.slice(0, 160);
  const ref = doc(db, 'adPlacementStats', statId);
  const totalField =
    eventType === 'rendered' ? 'rendered' : eventType === 'impression' ? 'impressions' : 'clicks';

  const updatePayload = {
    [totalField]: increment(1),
    updatedAt: serverTimestamp(),
  };

  try {
    await updateDoc(ref, updatePayload);
    return true;
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (code === 'not-found' || code === 'permission-denied') {
      try {
        await setDoc(ref, {
          id: statId,
          campaignId,
          placement,
          rendered: eventType === 'rendered' ? 1 : 0,
          impressions: eventType === 'impression' ? 1 : 0,
          clicks: eventType === 'click' ? 1 : 0,
          updatedAt: serverTimestamp(),
        });
        return true;
      } catch (createErr) {
        try {
          await updateDoc(ref, updatePayload);
          return true;
        } catch (retryErr) {
          console.warn('[DirectAds] Unable to record placement stat:', createErr, retryErr);
          return false;
        }
      }
    }
    console.warn('[DirectAds] Unable to update placement stat:', err);
    return false;
  }
}

async function incrementDailyStat(
  campaignId: string,
  eventType: 'rendered' | 'impression' | 'click'
): Promise<boolean> {
  const dateKey = getAdUtcDateKey();
  const statId = `${campaignId}__${dateKey}`.slice(0, 160);
  const ref = doc(db, 'adDailyStats', statId);
  const totalField =
    eventType === 'rendered' ? 'rendered' : eventType === 'impression' ? 'impressions' : 'clicks';

  const updatePayload = {
    [totalField]: increment(1),
    updatedAt: serverTimestamp(),
  };

  try {
    await updateDoc(ref, updatePayload);
    return true;
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (code === 'not-found' || code === 'permission-denied') {
      try {
        await setDoc(ref, {
          id: statId,
          campaignId,
          date: dateKey,
          rendered: eventType === 'rendered' ? 1 : 0,
          impressions: eventType === 'impression' ? 1 : 0,
          clicks: eventType === 'click' ? 1 : 0,
          updatedAt: serverTimestamp(),
        });
        return true;
      } catch (createErr) {
        try {
          await updateDoc(ref, updatePayload);
          return true;
        } catch (retryErr) {
          console.warn('[DirectAds] Unable to record daily ad stat:', createErr, retryErr);
          return false;
        }
      }
    }
    console.warn('[DirectAds] Unable to update daily ad stat:', err);
    return false;
  }
}

export function trackAdRender(
  campaignId: string,
  placement: AdPlacementId,
  device: Exclude<AdDeviceTargeting, 'all'>,
  cooldownMinutes: number
): void {
  if (!campaignId || !VALID_PLACEMENTS.has(placement)) return;
  if (!canRecordWithCache(RENDER_CACHE_KEY, campaignId, placement, cooldownMinutes)) return;
  void Promise.all([
    incrementCampaignStat(campaignId, 'rendered', device),
    incrementPlacementStat(campaignId, placement, 'rendered'),
    incrementDailyStat(campaignId, 'rendered'),
  ]).then(([campOk, placeOk, dailyOk]) => {
    if (campOk || placeOk || dailyOk) {
      markRecordedWithCache(RENDER_CACHE_KEY, campaignId, placement);
    }
  });
}

export function trackAdImpression(
  campaignId: string,
  placement: AdPlacementId,
  device: Exclude<AdDeviceTargeting, 'all'>,
  cooldownMinutes: number
): void {
  if (!campaignId || !VALID_PLACEMENTS.has(placement)) return;
  if (!canRecordWithCache(IMPRESSION_CACHE_KEY, campaignId, placement, cooldownMinutes)) return;
  void Promise.all([
    incrementCampaignStat(campaignId, 'impression', device),
    incrementPlacementStat(campaignId, placement, 'impression'),
    incrementDailyStat(campaignId, 'impression'),
  ]).then(([campOk, placeOk, dailyOk]) => {
    if (campOk || placeOk || dailyOk) {
      markRecordedWithCache(IMPRESSION_CACHE_KEY, campaignId, placement);
    }
  });
}

export function trackAdClick(
  campaignId: string,
  placement: AdPlacementId,
  device: Exclude<AdDeviceTargeting, 'all'>
): void {
  if (!campaignId || !VALID_PLACEMENTS.has(placement)) return;
  void Promise.allSettled([
    incrementCampaignStat(campaignId, 'click', device),
    incrementPlacementStat(campaignId, placement, 'click'),
    incrementDailyStat(campaignId, 'click'),
  ]);
}

// =========================================================================
// Admin Queries & Owner CRUD
// =========================================================================
export async function fetchAllAdAdminData(): Promise<{
  campaigns: AdCampaign[];
  creatives: AdCreative[];
  stats: AdStat[];
  placementStats: AdPlacementStat[];
  dailyStats: AdDailyStat[];
  settings: AdSettingsData;
}> {
  try {
    const [campSnap, creativeSnap, statSnap, pStatSnap, dStatSnap, settingsSnap] = await Promise.all([
      getDocs(query(collection(db, 'adCampaigns'), limit(200))),
      getDocs(query(collection(db, 'adCreatives'), limit(200))),
      getDocs(query(collection(db, 'adStats'), limit(200))),
      getDocs(query(collection(db, 'adPlacementStats'), limit(500))),
      getDocs(query(collection(db, 'adDailyStats'), orderBy('date', 'desc'), limit(400))).catch((err) => {
        console.warn('[DirectAds] Unable to load daily ad stats:', err);
        return null;
      }),
      getDoc(doc(db, 'siteSettings', 'ads')),
    ]);

    const campaigns = campSnap.docs
      .map((d) => d.data() as AdCampaign)
      .sort((a, b) => (b.priority || 0) - (a.priority || 0) || a.name.localeCompare(b.name));
    const creatives = creativeSnap.docs.map((d) => d.data() as AdCreative);
    const stats = statSnap.docs.map((d) => d.data() as AdStat);
    const placementStats = pStatSnap.docs.map((d) => d.data() as AdPlacementStat);
    const dailyStats = dStatSnap ? dStatSnap.docs.map((d) => d.data() as AdDailyStat) : [];
    const settings = settingsSnap.exists()
      ? normalizeAdSettings(settingsSnap.data().data as Partial<AdSettingsData>)
      : DEFAULT_AD_SETTINGS;

    return { campaigns, creatives, stats, placementStats, dailyStats, settings };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'adCampaigns');
  }
}

export async function saveAdCampaign(
  campaign: Partial<AdCampaign> & { name: string; advertiserName: string; destinationUrl: string },
  actorUid: string,
  isNew: boolean
): Promise<AdCampaign> {
  const id = cleanId(campaign.id || '', 'adc');
  const destinationUrl = normalizeUrl(campaign.destinationUrl);
  if (!destinationUrl) {
    throw new Error('Please enter a valid destination URL (https://... or /relative-path).');
  }
  const format: AdFormat = campaign.format && VALID_FORMATS.has(campaign.format) ? campaign.format : 'banner';
  const status: AdCampaignStatus = campaign.status && VALID_STATUSES.has(campaign.status) ? campaign.status : 'draft';
  const deviceTargeting: AdDeviceTargeting =
    campaign.deviceTargeting && VALID_DEVICES.has(campaign.deviceTargeting)
      ? campaign.deviceTargeting
      : 'all';
  const placements = Array.from(
    new Set((campaign.placements || []).filter((p): p is AdPlacementId => VALID_PLACEMENTS.has(p)))
  ).slice(0, 20);

  const payload: Record<string, unknown> = {
    id,
    name: campaign.name.trim().slice(0, 180),
    advertiserName: campaign.advertiserName.trim().slice(0, 140),
    status,
    ownerApproved: Boolean(campaign.ownerApproved),
    format,
    placements,
    destinationUrl,
    desktopImageUrl: normalizeUrl(campaign.desktopImageUrl),
    imageAlt: (campaign.imageAlt || campaign.name).trim().slice(0, 300),
    deviceTargeting,
    priority: clampInt(campaign.priority, 1, 100, 50),
    rotationWeight: clampInt(campaign.rotationWeight, 1, 10, 1),
    updatedAt: serverTimestamp(),
  };

  if (campaign.targetSubcategories !== undefined) {
    const normalizedKeys: string[] = [];
    const invalidKeys: string[] = [];
    for (const rawKey of campaign.targetSubcategories) {
      const normalized = normalizeSubcategoryKey(rawKey);
      if (!normalized) continue;
      if (/^[a-z0-9-]+(\/[a-z0-9-]+)?$/.test(normalized) && normalized.length <= 160) {
        normalizedKeys.push(normalized);
      } else {
        invalidKeys.push(rawKey);
      }
    }
    if (invalidKeys.length > 0) {
      throw new Error(
        `Invalid subcategory targeting key(s): ${invalidKeys.slice(0, 3).join(', ')}. Use lowercase letters, numbers, and hyphens only.`
      );
    }
    payload.targetSubcategories = Array.from(new Set(normalizedKeys)).slice(0, 50);
  }
  if (campaign.ctaText !== undefined) payload.ctaText = campaign.ctaText.trim().slice(0, 60);
  if (campaign.headline !== undefined) payload.headline = campaign.headline.trim().slice(0, 160);
  if (campaign.description !== undefined) payload.description = campaign.description.trim().slice(0, 400);
  if (campaign.badgeLabel !== undefined) payload.badgeLabel = campaign.badgeLabel.trim().slice(0, 40);
  if (campaign.desktopCreativeId !== undefined) payload.desktopCreativeId = campaign.desktopCreativeId.trim().slice(0, 128);
  if (campaign.mobileCreativeId !== undefined) payload.mobileCreativeId = campaign.mobileCreativeId.trim().slice(0, 128);
  if (campaign.mobileImageUrl !== undefined) payload.mobileImageUrl = normalizeUrl(campaign.mobileImageUrl);
  if (campaign.startDate !== undefined) payload.startDate = campaign.startDate.trim().slice(0, 64);
  if (campaign.endDate !== undefined) payload.endDate = campaign.endDate.trim().slice(0, 64);
  if (campaign.notes !== undefined) payload.notes = campaign.notes.trim().slice(0, 1000);

  try {
    if (isNew) {
      payload.createdBy = cleanId(actorUid, 'usr');
      payload.createdAt = serverTimestamp();
      await setDoc(doc(db, 'adCampaigns', id), payload);
    } else {
      await updateDoc(doc(db, 'adCampaigns', id), payload);
    }
    return payload as unknown as AdCampaign;
  } catch (error) {
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, `adCampaigns/${id}`);
  }
}

export async function updateAdCampaignStatus(
  campaign: AdCampaign,
  status: AdCampaignStatus,
  ownerApproved?: boolean
): Promise<void> {
  try {
    await updateDoc(doc(db, 'adCampaigns', campaign.id), {
      status,
      ...(typeof ownerApproved === 'boolean' ? { ownerApproved } : {}),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `adCampaigns/${campaign.id}`);
  }
}

export async function updateAdCampaignPriority(
  campaignId: string,
  priority: number,
  rotationWeight: number
): Promise<void> {
  try {
    await updateDoc(doc(db, 'adCampaigns', campaignId), {
      priority: clampInt(priority, 1, 100, 50),
      rotationWeight: clampInt(rotationWeight, 1, 10, 1),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `adCampaigns/${campaignId}`);
  }
}

export async function deleteAdCampaign(campaignId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'adCampaigns', campaignId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `adCampaigns/${campaignId}`);
  }
}

export async function saveAdCreative(
  creative: Partial<AdCreative> & { title: string; imageUrl: string },
  actorUid: string,
  isNew: boolean
): Promise<AdCreative> {
  const id = cleanId(creative.id || '', 'adcr');
  const imageUrl = normalizeUrl(creative.imageUrl);
  if (!imageUrl) {
    throw new Error('A valid image URL is required for the creative.');
  }
  const format: AdFormat = creative.format && VALID_FORMATS.has(creative.format) ? creative.format : 'banner';
  const deviceType: AdDeviceTargeting =
    creative.deviceType && VALID_DEVICES.has(creative.deviceType) ? creative.deviceType : 'all';

  const payload: Record<string, unknown> = {
    id,
    title: creative.title.trim().slice(0, 180),
    advertiserName: (creative.advertiserName || '').trim().slice(0, 140),
    format,
    deviceType,
    imageUrl,
    altText: (creative.altText || creative.title).trim().slice(0, 300),
    updatedAt: serverTimestamp(),
  };
  if (typeof creative.width === 'number' && Number.isFinite(creative.width)) {
    payload.width = clampInt(creative.width, 0, 12000, 0);
  }
  if (typeof creative.height === 'number' && Number.isFinite(creative.height)) {
    payload.height = clampInt(creative.height, 0, 12000, 0);
  }

  try {
    if (isNew) {
      payload.mimeType = (creative.mimeType || 'image/webp').slice(0, 80);
      payload.sizeBytes = clampInt(creative.sizeBytes, 0, 20000000, 0);
      payload.uploadedBy = cleanId(actorUid, 'usr');
      payload.createdAt = serverTimestamp();
      await setDoc(doc(db, 'adCreatives', id), payload);
    } else {
      await updateDoc(doc(db, 'adCreatives', id), payload);
    }
    return payload as unknown as AdCreative;
  } catch (error) {
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, `adCreatives/${id}`);
  }
}

export async function deleteAdCreative(creativeId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'adCreatives', creativeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `adCreatives/${creativeId}`);
  }
}

export async function saveAdSettings(settings: AdSettingsData): Promise<AdSettingsData> {
  const clean = normalizeAdSettings(settings);
  try {
    await setDoc(doc(db, 'siteSettings', 'ads'), {
      id: 'ads',
      data: clean,
      updatedAt: serverTimestamp(),
    });
    return clean;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, 'siteSettings/ads');
  }
}
