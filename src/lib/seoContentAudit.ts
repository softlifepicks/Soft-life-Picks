import { isProductReviewArticle } from './articleKind';
import { auth } from './firebase';
import { formatSlugLabel, getArticleUrl } from './seo';
import { countArticleWords } from './seoAdvancedTools';
import type { Article } from '../types/cms';

export type ThinContentStatus = 'critical' | 'warning' | 'ok';

export type ExternalLinkStatus = 'unchecked' | 'ok' | 'broken' | 'bot-blocked' | 'blocked';

export interface ExternalLinkCheckResult {
  url: string;
  status: Exclude<ExternalLinkStatus, 'unchecked'>;
  httpStatus: number | null;
  detail: string;
  finalUrl?: string;
}

export interface MissingAltIssue {
  source: 'featured' | 'inline';
  imageUrl: string;
  fieldLabel: string;
}

export interface ArticleContentAuditRow {
  article: Article;
  url: string;
  categoryLabel: string;
  isReview: boolean;
  wordCount: number;
  thinStatus: ThinContentStatus;
  missingAltIssues: MissingAltIssue[];
  externalUrls: string[];
  brokenUrls: string[];
  botBlockedUrls: string[];
  uncheckedUrls: string[];
  issueCount: number;
}

const SITE_HOST_HINTS = ['softlifepicks.com', 'localhost', '127.0.0.1'];

function isExternalHttpUrl(raw: string): boolean {
  const trimmed = (raw || '').trim();
  if (!/^https?:\/\//i.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    return !SITE_HOST_HINTS.some((hint) => host === hint || host.endsWith(`.${hint}`));
  } catch {
    return false;
  }
}

function collectHtmlSections(article: Article): Array<{ label: string; html: string }> {
  return [
    { label: 'Main Content', html: article.content || '' },
    { label: 'Summary', html: article.summary || '' },
    { label: 'Product Overview', html: article.productOverview || '' },
    { label: 'Design Quality', html: article.designQuality || '' },
    { label: 'Performance', html: article.performanceExperience || '' },
    { label: 'Who Should Buy', html: article.whoShouldBuy || '' },
    { label: 'Who Might Skip', html: article.whoMightSkip || '' },
    { label: 'Final Verdict', html: article.finalVerdict || '' },
  ].filter((s) => s.html.trim().length > 0);
}

export function extractMissingAltIssues(article: Article): MissingAltIssue[] {
  const issues: MissingAltIssue[] = [];

  if ((article.featuredImage || '').trim() && !(article.featuredImageAlt || '').trim()) {
    issues.push({
      source: 'featured',
      imageUrl: (article.featuredImage || '').trim(),
      fieldLabel: 'Featured image',
    });
  }

  const imgTagRegex = /<img\b[^>]*>/gi;
  const srcRegex = /\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i;
  const altRegex = /\balt\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i;

  for (const section of collectHtmlSections(article)) {
    const matches = section.html.match(imgTagRegex) || [];
    for (const tag of matches) {
      const altMatch = altRegex.exec(tag);
      const altVal = (altMatch?.[1] ?? altMatch?.[2] ?? altMatch?.[3] ?? '').trim();
      if (!altVal) {
        const srcMatch = srcRegex.exec(tag);
        const srcVal = (srcMatch?.[1] ?? srcMatch?.[2] ?? srcMatch?.[3] ?? '').trim();
        issues.push({
          source: 'inline',
          imageUrl: srcVal || '(embedded image)',
          fieldLabel: section.label,
        });
      }
    }
  }

  return issues;
}

export function extractExternalUrls(article: Article): string[] {
  const found = new Set<string>();

  if (article.amazonUrl && isExternalHttpUrl(article.amazonUrl)) {
    found.add(article.amazonUrl.trim());
  }

  const hrefRegex = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;
  for (const section of collectHtmlSections(article)) {
    let match: RegExpExecArray | null;
    while ((match = hrefRegex.exec(section.html)) !== null) {
      const candidate = (match[1] || match[2] || '').trim();
      if (isExternalHttpUrl(candidate)) {
        found.add(candidate);
      }
    }
  }

  return Array.from(found);
}

