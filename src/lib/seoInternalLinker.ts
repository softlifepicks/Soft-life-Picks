import { isProductReviewArticle } from './articleKind';
import { getArticleUrl } from './seo';
import { parseFocusKeywords, stripHtmlPlain } from './seoAdvancedTools';
import type { Article } from '../types/cms';

export type LinkInsertionMode = 'inline' | 'related_block';

export interface InternalLinkSuggestion {
  id: string;
  sourceArticle: Article;
  targetArticle: Article;
  targetUrl: string;
  relevanceScore: number; // 0-100
  mode: LinkInsertionMode;
  anchorText: string;
  contextSnippet: string;
  reasons: string[];
  targetIsOrphan: boolean;
  targetIncomingCount: number;
}

export interface PageLinkStats {
  article: Article;
  url: string;
  isReview: boolean;
  outgoingCount: number;
  incomingCount: number;
}

export interface InternalLinkAnalysis {
  suggestions: InternalLinkSuggestion[];
  pageStats: PageLinkStats[];
  orphanArticles: PageLinkStats[];
  totalExistingLinks: number;
  avgOutgoingLinks: number;
  totalOpportunities: number;
}

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'your', 'our', 'are', 'you',
  'will', 'was', 'were', 'has', 'have', 'had', 'not', 'but', 'all', 'can', 'her',
  'his', 'they', 'their', 'about', 'into', 'more', 'very', 'just', 'like', 'also',
  'really', 'does', 'what', 'why', 'how', 'when', 'where', 'best', 'review', 'reviews',
  'guide', 'tips', 'daily', 'everyday', 'women', 'soft', 'life', 'picks', 'worth',
]);

function tokenize(raw: string): Set<string> {
  const words = (raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w));
  return new Set(words);
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function normalizeInternalPath(href: string): string {
  const raw = (href || '').trim();
  if (!raw || raw.startsWith('#') || raw.startsWith('mailto:') || raw.startsWith('tel:')) {
    return '';
  }
  try {
    if (raw.startsWith('/') && !raw.startsWith('//')) {
      const clean = raw.split('?')[0].split('#')[0];
      return clean.length > 1 ? clean.replace(/\/+$/, '') : '/';
    }
    const parsed = new URL(raw);
    const host = parsed.hostname.toLowerCase();
    if (host.includes('softlifepicks.com')) {
      const clean = parsed.pathname.split('?')[0].split('#')[0];
      return clean.length > 1 ? clean.replace(/\/+$/, '') : '/';
    }
  } catch {
    return '';
  }
  return '';
}

function extractInternalLinks(article: Article): Set<string> {
  const combinedHtml = [
    article.content,
    article.summary,
    article.productOverview,
    article.designQuality,
    article.performanceExperience,
    article.whoShouldBuy,
    article.whoMightSkip,
    article.finalVerdict,
  ]
    .filter(Boolean)
    .join('\n');

  const found = new Set<string>();
  const hrefRegex = /href\s*=\s*["']([^"']+)["']/gi;
  let match: RegExpExecArray | null;
  while ((match = hrefRegex.exec(combinedHtml)) !== null) {
    const norm = normalizeInternalPath(match[1]);
    if (norm) found.add(norm);
  }
  return found;
}

/**
 * Finds a natural anchor phrase inside source article body text
 * that is NOT already inside an existing <a> link or heading.
 */
function findInlineAnchorMatch(
  contentHtml: string,
  candidates: string[]
): { anchorText: string; contextSnippet: string } | null {
  if (!contentHtml) return null;

  // Strip <a>...</a>, <h1>-<h6>...</h6>, <script>, <style> before searching
  const safeSearchable = contentHtml
    .replace(/<a\b[^>]*>[\s\S]*?<\/a>/gi, ' ')
    .replace(/<h[1-6]\b[^>]*>[\s\S]*?<\/h[1-6]>/gi, ' ')
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ');
  const plain = stripHtmlPlain(safeSearchable);
  if (!plain) return null;

  const sorted = [...candidates]
    .map((c) => c.trim())
    .filter((c) => c.length >= 4 && c.length <= 70)
    .sort((a, b) => b.length - a.length);

  for (const phrase of sorted) {
    const regex = new RegExp(`\\b(${escapeRegExp(phrase)})\\b`, 'i');
    const m = regex.exec(plain);
    if (m && m.index !== undefined) {
      const start = Math.max(0, m.index - 45);
      const end = Math.min(plain.length, m.index + m[0].length + 45);
      const snippet = `${start > 0 ? '…' : ''}${plain.slice(start, end).trim()}${
        end < plain.length ? '…' : ''
      }`;
      return { anchorText: m[0], contextSnippet: snippet };
    }
  }
  return null;
}

