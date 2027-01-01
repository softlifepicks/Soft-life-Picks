import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  detectDeviceType,
  fetchPublicAdsBundle,
  isCampaignScheduledActive,
  matchesDeviceTargeting,
  matchesSubcategoryTargeting,
  selectAdForPlacement,
  trackAdClick,
  trackAdImpression,
  trackAdRender,
} from '../lib/adService';
import {
  DEFAULT_AD_SETTINGS,
  type AdCampaign,
  type AdDeviceTargeting,
  type AdPlacementId,
  type AdSettingsData,
} from '../types/ads';

const ADS_CACHE_KEY = 'slp_public_ads_cache_v1';
const ADS_CACHE_MAX_AGE_MS = 2 * 60 * 1000;

function isLandingPageRoute(): boolean {
  return typeof window !== 'undefined' && /^\/lp(\/|$)/.test(window.location.pathname);
}

interface CachedAdsPayload {
  ts: number;
  campaigns: AdCampaign[];
  settings: AdSettingsData;
}

function readAdsCache(): CachedAdsPayload | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(ADS_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedAdsPayload;
    if (!parsed || typeof parsed.ts !== 'number') return null;
    if (Date.now() - parsed.ts > ADS_CACHE_MAX_AGE_MS) return null;
    if (!Array.isArray(parsed.campaigns) || !parsed.settings) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeAdsCache(campaigns: AdCampaign[], settings: AdSettingsData): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(
      ADS_CACHE_KEY,
      JSON.stringify({ ts: Date.now(), campaigns, settings })
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function clearAdsCache(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(ADS_CACHE_KEY);
  } catch {
    // Ignore
  }
}

interface AdContextValue {
  campaigns: AdCampaign[];
  settings: AdSettingsData;
  device: Exclude<AdDeviceTargeting, 'all'>;
  loading: boolean;
  pickCampaign: (
    placement: AdPlacementId,
    slotKey: string,
    pageKey: string,
    subcategoryKey?: string
  ) => AdCampaign | null;
  recordRender: (campaignId: string, placement: AdPlacementId) => void;
  recordImpression: (campaignId: string, placement: AdPlacementId) => void;
  recordClick: (campaignId: string, placement: AdPlacementId) => void;
  refreshAds: () => Promise<void>;
  ensureAdsLoaded: () => void;
}

const AdContext = createContext<AdContextValue | null>(null);

export function AdProvider({ children }: { children: React.ReactNode }) {
  const initialCache = useMemo(() => readAdsCache(), []);
  const [campaigns, setCampaigns] = useState<AdCampaign[]>(initialCache?.campaigns ?? []);
  const [settings, setSettings] = useState<AdSettingsData>(initialCache?.settings ?? DEFAULT_AD_SETTINGS);
  const [loading, setLoading] = useState(!initialCache && !isLandingPageRoute());
  const [device, setDevice] = useState<Exclude<AdDeviceTargeting, 'all'>>(() => detectDeviceType());
  const adsRequestedRef = useRef(false);

  // Keeps track of which campaign was assigned to each rendered slot on a page
  // so adjacent slots on the same route avoid showing the exact same ad.
  const pageAssignmentsRef = useRef<Map<string, Map<string, string>>>(new Map());

  useEffect(() => {
    const updateDevice = () => {
      setDevice(detectDeviceType(window.innerWidth));
    };
    window.addEventListener('resize', updateDevice, { passive: true });
    return () => window.removeEventListener('resize', updateDevice);
  }, []);

  const refreshAds = useCallback(async (opts?: { bustCache?: boolean }) => {
    if (opts?.bustCache) clearAdsCache();
    try {
      const bundle = await fetchPublicAdsBundle();
      if (bundle.ok) {
        setCampaigns(bundle.campaigns);
        setSettings(bundle.settings);
        pageAssignmentsRef.current.clear();
        writeAdsCache(bundle.campaigns, bundle.settings);
      } else {
        setSettings(bundle.settings);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  const ensureAdsLoaded = useCallback(() => {
    if (adsRequestedRef.current) return;
    adsRequestedRef.current = true;
    void refreshAds();
  }, [refreshAds]);

  useEffect(() => {
    if (isLandingPageRoute()) return;
    adsRequestedRef.current = true;
    void refreshAds();
  }, [refreshAds]);

  const pickCampaign = useCallback(
    (
      placement: AdPlacementId,
      slotKey: string,
      pageKey: string,
      subcategoryKey?: string
    ): AdCampaign | null => {
      if (!settings.enabled || settings.disabledPlacements.includes(placement)) return null;
      let pageMap = pageAssignmentsRef.current.get(pageKey);
      if (!pageMap) {
        pageMap = new Map<string, string>();
        pageAssignmentsRef.current.set(pageKey, pageMap);
      }

      const existingId = pageMap.get(slotKey);
      if (existingId) {
        const existing = campaigns.find((c) => c.id === existingId);
        if (
          existing &&
          existing.status === 'active' &&
          existing.ownerApproved &&
          existing.placements.includes(placement) &&
          matchesSubcategoryTargeting(existing, subcategoryKey, placement) &&
          matchesDeviceTargeting(existing, device) &&
          isCampaignScheduledActive(existing)
        ) {
          return existing;
        }
        pageMap.delete(slotKey);
      }

      const usedIds = Array.from(pageMap.values());
      const chosen = selectAdForPlacement({
        campaigns,
        settings,
        placement,
        device,
        subcategoryKey,
        excludedCampaignIds: usedIds,
        slotSeed: `${pageKey}:${slotKey}:${placement}`,
      });

      if (chosen) {
        pageMap.set(slotKey, chosen.id);
      }
      return chosen;
    },
    [campaigns, device, settings]
  );

  const recordRender = useCallback(
    (campaignId: string, placement: AdPlacementId) => {
      trackAdRender(campaignId, placement, device, settings.impressionCooldownMinutes);
    },
    [device, settings.impressionCooldownMinutes]
  );

  const recordImpression = useCallback(
    (campaignId: string, placement: AdPlacementId) => {
      trackAdImpression(campaignId, placement, device, settings.impressionCooldownMinutes);
    },
    [device, settings.impressionCooldownMinutes]
  );

  const recordClick = useCallback(
    (campaignId: string, placement: AdPlacementId) => {
      trackAdClick(campaignId, placement, device);
    },
    [device]
  );

  const value = useMemo(
    () => ({
      campaigns,
      settings,
      device,
      loading,
      pickCampaign,
      recordRender,
      recordImpression,
      recordClick,
      refreshAds: () => refreshAds({ bustCache: true }),
      ensureAdsLoaded,
    }),
    [campaigns, settings, device, loading, pickCampaign, recordRender, recordImpression, recordClick, refreshAds, ensureAdsLoaded]
  );

  return <AdContext.Provider value={value}>{children}</AdContext.Provider>;
}

export function useAds() {
  const ctx = useContext(AdContext);
  if (!ctx) throw new Error('useAds must be used inside AdProvider');
  return ctx;
}
