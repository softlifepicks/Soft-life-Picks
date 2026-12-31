import { getArticleUrl, slugify } from './seo';
import { saveArticle, saveProduct, saveRedirectRule } from './cmsService';
import type {
  Article,
  Category,
  Product,
  PublicAuthor,
  RedirectRule,
  UserRole,
} from '../types/cms';

export type LinkFixAction = 'rewrite' | 'unlink' | 'clear_product_slug';

export type LinkFixReason =
  | 'redirect'
  | 'normalize'
  | 'moved_article'
  | 'moved_category'
  | 'author_path'
  | 'fuzzy_match'
  | 'draft_target'
  | 'missing_target';

export interface LinkFixCandidate {
  id: string;
  entityType: 'article' | 'product';
  entityId: string;
  entityLabel: string;
  /** Raw broken or redirected path (normalized) or product slug. */
  fromValue: string;
  /** Original href attribute value(s) matched inside article HTML. */
  rawHref?: string;
  /** Proposed replacement path (for rewrite) or slug (for product). */
  toValue: string;
  action: LinkFixAction;
  reason: LinkFixReason;
  confidence: 'high' | 'medium' | 'none';
  /** Human-readable explanation shown in the admin review panel. */
  explanation: string;
  /** Count of occurrences inside the entity. */
  occurrences: number;
  selected: boolean;
  /** Whether a rewrite can safely also create a 301 redirect rule. */
  canCreateRedirect: boolean;
  /** Whether the current user has permission to save this fix. */
  editable: boolean;
}

export interface LinkFixPlan {
  items: LinkFixCandidate[];
  validTargetOptions: Array<{ path: string; label: string; group: string }>;
  counts: {
    total: number;
    safeAutoFixable: number;
    redirects: number;
    movedOrNormalized: number;
    fuzzyMatches: number;
    unresolved: number;
    productSlugs: number;
    permissionSkipped: number;
  };
}

export interface LinkFixApplyResult {
  rewrittenLinks: number;
  unlinkedLinks: number;
  updatedArticles: number;
  updatedProducts: number;
  createdRedirects: number;
  failed: Array<{ entityLabel: string; error: string }>;
}

const STATIC_ROUTES: Array<{ path: string; label: string }> = [
  { path: '/', label: 'Home' },
  { path: '/reviews', label: 'Reviews Directory' },
  { path: '/blog', label: 'Blog Directory' },
  { path: '/authors', label: 'Authors Directory' },
  { path: '/about', label: 'About Us' },
  { path: '/contact', label: 'Contact' },
  { path: '/search', label: 'Search' },
  { path: '/beauty', label: 'Beauty' },
  { path: '/fashion', label: 'Fashion' },
  { path: '/home-decor', label: 'Home Decor' },
  { path: '/affiliate-disclosure', label: 'Affiliate Disclosure' },
  { path: '/privacy-policy', label: 'Privacy Policy' },
  { path: '/terms-and-conditions', label: 'Terms & Conditions' },
];

const STATIC_VALID_SET = new Set([
  ...STATIC_ROUTES.map((r) => r.path),
  '/sitemap.xml',
  '/robots.txt',
  '/llms.txt',
]);

function normalizePath(rawPath: string): string {
  const withoutHash = (rawPath || '').split('#')[0] || '';
  const withoutQuery = withoutHash.split('?')[0] || '';
  if (!withoutQuery.trim()) return '/';
  let decoded = withoutQuery.trim();
  try {
    decoded = decodeURIComponent(decoded);
  } catch {
    decoded = withoutQuery.trim();
  }
  const collapsed = decoded.replace(/\/{2,}/g, '/');
  const withSlash = collapsed.startsWith('/') ? collapsed : `/${collapsed}`;
  const cleaned = withSlash.length > 1 ? withSlash.replace(/\/+$/, '') : '/';
  return cleaned.toLowerCase();
}

