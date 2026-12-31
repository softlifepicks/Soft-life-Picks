import { getArticleUrl, resolveFeaturedImageAlt, slugify } from './seo';
import { isProductReviewArticle } from './articleKind';
import type {
  Article,
  Category,
  GlobalSettingsData,
  Product,
  PublicAuthor,
  RedirectRule,
} from '../types/cms';

export type SeoIssueSeverity = 'error' | 'warning';
export type SeoIssueCategory = 'meta' | 'alt' | 'links';
export type SeoEntityType = 'global' | 'article' | 'product' | 'category';

export interface SeoAuditIssue {
  id: string;
  severity: SeoIssueSeverity;
  category: SeoIssueCategory;
  entityType: SeoEntityType;
  entityId?: string;
  entityLabel: string;
  issue: string;
  details: string;
  suggestion: string;
}

export type KeywordDensityStatus = 'optimal' | 'low' | 'high' | 'missing' | 'auto';
export type ReadabilityLabel = 'Easy' | 'Standard' | 'Moderate' | 'Complex';

export interface ArticleSeoContentMetric {
  articleId: string;
  title: string;
  slug: string;
  wordCount: number;
  sentenceCount: number;
  avgWordsPerSentence: number;
  readabilityScore: number;
  readabilityLabel: ReadabilityLabel;
  primaryKeyword: string;
  keywordSource: 'focus' | 'auto';
  keywordOccurrences: number;
  keywordDensityPct: number;
  densityStatus: KeywordDensityStatus;
}

export type SeoLetterGrade =
  | 'A+'
  | 'A'
  | 'A-'
  | 'B+'
  | 'B'
  | 'B-'
  | 'C+'
  | 'C'
  | 'C-'
  | 'D'
  | 'F';

export interface SeoGradeSummary {
  grade: SeoLetterGrade;
  score: number;
  label: string;
  missingMetaDescriptions: number;
  breakdown: {
    links: {
      score: number;
      weight: number;
      brokenLinks: number;
      redirectedLinks: number;
    };
    metaDescriptions: {
      score: number;
      weight: number;
      missingCount: number;
      checkedCount: number;
    };
    keywordDensity: {
      score: number;
      weight: number;
      optimalCount: number;
      lowCount: number;
      highCount: number;
      missingCount: number;
      autoCount: number;
      evaluatedCount: number;
    };
  };
}

export interface SeoAuditReport {
  score: number;
  gradeSummary: SeoGradeSummary;
  auditedAt: string;
  meta: {
    checkedPages: number;
    passedPages: number;
    errors: number;
    warnings: number;
  };
  altText: {
    totalImages: number;
    withAlt: number;
    missingAlt: number;
    coveragePct: number;
  };
  links: {
    totalInternalLinks: number;
    brokenLinks: number;
    redirectedLinks: number;
  };
  readability: {
    avgScore: number;
    avgLabel: ReadabilityLabel;
    optimalDensityCount: number;
    checkedArticles: number;
  };
  articleMetrics: ArticleSeoContentMetric[];
  issues: SeoAuditIssue[];
}

export interface InternalLinkScanReport {
  scannedAt: string;
  reviewedArticlesCount: number;
  totalLinksChecked: number;
  healthyLinks: number;
  brokenLinks: number;
  redirectedLinks: number;
  issues: SeoAuditIssue[];
}

const STATIC_VALID_PATHS = new Set([
  '/',
  '/reviews',
  '/blog',
  '/authors',
  '/about',
  '/contact',
  '/search',
  '/beauty',
  '/fashion',
  '/home-decor',
  '/affiliate-disclosure',
  '/privacy-policy',
  '/terms-and-conditions',
  '/sitemap.xml',
  '/robots.txt',
  '/llms.txt',
]);

function normalizePath(rawPath: string): string {
  const withoutHash = rawPath.split('#')[0] || '';
  const withoutQuery = withoutHash.split('?')[0] || '';
  if (!withoutQuery) return '/';
  let decoded = withoutQuery;
  try {
    decoded = decodeURIComponent(withoutQuery);
  } catch {
    decoded = withoutQuery;
  }
  const withSlash = decoded.startsWith('/') ? decoded : `/${decoded}`;
  const cleaned = withSlash.length > 1 ? withSlash.replace(/\/+$/, '') : '/';
  return cleaned.toLowerCase();
}

function extractInternalPath(rawHref: string): string | null {
  const href = (rawHref || '').trim();
  if (!href) return null;
  if (
    href.startsWith('#') ||
    href.startsWith('mailto:') ||
    href.startsWith('tel:') ||
    href.startsWith('javascript:') ||
    href.startsWith('data:')
  ) {
    return null;
  }
  if (href.startsWith('/') && !href.startsWith('//')) {
    return normalizePath(href);
  }
  try {
    const parsed = new URL(href);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    const currentHost =
      typeof window !== 'undefined'
        ? window.location.hostname.toLowerCase().replace(/^www\./, '')
        : '';
    if (host === 'softlifepicks.com' || (currentHost && host === currentHost)) {
      return normalizePath(parsed.pathname);
    }
    return null;
  } catch {
    return null;
  }
}

