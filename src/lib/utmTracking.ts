export interface UtmParams {
  utm_source?: string;
  utm_medium?: string;
  utm_campaign?: string;
  utm_term?: string;
  utm_content?: string;
}

export interface UtmChannelPreset {
  id: string;
  label: string;
  source: string;
  medium: string;
}

export const UTM_CHANNEL_PRESETS: UtmChannelPreset[] = [
  { id: 'google-ads', label: 'Google Ads', source: 'google', medium: 'cpc' },
  { id: 'meta-ads', label: 'Instagram / Meta', source: 'instagram', medium: 'paid_social' },
  { id: 'pinterest', label: 'Pinterest', source: 'pinterest', medium: 'social' },
  { id: 'tiktok', label: 'TikTok', source: 'tiktok', medium: 'paid_social' },
  { id: 'email', label: 'Email Newsletter', source: 'newsletter', medium: 'email' },
  { id: 'youtube', label: 'YouTube', source: 'youtube', medium: 'video' },
];

const UTM_STORAGE_PREFIX = 'slp_utm_v1_';
const UTM_KEYS: Array<keyof UtmParams> = [
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
];

export function sanitizeUtmValue(raw: string | null | undefined, maxLen = 40): string {
  if (!raw) return '';
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, maxLen);
}

/**
 * Extracts sanitized UTM parameters from a URL query string.
 */
export function parseUtmParamsFromSearch(search: string): UtmParams {
  const params = new URLSearchParams(search || '');
  const out: UtmParams = {};
  for (const key of UTM_KEYS) {
    const clean = sanitizeUtmValue(params.get(key));
    if (clean) {
      out[key] = clean;
    }
  }
  return out;
}

/**
 * Saves UTM parameters for a campaign slug in sessionStorage so click-throughs
 * and page interactions keep attribution even after client-side navigation.
 */
export function captureLandingUtmParams(slug: string, search: string): UtmParams {
  const parsed = parseUtmParamsFromSearch(search);
  const hasAny = Object.keys(parsed).length > 0;
  const key = `${UTM_STORAGE_PREFIX}${slug || 'global'}`;

  if (typeof window === 'undefined') {
    return parsed;
  }

  try {
    if (hasAny) {
      window.sessionStorage.setItem(key, JSON.stringify(parsed));
      return parsed;
    }
    const stored = window.sessionStorage.getItem(key);
    if (!stored) return {};
    const json = JSON.parse(stored) as Partial<UtmParams>;
    const restored: UtmParams = {};
    for (const k of UTM_KEYS) {
      const clean = sanitizeUtmValue(json[k]);
      if (clean) restored[k] = clean;
    }
    return restored;
  } catch {
    return parsed;
  }
}

export function readStoredUtmParams(slug: string): UtmParams {
  if (typeof window === 'undefined') return {};
  try {
    const stored = window.sessionStorage.getItem(`${UTM_STORAGE_PREFIX}${slug || 'global'}`);
    if (!stored) return {};
    const json = JSON.parse(stored) as Partial<UtmParams>;
    const out: UtmParams = {};
    for (const k of UTM_KEYS) {
      const clean = sanitizeUtmValue(json[k]);
      if (clean) out[k] = clean;
    }
    return out;
  } catch {
    return {};
  }
}

/**
 * Builds a clean affiliate click source string (<= 80 chars, Firestore-rule safe)
 * that preserves UTM source / medium / campaign for the built-in funnel breakdown.
 */
export function formatAttributedClickSource(
  baseSource: string,
  utm: UtmParams
): string {
  const cleanBase = sanitizeUtmValue(baseSource, 22) || 'landing-page';
  if (!utm.utm_source && !utm.utm_medium && !utm.utm_campaign) {
    return cleanBase.slice(0, 80);
  }
  const parts = [
    cleanBase.startsWith('lp') ? cleanBase : `lp-${cleanBase}`,
    sanitizeUtmValue(utm.utm_source, 16) || 'direct',
    sanitizeUtmValue(utm.utm_medium, 14) || 'none',
    sanitizeUtmValue(utm.utm_campaign, 22),
  ].filter(Boolean);
  return parts.join(':').slice(0, 80);
}

/**
 * Parses an affiliate click `source` value back into structured attribution info.
 */
export interface ParsedClickAttribution {
  isLandingPage: boolean;
  variant: 'A' | 'B' | null;
  utmSource: string;
  utmMedium: string;
  utmCampaign: string;
}

export function parseClickSourceAttribution(
  source: string,
  articleSlug = ''
): ParsedClickAttribution {
  const raw = (source || '').trim().toLowerCase();
  const slugLower = (articleSlug || '').trim().toLowerCase();
  const isLandingPage =
    raw.startsWith('landing-page') ||
    raw.startsWith('lp') ||
    slugLower.startsWith('lp-');

  let variant: 'A' | 'B' | null = null;
  if (raw.includes('ab-a') || slugLower.endsWith('-a')) variant = 'A';
  else if (raw.includes('ab-b') || slugLower.endsWith('-b')) variant = 'B';

  if (raw.includes(':')) {
    const [, src = '', med = '', camp = ''] = raw.split(':');
    return {
      isLandingPage: true,
      variant,
      utmSource: src || 'direct',
      utmMedium: med && med !== 'none' ? med : '',
      utmCampaign: camp || '',
    };
  }

  return {
    isLandingPage,
    variant,
    utmSource: isLandingPage ? 'direct' : raw || 'site',
    utmMedium: '',
    utmCampaign: '',
  };
}

/**
 * Generates a clean shareable campaign URL with sanitized UTM query parameters.
 */
export function buildUtmUrl(baseUrl: string, params: UtmParams): string {
  const trimmed = (baseUrl || '').trim();
  if (!trimmed) return '';
  try {
    const url = new URL(trimmed);
    for (const key of UTM_KEYS) {
      const clean = sanitizeUtmValue(params[key], 64);
      if (clean) {
        url.searchParams.set(key, clean);
      } else {
        url.searchParams.delete(key);
      }
    }
    return url.toString();
  } catch {
    const search = new URLSearchParams();
    for (const key of UTM_KEYS) {
      const clean = sanitizeUtmValue(params[key], 64);
      if (clean) search.set(key, clean);
    }
    const qs = search.toString();
    return qs ? `${trimmed}${trimmed.includes('?') ? '&' : '?'}${qs}` : trimmed;
  }
}

/**
 * Fires a lightweight Google Tag / GA4 event for landing page CTA clicks when gtag exists.
 */
export function emitLandingCtaGtagEvent(payload: {
  slug: string;
  variant?: 'A' | 'B';
  label?: string;
  isAffiliate?: boolean;
  utm?: UtmParams;
}): void {
  if (typeof window === 'undefined') return;
  const w = window as Window & { gtag?: (...args: unknown[]) => void };
  if (typeof w.gtag !== 'function') return;
  try {
    w.gtag('event', 'lp_cta_click', {
      campaign_slug: payload.slug,
      variant: payload.variant || 'A',
      cta_label: (payload.label || '').slice(0, 80),
      is_affiliate: Boolean(payload.isAffiliate),
      ...(payload.utm?.utm_source ? { utm_source: payload.utm.utm_source } : {}),
      ...(payload.utm?.utm_medium ? { utm_medium: payload.utm.utm_medium } : {}),
      ...(payload.utm?.utm_campaign ? { utm_campaign: payload.utm.utm_campaign } : {}),
    });
  } catch {
    // Non-blocking
  }
}
