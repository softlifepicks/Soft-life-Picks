import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, BookOpen } from 'lucide-react';
import { isProductReviewArticle } from '../lib/articleKind';
import { getArticleUrl, resolveFeaturedImageAlt } from '../lib/seo';
import { prefetchRoute } from '../lib/routePrefetch';
import type { Article } from '../types/cms';
import { EditorialImage } from './EditorialImage';
import { ReadingTimeBadge } from './ReadingTimeBadge';

const CATEGORY_LABELS: Record<string, string> = {
  beauty: 'Beauty',
  fashion: 'Fashion',
  'home-decor': 'Home Decor',
};

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'your', 'our', 'are', 'but',
  'not', 'you', 'all', 'can', 'has', 'have', 'was', 'will', 'how', 'why', 'what',
  'best', 'top', 'review', 'guide', 'tips', 'daily', 'everyday', 'routine', 'soft',
  'life', 'picks', 'new', 'more', 'most', 'into', 'over', 'about', 'after', 'before',
]);

function formatSlugLabel(slug?: string): string {
  if (!slug) return '';
  return slug
    .split('-')
    .map((part) => (part ? part.charAt(0).toUpperCase() + part.slice(1) : ''))
    .join(' ');
}

function getDateSortKey(article: Article): string {
  if (article.publishedAt) return article.publishedAt;
  if (typeof article.updatedAt === 'string') return article.updatedAt.slice(0, 10);
  return '';
}

function extractKeywords(...values: Array<string | undefined>): Set<string> {
  const result = new Set<string>();
  for (const val of values) {
    if (!val) continue;
    const tokens = val.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/);
    for (const token of tokens) {
      if (token.length >= 4 && !STOP_WORDS.has(token)) {
        result.add(token);
      }
    }
  }
  return result;
}

export function selectRelatedBlogGuides(
  currentArticle: Article,
  allArticles: Article[],
  options?: {
    productName?: string;
    brandName?: string;
    maxItems?: number;
  }
): { guides: Article[]; hasDirectCategoryMatch: boolean } {
  const maxItems = options?.maxItems ?? 3;
  const currentTags = new Set(
    (currentArticle.tags || []).map((t) => t.trim().toLowerCase()).filter(Boolean)
  );
  const reviewKeywords = extractKeywords(
    currentArticle.productName,
    options?.productName,
    options?.brandName,
    currentArticle.title
  );

  const scored = allArticles
    .filter((candidate) => {
      if (candidate.id === currentArticle.id || candidate.slug === currentArticle.slug) {
        return false;
      }
      if (candidate.status && candidate.status !== 'published') return false;
      return !isProductReviewArticle(candidate);
    })
    .map((candidate) => {
      let score = 0;
      const sameCategory = candidate.categorySlug === currentArticle.categorySlug;
      if (sameCategory) score += 5;

      if (
        currentArticle.subcategorySlug &&
        candidate.subcategorySlug === currentArticle.subcategorySlug
      ) {
        score += 7;
      }

      let tagMatches = 0;
      for (const tag of candidate.tags || []) {
        if (currentTags.has(tag.trim().toLowerCase())) {
          tagMatches += 1;
        }
      }
      score += Math.min(tagMatches * 4, 12);

      if (reviewKeywords.size > 0) {
        const candidateKeywords = extractKeywords(
          candidate.title,
          candidate.shortDescription,
          candidate.summary
        );
        let keywordMatches = 0;
        for (const kw of reviewKeywords) {
          if (candidateKeywords.has(kw)) {
            keywordMatches += 1;
          }
        }
        score += Math.min(keywordMatches * 2, 6);
      }

      if (candidate.featured || candidate.pinned) score += 1;

      return {
        candidate,
        sameCategory,
        score,
        dateKey: getDateSortKey(candidate),
      };
    })
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (b.dateKey !== a.dateKey) return b.dateKey.localeCompare(a.dateKey);
      return a.candidate.title.localeCompare(b.candidate.title);
    });

  const picked = scored.slice(0, maxItems);
  return {
    guides: picked.map((x) => x.candidate),
    hasDirectCategoryMatch: picked.some((x) => x.sameCategory),
  };
}

interface RelatedBlogGuidesSectionProps {
  currentArticle: Article;
  guides: Article[];
  hasDirectCategoryMatch: boolean;
  categoryName?: string;
}