function parseArticleHtml(html: string): {
  images: Array<{ src: string; alt: string }>;
  hrefs: string[];
} {
  if (!html || !html.trim() || typeof DOMParser === 'undefined') {
    return { images: [], hrefs: [] };
  }
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');
  const images = Array.from(doc.querySelectorAll('img')).map((img) => ({
    src: (img.getAttribute('src') || '').trim(),
    alt: (img.getAttribute('alt') || '').trim(),
  }));
  const hrefs = Array.from(doc.querySelectorAll('a[href]')).map((a) =>
    (a.getAttribute('href') || '').trim()
  );
  return { images, hrefs };
}

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'that', 'this', 'with', 'you', 'your', 'are', 'from',
  'have', 'has', 'had', 'not', 'but', 'was', 'were', 'been', 'being', 'will',
  'would', 'could', 'should', 'can', 'may', 'might', 'just', 'more', 'most',
  'some', 'any', 'all', 'both', 'each', 'few', 'many', 'much', 'own', 'other',
  'into', 'over', 'under', 'after', 'before', 'between', 'through', 'during',
  'about', 'also', 'than', 'then', 'when', 'where', 'which', 'while', 'who',
  'how', 'why', 'what', 'there', 'here', 'their', 'them', 'they', 'its', 'our',
  'out', 'off', 'very', 'too', 'only', 'even', 'well', 'still', 'like', 'make',
  'makes', 'made', 'using', 'used', 'use', 'keep', 'keeps', 'really', 'feels',
  'feel', 'good', 'best', 'one', 'two', 'new', 'day', 'every', 'everyday',
]);

function extractPlainTextFromArticle(art: Article): string {
  const htmlText =
    art.content && art.content.trim() && typeof DOMParser !== 'undefined'
      ? (new DOMParser().parseFromString(art.content, 'text/html').body.textContent || '')
      : (art.content || '').replace(/<[^>]+>/g, ' ');

  const faqText = (art.faqs || [])
    .map((f) => `${f.question || ''} ${f.answer || ''}`)
    .join('. ');

  const parts = [
    art.summary,
    art.shortDescription,
    art.productOverview,
    art.designQuality,
    art.performanceExperience,
    art.whoShouldBuy,
    art.whoMightSkip,
    art.finalVerdict,
    (art.pros || []).join('. '),
    (art.cons || []).join('. '),
    faqText,
    htmlText,
  ].filter((p): p is string => Boolean(p && p.trim()));

  return parts.join('. ').replace(/\s+/g, ' ').trim();
}

function countSyllables(rawWord: string): number {
  const word = rawWord.toLowerCase().replace(/[^a-z]/g, '');
  if (!word) return 0;
  if (word.length <= 3) return 1;

  let trimmed = word.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '');
  trimmed = trimmed.replace(/^y/, '');
  const groups = trimmed.match(/[aeiouy]{1,2}/g);
  return Math.max(1, groups ? groups.length : 1);
}

function getReadabilityLabel(score: number): ReadabilityLabel {
  if (score >= 70) return 'Easy';
  if (score >= 55) return 'Standard';
  if (score >= 40) return 'Moderate';
  return 'Complex';
}

function scoreToLetterGrade(score: number): { grade: SeoLetterGrade; label: string } {
  if (score >= 97) return { grade: 'A+', label: 'Outstanding' };
  if (score >= 93) return { grade: 'A', label: 'Excellent' };
  if (score >= 90) return { grade: 'A-', label: 'Strong' };
  if (score >= 87) return { grade: 'B+', label: 'Very Good' };
  if (score >= 83) return { grade: 'B', label: 'Good' };
  if (score >= 80) return { grade: 'B-', label: 'Solid' };
  if (score >= 77) return { grade: 'C+', label: 'Fair' };
  if (score >= 73) return { grade: 'C', label: 'Average' };
  if (score >= 70) return { grade: 'C-', label: 'Needs Polish' };
  if (score >= 60) return { grade: 'D', label: 'Needs Work' };
  return { grade: 'F', label: 'Critical' };
}

