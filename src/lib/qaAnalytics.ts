import type { AffiliateClick, Article, ArticleComment, ArticleStat, Product } from '../types/cms';

export function getCommentKind(item: ArticleComment): 'question' | 'thought' | 'answer' {
  if (item.kind === 'question' || item.kind === 'answer' || item.kind === 'thought') {
    return item.kind;
  }
  return item.parentId ? 'answer' : 'thought';
}

export function getTimestampMillis(val: unknown): number {
  if (!val) return 0;
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (val instanceof Date) return val.getTime();
  if (typeof val === 'object') {
    const ts = val as { toMillis?: () => number; toDate?: () => Date };
    if (typeof ts.toMillis === 'function') return ts.toMillis();
    if (typeof ts.toDate === 'function') return ts.toDate().getTime();
  }
  if (typeof val === 'string') {
    const parsed = Date.parse(val);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  return 0;
}

export interface TopicStat {
  topic: string;
  count: number;
  questions: number;
  openQuestions: number;
}

export interface QaSummary {
  totalEntries: number;
  pendingCount: number;
  approvedCount: number;
  spamCount: number;
  totalQuestions: number;
  answeredQuestions: number;
  unansweredQuestions: number;
  answerRatePct: number;
  officialReplies: number;
  readerReplies: number;
  ratedCount: number;
  avgRating: number;
  helpfulCount: number;
  helpfulTotal: number;
  helpfulPct: number | null;
  openQuestionIds: Set<string>;
  replyCountByParent: Map<string, number>;
  topicBreakdown: TopicStat[];
}

export function computeQaSummary(comments: ArticleComment[]): QaSummary {
  const pendingCount = comments.filter((c) => c.status === 'pending').length;
  const approvedCount = comments.filter((c) => c.status === 'approved').length;
  const spamCount = comments.filter((c) => c.status === 'spam').length;

  const approvedIds = new Set(
    comments.filter((c) => c.status === 'approved').map((c) => c.id)
  );
  const replyCountByParent = new Map<string, number>();

  for (const c of comments) {
    if (c.status === 'approved' && c.parentId && approvedIds.has(c.parentId)) {
      replyCountByParent.set(c.parentId, (replyCountByParent.get(c.parentId) || 0) + 1);
    }
  }

  const approvedQuestions = comments.filter(
    (c) => c.status === 'approved' && getCommentKind(c) === 'question'
  );
  const openQuestionIds = new Set<string>();
  let answeredQuestions = 0;

  for (const q of approvedQuestions) {
    if ((replyCountByParent.get(q.id) || 0) > 0) {
      answeredQuestions += 1;
    } else {
      openQuestionIds.add(q.id);
    }
  }

  const totalQuestions = approvedQuestions.length;
  const unansweredQuestions = openQuestionIds.size;
  const answerRatePct =
    totalQuestions > 0 ? Math.round((answeredQuestions / totalQuestions) * 100) : 0;

  const approvedAnswers = comments.filter(
    (c) => c.status === 'approved' && getCommentKind(c) === 'answer'
  );
  const officialReplies = approvedAnswers.filter((a) => Boolean(a.isOfficial)).length;
  const readerReplies = approvedAnswers.length - officialReplies;

  const rated = comments.filter(
    (c) => c.status === 'approved' && typeof c.rating === 'number' && c.rating >= 1 && c.rating <= 5
  );
  const ratedCount = rated.length;
  const avgRating =
    ratedCount > 0 ? rated.reduce((sum, c) => sum + (c.rating || 0), 0) / ratedCount : 0;

  const helpfulVotes = comments.filter(
    (c) => c.status === 'approved' && typeof c.helpful === 'boolean'
  );
  const helpfulCount = helpfulVotes.filter((c) => c.helpful === true).length;
  const helpfulTotal = helpfulVotes.length;
  const helpfulPct = helpfulTotal > 0 ? Math.round((helpfulCount / helpfulTotal) * 100) : null;

  const topicMap = new Map<string, TopicStat>();
  for (const c of comments) {
    if (c.status !== 'approved' || !c.topic?.trim()) continue;
    const topic = c.topic.trim();
    const kind = getCommentKind(c);
    const existing = topicMap.get(topic) || { topic, count: 0, questions: 0, openQuestions: 0 };
    existing.count += 1;
    if (kind === 'question') {
      existing.questions += 1;
      if (openQuestionIds.has(c.id)) existing.openQuestions += 1;
    }
    topicMap.set(topic, existing);
  }

  const topicBreakdown = Array.from(topicMap.values()).sort(
    (a, b) => b.count - a.count || b.openQuestions - a.openQuestions
  );

  return {
    totalEntries: comments.length,
    pendingCount,
    approvedCount,
    spamCount,
    totalQuestions,
    answeredQuestions,
    unansweredQuestions,
    answerRatePct,
    officialReplies,
    readerReplies,
    ratedCount,
    avgRating,
    helpfulCount,
    helpfulTotal,
    helpfulPct,
    openQuestionIds,
    replyCountByParent,
    topicBreakdown,
  };
}

export function formatPlacementLabel(rawSource?: string): string {
  const s = (rawSource || 'site').trim().toLowerCase();
  if (s === 'review-showcase') return 'Review Buy Box CTA';
  if (s === 'review-showcase-store') return 'Buy Box Brand Store';
  if (s === 'review-sidebar') return 'Sticky Sidebar CTA';
  if (s === 'review-sidebar-store') return 'Sidebar Brand Store';
  if (s === 'wishlist-drawer-store') return 'Wishlist Drawer Store';
  if (s === 'wishlist-drawer-review') return 'Wishlist Drawer Review';
  if (s === 'quick-view') return 'Product Quick View';
  if (s === 'product-card') return 'Catalog Product Card';
  if (s === 'site') return 'General Site Link';
  return s
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w/g, (m) => m.toUpperCase());
}

