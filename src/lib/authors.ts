import type { Article, PublicAuthor } from '../types/cms';
import { isProductReviewArticle } from './articleKind';
import { formatSlugLabel, isSafeHttpUrl, resolveAbsoluteUrl, slugify } from './seo';

export interface DirectoryAuthor {
  id: string;
  key: string;
  slug: string;
  displayName: string;
  roleLabel: string;
  location: string;
  expertise: string;
  bio: string;
  avatarUrl: string;
  coverImageUrl: string;
  websiteUrl: string;
  socialInstagram: string;
  socialPinterest: string;
  socialLinkedin: string;
  articles: Article[];
  blogCount: number;
  reviewCount: number;
  totalCount: number;
  latestPublishedAt: string;
  categories: string[];
  isFromDirectory: boolean;
}

const DEFAULT_AUTHOR_BIO =
  'Testing everyday beauty, wardrobe, and serene home essentials with a calm, practical editorial eye.';

export function getAuthorSlugFromNameOrId(displayName?: string, id?: string): string {
  const fromName = slugify((displayName || '').trim());
  if (fromName) return fromName;
  const fromId = slugify((id || '').trim());
  return fromId || 'editorial-team';
}

export function getAuthorProfileUrl(slugOrName: string, fallbackId?: string): string {
  const clean = slugify(slugOrName) || slugify(fallbackId || '') || 'editorial-team';
  return `/authors/${encodeURIComponent(clean)}`;
}

export function getAuthorRssPath(slug: string): string {
  return `/authors/${encodeURIComponent(slug)}/rss.xml`;
}

function cleanSafeUrl(url?: string): string {
  const trimmed = (url || '').trim();
  return trimmed && isSafeHttpUrl(trimmed) ? trimmed : '';
}

function ensureUniqueSlug(baseSlug: string, used: Set<string>): string {
  let candidate = baseSlug || 'author';
  if (!used.has(candidate)) {
    used.add(candidate);
    return candidate;
  }
  let suffix = 2;
  while (used.has(`${candidate}-${suffix}`)) {
    suffix += 1;
  }
  const unique = `${candidate}-${suffix}`;
  used.add(unique);
  return unique;
}

/**
 * Builds the canonical public authors directory by combining managed `publicAuthors`
 * records with any legacy article bylines not yet saved to the directory.
 */
export function buildPublicAuthorsDirectory(
  publicAuthors: PublicAuthor[],
  articles: Article[]
): DirectoryAuthor[] {
  const usedSlugs = new Set<string>();
  const byId = new Map<string, DirectoryAuthor>();
  const byNameLower = new Map<string, DirectoryAuthor>();

  for (const author of publicAuthors) {
    const cleanName = (author.displayName || '').trim();
    if (!cleanName) continue;
    const baseSlug = getAuthorSlugFromNameOrId(cleanName, author.id);
    const slug = ensureUniqueSlug(baseSlug, usedSlugs);
    const entry: DirectoryAuthor = {
      id: author.id,
      key: author.id,
      slug,
      displayName: cleanName,
      roleLabel: (author.roleLabel || '').trim() || 'Editorial Contributor',
      location: (author.location || '').trim(),
      expertise: (author.expertise || '').trim(),
      bio: (author.bio || '').trim() || DEFAULT_AUTHOR_BIO,
      avatarUrl: (author.avatarUrl || '').trim(),
      coverImageUrl: cleanSafeUrl(author.coverImageUrl),
      websiteUrl: cleanSafeUrl(author.websiteUrl),
      socialInstagram: cleanSafeUrl(author.socialInstagram),
      socialPinterest: cleanSafeUrl(author.socialPinterest),
      socialLinkedin: cleanSafeUrl(author.socialLinkedin),
      articles: [],
      blogCount: 0,
      reviewCount: 0,
      totalCount: 0,
      latestPublishedAt: '',
      categories: [],
      isFromDirectory: true,
    };
    if (author.id) byId.set(author.id, entry);
    byNameLower.set(cleanName.toLowerCase(), entry);
  }

  for (const article of articles) {
    const cleanId = (article.authorId || '').trim();
    const cleanName = (article.authorName || '').trim();
    let target: DirectoryAuthor | undefined;

    if (cleanId && byId.has(cleanId)) {
      target = byId.get(cleanId);
    } else if (cleanName && byNameLower.has(cleanName.toLowerCase())) {
      target = byNameLower.get(cleanName.toLowerCase());
    } else if (cleanName) {
      const syntheticId = cleanId || `name:${cleanName.toLowerCase()}`;
      const baseSlug = getAuthorSlugFromNameOrId(cleanName, cleanId);
      const slug = ensureUniqueSlug(baseSlug, usedSlugs);
      target = {
        id: syntheticId,
        key: syntheticId,
        slug,
        displayName: cleanName,
        roleLabel: 'Editorial Contributor',
        location: '',
        expertise: '',
        bio: (article.authorBio || '').trim() || DEFAULT_AUTHOR_BIO,
        avatarUrl: (article.authorAvatar || '').trim(),
        coverImageUrl: '',
        websiteUrl: '',
        socialInstagram: '',
        socialPinterest: '',
        socialLinkedin: '',
        articles: [],
        blogCount: 0,
        reviewCount: 0,
        totalCount: 0,
        latestPublishedAt: '',
        categories: [],
        isFromDirectory: false,
      };
      byId.set(syntheticId, target);
      byNameLower.set(cleanName.toLowerCase(), target);
    }

    if (!target) continue;
    target.articles.push(article);
    if (!target.avatarUrl && article.authorAvatar?.trim()) {
      target.avatarUrl = article.authorAvatar.trim();
    }
    if (isProductReviewArticle(article)) {
      target.reviewCount += 1;
    } else {
      target.blogCount += 1;
    }
    target.totalCount += 1;
    if (article.publishedAt && article.publishedAt > target.latestPublishedAt) {
      target.latestPublishedAt = article.publishedAt;
    }
    if (article.categorySlug && !target.categories.includes(article.categorySlug)) {
      target.categories.push(article.categorySlug);
    }
  }

  const all = Array.from(new Set(byId.values()));
  all.forEach((entry) => {
    entry.articles.sort((a, b) => (b.publishedAt || '').localeCompare(a.publishedAt || ''));
  });

  return all.sort((a, b) => {
    if (b.totalCount !== a.totalCount) return b.totalCount - a.totalCount;
    if (a.isFromDirectory !== b.isFromDirectory) return a.isFromDirectory ? -1 : 1;
    return a.displayName.localeCompare(b.displayName);
  });
}

