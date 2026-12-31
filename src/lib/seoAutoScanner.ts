import { isProductReviewArticle } from './articleKind';
import { getArticleUrl, slugify } from './seo';
import {
  DESKTOP_DESC_MAX_PX,
  DESKTOP_TITLE_MAX_PX,
  estimatePixelWidth,
  parseFocusKeywords,
} from './seoAdvancedTools';
import {
  checkExternalLinksOnServer,
  type ExternalLinkCheckResult,
} from './seoContentAudit';
import type {
  Article,
  Category,
  GlobalSettingsData,
  Product,
  PublicAuthor,
  RedirectRule,
} from '../types/cms';

export type ScanSeverity = 'error' | 'warning' | 'ok';

export interface MetaCheckItem {
  key: 'title' | 'description' | 'canonical' | 'og' | 'keyword' | 'alt' | 'indexing';
  label: string;
  status: ScanSeverity;
  detail: string;
}

export interface ArticleMetaScanResult {
  article: Article;
  url: string;
  score: number;
  titleValue: string;
  titleLen: number;
  titlePx: number;
  descValue: string;
  descLen: number;
  descPx: number;
  canonicalValue: string;
  primaryKeyword: string;
  checks: MetaCheckItem[];
  errorCount: number;
  warningCount: number;
  isDuplicateTitle: boolean;
  isDuplicateDesc: boolean;
}

export interface GlobalMetaCheckResult {
  label: string;
  status: ScanSeverity;
  detail: string;
  suggestion: string;
}

export type ScannedLinkKind = 'internal' | 'external';
export type ScannedLinkStatus =
  | 'ok'
  | 'broken'
  | 'draft-target'
  | 'redirect'
  | 'bot-blocked'
  | 'blocked'
  | 'unchecked';

export interface ScannedLinkEntry {
  id: string;
  kind: ScannedLinkKind;
  status: ScannedLinkStatus;
  href: string;
  sourceArticleId: string;
  sourceTitle: string;
  sourceUrl: string;
  fieldLabel: string;
  httpStatus: number | null;
  detail: string;
  finalUrl?: string;
}

export interface SeoAutoScanReport {
  scannedAt: string;
  externalCheckedAt: string | null;
  scope: 'published' | 'all';
  globalIssues: GlobalMetaCheckResult[];
  metaResults: ArticleMetaScanResult[];
  linkEntries: ScannedLinkEntry[];
  uniqueExternalUrls: string[];
  stats: {
    pagesChecked: number;
    pagesPassing: number;
    avgMetaScore: number;
    metaErrors: number;
    metaWarnings: number;
    internalLinksTotal: number;
    brokenInternalCount: number;
    draftTargetCount: number;
    redirectInternalCount: number;
    externalLinksTotal: number;
    externalCheckedCount: number;
    brokenExternalCount: number;
    botBlockedExternalCount: number;
  };
}

export interface CachedAutoScanState {
  externalResults: Record<string, ExternalLinkCheckResult>;
  externalCheckedAt: string | null;
  autoScanOnOpen: boolean;
}

const STORAGE_KEY = 'slp_seo_auto_scanner_v1';
const SITE_HOSTS = ['softlifepicks.com', 'localhost', '127.0.0.1'];
const STATIC_ROUTES = new Set([
  '/',
  '/blog',
  '/reviews',
  '/about',
  '/authors',
  '/search',
  '/contact',
  '/affiliate-disclosure',
  '/privacy-policy',
  '/terms-and-conditions',
  '/beauty',
  '/fashion',
  '/home-decor',
]);

export function loadAutoScanCache(): CachedAutoScanState {
  if (typeof window === 'undefined') {
    return { externalResults: {}, externalCheckedAt: null, autoScanOnOpen: true };
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return { externalResults: {}, externalCheckedAt: null, autoScanOnOpen: true };
    }
    const parsed = JSON.parse(raw) as Partial<CachedAutoScanState>;
    return {
      externalResults:
        parsed.externalResults && typeof parsed.externalResults === 'object'
          ? parsed.externalResults
          : {},
      externalCheckedAt:
        typeof parsed.externalCheckedAt === 'string' ? parsed.externalCheckedAt : null,
      autoScanOnOpen:
        typeof parsed.autoScanOnOpen === 'boolean' ? parsed.autoScanOnOpen : true,
    };
  } catch {
    return { externalResults: {}, externalCheckedAt: null, autoScanOnOpen: true };
  }
}

export function saveAutoScanCache(state: CachedAutoScanState): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage quota errors
  }
}