function escapeRegexLiteral(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function analyzeArticleContentMetrics(art: Article): ArticleSeoContentMetric {
  const plainText = extractPlainTextFromArticle(art);
  const words = plainText
    .split(/\s+/)
    .map((w) => w.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, ''))
    .filter((w) => /[A-Za-z0-9]/.test(w));

  const wordCount = words.length;
  const sentencesRaw = plainText
    .split(/[.!?]+/)
    .map((s) => s.trim())
    .filter((s) => /[A-Za-z0-9]/.test(s));
  const sentenceCount = Math.max(wordCount > 0 ? 1 : 0, sentencesRaw.length);
  const avgWordsPerSentence =
    sentenceCount > 0 ? Number((wordCount / sentenceCount).toFixed(1)) : 0;

  let syllables = 0;
  words.forEach((w) => {
    syllables += countSyllables(w);
  });

  const rawFlesch =
    wordCount > 0 && sentenceCount > 0
      ? 206.835 - 1.015 * (wordCount / sentenceCount) - 84.6 * (syllables / wordCount)
      : 0;
  const readabilityScore =
    wordCount > 0 ? Math.max(0, Math.min(100, Math.round(rawFlesch))) : 0;
  const readabilityLabel = getReadabilityLabel(readabilityScore);

  const focusList = (art.focusKeywords || '')
    .split(',')
    .map((k) => k.trim())
    .filter(Boolean);

  let primaryKeyword = focusList[0] || '';
  let keywordSource: 'focus' | 'auto' = primaryKeyword ? 'focus' : 'auto';
  let keywordOccurrences = 0;
  let keywordDensityPct = 0;
  let densityStatus: KeywordDensityStatus = 'auto';

  const haystack = `${art.title || ''} ${plainText}`.toLowerCase();

  if (primaryKeyword && wordCount > 0) {
    const cleanKw = primaryKeyword.toLowerCase().replace(/\s+/g, ' ').trim();
    const kwWordCount = cleanKw.split(' ').filter(Boolean).length || 1;
    const pattern = new RegExp(`\\b${escapeRegexLiteral(cleanKw)}\\b`, 'gi');
    const matches = haystack.match(pattern);
    keywordOccurrences = matches ? matches.length : 0;
    keywordDensityPct = Number(((keywordOccurrences * kwWordCount) / Math.max(1, wordCount) * 100).toFixed(2));

    if (keywordOccurrences === 0) densityStatus = 'missing';
    else if (keywordDensityPct < 0.5) densityStatus = 'low';
    else if (keywordDensityPct > 2.5) densityStatus = 'high';
    else densityStatus = 'optimal';
  } else if (wordCount > 0) {
    const freq = new Map<string, number>();
    words.forEach((w) => {
      const lower = w.toLowerCase();
      if (lower.length < 4 || STOP_WORDS.has(lower) || /^\d+$/.test(lower)) return;
      freq.set(lower, (freq.get(lower) || 0) + 1);
    });
    let topWord = '';
    let topCount = 0;
    freq.forEach((count, word) => {
      if (count > topCount) {
        topWord = word;
        topCount = count;
      }
    });
    primaryKeyword = topWord;
    keywordOccurrences = topCount;
    keywordDensityPct = Number(((topCount / wordCount) * 100).toFixed(2));
    densityStatus = 'auto';
  }

  return {
    articleId: art.id,
    title: art.title || art.slug || art.id,
    slug: art.slug || '',
    wordCount,
    sentenceCount,
    avgWordsPerSentence,
    readabilityScore,
    readabilityLabel,
    primaryKeyword,
    keywordSource,
    keywordOccurrences,
    keywordDensityPct,
    densityStatus,
  };
}

function buildInternalRouteRegistry(input: {
  articles: Article[];
  categories: Category[];
  authors: PublicAuthor[];
  redirects: RedirectRule[];
}) {
  const { articles, categories, authors, redirects } = input;
  const validPaths = new Set<string>(STATIC_VALID_PATHS);
  const publishedArticleSlugs = new Set<string>();
  const draftArticlePaths = new Set<string>();

  articles.forEach((art) => {
    const slug = (art.slug || '').trim().toLowerCase();
    if (!slug) return;
    const primaryPath = normalizePath(getArticleUrl(art));
    if (art.status === 'published') {
      publishedArticleSlugs.add(slug);
      validPaths.add(primaryPath);
      validPaths.add(`/reviews/${slug}`);
      validPaths.add(`/blog/${slug}`);
    } else {
      draftArticlePaths.add(primaryPath);
      draftArticlePaths.add(`/reviews/${slug}`);
    }
  });

  categories.forEach((cat) => {
    const slug = (cat.slug || '').trim().toLowerCase();
    const parentSlug = (cat.parentSlug || '').trim().toLowerCase();
    if (!slug) return;
    if (parentSlug) {
      validPaths.add(`/${parentSlug}/${slug}`);
    } else {
      validPaths.add(`/${slug}`);
    }
  });

  authors.forEach((author) => {
    const nameSlug = slugify(author.displayName || '');
    const idSlug = (author.id || '').trim().toLowerCase();
    if (nameSlug) {
      validPaths.add(`/authors/${nameSlug}`);
      validPaths.add(`/authors/${nameSlug}/rss.xml`);
    }
    if (idSlug) {
      validPaths.add(`/authors/${idSlug}`);
      validPaths.add(`/authors/${idSlug}/rss.xml`);
    }
  });

  const activeRedirectsByFrom = new Map<string, string>();
  redirects.forEach((r) => {
    if (!r.active || !r.fromPath) return;
    activeRedirectsByFrom.set(normalizePath(r.fromPath), r.toPath || '/');
  });

  return { validPaths, publishedArticleSlugs, draftArticlePaths, activeRedirectsByFrom };
}