export function runContentAudit(
  articles: Article[],
  linkResults: Map<string, ExternalLinkCheckResult>,
  options: { reviewsOnly?: boolean } = {}
): {
  rows: ArticleContentAuditRow[];
  uniqueExternalUrls: string[];
  thinCount: number;
  criticalThinCount: number;
  missingAltArticleCount: number;
  totalMissingAlts: number;
  brokenLinkCount: number;
  botBlockedLinkCount: number;
  articlesWithBrokenLinks: number;
} {
  const { reviewsOnly = true } = options;

  const target = articles.filter((art) => {
    if (art.status !== 'published') return false;
    if (reviewsOnly && !isProductReviewArticle(art)) return false;
    return true;
  });

  const allExternal = new Set<string>();
  const rows: ArticleContentAuditRow[] = target.map((article) => {
    const wordCount = countArticleWords(article);
    const thinStatus: ThinContentStatus =
      wordCount < 300 ? 'critical' : wordCount < 600 ? 'warning' : 'ok';
    const missingAltIssues = extractMissingAltIssues(article);
    const externalUrls = extractExternalUrls(article);
    externalUrls.forEach((u) => allExternal.add(u));

    const brokenUrls: string[] = [];
    const botBlockedUrls: string[] = [];
    const uncheckedUrls: string[] = [];

    for (const url of externalUrls) {
      const checked = linkResults.get(url);
      if (!checked) uncheckedUrls.push(url);
      else if (checked.status === 'broken') brokenUrls.push(url);
      else if (checked.status === 'bot-blocked') botBlockedUrls.push(url);
    }

    const issueCount =
      (thinStatus !== 'ok' ? 1 : 0) + missingAltIssues.length + brokenUrls.length;

    return {
      article,
      url: getArticleUrl(article),
      categoryLabel: article.categorySlug ? formatSlugLabel(article.categorySlug) : 'Uncategorized',
      isReview: isProductReviewArticle(article),
      wordCount,
      thinStatus,
      missingAltIssues,
      externalUrls,
      brokenUrls,
      botBlockedUrls,
      uncheckedUrls,
      issueCount,
    };
  });

  rows.sort((a, b) => {
    if (b.issueCount !== a.issueCount) return b.issueCount - a.issueCount;
    return a.wordCount - b.wordCount;
  });

  const uniqueExternalUrls = Array.from(allExternal);
  let brokenLinkCount = 0;
  let botBlockedLinkCount = 0;
  for (const url of uniqueExternalUrls) {
    const res = linkResults.get(url);
    if (res?.status === 'broken') brokenLinkCount += 1;
    if (res?.status === 'bot-blocked') botBlockedLinkCount += 1;
  }

  return {
    rows,
    uniqueExternalUrls,
    thinCount: rows.filter((r) => r.thinStatus !== 'ok').length,
    criticalThinCount: rows.filter((r) => r.thinStatus === 'critical').length,
    missingAltArticleCount: rows.filter((r) => r.missingAltIssues.length > 0).length,
    totalMissingAlts: rows.reduce((sum, r) => sum + r.missingAltIssues.length, 0),
    brokenLinkCount,
    botBlockedLinkCount,
    articlesWithBrokenLinks: rows.filter((r) => r.brokenUrls.length > 0).length,
  };
}

export async function checkExternalLinksOnServer(
  urls: string[],
  onBatchProgress?: (done: number, total: number) => void
): Promise<ExternalLinkCheckResult[]> {
  const token = await auth.currentUser?.getIdToken().catch(() => null);
  if (!token) {
    throw new Error('Sign in with an editor or admin account to scan external links.');
  }

  const unique = Array.from(new Set(urls.filter(isExternalHttpUrl)));
  if (unique.length === 0) return [];

  const allResults: ExternalLinkCheckResult[] = [];
  const batchSize = 35;

  for (let i = 0; i < unique.length; i += batchSize) {
    const batch = unique.slice(i, i + batchSize);
    const resp = await fetch('/api/seo/content-audit/check-links', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ urls: batch }),
    });

    const data = (await resp.json().catch(() => ({}))) as {
      error?: string;
      results?: ExternalLinkCheckResult[];
    };

    if (!resp.ok) {
      throw new Error(data.error || `External link check failed (HTTP ${resp.status}).`);
    }

    if (Array.isArray(data.results)) {
      allResults.push(...data.results);
    }

    onBatchProgress?.(Math.min(i + batch.length, unique.length), unique.length);
  }

  return allResults;
}

export function exportContentAuditCsv(
  rows: ArticleContentAuditRow[],
  linkResults: Map<string, ExternalLinkCheckResult>
): string {
  const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
  const header = [
    'Title',
    'URL',
    'Category',
    'Type',
    'Word Count',
    'Content Depth',
    'Missing Alt Count',
    'External Links Total',
    'Broken External Links',
    'Bot-Blocked Links',
    'Broken URL Details',
  ].join(',');

  const lines = rows.map((r) => {
    const brokenDetail = r.brokenUrls
      .map((u) => `${u} (${linkResults.get(u)?.detail || 'Broken'})`)
      .join(' | ');
    return [
      esc(r.article.title),
      esc(r.url),
      esc(r.categoryLabel),
      esc(r.isReview ? 'Review' : 'Guide'),
      r.wordCount,
      esc(r.thinStatus === 'critical' ? 'Very Thin (<300w)' : r.thinStatus === 'warning' ? 'Short (300-599w)' : 'Solid (600+w)'),
      r.missingAltIssues.length,
      r.externalUrls.length,
      r.brokenUrls.length,
      r.botBlockedUrls.length,
      esc(brokenDetail),
    ].join(',');
  });

  return [header, ...lines].join('\n');
}
