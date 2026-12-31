import { memo } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Bookmark } from 'lucide-react';
import type { Article } from '../types/cms';
import { getArticleUrl, resolveFeaturedImageAlt } from '../lib/seo';
import { isProductReviewArticle } from '../lib/articleKind';
import { getAuthorProfileUrl } from '../lib/authors';
import { prefetchRoute } from '../lib/routePrefetch';
import { useSiteData } from '../context/SiteDataContext';
import { useWishlist } from '../context/WishlistContext';
import { EditorialImage } from './EditorialImage';
import { ReadingTimeBadge } from './ReadingTimeBadge';

const CATEGORY_LABELS: Record<string, string> = {
  beauty: 'Beauty',
  fashion: 'Fashion',
  'home-decor': 'Home Decor',
};

function formatSubcategory(slug?: string): string {
  if (!slug) return '';
  return slug
    .split('-')
    .map((s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : ''))
    .join(' ');
}

export const ArticleCard = memo(function ArticleCard({
  article,
  showTypeLabel = false,
}: {
  article: Article;
  showTypeLabel?: boolean;
}) {
  const { publicAuthors } = useSiteData();
  const { isSaved, toggleWishlist } = useWishlist();
  const href = getArticleUrl(article);
  const excerpt = article.shortDescription || article.summary || '';
  const subLabel = formatSubcategory(article.subcategorySlug);
  const saved = isSaved(article.id) || isSaved(article.slug);
  const isReview = isProductReviewArticle(article);
  const matchedAuthor = publicAuthors.find((a) => a.id === article.authorId);
  const authorDisplayName =
    (article.authorName || '').trim() || matchedAuthor?.displayName || 'Editorial Team';
  const authorUrl = getAuthorProfileUrl(matchedAuthor?.displayName || authorDisplayName, article.authorId);

  return (
    <article
      className="group matte-card rounded-2xl overflow-hidden flex flex-col"
      onMouseEnter={() => prefetchRoute(href)}
      onTouchStart={() => prefetchRoute(href)}
    >
      <div className="relative aspect-[4/3] overflow-hidden bg-[#F2EAE2]">
        <Link to={href} onFocus={() => prefetchRoute(href)} className="block w-full h-full">
          <EditorialImage
            src={article.featuredImage}
            alt={resolveFeaturedImageAlt(article.featuredImageAlt, article.featuredImage, article.title)}
            fallbackTitle={article.title}
            width={640}
            height={480}
            sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw"
            className="w-full h-full object-cover matte-img-zoom"
          />
        </Link>
        <button
          type="button"
          onClick={() => toggleWishlist(article)}
          aria-label={saved ? `Remove ${article.title} from wishlist` : `Save ${article.title} to wishlist`}
          aria-pressed={saved}
          title={saved ? 'Remove from wishlist' : 'Save to wishlist'}
          className={`absolute top-2.5 right-2.5 z-10 w-9 h-9 rounded-full border flex items-center justify-center matte-shadow-xs transition-all duration-200 cursor-pointer ${
            saved
              ? 'bg-[#A56572] border-[#A56572] text-white hover:bg-[#925562]'
              : 'bg-[#FCF9F4]/95 border-[#EAE1D6] text-[#4A4643] hover:bg-[#FFFDFA] hover:text-[#A56572] hover:border-[#D9CBBF]'
          }`}
        >
          <Bookmark
            className={`w-4 h-4 ${saved ? 'fill-current' : ''}`}
            strokeWidth={1.75}
          />
        </button>
      </div>

      <div className="p-4 sm:p-5 lg:p-6 flex-1 flex flex-col">
        <div className="flex flex-wrap items-center gap-2 text-[11px] sm:text-xs text-[#7B736C] mb-2">
          <span className="uppercase tracking-wider font-medium text-[#A56572]">
            <Link
              to={`/${article.categorySlug}`}
              className="hover:underline underline-offset-2"
            >
              {CATEGORY_LABELS[article.categorySlug] || formatSubcategory(article.categorySlug)}
            </Link>
            {subLabel && article.subcategorySlug ? (
              <>
                {' · '}
                <Link
                  to={`/${article.categorySlug}/${article.subcategorySlug}`}
                  className="hover:underline underline-offset-2"
                >
                  {subLabel}
                </Link>
              </>
            ) : null}
          </span>
          {showTypeLabel && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-[11px] font-medium text-[#8C715B]">
                {isReview ? 'Review' : 'Journal'}
              </span>
            </>
          )}
          {article.publishedAt && (
            <>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{article.publishedAt.slice(0, 10)}</span>
            </>
          )}
          <ReadingTimeBadge article={article} className="ml-auto" />
        </div>

        <h3 className="font-serif text-lg sm:text-xl lg:text-2xl font-semibold text-[#34312F] leading-snug mb-2">
          <Link to={href} className="hover:text-[#A56572] transition-colors">
            {article.title}
          </Link>
        </h3>

        <p className="text-sm text-[#5E5751] leading-relaxed line-clamp-2 sm:line-clamp-3 mb-4 sm:mb-5 flex-1">
          {excerpt}
        </p>

        <div className="pt-3.5 sm:pt-4 border-t border-[#F3ECE6] flex items-center justify-between gap-3 text-xs text-[#7B736C]">
          <Link
            to={authorUrl}
            className="truncate hover:text-[#A56572] transition-colors"
          >
            By {authorDisplayName}
          </Link>
          <Link
            to={href}
            className="group/link inline-flex items-center gap-1.5 min-h-[36px] text-sm font-medium text-[#34312F] hover:text-[#A56572] transition-colors whitespace-nowrap"
          >
            <span>Read More</span>
            <ArrowRight className="w-4 h-4 transition-transform duration-200 group-hover/link:translate-x-0.5" />
          </Link>
        </div>
      </div>
    </article>
  );
});