export function scanPublishedReviewInternalLinks(input: {
  articles: Article[];
  categories: Category[];
  authors: PublicAuthor[];
  redirects: RedirectRule[];
}): InternalLinkScanReport {
  const { articles, categories, authors, redirects } = input;
  const { validPaths, draftArticlePaths, activeRedirectsByFrom } = buildInternalRouteRegistry({
    articles,
    categories,
    authors,
    redirects,
  });

  const publishedReviews = articles.filter(
    (art) => art.status === 'published' && isProductReviewArticle(art)
  );
  const issues: SeoAuditIssue[] = [];
  let issueSeq = 0;
  let totalLinksChecked = 0;
  let brokenLinks = 0;
  let redirectedLinks = 0;

  publishedReviews.forEach((art) => {
    const label = art.title || art.slug || art.id;
    const { hrefs } = parseArticleHtml(art.content || '');
    const seenBroken = new Set<string>();
    const seenRedirected = new Set<string>();

    hrefs.forEach((rawHref) => {
      const internalPath = extractInternalPath(rawHref);
      if (!internalPath) return;
      if (
        internalPath.startsWith('/uploads/') ||
        internalPath.startsWith('/assets/') ||
        internalPath.startsWith('/api/')
      ) {
        return;
      }
      totalLinksChecked += 1;

      if (activeRedirectsByFrom.has(internalPath)) {
        if (!seenRedirected.has(internalPath)) {
          seenRedirected.add(internalPath);
          redirectedLinks += 1;
          issueSeq += 1;
          issues.push({
            id: `review-link-issue-${issueSeq}`,
            severity: 'warning',
            category: 'links',
            entityType: 'article',
            entityId: art.id,
            entityLabel: label,
            issue: 'Internal link hits redirect',
            details: `"${internalPath}" redirects to "${activeRedirectsByFrom.get(internalPath)}".`,
            suggestion: 'Update the link directly to its final destination URL.',
          });
        }
        return;
      }

      if (!validPaths.has(internalPath)) {
        if (!seenBroken.has(internalPath)) {
          seenBroken.add(internalPath);
          brokenLinks += 1;
          const isDraftTarget = draftArticlePaths.has(internalPath);
          issueSeq += 1;
          issues.push({
            id: `review-link-issue-${issueSeq}`,
            severity: 'error',
            category: 'links',
            entityType: 'article',
            entityId: art.id,
            entityLabel: label,
            issue: isDraftTarget ? 'Internal link points to unpublished draft' : 'Broken internal link',
            details: `Target "${internalPath}" does not match any published page or route.`,
            suggestion: isDraftTarget
              ? 'Publish the target article or update this link.'
              : 'Fix the typo, update the URL, or add a 301 redirect rule.',
          });
        }
      }
    });
  });

  issues.sort((a, b) => {
    if (a.severity !== b.severity) return a.severity === 'error' ? -1 : 1;
    return a.entityLabel.localeCompare(b.entityLabel);
  });

  return {
    scannedAt: new Date().toISOString(),
    reviewedArticlesCount: publishedReviews.length,
    totalLinksChecked,
    healthyLinks: Math.max(0, totalLinksChecked - brokenLinks - redirectedLinks),
    brokenLinks,
    redirectedLinks,
    issues,
  };
}