/**
 * Safely inserts an internal link into article HTML either inline (inside plain
 * paragraph text, skipping existing <a> tags, headings, and HTML attributes)
 * or as a tasteful Related Review paragraph at the end of the article.
 */
export function insertInternalLinkIntoHtml(
  html: string,
  targetUrl: string,
  anchorText: string,
  mode: LinkInsertionMode
): { nextHtml: string; appliedMode: LinkInsertionMode } {
  const safeUrl = targetUrl.startsWith('/') ? targetUrl : `/${targetUrl.replace(/^\/+/, '')}`;
  const current = (html || '').trim() || '<p></p>';

  // Guard against duplicate target link
  if (current.includes(`href="${safeUrl}"`) || current.includes(`href='${safeUrl}'`)) {
    return { nextHtml: current, appliedMode: mode };
  }

  if (mode === 'inline' && anchorText.trim()) {
    let inserted = false;
    const regex = new RegExp(`\\b(${escapeRegExp(anchorText.trim())})\\b`, 'i');
    let insideAnchor = false;
    let insideHeading = false;

    const tokens = current.split(/(<[^>]+>)/g);
    const updated = tokens
      .map((tok) => {
        if (tok.startsWith('<')) {
          if (/^<a\b/i.test(tok)) insideAnchor = true;
          else if (/^<\/a>/i.test(tok)) insideAnchor = false;
          else if (/^<h[1-6]\b/i.test(tok)) insideHeading = true;
          else if (/^<\/h[1-6]>/i.test(tok)) insideHeading = false;
          return tok;
        }
        if (!inserted && !insideAnchor && !insideHeading && regex.test(tok)) {
          inserted = true;
          return tok.replace(
            regex,
            `<a href="${escapeHtml(safeUrl)}">$1</a>`
          );
        }
        return tok;
      })
      .join('');

    if (inserted) {
      return { nextHtml: updated, appliedMode: 'inline' };
    }
  }

  const block = `<p><strong>Related review:</strong> <a href="${escapeHtml(
    safeUrl
  )}">${escapeHtml(anchorText.trim())}</a></p>`;
  return {
    nextHtml: `${current}\n${block}`,
    appliedMode: 'related_block',
  };
}

