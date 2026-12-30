import type {
  LandingDateRangeFilter,
  LandingDateRangePreset,
  LandingPageAbDailyStat,
  LandingPageAbStat,
  LandingVariantKey,
} from '../types/landingPage';

export interface AbTestMetricsSummary {
  viewsA: number;
  conversionsA: number;
  cvrA: number;
  viewsB: number;
  conversionsB: number;
  cvrB: number;
  totalViews: number;
  totalConversions: number;
  /** Percentage lift of B relative to A (null if A has 0% CVR or insufficient views). */
  liftPercent: number | null;
  /** Two-tailed statistical confidence (0–99.9%) derived from a two-proportion z-test. */
  confidencePercent: number;
  zScore: number;
  leadingVariant: LandingVariantKey | 'tie';
  hasEnoughSample: boolean;
  isSignificant: boolean;
  recommendation: string;
}

/**
 * Standard normal CDF approximation (Abramowitz & Stegun 26.2.17).
 */
function normalCdf(x: number): number {
  const absX = Math.abs(x);
  const t = 1 / (1 + 0.2316419 * absX);
  const d = 0.3989422804014327 * Math.exp((-absX * absX) / 2);
  const poly =
    t *
    (0.31938153 +
      t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  const cdf = 1 - d * poly;
  return x >= 0 ? cdf : 1 - cdf;
}

export function computeAbTestMetrics(stat?: Partial<LandingPageAbStat> | null): AbTestMetricsSummary {
  const viewsA = Math.max(0, Math.floor(stat?.viewsA || 0));
  const conversionsA = Math.max(0, Math.min(viewsA || Number.MAX_SAFE_INTEGER, Math.floor(stat?.conversionsA || 0)));
  const viewsB = Math.max(0, Math.floor(stat?.viewsB || 0));
  const conversionsB = Math.max(0, Math.min(viewsB || Number.MAX_SAFE_INTEGER, Math.floor(stat?.conversionsB || 0)));

  const cvrA = viewsA > 0 ? (conversionsA / viewsA) * 100 : 0;
  const cvrB = viewsB > 0 ? (conversionsB / viewsB) * 100 : 0;
  const totalViews = viewsA + viewsB;
  const totalConversions = conversionsA + conversionsB;

  const hasEnoughSample = viewsA >= 20 && viewsB >= 20;

  let zScore = 0;
  let confidencePercent = 0;
  if (viewsA > 0 && viewsB > 0) {
    const p1 = conversionsA / viewsA;
    const p2 = conversionsB / viewsB;
    const pooled = (conversionsA + conversionsB) / (viewsA + viewsB);
    const se = Math.sqrt(pooled * (1 - pooled) * (1 / viewsA + 1 / viewsB));
    if (se > 0) {
      zScore = (p2 - p1) / se;
      const pValue = 2 * (1 - normalCdf(Math.abs(zScore)));
      confidencePercent = Math.max(0, Math.min(99.9, (1 - pValue) * 100));
    }
  }

  let leadingVariant: LandingVariantKey | 'tie' = 'tie';
  if (Math.abs(cvrB - cvrA) > 0.001) {
    leadingVariant = cvrB > cvrA ? 'B' : 'A';
  }

  const liftPercent =
    cvrA > 0 && viewsA > 0 && viewsB > 0 ? ((cvrB - cvrA) / cvrA) * 100 : null;

  const isSignificant = hasEnoughSample && confidencePercent >= 95 && leadingVariant !== 'tie';

  let recommendation = 'Publish and share the link to start collecting visitor data.';
  if (totalViews > 0 && !hasEnoughSample) {
    const needA = Math.max(0, 20 - viewsA);
    const needB = Math.max(0, 20 - viewsB);
    recommendation = `Gathering baseline data (need ~${Math.max(needA, needB)} more visits per variation before calling a winner).`;
  } else if (isSignificant) {
    const absLift = liftPercent !== null ? `${Math.abs(liftPercent).toFixed(1)}%` : 'clear';
    recommendation = `Statistically significant (${confidencePercent.toFixed(1)}% confidence): Variation ${leadingVariant} is outperforming by ${absLift}.`;
  } else if (hasEnoughSample && leadingVariant !== 'tie') {
    recommendation = `Variation ${leadingVariant} is ahead (${confidencePercent.toFixed(0)}% confidence), but continue running to reach 95% significance.`;
  } else if (hasEnoughSample) {
    recommendation = 'Both variations are converting evenly so far. Consider testing a bolder headline or CTA.';
  }

  return {
    viewsA,
    conversionsA,
    cvrA,
    viewsB,
    conversionsB,
    cvrB,
    totalViews,
    totalConversions,
    liftPercent,
    confidencePercent,
    zScore,
    leadingVariant,
    hasEnoughSample,
    isSignificant,
    recommendation,
  };
}

export function formatPercent(value: number, digits = 1): string {
  if (!Number.isFinite(value)) return '0.0%';
  return `${value.toFixed(digits)}%`;
}

export function toUtcDateKey(input: Date | number | string = new Date()): string {
  const date = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(date.getTime())) {
    const now = new Date();
    return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}-${String(now.getUTCDate()).padStart(2, '0')}`;
  }
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function extractTimestampMillis(value: unknown): number {
  if (!value) return 0;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'object' && value !== null && 'toMillis' in value) {
    const ts = value as { toMillis?: () => number };
    if (typeof ts.toMillis === 'function') {
      const ms = ts.toMillis();
      return Number.isFinite(ms) ? ms : 0;
    }
  }
  if (typeof value === 'object' && value !== null && 'seconds' in value) {
    const seconds = Number((value as { seconds?: unknown }).seconds);
    if (Number.isFinite(seconds)) return seconds * 1000;
  }
  if (typeof value === 'string') {
    const ms = Date.parse(value);
    return Number.isNaN(ms) ? 0 : ms;
  }
  return 0;
}

export function presetToDateRange(preset: LandingDateRangePreset): LandingDateRangeFilter {
  if (preset === 'all') {
    return { preset: 'all', startDate: '', endDate: '' };
  }
  const days =
    preset === '7d' ? 7 : preset === '14d' ? 14 : preset === '30d' ? 30 : preset === '90d' ? 90 : 30;
  const end = new Date();
  const start = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate()));
  start.setUTCDate(start.getUTCDate() - (days - 1));
  return {
    preset,
    startDate: toUtcDateKey(start),
    endDate: toUtcDateKey(end),
  };
}

export function isDateRangeActive(range?: LandingDateRangeFilter | null): boolean {
  if (!range || range.preset === 'all') return false;
  return Boolean(range.startDate || range.endDate);
}

export function isDateKeyInRange(dateKey: string, range?: LandingDateRangeFilter | null): boolean {
  if (!isDateRangeActive(range) || !range) return true;
  if (!dateKey) return false;
  if (range.startDate && dateKey < range.startDate) return false;
  if (range.endDate && dateKey > range.endDate) return false;
  return true;
}

export function isTimestampInDateRange(
  value: unknown,
  range?: LandingDateRangeFilter | null
): boolean {
  if (!isDateRangeActive(range) || !range) return true;
  const ms = extractTimestampMillis(value);
  if (ms <= 0) return false;
  const key = toUtcDateKey(ms);
  return isDateKeyInRange(key, range);
}

function formatShortDate(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  if (!y || !m || !d) return dateKey;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

export function formatDateRangeLabel(range?: LandingDateRangeFilter | null): string {
  if (!isDateRangeActive(range) || !range) return 'All time';
  if (range.preset === '7d') return 'Last 7 days';
  if (range.preset === '14d') return 'Last 14 days';
  if (range.preset === '30d') return 'Last 30 days';
  if (range.preset === '90d') return 'Last 90 days';
  if (range.startDate && range.endDate) {
    return `${formatShortDate(range.startDate)} – ${formatShortDate(range.endDate)}`;
  }
  if (range.startDate) return `From ${formatShortDate(range.startDate)}`;
  if (range.endDate) return `Until ${formatShortDate(range.endDate)}`;
  return 'All time';
}

export function aggregateDailyAbStats(
  dailyStats: LandingPageAbDailyStat[],
  range?: LandingDateRangeFilter | null,
  slug = ''
): LandingPageAbStat {
  let viewsA = 0;
  let conversionsA = 0;
  let viewsB = 0;
  let conversionsB = 0;
  for (const row of dailyStats) {
    if (!isDateKeyInRange(row.dateKey, range)) continue;
    viewsA += Math.max(0, Math.floor(row.viewsA || 0));
    conversionsA += Math.max(0, Math.floor(row.conversionsA || 0));
    viewsB += Math.max(0, Math.floor(row.viewsB || 0));
    conversionsB += Math.max(0, Math.floor(row.conversionsB || 0));
  }
  return {
    id: slug,
    slug,
    viewsA,
    conversionsA,
    viewsB,
    conversionsB,
  };
}

export function buildVariantPageSnapshot(
  page: {
    id: string;
    slug: string;
    title: string;
    campaignLabel: string;
    status: 'draft' | 'published';
    metaDescription: string;
    ogImage?: string;
    hideSiteChrome: boolean;
    showDisclosure: boolean;
    disclosureText?: string;
    theme: import('../types/landingPage').LandingPageTheme;
    blocks: import('../types/landingPage').LandingPageBlock[];
    abTest?: import('../types/landingPage').LandingPageAbTest;
    updatedBy: string;
  },
  variant: LandingVariantKey
) {
  if (variant === 'B' && page.abTest) {
    return {
      ...page,
      theme: page.abTest.themeB,
      blocks: page.abTest.blocksB,
    };
  }
  return page;
}