export function runSeoHealthAudit(input: {
  globalSettings: GlobalSettingsData;
  articles: Article[];
  categories: Category[];
  products: Product[];
  authors: PublicAuthor[];
  redirects: RedirectRule[];
}): SeoAuditReport {
  const { globalSettings, articles, categories, products, authors, redirects } = input;
  const issues: SeoAuditIssue[] = [];
  let issueSeq = 0;
  const pushIssue = (entry: Omit<SeoAuditIssue, 'id'>) => {
    issueSeq += 1;
    issues.push({ ...entry, id: `seo-issue-${issueSeq}` });
  };

  // Build valid internal route registry
  const { validPaths, publishedArticleSlugs, draftArticlePaths, activeRedirectsByFrom } =
    buildInternalRouteRegistry({
      articles,
      categories,
      authors,
      redirects,
    });

  // Track counters
  let metaChecked = 0;
  let metaPassed = 0;
  let metaErrors = 0;
  let metaWarnings = 0;
  let metaDescChecked = 0;
  let missingMetaDescriptions = 0;
  let totalImages = 0;
  let withAlt = 0;
  let totalInternalLinks = 0;
  let brokenLinks = 0;
  let redirectedLinks = 0;

  // 1. Global Meta Tags Check
  metaChecked += 1;
  let globalHasIssue = false;
  const defTitle = (globalSettings.seoDefaultTitle || '').trim();
  const defDesc = (globalSettings.seoDefaultDescription || '').trim();

  if (!defTitle) {
    globalHasIssue = true;
    metaErrors += 1;
    pushIssue({
      severity: 'error',
      category: 'meta',
      entityType: 'global',
      entityLabel: 'Global SEO Settings',
      issue: 'Default SEO title is empty',
      details: 'Homepage and fallback pages have no default title tag.',
      suggestion: 'Set a branded title between 30 and 60 characters.',
    });
  } else if (defTitle.length < 30 || defTitle.length > 65) {
    globalHasIssue = true;
    metaWarnings += 1;
    pushIssue({
      severity: 'warning',
      category: 'meta',
      entityType: 'global',
      entityLabel: 'Global SEO Settings',
      issue: `Default SEO title length is ${defTitle.length} chars`,
      details: `"${defTitle}" is outside the recommended 30–65 character window.`,
      suggestion: 'Trim or expand the default title to 30–60 characters.',
    });
  }

  metaDescChecked += 1;
  if (!defDesc) {
    missingMetaDescriptions += 1;
    globalHasIssue = true;
    metaErrors += 1;
    pushIssue({
      severity: 'error',
      category: 'meta',
      entityType: 'global',
      entityLabel: 'Global SEO Settings',
      issue: 'Default meta description is empty',
      details: 'Missing fallback description for homepage and search snippets.',
      suggestion: 'Add a clear 120–160 character summary.',
    });
  } else if (defDesc.length < 70 || defDesc.length > 165) {
    globalHasIssue = true;
    metaWarnings += 1;
    pushIssue({
      severity: 'warning',
      category: 'meta',
      entityType: 'global',
      entityLabel: 'Global SEO Settings',
      issue: `Default meta description length is ${defDesc.length} chars`,
      details: 'Descriptions outside 70–165 characters may look sparse or get truncated.',
      suggestion: 'Aim for 120–160 characters with a clear call to action.',
    });
  }

  if (!(globalSettings.seoOgImage || '').trim()) {
    globalHasIssue = true;
    metaWarnings += 1;
    pushIssue({
      severity: 'warning',
      category: 'meta',
      entityType: 'global',
      entityLabel: 'Global SEO Settings',
      issue: 'Default OpenGraph social image missing',
      details: 'Shared links without a page-specific image will lack a visual preview card.',
      suggestion: 'Add a default 1200×630 social preview image URL.',
    });
  }

  if (!globalSettings.robotsAllowIndexing) {
    globalHasIssue = true;
    metaWarnings += 1;
    pushIssue({
      severity: 'warning',
      category: 'meta',
      entityType: 'global',
      entityLabel: 'Global SEO Settings',
      issue: 'Global search indexing is disabled',
      details: 'robots.txt currently blocks all crawlers from indexing the entire site.',
      suggestion: 'Enable "Allow search engines to index public pages" when ready to rank.',
    });
  }

  if (!globalHasIssue) metaPassed += 1;

  // 2. Article Meta Tags, Alt Text, Readability, Keyword Density, and Internal Links
  const publishedArticles = articles.filter((a) => a.status === 'published');
  const titleUsage = new Map<string, string[]>();
  const articleMetrics: ArticleSeoContentMetric[] = [];

  publishedArticles.forEach((art) => {
    const label = art.title || art.slug || art.id;
    const metric = analyzeArticleContentMetrics(art);
    articleMetrics.push(metric);

    if (!art.noIndex && metric.wordCount >= 120) {
      if (metric.readabilityScore < 40) {
        metaWarnings += 1;
        pushIssue({
          severity: 'warning',
          category: 'meta',
          entityType: 'article',
          entityId: art.id,
          entityLabel: label,
          issue: `Readability is Complex (${metric.readabilityScore}/100)`,
          details: `Average sentence length is ${metric.avgWordsPerSentence} words across ${metric.wordCount} words.`,
          suggestion: 'Break long sentences into shorter, calmer paragraphs for easier reading.',
        });
      }
      if (metric.keywordSource === 'focus' && metric.densityStatus === 'missing') {
        metaWarnings += 1;
        pushIssue({
          severity: 'warning',
          category: 'meta',
          entityType: 'article',
          entityId: art.id,
          entityLabel: label,
          issue: `Focus keyword "${metric.primaryKeyword}" not found`,
          details: 'The primary focus keyword does not appear in the title or body copy.',
          suggestion: 'Naturally weave the focus keyword into the opening and body text.',
        });
      } else if (metric.keywordSource === 'focus' && metric.densityStatus === 'high') {
        metaWarnings += 1;
        pushIssue({
          severity: 'warning',
          category: 'meta',
          entityType: 'article',
          entityId: art.id,
          entityLabel: label,
          issue: `High keyword density (${metric.keywordDensityPct}%)`,
          details: `"${metric.primaryKeyword}" appears ${metric.keywordOccurrences} times (recommended 0.5%–2.5%).`,
          suggestion: 'Replace a few repetitions with natural synonyms.',
        });
      }
    }

    metaChecked += 1;
    let pageHasMetaIssue = false;

    const effectiveTitle = (art.seoTitle || art.title || '').trim();
    const effectiveDesc = (art.metaDescription || art.shortDescription || art.summary || '').trim();

    if (!art.noIndex) {
      if (effectiveTitle) {
        const key = effectiveTitle.toLowerCase();
        const existing = titleUsage.get(key) || [];
        existing.push(label);
        titleUsage.set(key, existing);
      }

      if (!effectiveTitle) {
        pageHasMetaIssue = true;
        metaErrors += 1;
        pushIssue({
          severity: 'error',
          category: 'meta',
          entityType: 'article',
          entityId: art.id,
          entityLabel: label,
          issue: 'Missing SEO title',
          details: 'No SEO title or article title is set.',
          suggestion: 'Add a descriptive SEO title (30–60 chars).',
        });
      } else if (effectiveTitle.length > 65 || effectiveTitle.length < 25) {
        pageHasMetaIssue = true;
        metaWarnings += 1;
        pushIssue({
          severity: 'warning',
          category: 'meta',
          entityType: 'article',
          entityId: art.id,
          entityLabel: label,
          issue: `SEO title is ${effectiveTitle.length} chars`,
          details: `"${effectiveTitle.slice(0, 72)}"`,
          suggestion: 'Adjust SEO title to 30–60 characters for clean search snippets.',
        });
      }

      metaDescChecked += 1;
      if (!effectiveDesc) {
        missingMetaDescriptions += 1;
        pageHasMetaIssue = true;
        metaErrors += 1;
        pushIssue({
          severity: 'error',
          category: 'meta',
          entityType: 'article',
          entityId: art.id,
          entityLabel: label,
          issue: 'Missing meta description',
          details: 'No meta description or short summary found.',
          suggestion: 'Write a compelling 120–160 character meta description.',
        });
      } else if (effectiveDesc.length < 70 || effectiveDesc.length > 165) {
        pageHasMetaIssue = true;
        metaWarnings += 1;
        pushIssue({
          severity: 'warning',
          category: 'meta',
          entityType: 'article',
          entityId: art.id,
          entityLabel: label,
          issue: `Meta description is ${effectiveDesc.length} chars`,
          details: 'Outside the ideal 70–165 character snippet window.',
          suggestion: 'Refine description to 120–160 characters.',
        });
      }

      if (!(art.ogImage || art.featuredImage || '').trim()) {
        pageHasMetaIssue = true;
        metaWarnings += 1;
        pushIssue({
          severity: 'warning',
          category: 'meta',
          entityType: 'article',
          entityId: art.id,
          entityLabel: label,
          issue: 'Missing featured / OpenGraph image',
          details: 'Social shares and sitemap image tags will be skipped.',
          suggestion: 'Assign a featured image or custom OG image.',
        });
      }

      if ((art.canonicalUrl || '').trim()) {
        try {
          const parsed = new URL(art.canonicalUrl!.trim());
          if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
            throw new Error('bad proto');
          }
        } catch {
          pageHasMetaIssue = true;
          metaErrors += 1;
          pushIssue({
            severity: 'error',
            category: 'meta',
            entityType: 'article',
            entityId: art.id,
            entityLabel: label,
            issue: 'Invalid canonical URL format',
            details: `"${art.canonicalUrl}" is not a valid absolute HTTP(S) URL.`,
            suggestion: 'Use a full URL like https://softlifepicks.com/... or leave blank.',
          });
        }
      }
    }

    if (!pageHasMetaIssue) metaPassed += 1;

    // Featured image alt text check
    if ((art.featuredImage || '').trim()) {
      totalImages += 1;
      if (resolveFeaturedImageAlt(art.featuredImageAlt, art.featuredImage)) {
        withAlt += 1;
      } else {
        pushIssue({
          severity: 'warning',
          category: 'alt',
          entityType: 'article',
          entityId: art.id,
          entityLabel: label,
          issue: 'Featured image missing alt text',
          details: art.featuredImage!.slice(0, 80),
          suggestion: 'Add concise, descriptive alt text in the article editor.',
        });
      }
    }

    // Parse inline images & internal links in article HTML
    const { images, hrefs } = parseArticleHtml(art.content || '');
    let inlineMissingCount = 0;
    images.forEach((img) => {
      if (!img.src) return;
      totalImages += 1;
      if (img.alt) {
        withAlt += 1;
      } else {
        inlineMissingCount += 1;
      }
    });
    if (inlineMissingCount > 0) {
      pushIssue({
        severity: 'warning',
        category: 'alt',
        entityType: 'article',
        entityId: art.id,
        entityLabel: label,
        issue: `${inlineMissingCount} inline ${inlineMissingCount === 1 ? 'image lacks' : 'images lack'} alt text`,
        details: 'Inline images inside article body content have empty or missing alt attributes.',
        suggestion: 'Edit the article and add descriptive alt text to each inline image.',
      });
    }

    const seenBrokenForArticle = new Set<string>();
    const seenRedirectedForArticle = new Set<string>();
    hrefs.forEach((rawHref) => {
      const internalPath = extractInternalPath(rawHref);
      if (!internalPath) return;
      // Ignore asset/upload links
      if (internalPath.startsWith('/uploads/') || internalPath.startsWith('/assets/')) return;
      totalInternalLinks += 1;

      if (activeRedirectsByFrom.has(internalPath)) {
        if (!seenRedirectedForArticle.has(internalPath)) {
          seenRedirectedForArticle.add(internalPath);
          redirectedLinks += 1;
          pushIssue({
            severity: 'warning',
            category: 'links',
            entityType: 'article',
            entityId: art.id,
            entityLabel: label,
            issue: 'Internal link hits redirect',
            details: `"${internalPath}" redirects to "${activeRedirectsByFrom.get(internalPath)}".`,
            suggestion: 'Update the link directly to its final destination URL.',
          });
        }
        return;
      }

      if (!validPaths.has(internalPath)) {
        if (!seenBrokenForArticle.has(internalPath)) {
          seenBrokenForArticle.add(internalPath);
          brokenLinks += 1;
          const isDraftTarget = draftArticlePaths.has(internalPath);
          pushIssue({
            severity: 'error',
            category: 'links',
            entityType: 'article',
            entityId: art.id,
            entityLabel: label,
            issue: isDraftTarget ? 'Internal link points to unpublished draft' : 'Broken internal link',
            details: `Target "${internalPath}" does not match any published page or route.`,
            suggestion: isDraftTarget
              ? 'Publish the target article or update this link.'
              : 'Fix the typo, update the URL, or add a 301 redirect rule.',
          });
        }
      }
    });
  });

  // Duplicate SEO titles
  titleUsage.forEach((labels, dupTitle) => {
    if (labels.length > 1) {
      metaWarnings += 1;
      pushIssue({
        severity: 'warning',
        category: 'meta',
        entityType: 'global',
        entityLabel: `Duplicate Title (${labels.length} posts)`,
        issue: 'Duplicate SEO title detected',
        details: `"${dupTitle}" is shared by: ${labels.slice(0, 3).join(', ')}.`,
        suggestion: 'Give each published post a unique SEO title.',
      });
    }
  });

  // 3. Product alt text & relatedArticleSlug internal link checks
  products.forEach((prod) => {
    const label = prod.name || prod.id;
    if ((prod.image || '').trim()) {
      totalImages += 1;
      if ((prod.imageAlt || '').trim()) {
        withAlt += 1;
      } else {
        pushIssue({
          severity: 'warning',
          category: 'alt',
          entityType: 'product',
          entityId: prod.id,
          entityLabel: label,
          issue: 'Product image missing alt text',
          details: `Product "${label}" has no imageAlt description.`,
          suggestion: 'Add descriptive alt text in the Products manager.',
        });
      }
    }

    const relSlug = (prod.relatedArticleSlug || '').trim().toLowerCase();
    if (relSlug) {
      totalInternalLinks += 1;
      if (!publishedArticleSlugs.has(relSlug)) {
        brokenLinks += 1;
        pushIssue({
          severity: 'error',
          category: 'links',
          entityType: 'product',
          entityId: prod.id,
          entityLabel: label,
          issue: 'Broken related review link',
          details: `relatedArticleSlug "${relSlug}" does not match a published article.`,
          suggestion: 'Update or clear the linked article slug on this product.',
        });
      }
    }
  });

  // 4. Category banner alt text & meta checks
  categories.forEach((cat) => {
    const label = cat.name || cat.slug || cat.id;
    if ((cat.bannerImage || '').trim()) {
      totalImages += 1;
      if ((cat.bannerAlt || '').trim()) {
        withAlt += 1;
      } else {
        pushIssue({
          severity: 'warning',
          category: 'alt',
          entityType: 'category',
          entityId: cat.id,
          entityLabel: label,
          issue: 'Category banner missing alt text',
          details: `Category "/${cat.slug}" banner has no alt text.`,
          suggestion: 'Add banner alt text in Categories settings.',
        });
      }
    }
    if (!(cat.seoDescription || cat.description || '').trim()) {
      metaWarnings += 1;
      pushIssue({
        severity: 'warning',
        category: 'meta',
        entityType: 'category',
        entityId: cat.id,
        entityLabel: label,
        issue: 'Category description missing',
        details: `Category "/${cat.slug}" has no SEO description or intro copy.`,
        suggestion: 'Add a concise description for stronger category snippets.',
      });
    }
  });

  // Compute balanced score (0–100)
  const totalErrors = issues.filter((i) => i.severity === 'error').length;
  const totalWarnings = issues.filter((i) => i.severity === 'warning').length;
  const penalty = Math.min(100, totalErrors * 8 + Math.min(40, totalWarnings * 2));
  const score = Math.max(0, Math.round(100 - penalty));

  // Sort: errors first, then links -> meta -> alt
  const catRank = (c: SeoIssueCategory) => (c === 'links' ? 0 : c === 'meta' ? 1 : 2);
  issues.sort((a, b) => {
    if (a.severity !== b.severity) return a.severity === 'error' ? -1 : 1;
    return catRank(a.category) - catRank(b.category) || a.entityLabel.localeCompare(b.entityLabel);
  });

  // Sort article metrics lowest readability first so editors spot toughest copy quickly
  articleMetrics.sort((a, b) => a.readabilityScore - b.readabilityScore || a.title.localeCompare(b.title));
  const articlesWithWords = articleMetrics.filter((m) => m.wordCount > 0);
  const avgReadabilityScore =
    articlesWithWords.length > 0
      ? Math.round(
          articlesWithWords.reduce((sum, m) => sum + m.readabilityScore, 0) /
            articlesWithWords.length
        )
      : 0;
  const optimalDensityCount = articleMetrics.filter((m) => m.densityStatus === 'optimal').length;
  const lowDensityCount = articleMetrics.filter((m) => m.densityStatus === 'low').length;
  const highDensityCount = articleMetrics.filter((m) => m.densityStatus === 'high').length;
  const missingDensityCount = articleMetrics.filter((m) => m.densityStatus === 'missing').length;
  const autoDensityCount = articleMetrics.filter((m) => m.densityStatus === 'auto').length;

  // Overall letter grade (A+ through F) weighted by broken links (40%), missing meta descriptions (35%), and keyword density (25%)
  const linksWeight = 40;
  const metaDescWeight = 35;
  const keywordWeight = 25;

  const linksGradeScore = Math.max(0, Math.min(100, 100 - brokenLinks * 20 - redirectedLinks * 4));
  const metaDescGradeScore =
    metaDescChecked > 0
      ? Math.max(
          0,
          Math.min(
            100,
            Math.round(((metaDescChecked - missingMetaDescriptions) / metaDescChecked) * 100)
          )
        )
      : 100;

  const densityPointTotal = articleMetrics.reduce((sum, m) => {
    if (m.densityStatus === 'optimal') return sum + 100;
    if (m.densityStatus === 'auto') return sum + 80;
    if (m.densityStatus === 'low') return sum + 65;
    if (m.densityStatus === 'high') return sum + 45;
    return sum + 20;
  }, 0);
  const keywordGradeScore =
    articleMetrics.length > 0 ? Math.round(densityPointTotal / articleMetrics.length) : 100;

  const weightedGradeScore = Math.round(
    (linksGradeScore * linksWeight +
      metaDescGradeScore * metaDescWeight +
      keywordGradeScore * keywordWeight) /
      100
  );
  const { grade, label: gradeLabel } = scoreToLetterGrade(weightedGradeScore);

  const gradeSummary: SeoGradeSummary = {
    grade,
    score: weightedGradeScore,
    label: gradeLabel,
    missingMetaDescriptions,
    breakdown: {
      links: {
        score: linksGradeScore,
        weight: linksWeight,
        brokenLinks,
        redirectedLinks,
      },
      metaDescriptions: {
        score: metaDescGradeScore,
        weight: metaDescWeight,
        missingCount: missingMetaDescriptions,
        checkedCount: metaDescChecked,
      },
      keywordDensity: {
        score: keywordGradeScore,
        weight: keywordWeight,
        optimalCount: optimalDensityCount,
        lowCount: lowDensityCount,
        highCount: highDensityCount,
        missingCount: missingDensityCount,
        autoCount: autoDensityCount,
        evaluatedCount: articleMetrics.length,
      },
    },
  };

  return {
    score,
    gradeSummary,
    auditedAt: new Date().toISOString(),
    meta: {
      checkedPages: metaChecked,
      passedPages: metaPassed,
      errors: metaErrors,
      warnings: metaWarnings,
    },
    altText: {
      totalImages,
      withAlt,
      missingAlt: totalImages - withAlt,
      coveragePct: totalImages > 0 ? Math.round((withAlt / totalImages) * 100) : 100,
    },
    links: {
      totalInternalLinks,
      brokenLinks,
      redirectedLinks,
    },
    readability: {
      avgScore: avgReadabilityScore,
      avgLabel: getReadabilityLabel(avgReadabilityScore),
      optimalDensityCount,
      checkedArticles: articleMetrics.length,
    },
    articleMetrics,
    issues,
  };
}