export function analyzeInternalLinkOpportunities(
  articles: Article[]
): InternalLinkAnalysis {
  const published = articles.filter((a) => a.status === 'published' && !a.noIndex);
  const urlById = new Map<string, string>();
  const idByUrl = new Map<string, string>();

  for (const art of published) {
    const url = normalizeInternalPath(getArticleUrl(art));
    urlById.set(art.id, url);
    if (url) idByUrl.set(url, art.id);
  }

  const outgoingById = new Map<string, Set<string>>();
  const incomingCounts = new Map<string, number>();
  let totalExistingLinks = 0;

  for (const art of published) {
    const links = extractInternalLinks(art);
    const matchedTargets = new Set<string>();
    for (const href of links) {
      const targetId = idByUrl.get(href);
      if (targetId && targetId !== art.id) {
        matchedTargets.add(targetId);
        incomingCounts.set(targetId, (incomingCounts.get(targetId) || 0) + 1);
        totalExistingLinks += 1;
      }
    }
    outgoingById.set(art.id, matchedTargets);
  }

  const pageStats: PageLinkStats[] = published.map((art) => ({
    article: art,
    url: urlById.get(art.id) || getArticleUrl(art),
    isReview: isProductReviewArticle(art),
    outgoingCount: outgoingById.get(art.id)?.size || 0,
    incomingCount: incomingCounts.get(art.id) || 0,
  }));

  const orphanArticles = pageStats
    .filter((p) => p.incomingCount === 0)
    .sort((a, b) => Number(b.isReview) - Number(a.isReview));

  const suggestions: InternalLinkSuggestion[] = [];

  for (const source of published) {
    const existingTargets = outgoingById.get(source.id) || new Set<string>();
    const sourceTokens = tokenize(
      `${source.title} ${source.focusKeywords || ''} ${(source.tags || []).join(' ')} ${
        source.shortDescription
      }`
    );
    const sourceTags = new Set((source.tags || []).map((t) => t.trim().toLowerCase()));
    const sourceKws = parseFocusKeywords(source.focusKeywords);
    const candidatesForSource: InternalLinkSuggestion[] = [];

    for (const target of published) {
      if (target.id === source.id) continue;
      if (existingTargets.has(target.id)) continue;

      const targetUrl = urlById.get(target.id) || getArticleUrl(target);
      const targetIsReview = isProductReviewArticle(target);
      const targetIncoming = incomingCounts.get(target.id) || 0;
      const targetIsOrphan = targetIncoming === 0;
      const reasons: string[] = [];
      let score = 0;

      if (source.categorySlug && source.categorySlug === target.categorySlug) {
        score += 22;
        reasons.push(`Same category (${source.categorySlug.replace(/-/g, ' ')})`);
      }
      if (
        source.subcategorySlug &&
        source.categorySlug === target.categorySlug &&
        source.subcategorySlug === target.subcategorySlug
      ) {
        score += 18;
        reasons.push(`Same subcategory (${source.subcategorySlug.replace(/-/g, ' ')})`);
      }

      const targetTags = (target.tags || []).map((t) => t.trim().toLowerCase());
      const sharedTags = targetTags.filter((t) => t && sourceTags.has(t));
      if (sharedTags.length > 0) {
        score += Math.min(24, sharedTags.length * 10);
        reasons.push(`Shared tag${sharedTags.length > 1 ? 's' : ''}: ${sharedTags.slice(0, 2).join(', ')}`);
      }

      const targetKws = parseFocusKeywords(target.focusKeywords);
      const sharedKws = targetKws.filter((k) => sourceKws.includes(k));
      if (sharedKws.length > 0) {
        score += 18;
        reasons.push(`Related keyword: "${sharedKws[0]}"`);
      }

      const targetTokens = tokenize(
        `${target.title} ${target.productName || ''} ${target.focusKeywords || ''}`
      );
      const overlap = [...sourceTokens].filter((t) => targetTokens.has(t));
      if (overlap.length > 0) {
        score += Math.min(22, overlap.length * 6);
        if (sharedTags.length === 0 && sharedKws.length === 0) {
          reasons.push(`Topic overlap: ${overlap.slice(0, 3).join(', ')}`);
        }
      }

      // Skip unrelated pairs
      if (score < 22) continue;

      if (targetIsReview) {
        score += 10;
        reasons.push('Product review pick');
      }
      if (targetIsOrphan) {
        score += 10;
        reasons.push('Rescues orphan page (0 incoming links)');
      }

      const anchorCandidates = [
        target.productName || '',
        ...targetKws,
        target.title.replace(/\s*[-–|:]\s*.*$/, '').trim(),
      ].filter(Boolean);

      const inlineMatch = findInlineAnchorMatch(source.content || '', anchorCandidates);
      const mode: LinkInsertionMode = inlineMatch ? 'inline' : 'related_block';
      const anchorText = inlineMatch
        ? inlineMatch.anchorText
        : target.productName
        ? `${target.productName} Review`
        : target.title;
      const contextSnippet = inlineMatch
        ? inlineMatch.contextSnippet
        : `Append clean link block: "Related review: ${anchorText}"`;

      candidatesForSource.push({
        id: `${source.id}->${target.id}`,
        sourceArticle: source,
        targetArticle: target,
        targetUrl,
        relevanceScore: Math.min(99, Math.round(score)),
        mode,
        anchorText,
        contextSnippet,
        reasons: reasons.slice(0, 3),
        targetIsOrphan,
        targetIncomingCount: targetIncoming,
      });
    }

    // Keep top 4 strongest suggestions per source article to avoid noise
    candidatesForSource
      .sort((a, b) => b.relevanceScore - a.relevanceScore)
      .slice(0, 4)
      .forEach((s) => suggestions.push(s));
  }

  suggestions.sort((a, b) => {
    if (a.targetIsOrphan !== b.targetIsOrphan) return a.targetIsOrphan ? -1 : 1;
    if (a.mode !== b.mode) return a.mode === 'inline' ? -1 : 1;
    return b.relevanceScore - a.relevanceScore;
  });

  const avgOutgoingLinks =
    published.length > 0
      ? Number((totalExistingLinks / published.length).toFixed(1))
      : 0;

  return {
    suggestions,
    pageStats: pageStats.sort((a, b) => a.incomingCount - b.incomingCount),
    orphanArticles,
    totalExistingLinks,
    avgOutgoingLinks,
    totalOpportunities: suggestions.length,
  };
}
