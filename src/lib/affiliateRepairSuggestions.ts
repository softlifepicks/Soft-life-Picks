import type { LinkHealthResult } from './affiliateHealth';
import { analyzeAffiliateUrlFix } from './affiliateUrlFixer';
import type { AffiliateLink, Article, Product } from '../types/cms';

export type AffiliateRepairKind =
  | 'structural'
  | 'missing-tag'
  | 'catalog-match'
  | 'amazon-search';

export interface AffiliateRepairSuggestion {
  id: string;
  kind: AffiliateRepairKind;
  label: string;
  reason: string;
  suggestedUrl: string;
  confidence: 'high' | 'medium';
  safeForBatch: boolean;
  redirectFromPath: string;
}

const KNOWN_AMAZON_HOST_RE = /(^|\.)amazon\.(com|co\.uk|ca|de|fr|it|es|co\.jp|com\.au|in)$/i;
const ASIN_PATH_RE = /(?:\/dp\/|\/gp\/product\/|\/gp\/aw\/d\/)([A-Z0-9]{10})/i;
const DEFAULT_AMAZON_TAG = 'softlifepicks-20';

function normalizeCompareUrl(url: string): string {
  return (url || '').trim().toLowerCase().replace(/\/+$/, '');
}

function extractAsin(url: string): string | null {
  if (!url) return null;
  const match = url.match(ASIN_PATH_RE);
  return match ? match[1].toUpperCase() : null;
}

function tokenize(text: string): Set<string> {
  return new Set(
    (text || '')
      .toLowerCase()
      .replace(/[^a-z0-9\s]+/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 3)
  );
}

/**
 * Finds the most frequently used real Amazon affiliate tag across the catalog.
 * Falls back to the site's default tag (`softlifepicks-20`).
 */
export function detectSiteAmazonTag(
  affiliateLinks: AffiliateLink[],
  products: Product[],
  articles: Article[]
): string {
  const counts = new Map<string, number>();
  const scanUrl = (raw?: string) => {
    const trimmed = (raw || '').trim();
    if (!trimmed) return;
    try {
      const parsed = new URL(trimmed);
      if (!KNOWN_AMAZON_HOST_RE.test(parsed.hostname.toLowerCase())) return;
      const tag = parsed.searchParams.get('tag')?.trim();
      if (!tag) return;
      counts.set(tag, (counts.get(tag) || 0) + 1);
    } catch {
      // Ignore malformed URLs while scanning for active tag
    }
  };

  affiliateLinks.forEach((l) => scanUrl(l.destinationUrl));
  products.forEach((p) => scanUrl(p.amazonUrl));
  articles.forEach((a) => scanUrl(a.amazonUrl));

  let bestTag = DEFAULT_AMAZON_TAG;
  let bestCount = 0;
  counts.forEach((count, tag) => {
    if (count > bestCount) {
      bestCount = count;
      bestTag = tag;
    }
  });
  return bestTag;
}