function escapeCsvCell(value: string): string {
  const s = String(value ?? '');
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function exportSeoAuditCsv(issues: SeoAuditIssue[]): void {
  const header = ['Severity', 'Category', 'Type', 'Item', 'Issue', 'Details', 'Suggestion'].join(',');
  const body = issues.map((i) =>
    [i.severity, i.category, i.entityType, i.entityLabel, i.issue, i.details, i.suggestion]
      .map(escapeCsvCell)
      .join(',')
  );
  const blob = new Blob([[header, ...body].join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `softlifepicks-seo-health-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function exportArticleMetricsCsv(metrics: ArticleSeoContentMetric[]): void {
  const header = [
    'Article',
    'Words',
    'Sentences',
    'Avg Words / Sentence',
    'Readability Score',
    'Readability Level',
    'Keyword',
    'Source',
    'Occurrences',
    'Density (%)',
    'Density Status',
  ].join(',');
  const body = metrics.map((m) =>
    [
      m.title,
      String(m.wordCount),
      String(m.sentenceCount),
      String(m.avgWordsPerSentence),
      String(m.readabilityScore),
      m.readabilityLabel,
      m.primaryKeyword,
      m.keywordSource,
      String(m.keywordOccurrences),
      String(m.keywordDensityPct),
      m.densityStatus,
    ]
      .map(escapeCsvCell)
      .join(',')
  );
  const blob = new Blob([[header, ...body].join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `softlifepicks-seo-readability-keywords-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
