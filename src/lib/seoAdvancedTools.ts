import { isProductReviewArticle } from './articleKind';
import { buildFaqPageSchema, getArticleUrl } from './seo';
import type {
  Article,
  GlobalSettingsData,
  Product,
  RedirectRule,
} from '../types/cms';

export const DESKTOP_TITLE_MAX_PX = 600;
export const MOBILE_TITLE_MAX_PX = 580;
export const DESKTOP_DESC_MAX_PX = 920;
export const MOBILE_DESC_MAX_PX = 680;

const NARROW_CHARS = new Set(Array.from('ilI1|!.,:;\'`()[]{}jtfr'));
const WIDE_CHARS = new Set(Array.from('MWmw@%#&OQDG'));

/**
 * Estimates rendered pixel width for Google SERP titles (Arial ~20px)
 * or snippets (Arial ~14px) without needing a DOM canvas.
 */
export function estimatePixelWidth(text: string, mode: 'title' | 'description'): number {
  const input = (text || '').trim();
  if (!input) return 0;
  const baseUnit = mode === 'title' ? 10.1 : 6.95;
  let total = 0;
  for (const ch of input) {
    if (ch === ' ') {
      total += baseUnit * 0.45;
    } else if (NARROW_CHARS.has(ch)) {
      total += baseUnit * 0.48;
    } else if (WIDE_CHARS.has(ch)) {
      total += baseUnit * 1.42;
    } else if (ch >= 'A' && ch <= 'Z') {
      total += baseUnit * 1.18;
    } else {
      total += baseUnit;
    }
  }
  return Math.round(total);
}

export function stripHtmlPlain(raw?: string): string {
  return (raw || '')
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseFocusKeywords(raw?: string): string[] {
  return (raw || '')
    .split(',')
    .map((k) => k.trim().toLowerCase().replace(/\s+/g, ' '))
    .filter((k) => k.length >= 2);
}

export function countArticleWords(article: Article): number {
  const combined = [
    article.summary,
    article.productOverview,
    article.designQuality,
    article.performanceExperience,
    article.whoShouldBuy,
    article.whoMightSkip,
    article.finalVerdict,
    article.content,
  ]
    .map(stripHtmlPlain)
    .join(' ')
    .trim();
  if (!combined) return 0;
  return combined.split(/\s+/).filter(Boolean).length;
}

export interface ArticleQuickSeoScore {
  score: number;
  titleText: string;
  titleLen: number;
  titlePx: number;
  descText: string;
  descLen: number;
  descPx: number;
  hasCustomSeoTitle: boolean;
  hasMetaDesc: boolean;
  hasFocusKeyword: boolean;
  hasAltText: boolean;
  hasCanonical: boolean;
  isReview: boolean;
  rating: number;
  schemaStatus: 'product-review' | 'article-only';
  wordCount: number;
  issues: string[];
}

export function scoreArticleQuickSeo(article: Article): ArticleQuickSeoScore {
  const titleText = (article.seoTitle || article.title || '').trim();
  const descText = (article.metaDescription || article.shortDescription || '').trim();
  const titleLen = titleText.length;
  const descLen = descText.length;
  const titlePx = estimatePixelWidth(titleText, 'title');
  const descPx = estimatePixelWidth(descText, 'description');
  const hasCustomSeoTitle = Boolean((article.seoTitle || '').trim());
  const hasMetaDesc = Boolean((article.metaDescription || '').trim());
  const keywords = parseFocusKeywords(article.focusKeywords);
  const hasFocusKeyword = keywords.length > 0;
  const hasImage = Boolean((article.featuredImage || '').trim());
  const hasAltText = !hasImage || Boolean((article.featuredImageAlt || '').trim());
  const hasCanonical = Boolean((article.canonicalUrl || '').trim());
  const isReview = isProductReviewArticle(article);
  const rating = Number(article.productRating || 0);
  const wordCount = countArticleWords(article);

  let score = 0;
  const issues: string[] = [];

  if (titleLen >= 30 && titleLen <= 62 && titlePx <= DESKTOP_TITLE_MAX_PX) {
    score += 22;
  } else if (titleLen >= 20 && titleLen <= 75) {
    score += 12;
    issues.push(titlePx > DESKTOP_TITLE_MAX_PX ? 'Title may truncate on Google' : 'Title length can be tightened');
  } else {
    issues.push(titleLen < 20 ? 'SEO title is too short' : 'SEO title is too long');
  }

  if (hasMetaDesc && descLen >= 110 && descLen <= 165 && descPx <= DESKTOP_DESC_MAX_PX) {
    score += 22;
  } else if (hasMetaDesc && descLen >= 70) {
    score += 12;
    issues.push(descLen < 110 ? 'Meta description is short' : 'Meta description may truncate');
  } else {
    issues.push(hasMetaDesc ? 'Meta description is too short' : 'Missing meta description');
  }

  if (hasFocusKeyword) {
    score += 16;
    const primaryKw = keywords[0];
    if (titleText.toLowerCase().includes(primaryKw)) {
      score += 8;
    } else {
      issues.push('Primary keyword missing from title');
    }
  } else {
    issues.push('Missing focus keyword');
  }

  if (hasAltText) {
    score += 12;
  } else {
    issues.push('Missing featured image alt text');
  }

  if (wordCount >= 600) {
    score += 12;
  } else if (wordCount >= 300) {
    score += 7;
    issues.push('Thin content (under 600 words)');
  } else {
    issues.push('Very short content (under 300 words)');
  }

  if ((article.faqs || []).length > 0) {
    score += 8;
  } else {
    issues.push('No custom FAQs added');
  }

  return {
    score: Math.min(100, score),
    titleText,
    titleLen,
    titlePx,
    descText,
    descLen,
    descPx,
    hasCustomSeoTitle,
    hasMetaDesc,
    hasFocusKeyword,
    hasAltText,
    hasCanonical,
    isReview,
    rating,
    schemaStatus: isReview && rating > 0 ? 'product-review' : 'article-only',
    wordCount,
    issues,
  };
}

export interface CannibalizationConflict {
  id: string;
  keyword: string;
  severity: 'high' | 'medium';
  reason: string;
  suggestion: string;
  articles: Article[];
}

export interface CannibalizationReport {
  conflicts: CannibalizationConflict[];
  uniqueKeywordCount: number;
  missingKeywordArticles: Article[];
  conflictingArticleIds: Set<string>;
}

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'your', 'best', 'review',
  'reviews', 'guide', 'how', 'does', 'really', 'what', 'why', 'into', 'our', 'all',
  'are', 'you', 'will', 'worth', 'buy', 'buying', 'daily', 'top', 'picks',
]);