function appendAmazonTag(rawUrl: string, tag: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (!KNOWN_AMAZON_HOST_RE.test(parsed.hostname.toLowerCase())) return null;
    if (parsed.searchParams.get('tag')?.trim()) return null;
    parsed.searchParams.set('tag', tag);
    if (parsed.protocol === 'http:') {
      parsed.protocol = 'https:';
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function buildAffiliateRepairSuggestions(input: {
  article: Article;
  currentUrl: string;
  health?: LinkHealthResult;
  siteAmazonTag: string;
  affiliateLinks: AffiliateLink[];
  products: Product[];
  articles: Article[];
  healthResultsById: Record<string, LinkHealthResult>;
}): AffiliateRepairSuggestion[] {
  const {
    article,
    currentUrl,
    health,
    siteAmazonTag,
    affiliateLinks,
    products,
    articles,
    healthResultsById,
  } = input;

  const suggestions: AffiliateRepairSuggestion[] = [];
  const seenUrls = new Set<string>();
  const trimmedCurrent = (currentUrl || '').trim();
  const normCurrent = normalizeCompareUrl(trimmedCurrent);
  const redirectFromPath = `/go/${(article.slug || article.id).replace(/^\/+/, '').slice(0, 120)}`;

  const pushUnique = (item: Omit<AffiliateRepairSuggestion, 'redirectFromPath'>) => {
    const norm = normalizeCompareUrl(item.suggestedUrl);
    if (!norm || norm === normCurrent || seenUrls.has(norm)) return;
    if (!/^https?:\/\//i.test(item.suggestedUrl)) return;
    seenUrls.add(norm);
    suggestions.push({ ...item, redirectFromPath });
  };

  // 1. Deterministic structural & canonical redirect fix (preserves tags)
  let baseForTagCheck = trimmedCurrent;
  if (trimmedCurrent) {
    const structuralFix = analyzeAffiliateUrlFix(trimmedCurrent, {
      healthResult: health,
    });
    if (structuralFix) {
      baseForTagCheck = structuralFix.fixedUrl;
      const taggedStructural = appendAmazonTag(structuralFix.fixedUrl, siteAmazonTag);
      const finalUrl = taggedStructural || structuralFix.fixedUrl;
      const reasonText = taggedStructural
        ? `${structuralFix.reasons.join(', ')} + added ?tag=${siteAmazonTag}`
        : structuralFix.reasons.join(', ');
      pushUnique({
        id: `struct:${article.id}`,
        kind: 'structural',
        label: structuralFix.hasRedirectFix ? 'Apply Canonical Redirect' : 'Auto-Repair URL',
        reason: reasonText,
        suggestedUrl: finalUrl,
        confidence: 'high',
        safeForBatch: true,
      });
    }
  }

  // 2. Missing Amazon affiliate tag fix
  if (baseForTagCheck && !suggestions.some((s) => s.kind === 'structural')) {
    const taggedUrl = appendAmazonTag(baseForTagCheck, siteAmazonTag);
    if (taggedUrl) {
      pushUnique({
        id: `tag:${article.id}`,
        kind: 'missing-tag',
        label: `Add Tag (${siteAmazonTag})`,
        reason: `Appends ?tag=${siteAmazonTag} to restore Amazon commission tracking`,
        suggestedUrl: taggedUrl,
        confidence: 'high',
        safeForBatch: true,
      });
    }
  }

  // 3. Working catalog match suggestion (when link is dead, warning, missing, or invalid)
  const needsReplacement =
    !trimmedCurrent ||
    health?.status === 'broken' ||
    health?.status === 'warning' ||
    !/^https?:\/\//i.test(trimmedCurrent);

  if (needsReplacement) {
    const currentAsin = extractAsin(trimmedCurrent);
    const titleTokens = tokenize(`${article.productName || ''} ${article.title}`);

    interface CatalogCandidate {
      label: string;
      url: string;
      score: number;
      reason: string;
    }

    const candidates: CatalogCandidate[] = [];

    const scoreCandidate = (
      candUrl: string,
      candName: string,
      candCategory: string,
      healthKey: string,
      sourceLabel: string
    ) => {
      const clean = (candUrl || '').trim();
      if (!/^https?:\/\//i.test(clean)) return;
      if (normalizeCompareUrl(clean) === normCurrent) return;

      const candHealth = healthResultsById[healthKey];
      if (candHealth && candHealth.url === clean && candHealth.status === 'broken') return;

      let score = 0;
      const reasons: string[] = [];

      const candAsin = extractAsin(clean);
      if (currentAsin && candAsin && currentAsin === candAsin) {
        score += 60;
        reasons.push('Same ASIN');
      }

      const candTokens = tokenize(candName);
      let overlap = 0;
      titleTokens.forEach((tok) => {
        if (candTokens.has(tok)) overlap += 1;
      });
      if (overlap >= 2) {
        score += Math.min(40, overlap * 12);
        reasons.push(`${overlap} matching keywords`);
      } else if (overlap === 1 && candCategory === article.categorySlug) {
        score += 14;
      }

      if (candCategory && candCategory === article.categorySlug) {
        score += 10;
      }

      if (candHealth && candHealth.url === clean && candHealth.status === 'healthy') {
        score += 20;
        reasons.push('Verified HTTP 200');
      }

      if (score >= 30) {
        candidates.push({
          label: `Use ${sourceLabel}: ${candName.slice(0, 40)}`,
          url: appendAmazonTag(clean, siteAmazonTag) || clean,
          score,
          reason: reasons.length > 0 ? reasons.join(' · ') : `Working ${sourceLabel.toLowerCase()} link`,
        });
      }
    };

    affiliateLinks.forEach((link) => {
      if (!link.active) return;
      scoreCandidate(
        link.destinationUrl,
        link.productName || link.label,
        '',
        `link:${link.id}`,
        'Tracked Link'
      );
    });

    products.forEach((prod) => {
      scoreCandidate(
        prod.amazonUrl,
        `${prod.brand ? `${prod.brand} ` : ''}${prod.name}`,
        prod.categorySlug,
        `prod:${prod.id}`,
        'Product'
      );
    });

    articles.forEach((other) => {
      if (other.id === article.id || other.status !== 'published') return;
      scoreCandidate(
        other.amazonUrl || '',
        other.productName || other.title,
        other.categorySlug,
        `art:${other.id}`,
        'Review'
      );
    });

    candidates
      .sort((a, b) => b.score - a.score)
      .slice(0, 2)
      .forEach((cand, idx) => {
        pushUnique({
          id: `cat:${article.id}:${idx}`,
          kind: 'catalog-match',
          label: cand.label,
          reason: cand.reason,
          suggestedUrl: cand.url,
          confidence: cand.score >= 55 ? 'high' : 'medium',
          safeForBatch: false,
        });
      });

    // 4. Safe commission-tagged Amazon search fallback for dead or unlinked reviews
    const querySeed = (article.productName || article.title || '')
      .replace(/review|honest|tested|worth it|guide|best|202\d/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 80);

    if (querySeed.length >= 3) {
      const searchUrl = `https://www.amazon.com/s?k=${encodeURIComponent(querySeed)}&tag=${encodeURIComponent(siteAmazonTag)}`;
      pushUnique({
        id: `search:${article.id}`,
        kind: 'amazon-search',
        label: 'Amazon Search Fallback',
        reason: `Redirects dead/missing link to tagged Amazon search for "${querySeed}"`,
        suggestedUrl: searchUrl,
        confidence: 'medium',
        safeForBatch: false,
      });
    }
  }

  return suggestions;
}