export function RelatedBlogGuidesSection({
  currentArticle,
  guides,
  hasDirectCategoryMatch,
  categoryName,
}: RelatedBlogGuidesSectionProps) {
  const browseHref = useMemo(
    () =>
      hasDirectCategoryMatch && currentArticle.categorySlug
        ? `/blog?category=${encodeURIComponent(currentArticle.categorySlug)}`
        : '/blog',
    [hasDirectCategoryMatch, currentArticle.categorySlug]
  );

  if (guides.length === 0) return null;

  const browseLabel =
    hasDirectCategoryMatch && categoryName
      ? `More ${categoryName} Guides`
      : 'Explore All Guides';

  const subtitle =
    hasDirectCategoryMatch && categoryName
      ? `Curated ${categoryName.toLowerCase()} routines, styling tips, and editorial guides paired with this review.`
      : 'Curated routines, practical tips, and editorial guides from our journal to help you get the most from your picks.';

  const gridColsClass =
    guides.length === 1
      ? 'grid-cols-1 max-w-md'
      : guides.length === 2
      ? 'grid-cols-1 sm:grid-cols-2'
      : 'grid-cols-1 md:grid-cols-3';

  return (
    <section
      aria-labelledby="related-blog-guides-heading"
      className="cv-auto max-w-6xl mx-auto px-5 sm:px-8 pt-8 pb-4"
    >
      <div className="rounded-3xl bg-[#F8F4F0] border border-[#E7DFD7] p-6 sm:p-10">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
          <div className="max-w-2xl">
            <p className="inline-flex items-center gap-1.5 text-[11px] uppercase tracking-[0.22em] font-medium text-[#A56572] mb-2">
              <BookOpen className="w-3.5 h-3.5" strokeWidth={1.85} aria-hidden="true" />
              <span>From the Journal</span>
            </p>
            <h2
              id="related-blog-guides-heading"
              className="font-serif text-3xl sm:text-4xl font-semibold text-[#34312F] leading-tight"
            >
              Related Blog Guides
            </h2>
            <p className="text-sm sm:text-base text-[#5E5751] mt-2 leading-relaxed">
              {subtitle}
            </p>
          </div>

          <Link
            to={browseHref}
            className="group inline-flex items-center gap-1.5 text-sm font-medium text-[#34312F] hover:text-[#A56572] border-b border-[#D9CBBF] hover:border-[#A56572] pb-0.5 transition-colors self-start sm:self-auto whitespace-nowrap"
          >
            <span>{browseLabel}</span>
            <ArrowRight
              className="w-4 h-4 transition-transform duration-200 group-hover:translate-x-0.5"
              strokeWidth={1.75}
            />
          </Link>
        </div>

        <div className={`grid ${gridColsClass} gap-6`}>
          {guides.map((guide) => {
            const href = getArticleUrl(guide);
            const catLabel =
              CATEGORY_LABELS[guide.categorySlug] || formatSlugLabel(guide.categorySlug);
            const subLabel = formatSlugLabel(guide.subcategorySlug);
            const excerpt = guide.shortDescription || guide.summary || '';

            return (
              <article
                key={guide.id}
                onMouseEnter={() => prefetchRoute(href)}
                onTouchStart={() => prefetchRoute(href)}
                className="group bg-[#FFFDFA] border border-[#E8DDD4] rounded-2xl overflow-hidden flex flex-col transition-all duration-200 hover:border-[#D4C3B6] matte-shadow-xs"
              >
                <Link
                  to={href}
                  onFocus={() => prefetchRoute(href)}
                  className="block aspect-[16/10] overflow-hidden bg-[#EFE8E1]"
                >
                  <EditorialImage
                    src={guide.featuredImage}
                    alt={resolveFeaturedImageAlt(guide.featuredImageAlt, guide.featuredImage, guide.title)}
                    fallbackTitle={guide.title}
                    className="w-full h-full object-cover matte-img-zoom"
                  />
                </Link>

                <div className="p-5 flex-1 flex flex-col">
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#7B736C] mb-2">
                    <span className="uppercase tracking-wider font-medium text-[#A56572]">
                      {catLabel}
                      {subLabel ? ` · ${subLabel}` : ''}
                    </span>
                    <ReadingTimeBadge article={guide} className="ml-auto" />
                  </div>

                  <h3 className="font-serif text-xl font-semibold text-[#34312F] leading-snug mb-2">
                    <Link
                      to={href}
                      className="hover:text-[#A56572] transition-colors line-clamp-2"
                    >
                      {guide.title}
                    </Link>
                  </h3>

                  {excerpt && (
                    <p className="text-sm text-[#5E5751] leading-relaxed line-clamp-2 mb-4 flex-1">
                      {excerpt}
                    </p>
                  )}

                  <div className="pt-3 border-t border-[#F1EAE3] flex items-center justify-between gap-2 mt-auto">
                    <span className="text-xs text-[#7B736C] truncate">
                      {guide.authorName || 'Editorial Team'}
                    </span>
                    <Link
                      to={href}
                      className="group/link inline-flex items-center gap-1 text-xs font-medium text-[#34312F] hover:text-[#A56572] transition-colors whitespace-nowrap"
                    >
                      <span>Read Guide</span>
                      <ArrowRight
                        className="w-3.5 h-3.5 transition-transform duration-200 group-hover/link:translate-x-0.5"
                        strokeWidth={1.8}
                      />
                    </Link>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}