function normalizePath(raw: string): string {
  const withoutHash = raw.split('#')[0] || '';
  const withoutQuery = withoutHash.split('?')[0] || '';
  let path = withoutQuery.trim();
  if (!path.startsWith('/')) path = `/${path}`;
  if (path.length > 1) path = path.replace(/\/+$/, '');
  return path.toLowerCase() || '/';
}

function classifyHref(rawHref: string): { kind: 'ignore' | 'internal' | 'external'; normalized: string } {
  const trimmed = (rawHref || '').trim();
  if (
    !trimmed ||
    trimmed.startsWith('#') ||
    trimmed.startsWith('mailto:') ||
    trimmed.startsWith('tel:') ||
    trimmed.startsWith('javascript:') ||
    trimmed.startsWith('data:')
  ) {
    return { kind: 'ignore', normalized: trimmed };
  }

  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    const path = normalizePath(trimmed);
    if (path.startsWith('/uploads/') || path.startsWith('/assets/') || path.startsWith('/admin')) {
      return { kind: 'ignore', normalized: path };
    }
    return { kind: 'internal', normalized: path };
  }

  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      const host = parsed.hostname.toLowerCase();
      const isSiteHost = SITE_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));
      if (isSiteHost) {
        const path = normalizePath(parsed.pathname);
        if (path.startsWith('/uploads/') || path.startsWith('/assets/') || path.startsWith('/admin')) {
          return { kind: 'ignore', normalized: path };
        }
        return { kind: 'internal', normalized: path };
      }
      return { kind: 'external', normalized: trimmed };
    } catch {
      return { kind: 'external', normalized: trimmed };
    }
  }

  return { kind: 'ignore', normalized: trimmed };
}

function collectArticleHtmlSections(article: Article): Array<{ label: string; html: string }> {
  return [
    { label: 'Article Body', html: article.content || '' },
    { label: 'Summary', html: article.summary || '' },
    { label: 'Product Overview', html: article.productOverview || '' },
    { label: 'Design Quality', html: article.designQuality || '' },
    { label: 'Performance', html: article.performanceExperience || '' },
    { label: 'Who Should Buy', html: article.whoShouldBuy || '' },
    { label: 'Who Might Skip', html: article.whoMightSkip || '' },
    { label: 'Final Verdict', html: article.finalVerdict || '' },
  ].filter((s) => s.html.trim().length > 0);
}

function extractHrefsFromHtml(html: string): string[] {
  const hrefs: string[] = [];
  const regex = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(html)) !== null) {
    const val = (match[1] ?? match[2] ?? match[3] ?? '').trim();
    if (val) hrefs.push(val);
  }
  return hrefs;
}

