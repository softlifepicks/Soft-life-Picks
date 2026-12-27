import { isProductReviewArticle } from './articleKind';
import { formatSlugLabel } from './seo';
import { parseFocusKeywords, stripHtmlPlain } from './seoAdvancedTools';
import type { Article } from '../types/cms';

export type DensityStatus = 'optimal' | 'low' | 'high' | 'missing';

export const OPTIMAL_DENSITY_MIN = 0.8;
export const OPTIMAL_DENSITY_MAX = 2.5;

const DENSITY_STOP_WORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'been', 'being', 'but', 'by',
  'can', 'could', 'did', 'do', 'does', 'done', 'down', 'during', 'each', 'even',
  'for', 'from', 'get', 'gets', 'getting', 'got', 'had', 'has', 'have', 'he',
  'her', 'here', 'hers', 'him', 'his', 'how', 'i', 'if', 'in', 'into', 'is',
  'it', 'its', 'just', 'like', 'make', 'makes', 'may', 'me', 'more', 'most',
  'much', 'my', 'new', 'no', 'not', 'now', 'of', 'off', 'on', 'once', 'one',
  'only', 'or', 'other', 'our', 'out', 'over', 'own', 'really', 'same', 'see',
  'she', 'should', 'so', 'some', 'still', 'such', 'take', 'than', 'that', 'the',
  'their', 'them', 'then', 'there', 'these', 'they', 'this', 'those', 'through',
  'to', 'too', 'up', 'us', 'use', 'used', 'using', 'very', 'want', 'was', 'way',
  'we', 'well', 'were', 'what', 'when', 'where', 'which', 'while', 'who', 'why',
  'will', 'with', 'without', 'would', 'you', 'your', 'yours', 'also', 'about',
  'after', 'again', 'all', 'always', 'any', 'back', 'because', 'before', 'best',
  'better', 'between', 'both', 'feel', 'feels', 'find', 'first', 'good', 'great',
  'keep', 'keeps', 'know', 'last', 'little', 'long', 'look', 'looks', 'made',
  'many', 'might', 'need', 'needs', 'never', 'next', 'often', 'part', 'people',
  'put', 'quite', 'right', 'said', 'say', 'since', 'something', 'sure', 'things',
  'think', 'time', 'try', 'two', 'under', 'until', 'work', 'works', 'year',
  'years', 'day', 'days', 'every', 'ever', 'gives', 'give', 'helps', 'help',
  'going', 'makes', 'made', 'around', 'doesn', 'don', 'isn', 'won', 'wasn',
  've', 'll', 're', 'didn', 'haven', 'aren', 'couldn', 'wouldn', 'shouldn',
  'product', 'review', 'reviews', 'read', 'check', 'soft', 'life', 'picks',
]);

export interface SecondaryKeywordStat {
  keyword: string;
  occurrences: number;
  density: number;
}

export interface ArticleDensityRow {
  article: Article;
  shortTitle: string;
  categoryLabel: string;
  isReview: boolean;
  wordCount: number;
  primaryKeyword: string;
  focusKeywords: string[];
  occurrences: number;
  density: number; // percentage, e.g. 1.45
  densityScore: number; // 0-100 composite quality score
  status: DensityStatus;
  inTitle: boolean;
  inMeta: boolean;
  inIntro: boolean;
  secondaryKeywords: SecondaryKeywordStat[];
}

export interface KeywordDistributionDatum {
  keyword: string;
  shortKeyword: string;
  primaryCount: number;
  secondaryCount: number;
  totalCount: number;
  avgDensity: number;
  avgScore: number;
  articleIds: string[];
}

export interface OrganicTermDatum {
  term: string;
  count: number;
  articleCount: number;
  avgDensity: number;
}

export interface CategoryDensityDatum {
  categorySlug: string;
  categoryLabel: string;
  reviewCount: number;
  avgDensity: number;
  avgScore: number;
  optimalCount: number;
}

export interface DensityStatusBucket {
  status: DensityStatus;
  label: string;
  count: number;
  color: string;
}

