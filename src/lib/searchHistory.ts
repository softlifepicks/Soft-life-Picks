import type { Article, Category, Product } from '../types/cms';

const RECENT_SEARCHES_KEY = 'softlifepicks_recent_searches_v1';
const MAX_RECENT_SEARCHES = 6;

export function getRecentSearches(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(RECENT_SEARCHES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      .slice(0, MAX_RECENT_SEARCHES);
  } catch {
    return [];
  }
}

export function addRecentSearch(query: string): string[] {
  const clean = query.trim().replace(/\s+/g, ' ');
  if (!clean || clean.length < 2) return getRecentSearches();
  const existing = getRecentSearches();
  const next = [
    clean,
    ...existing.filter((item) => item.toLowerCase() !== clean.toLowerCase()),
  ].slice(0, MAX_RECENT_SEARCHES);
  try {
    window.localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota or private-mode errors
  }
  return next;
}

export function removeRecentSearch(query: string): string[] {
  const next = getRecentSearches().filter(
    (item) => item.toLowerCase() !== query.trim().toLowerCase()
  );
  try {
    window.localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage errors
  }
  return next;
}

export function clearRecentSearches(): void {
  try {
    window.localStorage.removeItem(RECENT_SEARCHES_KEY);
  } catch {
    // Ignore storage errors
  }
}

function tokenize(query: string): string[] {
  return query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
}

/**
 * Scores an article against a search query (0 means no match).
 * Higher weights reward exact phrase and title/product/tag hits.
 */
export function scoreArticleMatch(article: Article, query: string): number {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return 0;

  const tokens = tokenize(normalized);
  const title = (article.title || '').toLowerCase();
  const productName = (article.productName || '').toLowerCase();
  const shortDesc = (article.shortDescription || '').toLowerCase();
  const summary = (article.summary || '').toLowerCase();
  const cat = (article.categorySlug || '').toLowerCase();
  const sub = (article.subcategorySlug || '').toLowerCase();
  const tags = (article.tags || []).map((t) => t.toLowerCase());
  const haystack = `${title} ${productName} ${shortDesc} ${summary} ${cat} ${sub} ${tags.join(' ')}`;

  if (!tokens.every((token) => haystack.includes(token))) {
    return 0;
  }

  let score = 1;
  if (title.includes(normalized)) score += 12;
  if (title.startsWith(normalized)) score += 6;
  if (productName && productName.includes(normalized)) score += 10;
  if (tags.some((t) => t === normalized)) score += 9;
  else if (tags.some((t) => t.includes(normalized))) score += 5;
  if (shortDesc.includes(normalized)) score += 4;
  if (summary.includes(normalized)) score += 3;
  if (cat.includes(normalized) || sub.includes(normalized)) score += 4;

  for (const token of tokens) {
    if (title.includes(token)) score += 3;
    if (productName.includes(token)) score += 2;
    if (tags.some((t) => t.includes(token))) score += 2;
  }
  return score;
}

/**
 * Scores a product against a search query (0 means no match).
 */
export function scoreProductMatch(product: Product, query: string): number {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return 0;

  const tokens = tokenize(normalized);
  const name = (product.name || '').toLowerCase();
  const brand = (product.brand || '').toLowerCase();
  const desc = (product.description || '').toLowerCase();
  const cat = (product.categorySlug || '').toLowerCase();
  const sub = (product.subcategorySlug || '').toLowerCase();
  const pros = (product.pros || []).join(' ').toLowerCase();
  const haystack = `${name} ${brand} ${desc} ${cat} ${sub} ${pros}`;

  if (!tokens.every((token) => haystack.includes(token))) {
    return 0;
  }

  let score = 1;
  if (name.includes(normalized)) score += 12;
  if (name.startsWith(normalized)) score += 6;
  if (brand.includes(normalized)) score += 8;
  if (cat.includes(normalized) || sub.includes(normalized)) score += 4;
  if (desc.includes(normalized)) score += 3;
  if (pros.includes(normalized)) score += 2;

  for (const token of tokens) {
    if (name.includes(token)) score += 3;
    if (brand.includes(token)) score += 2;
  }
  return score;
}

export function scoreCategoryMatch(category: Category, query: string): number {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return 0;
  const name = (category.name || '').toLowerCase();
  const desc = (category.description || '').toLowerCase();
  const slug = (category.slug || '').toLowerCase();

  let score = 0;
  if (name === normalized) score += 16;
  else if (name.includes(normalized)) score += 10;
  if (slug.includes(normalized)) score += 6;
  if (desc.includes(normalized)) score += 3;
  return score;
}

/**
 * Derives popular suggested search terms directly from live categories & tags.
 */
export function getPopularSearchTerms(
  categories: Category[],
  articles: Article[],
  limit = 6
): string[] {
  const terms: string[] = [];
  const seen = new Set<string>();

  const pushTerm = (value: string) => {
    const clean = value.trim();
    const key = clean.toLowerCase();
    if (!clean || seen.has(key) || terms.length >= limit) return;
    seen.add(key);
    terms.push(clean);
  };

  // Prioritize frequent tags first for specific discovery
  const tagCounts = new Map<string, number>();
  for (const a of articles) {
    for (const raw of a.tags || []) {
      const clean = raw.trim();
      if (clean.length >= 3 && clean.length <= 24) {
        tagCounts.set(clean, (tagCounts.get(clean) || 0) + 1);
      }
    }
  }
  Array.from(tagCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .forEach(([tag]) => pushTerm(tag));

  // Fill remaining slots with top-level and sub-category names
  categories
    .filter((c) => !c.parentSlug)
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .forEach((c) => pushTerm(c.name));

  categories
    .filter((c) => Boolean(c.parentSlug))
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .forEach((c) => pushTerm(c.name));

  return terms;
}