function splitHrefParts(rawHref: string): {
  isAbsoluteInternal: boolean;
  origin: string;
  path: string;
  query: string;
  hash: string;
} | null {
  const trimmed = (rawHref || '').trim();
  if (!trimmed) return null;
  if (
    trimmed.startsWith('#') ||
    trimmed.startsWith('mailto:') ||
    trimmed.startsWith('tel:') ||
    trimmed.startsWith('javascript:') ||
    trimmed.startsWith('data:')
  ) {
    return null;
  }

  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    const hashIdx = trimmed.indexOf('#');
    const hash = hashIdx >= 0 ? trimmed.slice(hashIdx) : '';
    const beforeHash = hashIdx >= 0 ? trimmed.slice(0, hashIdx) : trimmed;
    const queryIdx = beforeHash.indexOf('?');
    const query = queryIdx >= 0 ? beforeHash.slice(queryIdx) : '';
    const pathPart = queryIdx >= 0 ? beforeHash.slice(0, queryIdx) : beforeHash;
    return { isAbsoluteInternal: false, origin: '', path: pathPart || '/', query, hash };
  }

  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    const currentHost =
      typeof window !== 'undefined'
        ? window.location.hostname.toLowerCase().replace(/^www\./, '')
        : '';
    if (host === 'softlifepicks.com' || (currentHost && host === currentHost)) {
      return {
        isAbsoluteInternal: true,
        origin: parsed.origin,
        path: parsed.pathname || '/',
        query: parsed.search || '',
        hash: parsed.hash || '',
      };
    }
  } catch {
    // Not a valid absolute URL
  }
  return null;
}

function shouldSkipInternalPath(path: string): boolean {
  return (
    path.startsWith('/uploads/') ||
    path.startsWith('/assets/') ||
    path.startsWith('/api/')
  );
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const prev = new Array<number>(b.length + 1);
  const curr = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j += 1) prev[j] = j;
  for (let i = 1; i <= a.length; i += 1) {
    curr[0] = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= b.length; j += 1) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= b.length; j += 1) prev[j] = curr[j];
  }
  return prev[b.length];
}

function similarityRatio(a: string, b: string): number {
  const maxLen = Math.max(a.length, b.length);
  if (maxLen === 0) return 1;
  return 1 - levenshtein(a, b) / maxLen;
}

function tokenJaccard(a: string, b: string): number {
  const ta = new Set(a.split('-').filter((t) => t.length >= 2));
  const tb = new Set(b.split('-').filter((t) => t.length >= 2));
  if (ta.size === 0 || tb.size === 0) return 0;
  let intersect = 0;
  ta.forEach((t) => {
    if (tb.has(t)) intersect += 1;
  });
  const union = ta.size + tb.size - intersect;
  return union > 0 ? intersect / union : 0;
}

function findBestSlugMatch(
  needle: string,
  candidates: Array<{ slug: string; target: string; label: string }>
): { best: { slug: string; target: string; label: string }; score: number; gap: number } | null {
  const cleanNeedle = needle.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
  if (!cleanNeedle || cleanNeedle.length < 3) return null;

  let best: { slug: string; target: string; label: string } | null = null;
  let bestScore = 0;
  let secondScore = 0;

  for (const c of candidates) {
    const cleanCand = c.slug.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
    if (!cleanCand) continue;
    const lev = similarityRatio(cleanNeedle, cleanCand);
    const jac = tokenJaccard(cleanNeedle, cleanCand);
    const score = Math.max(lev, jac * 0.92 + lev * 0.08);
    if (score > bestScore) {
      secondScore = bestScore;
      bestScore = score;
      best = c;
    } else if (score > secondScore) {
      secondScore = score;
    }
  }

  if (!best || bestScore < 0.62) return null;
  return { best, score: bestScore, gap: bestScore - secondScore };
}

function makeRedirectDocId(fromPath: string): string {
  const base = fromPath
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 72);
  let hash = 0;
  for (let i = 0; i < fromPath.length; i += 1) {
    hash = ((hash << 5) - hash + fromPath.charCodeAt(i)) | 0;
  }
  const suffix = Math.abs(hash).toString(36).slice(0, 8);
  return `linkfix-${base || 'path'}-${suffix}`.slice(0, 120);
}