export interface ArticleEngagementRow {
  articleId: string;
  slug: string;
  title: string;
  views: number;
  clicks: number;
  ctrPct: number;
  sourceGoogle: number;
  sourcePinterest: number;
  sourceDirect: number;
  sourceReferral: number;
  questions: number;
  answeredQuestions: number;
  openQuestions: number;
  thoughts: number;
  avgRating: number;
  ratedCount: number;
  helpfulPct: number | null;
}

export function computeArticleEngagementRows(
  articles: Article[],
  stats: ArticleStat[],
  clicks: AffiliateClick[],
  comments: ArticleComment[]
): ArticleEngagementRow[] {
  const articleById = new Map<string, Article>();
  const articleBySlug = new Map<string, Article>();
  for (const a of articles) {
    articleById.set(a.id, a);
    if (a.slug) articleBySlug.set(a.slug, a);
  }

  const statById = new Map<string, ArticleStat>();
  for (const s of stats) {
    statById.set(s.articleId, s);
  }

  const clicksByArticleId = new Map<string, number>();
  for (const c of clicks) {
    let key = c.articleId || '';
    if (!key && c.articleSlug) {
      key = articleBySlug.get(c.articleSlug)?.id || `slug:${c.articleSlug}`;
    }
    if (!key) continue;
    clicksByArticleId.set(key, (clicksByArticleId.get(key) || 0) + 1);
  }

  const qaSummary = computeQaSummary(comments);
  const qaByArticleId = new Map<
    string,
    {
      questions: number;
      answeredQuestions: number;
      openQuestions: number;
      thoughts: number;
      ratingSum: number;
      ratedCount: number;
      helpfulYes: number;
      helpfulTotal: number;
    }
  >();

  for (const c of comments) {
    if (c.status !== 'approved') continue;
    const key = c.articleId;
    if (!key) continue;
    const bucket = qaByArticleId.get(key) || {
      questions: 0,
      answeredQuestions: 0,
      openQuestions: 0,
      thoughts: 0,
      ratingSum: 0,
      ratedCount: 0,
      helpfulYes: 0,
      helpfulTotal: 0,
    };
    const kind = getCommentKind(c);
    if (kind === 'question') {
      bucket.questions += 1;
      if (qaSummary.openQuestionIds.has(c.id)) {
        bucket.openQuestions += 1;
      } else {
        bucket.answeredQuestions += 1;
      }
    } else if (kind === 'thought') {
      bucket.thoughts += 1;
    }
    if (typeof c.rating === 'number' && c.rating >= 1 && c.rating <= 5) {
      bucket.ratingSum += c.rating;
      bucket.ratedCount += 1;
    }
    if (typeof c.helpful === 'boolean') {
      bucket.helpfulTotal += 1;
      if (c.helpful) bucket.helpfulYes += 1;
    }
    qaByArticleId.set(key, bucket);
  }

  const allKeys = new Set<string>();
  statById.forEach((_, id) => allKeys.add(id));
  clicksByArticleId.forEach((_, id) => {
    if (!id.startsWith('slug:')) allKeys.add(id);
  });
  qaByArticleId.forEach((_, id) => allKeys.add(id));

  const rows: ArticleEngagementRow[] = [];
  allKeys.forEach((articleId) => {
    const art = articleById.get(articleId);
    const stat = statById.get(articleId);
    const clickCount = clicksByArticleId.get(articleId) || 0;
    const qa = qaByArticleId.get(articleId);
    const views = stat?.views || 0;
    const ctrPct = views > 0 ? Math.round((clickCount / views) * 1000) / 10 : 0;

    rows.push({
      articleId,
      slug: art?.slug || stat?.slug || '',
      title: art?.title || stat?.slug || articleId,
      views,
      clicks: clickCount,
      ctrPct,
      sourceGoogle: stat?.sourceGoogle || 0,
      sourcePinterest: stat?.sourcePinterest || 0,
      sourceDirect: stat?.sourceDirect || 0,
      sourceReferral: stat?.sourceReferral || 0,
      questions: qa?.questions || 0,
      answeredQuestions: qa?.answeredQuestions || 0,
      openQuestions: qa?.openQuestions || 0,
      thoughts: qa?.thoughts || 0,
      avgRating: qa && qa.ratedCount > 0 ? qa.ratingSum / qa.ratedCount : 0,
      ratedCount: qa?.ratedCount || 0,
      helpfulPct:
        qa && qa.helpfulTotal > 0 ? Math.round((qa.helpfulYes / qa.helpfulTotal) * 100) : null,
    });
  });

  return rows.sort((a, b) => b.views - a.views || b.clicks - a.clicks || b.openQuestions - a.openQuestions);
}