function isValidUrlOrPath(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return true;
  if (/\s/.test(trimmed)) return false;
  if (trimmed.startsWith('/')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function buildRouteSets(
  articles: Article[],
  categories: Category[],
  authors: PublicAuthor[],
  redirects: RedirectRule[]
): {
  validPaths: Set<string>;
  draftPaths: Set<string>;
  redirectMap: Map<string, string>;
} {
  const validPaths = new Set<string>(STATIC_ROUTES);
  const draftPaths = new Set<string>();
  const redirectMap = new Map<string, string>();

  categories.forEach((cat) => {
    const main = slugify(cat.parentSlug || cat.slug || '');
    const sub = cat.parentSlug ? slugify(cat.slug || '') : '';
    if (main) validPaths.add(normalizePath(`/${main}`));
    if (main && sub) validPaths.add(normalizePath(`/${main}/${sub}`));
  });

  authors.forEach((author) => {
    const s = slugify(author.displayName || '');
    if (s) validPaths.add(normalizePath(`/authors/${s}`));
  });

  articles.forEach((art) => {
    const canonical = normalizePath(getArticleUrl(art));
    const reviewFallback = art.slug ? normalizePath(`/reviews/${art.slug}`) : '';
    if (art.status === 'published') {
      validPaths.add(canonical);
      if (reviewFallback) validPaths.add(reviewFallback);
    } else {
      draftPaths.add(canonical);
      if (reviewFallback) draftPaths.add(reviewFallback);
    }
  });

  redirects.forEach((rule) => {
    if (!rule.active || !rule.fromPath || !rule.toPath) return;
    redirectMap.set(normalizePath(rule.fromPath), rule.toPath.trim());
  });

  return { validPaths, draftPaths, redirectMap };
}

function evaluateGlobalMeta(settings: GlobalSettingsData): GlobalMetaCheckResult[] {
  const issues: GlobalMetaCheckResult[] = [];

  if (!settings.robotsAllowIndexing) {
    issues.push({
      label: 'Sitewide indexing is disabled',
      status: 'error',
      detail: 'robots.txt is currently blocking search engines from indexing public pages.',
      suggestion: 'Enable indexing in Redirects & Settings before launching campaigns.',
    });
  }

  const title = (settings.seoDefaultTitle || '').trim();
  if (!title) {
    issues.push({
      label: 'Default SEO Title missing',
      status: 'error',
      detail: 'Fallback <title> tag is empty for pages without custom titles.',
      suggestion: 'Add a 45–60 character default SEO title in Global Settings.',
    });
  } else if (title.length < 30 || title.length > 65) {
    issues.push({
      label: 'Default SEO Title length suboptimal',
      status: 'warning',
      detail: `Currently ${title.length} characters (recommended 35–60).`,
      suggestion: 'Trim or expand the default site title for clean SERP display.',
    });
  }

  const desc = (settings.seoDefaultDescription || '').trim();
  if (!desc) {
    issues.push({
      label: 'Default Meta Description missing',
      status: 'error',
      detail: 'Pages without custom descriptions fall back to an empty snippet.',
      suggestion: 'Add a 120–160 character default description in Global Settings.',
    });
  } else if (desc.length < 100 || desc.length > 165) {
    issues.push({
      label: 'Default Meta Description length suboptimal',
      status: 'warning',
      detail: `Currently ${desc.length} characters (recommended 120–160).`,
      suggestion: 'Adjust length to prevent search snippet truncation.',
    });
  }

  const ogImg = (settings.seoOgImage || '').trim();
  if (!ogImg) {
    issues.push({
      label: 'Default Open Graph image missing',
      status: 'warning',
      detail: 'Social shares on pages without featured images may render without a preview.',
      suggestion: 'Set a default 1200×630 OG image URL.',
    });
  } else if (!isValidUrlOrPath(ogImg)) {
    issues.push({
      label: 'Default Open Graph image URL invalid',
      status: 'error',
      detail: `"${ogImg}" is not a valid image URL or path.`,
      suggestion: 'Use a valid HTTPS URL or /assets/ path.',
    });
  }

  return issues;
}

export function runSeoAutoScan(input: {
  articles: Article[];
  categories: Category[];
  products: Product[];
  authors: PublicAuthor[];
  redirects: RedirectRule[];
  globalSettings: GlobalSettingsData;
  externalResults: Record<string, ExternalLinkCheckResult>;
  externalCheckedAt?: string | null;
  scope?: 'published' | 'all';
}): SeoAutoScanReport {
  const {
    articles,
    categories,
    products,
    authors,
    redirects,
    globalSettings,
    externalResults,
    externalCheckedAt = null,
    scope = 'published',
  } = input;

  const targetArticles =
    scope === 'published'
      ? articles.filter((a) => a.status === 'published')
      : articles;

  const globalIssues = evaluateGlobalMeta(globalSettings);
  const { validPaths, draftPaths, redirectMap } = buildRouteSets(
    articles,
    categories,
    authors,
    redirects
  );

  // Duplicate title & description maps across target articles
  const titleCounts = new Map<string, number>();
  const descCounts = new Map<string, number>();
  for (const art of targetArticles) {
    const t = (art.seoTitle || art.title || '').trim().toLowerCase();
    const d = (art.metaDescription || '').trim().toLowerCase();
    if (t) titleCounts.set(t, (titleCounts.get(t) || 0) + 1);
    if (d) descCounts.set(d, (descCounts.get(d) || 0) + 1);
  }

  const productById = new Map(products.map((p) => [p.id, p]));

  // 1. Meta-tag evaluation per article
  const metaResults: ArticleMetaScanResult[] = targetArticles.map((art) => {
    const titleValue = (art.seoTitle || art.title || '').trim();
    const titleLen = titleValue.length;
    const titlePx = estimatePixelWidth(titleValue, 'title');
    const descValue = (art.metaDescription || '').trim();
    const descLen = descValue.length;
    const descPx = estimatePixelWidth(descValue, 'description');
    const canonicalValue = (art.canonicalUrl || '').trim();
    const primaryKeyword = parseFocusKeywords(art.focusKeywords)[0] || '';
    const isDuplicateTitle = titleLen > 0 && (titleCounts.get(titleValue.toLowerCase()) || 0) > 1;
    const isDuplicateDesc = descLen > 0 && (descCounts.get(descValue.toLowerCase()) || 0) > 1;

    const checks: MetaCheckItem[] = [];

    // Title check
    if (titleLen === 0) {
      checks.push({ key: 'title', label: 'SEO Title', status: 'error', detail: 'Missing title tag' });
    } else if (isDuplicateTitle) {
      checks.push({ key: 'title', label: 'SEO Title', status: 'warning', detail: 'Duplicate title shared with another page' });
    } else if (titleLen < 25) {
      checks.push({ key: 'title', label: 'SEO Title', status: 'warning', detail: `Short (${titleLen} chars; aim for 40–60)` });
    } else if (titleLen > 65 || titlePx > DESKTOP_TITLE_MAX_PX) {
      checks.push({
        key: 'title',
        label: 'SEO Title',
        status: 'warning',
        detail: `May truncate (${titleLen} chars / ~${titlePx}px)`,
      });
    } else {
      checks.push({ key: 'title', label: 'SEO Title', status: 'ok', detail: `${titleLen} chars (~${titlePx}px)` });
    }

    // Meta Description check
    if (descLen === 0) {
      checks.push({ key: 'description', label: 'Meta Desc', status: 'error', detail: 'Missing meta description' });
    } else if (isDuplicateDesc) {
      checks.push({ key: 'description', label: 'Meta Desc', status: 'warning', detail: 'Duplicate meta description' });
    } else if (descLen < 105) {
      checks.push({ key: 'description', label: 'Meta Desc', status: 'warning', detail: `Too short (${descLen} chars; aim 120–160)` });
    } else if (descLen > 160 || descPx > DESKTOP_DESC_MAX_PX) {
      checks.push({
        key: 'description',
        label: 'Meta Desc',
        status: 'warning',
        detail: `May truncate (${descLen} chars / ~${descPx}px)`,
      });
    } else {
      checks.push({ key: 'description', label: 'Meta Desc', status: 'ok', detail: `${descLen} chars (~${descPx}px)` });
    }

    // Canonical URL check
    if (canonicalValue && !isValidUrlOrPath(canonicalValue)) {
      checks.push({ key: 'canonical', label: 'Canonical', status: 'error', detail: 'Invalid canonical URL format' });
    } else if (canonicalValue && canonicalValue.startsWith('http://')) {
      checks.push({ key: 'canonical', label: 'Canonical', status: 'warning', detail: 'Uses HTTP instead of HTTPS' });
    } else {
      checks.push({
        key: 'canonical',
        label: 'Canonical',
        status: 'ok',
        detail: canonicalValue ? 'Custom HTTPS/relative URL valid' : 'Auto canonical path',
      });
    }

    // Open Graph check
    const hasOgImage = Boolean((art.featuredImage || '').trim() || (globalSettings.seoOgImage || '').trim());
    const validOgImg = !art.featuredImage || isValidUrlOrPath(art.featuredImage);
    if (!validOgImg) {
      checks.push({ key: 'og', label: 'Open Graph', status: 'error', detail: 'Featured image URL is invalid' });
    } else if (!hasOgImage) {
      checks.push({ key: 'og', label: 'Open Graph', status: 'warning', detail: 'No OG or featured image available' });
    } else if (descLen === 0) {
      checks.push({ key: 'og', label: 'Open Graph', status: 'warning', detail: 'OG description missing (uses meta desc)' });
    } else {
      checks.push({ key: 'og', label: 'Open Graph', status: 'ok', detail: 'Title, description & image ready' });
    }

    // Focus Keyword check
    if (!primaryKeyword) {
      checks.push({ key: 'keyword', label: 'Keyword', status: 'warning', detail: 'No focus keyword set' });
    } else {
      const kw = primaryKeyword.toLowerCase();
      const inTitle = titleValue.toLowerCase().includes(kw);
      const inDesc = descValue.toLowerCase().includes(kw);
      if (inTitle && inDesc) {
        checks.push({ key: 'keyword', label: 'Keyword', status: 'ok', detail: `"${primaryKeyword}" in title & desc` });
      } else if (!inTitle && !inDesc) {
        checks.push({ key: 'keyword', label: 'Keyword', status: 'warning', detail: `"${primaryKeyword}" missing from title & desc` });
      } else {
        checks.push({
          key: 'keyword',
          label: 'Keyword',
          status: 'warning',
          detail: `"${primaryKeyword}" missing from ${!inTitle ? 'title' : 'meta desc'}`,
        });
      }
    }

    // Featured Image Alt check
    if ((art.featuredImage || '').trim() && !(art.featuredImageAlt || '').trim()) {
      checks.push({ key: 'alt', label: 'Image Alt', status: 'warning', detail: 'Featured image missing alt text' });
    } else {
      checks.push({ key: 'alt', label: 'Image Alt', status: 'ok', detail: 'Alt text present' });
    }

    // Robots / NoIndex check
    if (art.status === 'published' && art.noIndex) {
      checks.push({ key: 'indexing', label: 'Indexing', status: 'warning', detail: 'Published page is marked noindex' });
    } else {
      checks.push({ key: 'indexing', label: 'Indexing', status: 'ok', detail: art.noIndex ? 'Draft (noindex)' : 'Indexable' });
    }

    const errorCount = checks.filter((c) => c.status === 'error').length;
    const warningCount = checks.filter((c) => c.status === 'warning').length;
    const score = Math.max(0, Math.min(100, 100 - errorCount * 22 - warningCount * 8));

    return {
      article: art,
      url: getArticleUrl(art),
      score,
      titleValue,
      titleLen,
      titlePx,
      descValue,
      descLen,
      descPx,
      canonicalValue,
      primaryKeyword,
      checks,
      errorCount,
      warningCount,
      isDuplicateTitle,
      isDuplicateDesc,
    };
  });

  metaResults.sort((a, b) => a.score - b.score || b.errorCount - a.errorCount);

  // 2. Link extraction & scanning (internal + external)
  const linkEntries: ScannedLinkEntry[] = [];
  const uniqueExternalSet = new Set<string>();
  let seq = 0;

  for (const art of targetArticles) {
    const sourceUrl = getArticleUrl(art);
    const seenPerArticle = new Set<string>();

    const recordLink = (rawHref: string, fieldLabel: string) => {
      const classified = classifyHref(rawHref);
      if (classified.kind === 'ignore') return;
      const dedupeKey = `${classified.kind}::${classified.normalized}`;
      if (seenPerArticle.has(dedupeKey)) return;
      seenPerArticle.add(dedupeKey);
      seq += 1;

      if (classified.kind === 'internal') {
        const targetPath = classified.normalized;
        if (redirectMap.has(targetPath)) {
          linkEntries.push({
            id: `lnk-${seq}`,
            kind: 'internal',
            status: 'redirect',
            href: rawHref,
            sourceArticleId: art.id,
            sourceTitle: art.title || art.slug || art.id,
            sourceUrl,
            fieldLabel,
            httpStatus: 301,
            detail: `Hits redirect → ${redirectMap.get(targetPath)}`,
            finalUrl: redirectMap.get(targetPath),
          });
        } else if (!validPaths.has(targetPath)) {
          const isDraft = draftPaths.has(targetPath);
          linkEntries.push({
            id: `lnk-${seq}`,
            kind: 'internal',
            status: isDraft ? 'draft-target' : 'broken',
            href: rawHref,
            sourceArticleId: art.id,
            sourceTitle: art.title || art.slug || art.id,
            sourceUrl,
            fieldLabel,
            httpStatus: 404,
            detail: isDraft
              ? 'Points to an unpublished draft page'
              : 'Target route does not exist (404)',
          });
        } else {
          linkEntries.push({
            id: `lnk-${seq}`,
            kind: 'internal',
            status: 'ok',
            href: rawHref,
            sourceArticleId: art.id,
            sourceTitle: art.title || art.slug || art.id,
            sourceUrl,
            fieldLabel,
            httpStatus: 200,
            detail: 'Valid internal route',
          });
        }
      } else {
        uniqueExternalSet.add(classified.normalized);
        const checked = externalResults[classified.normalized];
        if (!checked) {
          linkEntries.push({
            id: `lnk-${seq}`,
            kind: 'external',
            status: 'unchecked',
            href: classified.normalized,
            sourceArticleId: art.id,
            sourceTitle: art.title || art.slug || art.id,
            sourceUrl,
            fieldLabel,
            httpStatus: null,
            detail: 'Click "Run Full Scan" to verify HTTP status',
          });
        } else {
          linkEntries.push({
            id: `lnk-${seq}`,
            kind: 'external',
            status: checked.status,
            href: classified.normalized,
            sourceArticleId: art.id,
            sourceTitle: art.title || art.slug || art.id,
            sourceUrl,
            fieldLabel,
            httpStatus: checked.httpStatus,
            detail: checked.detail,
            finalUrl: checked.finalUrl,
          });
        }
      }
    };

    for (const section of collectArticleHtmlSections(art)) {
      const hrefs = extractHrefsFromHtml(section.html);
      for (const href of hrefs) {
        recordLink(href, section.label);
      }
    }

    if (art.amazonUrl && art.amazonUrl.trim()) {
      recordLink(art.amazonUrl.trim(), 'Amazon / Affiliate URL');
    }

    if (isProductReviewArticle(art) && art.productId) {
      const prod = productById.get(art.productId);
      if (prod?.amazonUrl) {
        recordLink(prod.amazonUrl, 'Linked Product URL');
      }
    }
  }

  const statusOrder: Record<ScannedLinkStatus, number> = {
    broken: 0,
    'draft-target': 1,
    redirect: 2,
    blocked: 3,
    'bot-blocked': 4,
    unchecked: 5,
    ok: 6,
  };
  linkEntries.sort((a, b) => statusOrder[a.status] - statusOrder[b.status] || a.sourceTitle.localeCompare(b.sourceTitle));

  const uniqueExternalUrls = Array.from(uniqueExternalSet);
  const internalLinks = linkEntries.filter((l) => l.kind === 'internal');
  const externalLinks = linkEntries.filter((l) => l.kind === 'external');

  const avgMetaScore =
    metaResults.length > 0
      ? Math.round(metaResults.reduce((sum, r) => sum + r.score, 0) / metaResults.length)
      : 100;

  return {
    scannedAt: new Date().toISOString(),
    externalCheckedAt,
    scope,
    globalIssues,
    metaResults,
    linkEntries,
    uniqueExternalUrls,
    stats: {
      pagesChecked: metaResults.length,
      pagesPassing: metaResults.filter((r) => r.errorCount === 0 && r.warningCount === 0).length,
      avgMetaScore,
      metaErrors:
        metaResults.reduce((sum, r) => sum + r.errorCount, 0) +
        globalIssues.filter((g) => g.status === 'error').length,
      metaWarnings:
        metaResults.reduce((sum, r) => sum + r.warningCount, 0) +
        globalIssues.filter((g) => g.status === 'warning').length,
      internalLinksTotal: internalLinks.length,
      brokenInternalCount: internalLinks.filter((l) => l.status === 'broken').length,
      draftTargetCount: internalLinks.filter((l) => l.status === 'draft-target').length,
      redirectInternalCount: internalLinks.filter((l) => l.status === 'redirect').length,
      externalLinksTotal: externalLinks.length,
      externalCheckedCount: uniqueExternalUrls.filter((u) => Boolean(externalResults[u])).length,
      brokenExternalCount: externalLinks.filter((l) => l.status === 'broken').length,
      botBlockedExternalCount: externalLinks.filter((l) => l.status === 'bot-blocked').length,
    },
  };
}

export async function runExternalBrokenLinkProbe(
  urls: string[],
  onProgress?: (done: number, total: number) => void
): Promise<Record<string, ExternalLinkCheckResult>> {
  const results = await checkExternalLinksOnServer(urls, onProgress);
  const map: Record<string, ExternalLinkCheckResult> = {};
  for (const r of results) {
    map[r.url] = r;
  }
  return map;
}

export function exportAutoScanCsv(report: SeoAutoScanReport): void {
  const esc = (v: string | number | null | undefined) =>
    `"${String(v ?? '').replace(/"/g, '""')}"`;

  const lines: string[] = [
    ['Section', 'Status', 'Source / Page', 'URL / Target', 'Field / Check', 'Detail'].join(','),
  ];

  for (const g of report.globalIssues) {
    lines.push([esc('Global Meta'), esc(g.status), esc('Global Settings'), esc('/'), esc(g.label), esc(g.detail)].join(','));
  }

  for (const m of report.metaResults) {
    for (const c of m.checks) {
      if (c.status === 'ok') continue;
      lines.push(
        [esc('Meta Tag'), esc(c.status), esc(m.article.title), esc(m.url), esc(c.label), esc(c.detail)].join(',')
      );
    }
  }

  for (const l of report.linkEntries) {
    if (l.status === 'ok' || l.status === 'unchecked') continue;
    lines.push(
      [
        esc(l.kind === 'internal' ? 'Internal Link' : 'External Link'),
        esc(l.status),
        esc(l.sourceTitle),
        esc(l.href),
        esc(l.fieldLabel),
        esc(l.httpStatus ? `HTTP ${l.httpStatus} - ${l.detail}` : l.detail),
      ].join(',')
    );
  }

  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `seo-meta-and-link-scan-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