function extractTitleTokens(title: string): Set<string> {
  const words = (title || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w));
  return new Set(words);
}

export function detectKeywordCannibalization(articles: Article[]): CannibalizationReport {
  const indexable = articles.filter((a) => a.status === 'published' && !a.noIndex);
  const keywordMap = new Map<string, Article[]>();
  const missingKeywordArticles: Article[] = [];

  for (const art of indexable) {
    const kws = parseFocusKeywords(art.focusKeywords);
    if (kws.length === 0) {
      missingKeywordArticles.push(art);
      continue;
    }
    const seenForArt = new Set<string>();
    for (const kw of kws) {
      if (seenForArt.has(kw)) continue;
      seenForArt.add(kw);
      const list = keywordMap.get(kw) || [];
      list.push(art);
      keywordMap.set(kw, list);
    }
  }

  const conflicts: CannibalizationConflict[] = [];
  const conflictingArticleIds = new Set<string>();
  const pairSeen = new Set<string>();

  for (const [kw, list] of keywordMap.entries()) {
    if (list.length < 2) continue;
    const isPrimaryOverlap = list.filter((a) => parseFocusKeywords(a.focusKeywords)[0] === kw).length >= 2;
    const key = `kw:${kw}`;
    conflicts.push({
      id: key,
      keyword: kw,
      severity: isPrimaryOverlap ? 'high' : 'medium',
      reason: isPrimaryOverlap
        ? `${list.length} published pages target "${kw}" as their primary focus keyword.`
        : `${list.length} published pages share "${kw}" in their focus keyword list.`,
      suggestion:
        'Differentiate each page’s angle (e.g., comparison vs. single review), update the secondary page’s focus keyword, or consolidate into one authoritative post.',
      articles: list,
    });
    for (const art of list) {
      conflictingArticleIds.add(art.id);
    }
    for (let i = 0; i < list.length; i += 1) {
      for (let j = i + 1; j < list.length; j += 1) {
        const pairKey = [list[i].id, list[j].id].sort().join('::');
        pairSeen.add(pairKey);
      }
    }
  }

  // Catch strong title similarity even when focus keywords differ or are absent
  for (let i = 0; i < indexable.length; i += 1) {
    for (let j = i + 1; j < indexable.length; j += 1) {
      const a = indexable[i];
      const b = indexable[j];
      const pairKey = [a.id, b.id].sort().join('::');
      if (pairSeen.has(pairKey)) continue;
      const ta = extractTitleTokens(a.title);
      const tb = extractTitleTokens(b.title);
      if (ta.size < 3 || tb.size < 3) continue;
      const overlap = [...ta].filter((tok) => tb.has(tok));
      const minSize = Math.min(ta.size, tb.size);
      const ratio = overlap.length / minSize;
      if (overlap.length >= 3 && ratio >= 0.72) {
        pairSeen.add(pairKey);
        conflicts.push({
          id: `title:${pairKey}`,
          keyword: overlap.slice(0, 4).join(' '),
          severity: 'medium',
          reason: `Very similar titles share ${Math.round(ratio * 100)}% of key terms (${overlap.slice(0, 4).join(', ')}).`,
          suggestion:
            'Clarify distinct search intent in each SEO title and H1 so Google doesn’t split rankings between both posts.',
          articles: [a, b],
        });
        conflictingArticleIds.add(a.id);
        conflictingArticleIds.add(b.id);
      }
    }
  }

  conflicts.sort((a, b) => {
    if (a.severity !== b.severity) return a.severity === 'high' ? -1 : 1;
    return b.articles.length - a.articles.length;
  });

  return {
    conflicts,
    uniqueKeywordCount: keywordMap.size,
    missingKeywordArticles,
    conflictingArticleIds,
  };
}