export interface ProductLeaderboardRow {
  key: string;
  productId?: string;
  name: string;
  clicks: number;
  articleCount: number;
  topPlacement: string;
}

export function computeProductLeaderboard(
  clicks: AffiliateClick[],
  products: Product[]
): ProductLeaderboardRow[] {
  const productMap = new Map<string, Product>();
  products.forEach((p) => productMap.set(p.id, p));

  const map = new Map<
    string,
    {
      productId?: string;
      name: string;
      clicks: number;
      articles: Set<string>;
      placements: Map<string, number>;
    }
  >();

  for (const c of clicks) {
    const key = c.productId || c.productName || c.affiliateLinkId || 'unknown';
    const prod = c.productId ? productMap.get(c.productId) : undefined;
    const label = c.productName || prod?.name || c.productId || c.affiliateLinkId || 'Affiliate Link';
    const entry = map.get(key) || {
      productId: c.productId,
      name: label,
      clicks: 0,
      articles: new Set<string>(),
      placements: new Map<string, number>(),
    };
    entry.clicks += 1;
    if (c.articleSlug) entry.articles.add(c.articleSlug);
    const place = formatPlacementLabel(c.source);
    entry.placements.set(place, (entry.placements.get(place) || 0) + 1);
    map.set(key, entry);
  }

  return Array.from(map.entries())
    .map(([key, item]) => {
      let topPlacement = 'General Site Link';
      let topCount = -1;
      item.placements.forEach((count, label) => {
        if (count > topCount) {
          topCount = count;
          topPlacement = label;
        }
      });
      return {
        key,
        productId: item.productId,
        name: item.name,
        clicks: item.clicks,
        articleCount: item.articles.size,
        topPlacement,
      };
    })
    .sort((a, b) => b.clicks - a.clicks)
    .slice(0, 12);
}

export function computePlacementBreakdown(
  clicks: AffiliateClick[]
): Array<{ label: string; raw: string; clicks: number; pct: number }> {
  const counts = new Map<string, { label: string; raw: string; clicks: number }>();
  for (const c of clicks) {
    const raw = (c.source || 'site').trim().toLowerCase();
    const label = formatPlacementLabel(raw);
    const entry = counts.get(label) || { label, raw, clicks: 0 };
    entry.clicks += 1;
    counts.set(label, entry);
  }
  const total = clicks.length;
  return Array.from(counts.values())
    .sort((a, b) => b.clicks - a.clicks)
    .map((row) => ({
      ...row,
      pct: total > 0 ? Math.round((row.clicks / total) * 100) : 0,
    }));
}

export function computeDailyClickTrend(
  clicks: AffiliateClick[],
  days = 14
): Array<{ dateKey: string; label: string; clicks: number }> {
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  const buckets = new Map<string, { dateKey: string; label: string; clicks: number }>();

  for (let i = days - 1; i >= 0; i -= 1) {
    const d = new Date(now);
    d.setDate(now.getDate() - i);
    const dateKey = d.toISOString().slice(0, 10);
    const label = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    buckets.set(dateKey, { dateKey, label, clicks: 0 });
  }

  for (const c of clicks) {
    const ms = getTimestampMillis(c.createdAt);
    if (!ms) continue;
    const d = new Date(ms);
    d.setHours(0, 0, 0, 0);
    const key = d.toISOString().slice(0, 10);
    const bucket = buckets.get(key);
    if (bucket) bucket.clicks += 1;
  }

  return Array.from(buckets.values());
}

function escapeCsvCell(value: string | number | boolean | null | undefined): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function exportRowsToCsv(
  filename: string,
  headers: string[],
  rows: Array<Array<string | number | boolean | null | undefined>>
): void {
  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) => row.map(escapeCsvCell).join(',')),
  ];
  const blob = new Blob([`\uFEFF${lines.join('\r\n')}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