function resolveRedirectChain(
  startPath: string,
  redirectsByFrom: Map<string, string>,
  validPaths: Set<string>
): string | null {
  let current = startPath;
  const visited = new Set<string>([current]);
  for (let hop = 0; hop < 5; hop += 1) {
    const rawTarget = redirectsByFrom.get(current);
    if (!rawTarget) break;
    // Allow external redirect target directly
    if (/^https?:\/\//i.test(rawTarget)) {
      return rawTarget;
    }
    const nextNorm = normalizePath(rawTarget);
    if (visited.has(nextNorm)) return null; // redirect loop
    visited.add(nextNorm);
    current = nextNorm;
    if (!redirectsByFrom.has(current)) {
      return validPaths.has(current) ? current : nextNorm;
    }
  }
  return current !== startPath ? current : null;
}

export function buildLinkFixPlan(input: {
  articles: Article[];
  categories: Category[];
  products: Product[];
  authors: PublicAuthor[];
  redirects: RedirectRule[];
  role?: UserRole | null;
  currentUid?: string | null;
}): LinkFixPlan {
  const { articles, categories, products, authors, redirects, role, currentUid } = input;
  const canEditAll = role === 'super_admin' || role === 'editor';
  const isAuthor = role === 'author';

  const validPaths = new Set<string>(STATIC_VALID_SET);
  const publishedArticleBySlug = new Map<string, { article: Article; url: string }[]>();
  const draftPaths = new Set<string>();
  const categoryBySlug = new Map<string, { category: Category; url: string }[]>();
  const authorTargets = new Map<string, string>();
  const validTargetOptions: Array<{ path: string; label: string; group: string }> = [];

  STATIC_ROUTES.forEach((r) => {
    validTargetOptions.push({ path: r.path, label: `${r.label} (${r.path})`, group: 'Core Pages' });
  });

  const articleSlugCandidates: Array<{ slug: string; target: string; label: string }> = [];
  articles.forEach((art) => {
    const slug = (art.slug || '').trim().toLowerCase();
    if (!slug) return;
    const primaryUrl = normalizePath(getArticleUrl(art));
    if (art.status === 'published') {
      validPaths.add(primaryUrl);
      validPaths.add(`/reviews/${slug}`);
      validPaths.add(`/blog/${slug}`);
      const list = publishedArticleBySlug.get(slug) || [];
      list.push({ article: art, url: primaryUrl });
      publishedArticleBySlug.set(slug, list);
      articleSlugCandidates.push({ slug, target: primaryUrl, label: art.title || slug });
      validTargetOptions.push({
        path: primaryUrl,
        label: `${art.title || slug} (${primaryUrl})`,
        group: 'Published Articles',
      });
    } else {
      draftPaths.add(primaryUrl);
      draftPaths.add(`/reviews/${slug}`);
      draftPaths.add(`/blog/${slug}`);
    }
  });

  const categorySlugCandidates: Array<{ slug: string; target: string; label: string }> = [];
  categories.forEach((cat) => {
    const slug = (cat.slug || '').trim().toLowerCase();
    const parentSlug = (cat.parentSlug || '').trim().toLowerCase();
    if (!slug) return;
    const catUrl = parentSlug ? `/${parentSlug}/${slug}` : `/${slug}`;
    validPaths.add(catUrl);
    const list = categoryBySlug.get(slug) || [];
    list.push({ category: cat, url: catUrl });
    categoryBySlug.set(slug, list);
    categorySlugCandidates.push({ slug, target: catUrl, label: cat.name || slug });
    validTargetOptions.push({
      path: catUrl,
      label: `${cat.name || slug} (${catUrl})`,
      group: 'Categories',
    });
  });

  const authorCandidates: Array<{ slug: string; target: string; label: string }> = [];
  authors.forEach((author) => {
    const nameSlug = slugify(author.displayName || '');
    const idSlug = (author.id || '').trim().toLowerCase();
    const preferred = nameSlug ? `/authors/${nameSlug}` : idSlug ? `/authors/${idSlug}` : '';
    if (nameSlug) {
      validPaths.add(`/authors/${nameSlug}`);
      validPaths.add(`/authors/${nameSlug}/rss.xml`);
      authorTargets.set(nameSlug, `/authors/${nameSlug}`);
      authorCandidates.push({ slug: nameSlug, target: `/authors/${nameSlug}`, label: author.displayName || nameSlug });
    }
    if (idSlug) {
      validPaths.add(`/authors/${idSlug}`);
      validPaths.add(`/authors/${idSlug}/rss.xml`);
      authorTargets.set(idSlug, preferred || `/authors/${idSlug}`);
    }
    if (preferred) {
      validTargetOptions.push({
        path: preferred,
        label: `${author.displayName || author.id} (${preferred})`,
        group: 'Authors',
      });
    }
  });

  const activeRedirectsByFrom = new Map<string, string>();
  redirects.forEach((r) => {
    if (!r.active || !r.fromPath || !r.toPath) return;
    activeRedirectsByFrom.set(normalizePath(r.fromPath), r.toPath.trim());
  });

  const staticCandidates = STATIC_ROUTES.filter((r) => r.path.length > 1).map((r) => ({
    slug: r.path.slice(1),
    target: r.path,
    label: r.label,
  }));

  const items: LinkFixCandidate[] = [];
  let seq = 0;

  // 1. Scan published articles' HTML content
  const publishedArticles = articles.filter((a) => a.status === 'published');
  publishedArticles.forEach((art) => {
    const html = art.content || '';
    if (!html || typeof DOMParser === 'undefined') return;
    const editable = canEditAll || (isAuthor && Boolean(currentUid) && art.authorId === currentUid);

    const parser = new DOMParser();
    const doc = parser.parseFromString(html, 'text/html');
    const anchors = Array.from(doc.querySelectorAll('a[href]'));
    const grouped = new Map<string, { rawHref: string; count: number }>();

    anchors.forEach((a) => {
      const rawHref = (a.getAttribute('href') || '').trim();
      const parts = splitHrefParts(rawHref);
      if (!parts) return;
      const normPath = normalizePath(parts.path);
      if (shouldSkipInternalPath(normPath)) return;

      // Healthy direct match with no redirect and already clean path format? Skip.
      const needsNorm =
        !activeRedirectsByFrom.has(normPath) &&
        validPaths.has(normPath) &&
        (parts.path.includes('//') ||
          rawHref !== rawHref.trim() ||
          (parts.path.length > 1 && parts.path.endsWith('/')) ||
          parts.path !== parts.path.toLowerCase());

      if (!activeRedirectsByFrom.has(normPath) && validPaths.has(normPath) && !needsNorm) {
        return;
      }

      const key = `${normPath}|${rawHref}`;
      const existing = grouped.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        grouped.set(key, { rawHref, count: 1 });
      }
    });

    grouped.forEach(({ rawHref, count }, key) => {
      const normPath = key.split('|')[0];
      const segments = normPath.split('/').filter(Boolean);
      const lastSegment = segments[segments.length - 1] || '';
      const isDirectRedirect = activeRedirectsByFrom.has(normPath);

      let toValue = '';
      let action: LinkFixAction = 'rewrite';
      let reason: LinkFixReason = 'missing_target';
      let confidence: 'high' | 'medium' | 'none' = 'none';
      let explanation = '';
      let selected = false;
      let canCreateRedirect = false;

      if (isDirectRedirect) {
        const finalTarget = resolveRedirectChain(normPath, activeRedirectsByFrom, validPaths);
        if (finalTarget) {
          toValue = finalTarget;
          reason = 'redirect';
          confidence = 'high';
          selected = editable;
          explanation = `Update directly to final redirect destination "${finalTarget}".`;
          canCreateRedirect = false; // already redirected
        } else {
          reason = 'missing_target';
          explanation = `Redirect rule from "${normPath}" has a loop or missing target.`;
        }
      } else if (validPaths.has(normPath)) {
        // Needs path normalization (trailing slash, uppercase, double slashes)
        toValue = normPath;
        reason = 'normalize';
        confidence = 'high';
        selected = editable;
        explanation = `Clean malformed internal path to "${normPath}".`;
        canCreateRedirect = false;
      } else {
        // A. Exact published article slug match (moved category/subcategory or wrong prefix)
        const artMatches = publishedArticleBySlug.get(lastSegment);
        if (artMatches && artMatches.length === 1) {
          toValue = artMatches[0].url;
          reason = 'moved_article';
          confidence = 'high';
          selected = editable;
          explanation = `Matched published article "${artMatches[0].article.title || lastSegment}" at "${toValue}".`;
          canCreateRedirect = true;
        }
        // B. Exact category slug match (moved parent or missing parent prefix)
        else if (categoryBySlug.get(lastSegment)?.length === 1) {
          const catMatch = categoryBySlug.get(lastSegment)![0];
          toValue = catMatch.url;
          reason = 'moved_category';
          confidence = 'high';
          selected = editable;
          explanation = `Matched category "${catMatch.category.name || lastSegment}" at "${toValue}".`;
          canCreateRedirect = true;
        }
        // C. Author path prefix typo (e.g., /author/name or /authors/id)
        else if (
          segments.length === 2 &&
          (segments[0] === 'author' || segments[0] === 'authors') &&
          authorTargets.has(lastSegment)
        ) {
          toValue = authorTargets.get(lastSegment)!;
          reason = 'author_path';
          confidence = 'high';
          selected = editable;
          explanation = `Matched author profile route "${toValue}".`;
          canCreateRedirect = true;
        }
        // D. Exact static route under wrong prefix or trailing format
        else if (segments.length >= 1 && STATIC_VALID_SET.has(`/${lastSegment}`)) {
          toValue = `/${lastSegment}`;
          reason = 'normalize';
          confidence = 'high';
          selected = editable;
          explanation = `Matched core route "${toValue}".`;
          canCreateRedirect = true;
        }
        // E. Fuzzy match across articles, categories, authors, and core routes
        else if (lastSegment) {
          const isAuthorPath = segments[0] === 'author' || segments[0] === 'authors';
          const pool = isAuthorPath
            ? authorCandidates
            : [...articleSlugCandidates, ...categorySlugCandidates, ...staticCandidates];
          const fuzzy = findBestSlugMatch(lastSegment, pool);
          if (fuzzy) {
            toValue = fuzzy.best.target;
            reason = 'fuzzy_match';
            const isHighConf = fuzzy.score >= 0.8 && fuzzy.gap >= 0.08;
            confidence = isHighConf ? 'high' : 'medium';
            selected = editable && isHighConf;
            explanation = `Closest match: "${fuzzy.best.label}" (${Math.round(fuzzy.score * 100)}% match).`;
            canCreateRedirect = true;
          } else {
            reason = draftPaths.has(normPath) ? 'draft_target' : 'missing_target';
            action = 'unlink';
            confidence = 'none';
            selected = false;
            explanation =
              reason === 'draft_target'
                ? 'Target points to an unpublished draft. Choose a live page or unlink the text.'
                : 'No matching page found. Choose a destination URL or unlink to keep plain text.';
            canCreateRedirect = false;
          }
        }
      }

      seq += 1;
      items.push({
        id: `linkfix-item-${seq}`,
        entityType: 'article',
        entityId: art.id,
        entityLabel: art.title || art.slug || art.id,
        fromValue: normPath,
        rawHref,
        toValue,
        action,
        reason,
        confidence,
        explanation,
        occurrences: count,
        selected,
        canCreateRedirect,
        editable,
      });
    });
  });

  // 2. Scan product relatedArticleSlug links
  products.forEach((prod) => {
    const relSlug = (prod.relatedArticleSlug || '').trim().toLowerCase();
    if (!relSlug) return;
    if (publishedArticleBySlug.has(relSlug)) return;

    const fuzzy = findBestSlugMatch(relSlug, articleSlugCandidates);
    seq += 1;
    if (fuzzy && fuzzy.score >= 0.72) {
      const isHigh = fuzzy.score >= 0.82 && fuzzy.gap >= 0.08;
      items.push({
        id: `linkfix-item-${seq}`,
        entityType: 'product',
        entityId: prod.id,
        entityLabel: prod.name || prod.id,
        fromValue: relSlug,
        toValue: fuzzy.best.slug,
        action: 'rewrite',
        reason: 'fuzzy_match',
        confidence: isHigh ? 'high' : 'medium',
        explanation: `Closest published article slug: "${fuzzy.best.slug}" (${Math.round(fuzzy.score * 100)}% match).`,
        occurrences: 1,
        selected: canEditAll && isHigh,
        canCreateRedirect: false,
        editable: canEditAll,
      });
    } else {
      items.push({
        id: `linkfix-item-${seq}`,
        entityType: 'product',
        entityId: prod.id,
        entityLabel: prod.name || prod.id,
        fromValue: relSlug,
        toValue: '',
        action: 'clear_product_slug',
        reason: 'missing_target',
        confidence: 'none',
        explanation: 'No published article matches this slug. Clear to remove the broken product link.',
        occurrences: 1,
        selected: false,
        canCreateRedirect: false,
        editable: canEditAll,
      });
    }
  });

  // Sort: high-confidence fixes first, then medium, then unresolved
  const confRank = (c: LinkFixCandidate['confidence']) =>
    c === 'high' ? 0 : c === 'medium' ? 1 : 2;
  items.sort(
    (a, b) =>
      confRank(a.confidence) - confRank(b.confidence) ||
      a.entityLabel.localeCompare(b.entityLabel)
  );

  const counts = {
    total: items.length,
    safeAutoFixable: items.filter((i) => i.editable && i.confidence === 'high' && i.action === 'rewrite' && Boolean(i.toValue)).length,
    redirects: items.filter((i) => i.reason === 'redirect').length,
    movedOrNormalized: items.filter(
      (i) =>
        i.reason === 'normalize' ||
        i.reason === 'moved_article' ||
        i.reason === 'moved_category' ||
        i.reason === 'author_path'
    ).length,
    fuzzyMatches: items.filter((i) => i.reason === 'fuzzy_match').length,
    unresolved: items.filter((i) => i.reason === 'missing_target' || i.reason === 'draft_target').length,
    productSlugs: items.filter((i) => i.entityType === 'product').length,
    permissionSkipped: items.filter((i) => !i.editable).length,
  };

  return { items, validTargetOptions, counts };
}