export interface RedirectIssue {
  ruleId: string;
  severity: 'error' | 'warning';
  message: string;
}

export function analyzeRedirectHealth(redirects: RedirectRule[]): RedirectIssue[] {
  const issues: RedirectIssue[] = [];
  const active = redirects.filter((r) => r.active);
  const byFrom = new Map<string, RedirectRule[]>();

  const norm = (p: string) => {
    const t = (p || '').trim();
    if (/^https?:\/\//i.test(t)) return t;
    const withSlash = t.startsWith('/') ? t : `/${t}`;
    return withSlash.length > 1 ? withSlash.replace(/\/+$/, '') : '/';
  };

  for (const rule of active) {
    const from = norm(rule.fromPath);
    const list = byFrom.get(from) || [];
    list.push(rule);
    byFrom.set(from, list);
  }

  for (const [from, list] of byFrom.entries()) {
    if (list.length > 1) {
      for (const rule of list) {
        issues.push({
          ruleId: rule.id,
          severity: 'error',
          message: `Duplicate active redirect rule for "${from}". Only one destination should be active.`,
        });
      }
    }
  }

  for (const rule of active) {
    const from = norm(rule.fromPath);
    const to = norm(rule.toPath);

    if (from === to) {
      issues.push({
        ruleId: rule.id,
        severity: 'error',
        message: `Self-redirect loop detected: "${from}" redirects to itself.`,
      });
      continue;
    }

    if (!/^https?:\/\//i.test(to)) {
      const nextRules = byFrom.get(to);
      if (nextRules && nextRules.length > 0) {
        const nextDest = norm(nextRules[0].toPath);
        if (nextDest === from) {
          issues.push({
            ruleId: rule.id,
            severity: 'error',
            message: `Redirect loop detected: "${from}" → "${to}" → "${from}".`,
          });
        } else {
          issues.push({
            ruleId: rule.id,
            severity: 'warning',
            message: `Redirect chain detected: "${from}" → "${to}" → "${nextDest}". Point directly to the final URL.`,
          });
        }
      }
    }
  }

  return issues;
}

export interface SchemaValidationCheck {
  label: string;
  status: 'pass' | 'warn' | 'fail';
  detail: string;
}

export interface SchemaValidationResult {
  jsonLd: Record<string, unknown>;
  checks: SchemaValidationCheck[];
  canonicalUrl: string;
  schemaTypes: string[];
  passCount: number;
  warnCount: number;
  failCount: number;
}

function resolveAbs(url: string | undefined, origin: string): string {
  const raw = (url || '').trim();
  if (!raw) return '';
  if (raw.startsWith('/') && !raw.startsWith('//')) return `${origin}${raw}`;
  return raw;
}

export function validateArticleSchema(
  article: Article,
  linkedProduct: Product | undefined,
  globalSettings: GlobalSettingsData,
  origin = 'https://softlifepicks.com'
): SchemaValidationResult {
  const cleanOrigin = origin.replace(/\/+$/, '');
  const articlePath = getArticleUrl(article);
  const canonicalUrl = (article.canonicalUrl || '').trim() || `${cleanOrigin}${articlePath}`;
  const organizationId = `${cleanOrigin}/#organization`;
  const resolvedImage = resolveAbs(
    article.ogImage || article.featuredImage || globalSettings.seoOgImage,
    cleanOrigin
  );
  const publisherLogoUrl = resolveAbs(globalSettings.logoUrl, cleanOrigin);
  const isReview = isProductReviewArticle(article);
  const ratingVal = Number(article.productRating || linkedProduct?.rating || 0);
  const reviewPros =
    (article.pros && article.pros.length > 0 ? article.pros : linkedProduct?.pros) || [];
  const reviewCons =
    (article.cons && article.cons.length > 0 ? article.cons : linkedProduct?.cons) || [];

  const authorNode: Record<string, unknown> = {
    '@type': 'Person',
    name: article.authorName || globalSettings.brandName,
    url: `${cleanOrigin}/authors`,
  };

  const faqSchema =
    (article.faqs || []).length > 0 ? buildFaqPageSchema(article.faqs || [], canonicalUrl) : null;

  const graphNodes: Array<Record<string, unknown>> = [
    {
      '@type': 'Organization',
      '@id': organizationId,
      name: globalSettings.brandName,
      url: cleanOrigin,
      ...(publisherLogoUrl
        ? { logo: { '@type': 'ImageObject', url: publisherLogoUrl } }
        : {}),
    },
    {
      '@type': ['Article', 'BlogPosting'],
      '@id': `${canonicalUrl}#article`,
      headline: article.seoTitle || article.title,
      description: article.metaDescription || article.shortDescription,
      ...(resolvedImage ? { image: resolvedImage } : {}),
      url: canonicalUrl,
      inLanguage: 'en-US',
      ...(article.publishedAt ? { datePublished: article.publishedAt } : {}),
      author: authorNode,
      publisher: { '@id': organizationId },
      articleSection: article.categorySlug,
    },
    ...(isReview && ratingVal > 0
      ? [
          {
            '@type': 'Product',
            '@id': `${canonicalUrl}#product`,
            name: article.productName || linkedProduct?.name || article.title,
            description: article.shortDescription || linkedProduct?.description,
            ...(resolvedImage ? { image: resolvedImage } : {}),
            ...(linkedProduct?.brand
              ? { brand: { '@type': 'Brand', name: linkedProduct.brand } }
              : {}),
            review: {
              '@type': 'Review',
              '@id': `${canonicalUrl}#review`,
              name: article.seoTitle || article.title,
              reviewBody:
                article.finalVerdict || article.metaDescription || article.shortDescription,
              author: authorNode,
              publisher: { '@id': organizationId },
              url: canonicalUrl,
              ...(article.publishedAt ? { datePublished: article.publishedAt } : {}),
              reviewRating: {
                '@type': 'Rating',
                ratingValue: Number(ratingVal.toFixed(1)),
                bestRating: 5,
                worstRating: 1,
              },
              ...(reviewPros.length > 0
                ? {
                    positiveNotes: {
                      '@type': 'ItemList',
                      itemListElement: reviewPros.map((note, idx) => ({
                        '@type': 'ListItem',
                        position: idx + 1,
                        name: note,
                      })),
                    },
                  }
                : {}),
              ...(reviewCons.length > 0
                ? {
                    negativeNotes: {
                      '@type': 'ItemList',
                      itemListElement: reviewCons.map((note, idx) => ({
                        '@type': 'ListItem',
                        position: idx + 1,
                        name: note,
                      })),
                    },
                  }
                : {}),
            },
          },
        ]
      : []),
    {
      '@type': 'BreadcrumbList',
      '@id': `${canonicalUrl}#breadcrumb`,
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: cleanOrigin },
        ...(article.categorySlug
          ? [
              {
                '@type': 'ListItem',
                position: 2,
                name: article.categorySlug,
                item: `${cleanOrigin}/${article.categorySlug}`,
              },
            ]
          : []),
        {
          '@type': 'ListItem',
          position: article.categorySlug ? 3 : 2,
          name: article.title,
          item: canonicalUrl,
        },
      ],
    },
    ...(faqSchema ? [faqSchema] : []),
  ];

  const jsonLd: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@graph': graphNodes,
  };

  const checks: SchemaValidationCheck[] = [];

  // Indexability check
  if (article.noIndex || !globalSettings.robotsAllowIndexing) {
    checks.push({
      label: 'Indexability',
      status: 'warn',
      detail: article.noIndex
        ? 'Marked noindex — excluded from sitemap and Google Search.'
        : 'Global indexing is turned off in SEO Settings.',
    });
  } else {
    checks.push({
      label: 'Indexability',
      status: 'pass',
      detail: 'Indexable and eligible for sitemap.xml.',
    });
  }

  // Headline & Description check
  const headline = (article.seoTitle || article.title || '').trim();
  checks.push({
    label: 'Article / BlogPosting headline',
    status: headline.length >= 20 && headline.length <= 110 ? 'pass' : 'warn',
    detail:
      headline.length >= 20 && headline.length <= 110
        ? `${headline.length} characters — clean Article headline.`
        : `${headline.length} characters — recommended 20–110 characters.`,
  });

  // Featured / OG Image check
  checks.push({
    label: 'Primary schema image',
    status: resolvedImage ? 'pass' : 'fail',
    detail: resolvedImage
      ? 'Image URL present for Article and rich snippet previews.'
      : 'No featured or OG image set — rich results require an image.',
  });

  // Product snippet compliance check
  if (isReview) {
    if (ratingVal > 0) {
      checks.push({
        label: 'Google Product snippet validity',
        status: 'pass',
        detail: `Valid Product node with nested Review (${ratingVal.toFixed(1)}/5) — zero missing offers/review errors.`,
      });
    } else {
      checks.push({
        label: 'Google Product snippet validity',
        status: 'pass',
        detail: 'Unrated review cleanly omits Product markup so Search Console reports zero errors.',
      });
    }
  } else {
    checks.push({
      label: 'Editorial guide schema',
      status: 'pass',
      detail: 'Uses Article/BlogPosting markup (not Product), avoiding product snippet errors.',
    });
  }

  // FAQPage check
  checks.push({
    label: 'FAQPage rich schema',
    status: faqSchema ? 'pass' : 'warn',
    detail: faqSchema
      ? `${(article.faqs || []).length} FAQ item(s) structured for Q&A eligibility.`
      : 'No custom FAQs added yet (optional but helpful for search visibility).',
  });

  // Author & Breadcrumbs
  checks.push({
    label: 'Author & BreadcrumbList',
    status: article.authorName ? 'pass' : 'warn',
    detail: article.authorName
      ? `Attributed to ${article.authorName} with full BreadcrumbList.`
      : 'Missing explicit author name — falls back to brand name.',
  });

  const schemaTypes = graphNodes.flatMap((n) => {
    const t = n['@type'];
    return Array.isArray(t) ? t.map(String) : t ? [String(t)] : [];
  });

  return {
    jsonLd,
    checks,
    canonicalUrl,
    schemaTypes,
    passCount: checks.filter((c) => c.status === 'pass').length,
    warnCount: checks.filter((c) => c.status === 'warn').length,
    failCount: checks.filter((c) => c.status === 'fail').length,
  };
}