export interface KeywordDensityReport {
  rows: ArticleDensityRow[];
  focusDistribution: KeywordDistributionDatum[];
  organicTerms: OrganicTermDatum[];
  categoryDistribution: CategoryDensityDatum[];
  statusBuckets: DensityStatusBucket[];
  avgDensity: number;
  avgDensityScore: number;
  optimalCount: number;
  lowCount: number;
  highCount: number;
  missingCount: number;
  uniqueFocusKeywords: number;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function truncateLabel(value: string, max = 26): string {
  const clean = (value || '').trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max - 1).trim()}…`;
}

function collectBodyText(article: Article): string {
  const parts = [
    article.summary,
    article.productOverview,
    article.designQuality,
    article.performanceExperience,
    article.whoShouldBuy,
    article.whoMightSkip,
    article.finalVerdict,
    article.content,
    ...(article.pros || []),
    ...(article.cons || []),
    ...(article.faqs || []).flatMap((f) => [f.question, f.answer]),
  ];
  return parts.map((p) => stripHtmlPlain(p)).filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
}

export function countKeywordOccurrences(haystack: string, keyword: string): number {
  const cleanText = (haystack || '').toLowerCase();
  const cleanKw = (keyword || '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (!cleanText || !cleanKw) return 0;
  const pattern = escapeRegExp(cleanKw).replace(/\\ /g, '\\s+');
  const regex = new RegExp(`(?<![a-z0-9])${pattern}(?![a-z0-9])`, 'gi');
  const matches = cleanText.match(regex);
  return matches ? matches.length : 0;
}

function calculateDensityPercent(occurrences: number, phrase: string, wordCount: number): number {
  if (wordCount <= 0 || occurrences <= 0) return 0;
  const phraseWords = phrase.trim().split(/\s+/).filter(Boolean).length || 1;
  return Math.round(((occurrences * phraseWords) / wordCount) * 10000) / 100;
}

function classifyDensity(density: number, hasKeyword: boolean): DensityStatus {
  if (!hasKeyword || density === 0) return 'missing';
  if (density < OPTIMAL_DENSITY_MIN) return 'low';
  if (density > OPTIMAL_DENSITY_MAX) return 'high';
  return 'optimal';
}

function computeDensityScore(
  density: number,
  hasKeyword: boolean,
  inTitle: boolean,
  inMeta: boolean,
  inIntro: boolean,
  wordCount: number
): number {
  if (!hasKeyword || wordCount === 0) return 0;

  // Up to 55 points for staying inside the 0.8% - 2.5% sweet spot
  let densityPts = 0;
  if (density >= OPTIMAL_DENSITY_MIN && density <= OPTIMAL_DENSITY_MAX) {
    densityPts = 55;
  } else if (density > 0 && density < OPTIMAL_DENSITY_MIN) {
    densityPts = Math.round(18 + (density / OPTIMAL_DENSITY_MIN) * 32);
  } else if (density > OPTIMAL_DENSITY_MAX) {
    const excess = density - OPTIMAL_DENSITY_MAX;
    densityPts = Math.max(8, Math.round(52 - excess * 14));
  }

  // Up to 35 points for strategic placement
  const placementPts = (inTitle ? 15 : 0) + (inMeta ? 10 : 0) + (inIntro ? 10 : 0);

  // Up to 10 points for sufficient content length so density is meaningful
  const lengthPts = wordCount >= 600 ? 10 : wordCount >= 300 ? 6 : wordCount >= 120 ? 3 : 0;

  return Math.max(0, Math.min(100, densityPts + placementPts + lengthPts));
}

function tokenizeOrganicWords(text: string): string[] {
  return (text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .map((w) => w.replace(/^-+|-+$/g, ''))
    .filter((w) => w.length >= 3 && !/^\d+$/.test(w) && !DENSITY_STOP_WORDS.has(w));
}

export interface AnalyzeKeywordDensityOptions {
  reviewsOnly?: boolean;
  categorySlug?: string;
}

export function analyzeKeywordDensity(
  articles: Article[],
  options: AnalyzeKeywordDensityOptions = {}
): KeywordDensityReport {
  const { reviewsOnly = true, categorySlug = 'all' } = options;

  const targetArticles = articles.filter((art) => {
    if (art.status !== 'published') return false;
    if (reviewsOnly && !isProductReviewArticle(art)) return false;
    if (categorySlug !== 'all' && art.categorySlug !== categorySlug) return false;
    return true;
  });

  const rows: ArticleDensityRow[] = [];
  const focusAcc = new Map<
    string,
    {
      keyword: string;
      primaryCount: number;
      secondaryCount: number;
      densitySum: number;
      scoreSum: number;
      densityEntries: number;
      articleIds: string[];
    }
  >();

  const organicAcc = new Map<
    string,
    { count: number; articleIds: Set<string>; densitySum: number }
  >();

  const categoryAcc = new Map<
    string,
    {
      categoryLabel: string;
      reviewCount: number;
      densitySum: number;
      scoreSum: number;
      optimalCount: number;
    }
  >();

  for (const article of targetArticles) {
    const bodyText = collectBodyText(article);
    const words = bodyText ? bodyText.split(/\s+/).filter(Boolean) : [];
    const wordCount = words.length;
    const introText = words.slice(0, 110).join(' ');
    const titleText = (article.seoTitle || article.title || '').trim();
    const metaText = (article.metaDescription || article.shortDescription || '').trim();
    const focusKeywords = parseFocusKeywords(article.focusKeywords);
    const primaryKeyword = focusKeywords[0] || '';
    const hasKeyword = primaryKeyword.length > 0;

    const fullSearchable = `${titleText} ${bodyText}`;
    const occurrences = hasKeyword ? countKeywordOccurrences(fullSearchable, primaryKeyword) : 0;
    const density = hasKeyword ? calculateDensityPercent(occurrences, primaryKeyword, wordCount) : 0;
    const inTitle = hasKeyword ? countKeywordOccurrences(titleText, primaryKeyword) > 0 : false;
    const inMeta = hasKeyword ? countKeywordOccurrences(metaText, primaryKeyword) > 0 : false;
    const inIntro = hasKeyword ? countKeywordOccurrences(introText, primaryKeyword) > 0 : false;
    const status = classifyDensity(density, hasKeyword);
    const densityScore = computeDensityScore(density, hasKeyword, inTitle, inMeta, inIntro, wordCount);

    const secondaryKeywords: SecondaryKeywordStat[] = focusKeywords.slice(1).map((kw) => {
      const kwCount = countKeywordOccurrences(fullSearchable, kw);
      return {
        keyword: kw,
        occurrences: kwCount,
        density: calculateDensityPercent(kwCount, kw, wordCount),
      };
    });

    const catSlug = (article.categorySlug || 'uncategorized').trim();
    const catLabel = catSlug === 'uncategorized' ? 'Uncategorized' : formatSlugLabel(catSlug);

    rows.push({
      article,
      shortTitle: truncateLabel(article.title, 26),
      categoryLabel: catLabel,
      isReview: isProductReviewArticle(article),
      wordCount,
      primaryKeyword,
      focusKeywords,
      occurrences,
      density,
      densityScore,
      status,
      inTitle,
      inMeta,
      inIntro,
      secondaryKeywords,
    });

    // Aggregate focus keywords distribution
    focusKeywords.forEach((kw, idx) => {
      const existing = focusAcc.get(kw) || {
        keyword: kw,
        primaryCount: 0,
        secondaryCount: 0,
        densitySum: 0,
        scoreSum: 0,
        densityEntries: 0,
        articleIds: [],
      };
      if (idx === 0) {
        existing.primaryCount += 1;
        existing.densitySum += density;
        existing.scoreSum += densityScore;
        existing.densityEntries += 1;
      } else {
        existing.secondaryCount += 1;
        const sec = secondaryKeywords[idx - 1];
        if (sec) {
          existing.densitySum += sec.density;
          existing.densityEntries += 1;
        }
      }
      if (!existing.articleIds.includes(article.id)) {
        existing.articleIds.push(article.id);
      }
      focusAcc.set(kw, existing);
    });

    // Aggregate organic recurring terms (per article)
    if (wordCount > 0) {
      const tokens = tokenizeOrganicWords(`${titleText} ${bodyText}`);
      const localCounts = new Map<string, number>();
      for (const tok of tokens) {
        localCounts.set(tok, (localCounts.get(tok) || 0) + 1);
      }
      for (const [term, count] of localCounts.entries()) {
        if (count < 2) continue;
        const existing = organicAcc.get(term) || {
          count: 0,
          articleIds: new Set<string>(),
          densitySum: 0,
        };
        existing.count += count;
        existing.articleIds.add(article.id);
        existing.densitySum += (count / wordCount) * 100;
        organicAcc.set(term, existing);
      }
    }

    // Aggregate categories
    const catEntry = categoryAcc.get(catSlug) || {
      categoryLabel: catLabel,
      reviewCount: 0,
      densitySum: 0,
      scoreSum: 0,
      optimalCount: 0,
    };
    catEntry.reviewCount += 1;
    catEntry.densitySum += density;
    catEntry.scoreSum += densityScore;
    if (status === 'optimal') catEntry.optimalCount += 1;
    categoryAcc.set(catSlug, catEntry);
  }

  const focusDistribution: KeywordDistributionDatum[] = Array.from(focusAcc.values())
    .map((entry) => {
      const totalCount = entry.primaryCount + entry.secondaryCount;
      return {
        keyword: entry.keyword,
        shortKeyword: truncateLabel(entry.keyword, 20),
        primaryCount: entry.primaryCount,
        secondaryCount: entry.secondaryCount,
        totalCount,
        avgDensity:
          entry.densityEntries > 0
            ? Math.round((entry.densitySum / entry.densityEntries) * 100) / 100
            : 0,
        avgScore:
          entry.primaryCount > 0 ? Math.round(entry.scoreSum / entry.primaryCount) : 0,
        articleIds: entry.articleIds,
      };
    })
    .sort((a, b) => {
      if (b.totalCount !== a.totalCount) return b.totalCount - a.totalCount;
      return b.avgDensity - a.avgDensity;
    });

  const organicTerms: OrganicTermDatum[] = Array.from(organicAcc.entries())
    .map(([term, stats]) => ({
      term,
      count: stats.count,
      articleCount: stats.articleIds.size,
      avgDensity:
        stats.articleIds.size > 0
          ? Math.round((stats.densitySum / stats.articleIds.size) * 100) / 100
          : 0,
    }))
    .sort((a, b) => {
      if (b.articleCount !== a.articleCount) return b.articleCount - a.articleCount;
      return b.count - a.count;
    })
    .slice(0, 14);

  const categoryDistribution: CategoryDensityDatum[] = Array.from(categoryAcc.entries())
    .map(([slug, c]) => ({
      categorySlug: slug,
      categoryLabel: c.categoryLabel,
      reviewCount: c.reviewCount,
      avgDensity: Math.round((c.densitySum / c.reviewCount) * 100) / 100,
      avgScore: Math.round(c.scoreSum / c.reviewCount),
      optimalCount: c.optimalCount,
    }))
    .sort((a, b) => b.reviewCount - a.reviewCount);

  const optimalCount = rows.filter((r) => r.status === 'optimal').length;
  const lowCount = rows.filter((r) => r.status === 'low').length;
  const highCount = rows.filter((r) => r.status === 'high').length;
  const missingCount = rows.filter((r) => r.status === 'missing').length;

  const statusBuckets: DensityStatusBucket[] = [
    { status: 'optimal', label: 'Optimal (0.8–2.5%)', count: optimalCount, color: '#2D5F36' },
    { status: 'low', label: 'Low (<0.8%)', count: lowCount, color: '#B38746' },
    { status: 'high', label: 'Overused (>2.5%)', count: highCount, color: '#9E3535' },
    { status: 'missing', label: 'Missing / None', count: missingCount, color: '#B5ABA1' },
  ];

  const avgDensity =
    rows.length > 0
      ? Math.round((rows.reduce((sum, r) => sum + r.density, 0) / rows.length) * 100) / 100
      : 0;

  const avgDensityScore =
    rows.length > 0
      ? Math.round(rows.reduce((sum, r) => sum + r.densityScore, 0) / rows.length)
      : 0;

  return {
    rows,
    focusDistribution,
    organicTerms,
    categoryDistribution,
    statusBuckets,
    avgDensity,
    avgDensityScore,
    optimalCount,
    lowCount,
    highCount,
    missingCount,
    uniqueFocusKeywords: focusDistribution.length,
  };
}

export function exportKeywordDensityCsv(rows: ArticleDensityRow[]): string {
  const esc = (v: string | number | boolean) => `"${String(v).replace(/"/g, '""')}"`;
  const header = [
    'Title',
    'Category',
    'Type',
    'Primary Keyword',
    'Word Count',
    'Occurrences',
    'Density (%)',
    'Density Score',
    'Status',
    'In Title',
    'In Meta',
    'In Intro',
  ].join(',');
  const lines = rows.map((r) =>
    [
      esc(r.article.title),
      esc(r.categoryLabel),
      esc(r.isReview ? 'Review' : 'Guide'),
      esc(r.primaryKeyword),
      r.wordCount,
      r.occurrences,
      r.density.toFixed(2),
      r.densityScore,
      esc(r.status),
      esc(r.inTitle ? 'Yes' : 'No'),
      esc(r.inMeta ? 'Yes' : 'No'),
      esc(r.inIntro ? 'Yes' : 'No'),
    ].join(',')
  );
  return [header, ...lines].join('\n');
}