export function findDirectoryAuthor(
  directory: DirectoryAuthor[],
  slugOrId: string
): DirectoryAuthor | undefined {
  const raw = decodeURIComponent(slugOrId || '').trim();
  if (!raw) return undefined;
  const lower = raw.toLowerCase();
  const normalizedSlug = slugify(raw);

  return (
    directory.find((a) => a.slug.toLowerCase() === lower) ||
    directory.find((a) => a.id.toLowerCase() === lower) ||
    directory.find((a) => slugify(a.displayName) === normalizedSlug)
  );
}

export function resolveArticleDirectoryAuthor(
  article: Article,
  directory: DirectoryAuthor[]
): DirectoryAuthor | undefined {
  const cleanId = (article.authorId || '').trim();
  const cleanName = (article.authorName || '').trim().toLowerCase();
  if (cleanId) {
    const byId = directory.find((a) => a.id === cleanId);
    if (byId) return byId;
  }
  if (cleanName) {
    return directory.find((a) => a.displayName.toLowerCase() === cleanName);
  }
  return undefined;
}

export function splitAuthorName(displayName: string): { firstName?: string; lastName?: string } {
  const parts = displayName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return {};
  if (parts.length === 1) return { firstName: parts[0] };
  return {
    firstName: parts[0],
    lastName: parts.slice(1).join(' '),
  };
}

export function parseAuthorKnowsAbout(expertise?: string, categories?: string[]): string[] {
  const seen = new Set<string>();
  const topics: string[] = [];

  const pushTopic = (raw: string) => {
    const clean = raw.trim().replace(/\s+/g, ' ');
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    topics.push(clean);
  };

  if (expertise) {
    expertise.split(/[,;|•]+/).forEach((part) => pushTopic(part));
  }

  if (categories) {
    categories.forEach((slug) => {
      if (slug) pushTopic(formatSlugLabel(slug));
    });
  }

  return topics;
}

export interface BuildAuthorPersonSchemaOptions {
  author: DirectoryAuthor;
  origin: string;
  organizationId?: string;
  includeMainEntityOfPage?: boolean;
}

export function buildAuthorPersonSchema({
  author,
  origin,
  organizationId,
  includeMainEntityOfPage = true,
}: BuildAuthorPersonSchemaOptions): Record<string, unknown> {
  const canonical = `${origin}/authors/${encodeURIComponent(author.slug)}`;
  const absAvatar = resolveAbsoluteUrl(author.avatarUrl, origin);
  const { firstName, lastName } = splitAuthorName(author.displayName);
  const knowsAbout = parseAuthorKnowsAbout(author.expertise, author.categories);
  const sameAs = Array.from(
    new Set(
      [
        author.websiteUrl,
        author.socialInstagram,
        author.socialPinterest,
        author.socialLinkedin,
      ].filter(Boolean)
    )
  );

  const schema: Record<string, unknown> = {
    '@type': 'Person',
    '@id': `${canonical}#person`,
    identifier: author.slug,
    name: author.displayName,
    url: canonical,
    jobTitle: author.roleLabel,
    description: author.bio,
  };

  if (firstName) schema.givenName = firstName;
  if (lastName) schema.familyName = lastName;
  if (includeMainEntityOfPage) {
    schema.mainEntityOfPage = { '@id': canonical };
  }
  if (absAvatar) {
    schema.image = {
      '@type': 'ImageObject',
      url: absAvatar,
      caption: `${author.displayName} – ${author.roleLabel}`,
    };
  }
  if (author.location) {
    schema.homeLocation = {
      '@type': 'Place',
      name: author.location,
    };
  }
  if (knowsAbout.length > 0) {
    schema.knowsAbout = knowsAbout;
  }
  if (organizationId) {
    schema.worksFor = { '@id': organizationId };
    schema.affiliation = { '@id': organizationId };
  }
  schema.publishingPrinciples = `${origin}/about`;
  if (sameAs.length > 0) {
    schema.sameAs = sameAs;
  }

  return schema;
}

