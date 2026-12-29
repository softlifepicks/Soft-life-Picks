import type { LandingPageAbStat, LandingVariantKey } from '../types/landingPage';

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