export async function applyLinkFixPlan(input: {
  items: LinkFixCandidate[];
  articles: Article[];
  products: Product[];
  redirects: RedirectRule[];
  createRedirects?: boolean;
  canCreateRedirects?: boolean;
}): Promise<LinkFixApplyResult> {
  const {
    items,
    articles,
    products,
    redirects,
    createRedirects = false,
    canCreateRedirects = false,
  } = input;

  const activeItems = items.filter((i) => i.selected && i.editable);
  const articleGroups = new Map<string, LinkFixCandidate[]>();
  const productGroups = new Map<string, LinkFixCandidate[]>();

  activeItems.forEach((item) => {
    if (item.entityType === 'article') {
      const list = articleGroups.get(item.entityId) || [];
      list.push(item);
      articleGroups.set(item.entityId, list);
    } else {
      const list = productGroups.get(item.entityId) || [];
      list.push(item);
      productGroups.set(item.entityId, list);
    }
  });

  let rewrittenLinks = 0;
  let unlinkedLinks = 0;
  let updatedArticles = 0;
  let updatedProducts = 0;
  let createdRedirects = 0;
  const failed: Array<{ entityLabel: string; error: string }> = [];

  const existingRedirectFrom = new Set(
    redirects.filter((r) => r.fromPath).map((r) => normalizePath(r.fromPath))
  );
  const redirectsToCreate = new Map<string, string>();

  // 1. Apply article HTML link fixes
  for (const [articleId, list] of articleGroups.entries()) {
    const existing = articles.find((a) => a.id === articleId);
    if (!existing || !(existing.content || '').trim() || typeof DOMParser === 'undefined') continue;

    const parser = new DOMParser();
    const doc = parser.parseFromString(existing.content || '', 'text/html');
    const anchors = Array.from(doc.querySelectorAll('a[href]'));
    let articleChanged = false;
    let articleRewritten = 0;
    let articleUnlinked = 0;

    list.forEach((fix) => {
      anchors.forEach((a) => {
        if (!a.isConnected) return;
        const currentRaw = (a.getAttribute('href') || '').trim();
        const parts = splitHrefParts(currentRaw);
        if (!parts) return;
        const currentNorm = normalizePath(parts.path);
        const matchesTarget = fix.rawHref ? currentRaw === fix.rawHref : currentNorm === fix.fromValue;
        if (!matchesTarget) return;

        if (fix.action === 'unlink') {
          const parent = a.parentNode;
          if (parent) {
            while (a.firstChild) {
              parent.insertBefore(a.firstChild, a);
            }
            parent.removeChild(a);
            articleUnlinked += 1;
            articleChanged = true;
          }
          return;
        }

        const cleanTarget = fix.toValue.trim();
        if (!cleanTarget) return;
        const isExternalTarget = /^https?:\/\//i.test(cleanTarget);
        const nextHref = isExternalTarget
          ? cleanTarget
          : `${cleanTarget.startsWith('/') ? cleanTarget : `/${cleanTarget}`}${parts.query}${parts.hash}`;

        if (nextHref !== currentRaw) {
          a.setAttribute('href', nextHref);
          articleRewritten += 1;
          articleChanged = true;
          if (
            createRedirects &&
            canCreateRedirects &&
            fix.canCreateRedirect &&
            !isExternalTarget &&
            fix.fromValue &&
            fix.fromValue !== '/' &&
            normalizePath(cleanTarget) !== fix.fromValue &&
            !existingRedirectFrom.has(fix.fromValue)
          ) {
            redirectsToCreate.set(fix.fromValue, normalizePath(cleanTarget));
          }
        }
      });
    });

    if (articleChanged) {
      try {
        const nextArticle: Article = {
          ...existing,
          content: doc.body.innerHTML,
        };
        await saveArticle(nextArticle, false, {
          editorName: 'Link Auto-Fix',
        });
        updatedArticles += 1;
        rewrittenLinks += articleRewritten;
        unlinkedLinks += articleUnlinked;
      } catch (err) {
        failed.push({
          entityLabel: existing.title || existing.slug || existing.id,
          error: err instanceof Error ? err.message : 'Failed to save article.',
        });
      }
    }
  }

  // 2. Apply product relatedArticleSlug fixes
  for (const [productId, list] of productGroups.entries()) {
    const existing = products.find((p) => p.id === productId);
    if (!existing) continue;
    const fix = list[0];
    const nextSlug = fix.action === 'clear_product_slug' ? '' : fix.toValue.trim().toLowerCase();
    if (nextSlug === (existing.relatedArticleSlug || '').trim().toLowerCase()) continue;

    try {
      await saveProduct(
        {
          ...existing,
          relatedArticleSlug: nextSlug,
        },
        false
      );
      updatedProducts += 1;
      rewrittenLinks += 1;
    } catch (err) {
      failed.push({
        entityLabel: existing.name || existing.id,
        error: err instanceof Error ? err.message : 'Failed to update product.',
      });
    }
  }

  // 3. Optionally create 301 redirect rules for rewritten broken paths
  if (createRedirects && canCreateRedirects && redirectsToCreate.size > 0) {
    for (const [fromPath, toPath] of redirectsToCreate.entries()) {
      const ruleId = makeRedirectDocId(fromPath);
      try {
        await saveRedirectRule(
          {
            id: ruleId,
            fromPath,
            toPath,
            statusCode: 301,
            active: true,
          },
          true
        );
        existingRedirectFrom.add(fromPath);
        createdRedirects += 1;
      } catch (err) {
        failed.push({
          entityLabel: `301 ${fromPath}`,
          error: err instanceof Error ? err.message : 'Failed to create redirect.',
        });
      }
    }
  }

  return {
    rewrittenLinks,
    unlinkedLinks,
    updatedArticles,
    updatedProducts,
    createdRedirects,
    failed,
  };
}
