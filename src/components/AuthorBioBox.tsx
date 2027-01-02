import { Link } from 'react-router-dom';
import {
  ArrowRight,
  BookOpen,
  Calendar,
  Clock,
  FileText,
  Globe,
  MapPin,
} from 'lucide-react';
import { isProductReviewArticle } from '../lib/articleKind';
import type { DirectoryAuthor } from '../lib/authors';
import {
  getArticleUrl,
  getReadingTimeMinutes,
  resolveFeaturedImageAlt,
} from '../lib/seo';
import type { Article } from '../types/cms';
import { EditorialImage } from './EditorialImage';

function InstagramIcon({ className = 'w-3.5 h-3.5' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="3" y="3" width="18" height="18" rx="5" />
      <circle cx="12" cy="12" r="4" />
      <circle cx="17.5" cy="6.5" r="0.8" fill="currentColor" stroke="none" />
    </svg>
  );
}

function PinterestIcon({ className = 'w-3.5 h-3.5' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="9.5" />
      <path d="M11.2 10.6L8.8 20.9" />
      <path d="M8.6 13.3c-.8-1.9.3-5.1 3.6-5.3 3-.2 4.6 2 4.1 4.5-.4 2-2.1 3.1-3.7 3.1-1 0-1.7-.5-2-1.3" />
    </svg>
  );
}

function LinkedInIcon({ className = 'w-3.5 h-3.5' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="3" y="3" width="18" height="18" rx="3" />
      <path d="M8 11v5" />
      <path d="M8 8v.01" />
      <path d="M12 16v-5" />
      <path d="M16 16v-3a2 2 0 0 0-4 0" />
    </svg>
  );
}

function countRecentPosts(articles: Article[], days = 30): number {
  const cutoffMs = Date.now() - days * 24 * 60 * 60 * 1000;
  return articles.reduce((sum, art) => {
    const rawDate =
      art.publishedAt || (typeof art.updatedAt === 'string' ? art.updatedAt : '');
    if (!rawDate) return sum;
    const parsed = Date.parse(rawDate);
    if (!Number.isFinite(parsed)) return sum;
    return parsed >= cutoffMs ? sum + 1 : sum;
  }, 0);
}

interface AuthorBioBoxProps {
  author: DirectoryAuthor;
  bioOverride?: string;
  avatarOverride?: string;
  nameOverride?: string;
  excludeArticleId?: string;
  excludeArticleSlug?: string;
  /** Prioritize product reviews in the recent works grid (defaults to true on reviews). */
  preferReviews?: boolean;
  showDirectoryLink?: boolean;
}

export function AuthorBioBox({
  author,
  bioOverride,
  avatarOverride,
  nameOverride,
  excludeArticleId,
  excludeArticleSlug,
  preferReviews = true,
  showDirectoryLink = false,
}: AuthorBioBoxProps) {
  const displayName = (nameOverride || '').trim() || author.displayName;
  const bio = (bioOverride || '').trim() || author.bio;
  const avatarUrl = (avatarOverride || '').trim() || author.avatarUrl;
  const profileUrl = `/authors/${encodeURIComponent(author.slug)}`;
  const firstName = displayName.split(/\s+/)[0] || displayName;

  const socialLinks = [
    author.websiteUrl
      ? {
          id: 'website',
          label: 'Website',
          href: author.websiteUrl,
          icon: <Globe className="w-3.5 h-3.5" aria-hidden="true" />,
        }
      : null,
    author.socialInstagram
      ? {
          id: 'instagram',
          label: 'Instagram',
          href: author.socialInstagram,
          icon: <InstagramIcon />,
        }
      : null,
    author.socialPinterest
      ? {
          id: 'pinterest',
          label: 'Pinterest',
          href: author.socialPinterest,
          icon: <PinterestIcon />,
        }
      : null,
    author.socialLinkedin
      ? {
          id: 'linkedin',
          label: 'LinkedIn',
          href: author.socialLinkedin,
          icon: <LinkedInIcon />,
        }
      : null,
  ].filter((item): item is NonNullable<typeof item> => Boolean(item));

  const otherArticles = author.articles.filter((a) => {
    if (excludeArticleId && (a.id === excludeArticleId || a.slug === excludeArticleId)) {
      return false;
    }
    if (excludeArticleSlug && (a.slug === excludeArticleSlug || a.id === excludeArticleSlug)) {
      return false;
    }
    return true;
  });

  const sortedRecent = preferReviews
    ? [
        ...otherArticles.filter((a) => isProductReviewArticle(a)),
        ...otherArticles.filter((a) => !isProductReviewArticle(a)),
      ]
    : otherArticles;

  const recentItems = sortedRecent.slice(0, 3);
  const recentReviewCount = recentItems.filter((a) => isProductReviewArticle(a)).length;
  const hasOnlyReviews = recentItems.length > 0 && recentReviewCount === recentItems.length;
  const recentPostCount = countRecentPosts(author.articles, 30);

  const recentHeading = hasOnlyReviews
    ? `Recent Reviews by ${firstName}`
    : recentReviewCount > 0
    ? `Recent Reviews & Guides by ${firstName}`
    : `More from ${firstName}`;

  const viewMoreHref =
    author.reviewCount > 0 && preferReviews
      ? `/reviews?author=${encodeURIComponent(author.key)}`
      : profileUrl;
  const viewMoreLabel =
    author.reviewCount > 0 && preferReviews ? 'All reviews' : 'All articles';

  return (
    <section
      aria-label={`About ${displayName}`}
      className="bg-[#FAF7F4] border border-[#EAE1D8] rounded-3xl p-6 sm:p-8 matte-shadow-xs space-y-6"
    >
      {/* Top Eyebrow Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-[#EAE1D8]">
        <span className="text-[11px] uppercase tracking-[0.2em] font-medium text-[#A56572]">
          About the Author
        </span>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#7B736C] tabular-nums">
          {author.location && (
            <span className="inline-flex items-center gap-1">
              <MapPin className="w-3 h-3 shrink-0" aria-hidden="true" />
              <span>{author.location}</span>
            </span>
          )}
          {author.latestPublishedAt && (
            <span className="inline-flex items-center gap-1">
              <Calendar className="w-3 h-3 text-[#A56572] shrink-0" aria-hidden="true" />
              <span>Updated {author.latestPublishedAt.slice(0, 10)}</span>
            </span>
          )}
        </div>
      </div>

      {/* Author Identity & Bio */}
      <div className="flex flex-col sm:flex-row items-start gap-5">
        <Link
          to={profileUrl}
          aria-label={`View ${displayName}'s author profile`}
          className="w-20 h-20 sm:w-24 sm:h-24 rounded-full overflow-hidden border border-[#E7DFD7] bg-[#F4E8E5] shrink-0 flex items-center justify-center font-serif text-3xl font-semibold text-[#A56572] hover:border-[#C9A98F] transition-colors"
        >
          {avatarUrl ? (
            <EditorialImage
              src={avatarUrl}
              alt={displayName}
              width={96}
              height={96}
              sizes="96px"
              fallbackTitle={displayName}
              className="w-full h-full object-cover"
            />
          ) : (
            <span>{displayName.charAt(0).toUpperCase()}</span>
          )}
        </Link>

        <div className="min-w-0 flex-1 space-y-2.5">
          <div className="space-y-0.5">
            <h3 className="font-serif text-2xl sm:text-[1.7rem] font-semibold text-[#34312F] leading-tight">
              <Link to={profileUrl} className="hover:text-[#A56572] transition-colors">
                {displayName}
              </Link>
            </h3>
            <p className="text-xs font-medium text-[#7B736C]">
              <span>{author.roleLabel}</span>
              {author.expertise && (
                <>
                  <span aria-hidden="true" className="mx-1.5">
                    ·
                  </span>
                  <span>Covers {author.expertise}</span>
                </>
              )}
            </p>
          </div>

          <p className="text-sm sm:text-[15px] text-[#5E5751] leading-relaxed">{bio}</p>

          {/* Author Stats & Social Links */}
          <div className="pt-2 flex flex-wrap items-center gap-2 text-xs">
            {author.reviewCount > 0 && (
              <Link
                to={`/reviews?author=${encodeURIComponent(author.key)}`}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#FFFDFA] border border-[#E7DFD7] hover:border-[#A56572] text-[#4A4643] hover:text-[#A56572] font-medium transition-colors tabular-nums"
              >
                <FileText className="w-3.5 h-3.5 text-[#A56572]" aria-hidden="true" />
                <span>
                  {author.reviewCount} {author.reviewCount === 1 ? 'Review' : 'Reviews'}
                </span>
              </Link>
            )}
            {author.blogCount > 0 && (
              <Link
                to={`/blog?author=${encodeURIComponent(author.key)}`}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#FFFDFA] border border-[#E7DFD7] hover:border-[#A56572] text-[#4A4643] hover:text-[#A56572] font-medium transition-colors tabular-nums"
              >
                <BookOpen className="w-3.5 h-3.5 text-[#A56572]" aria-hidden="true" />
                <span>
                  {author.blogCount} {author.blogCount === 1 ? 'Guide' : 'Guides'}
                </span>
              </Link>
            )}
            {recentPostCount > 0 && (
              <span className="inline-flex items-center px-3 py-1.5 rounded-full bg-[#F4E8E5] text-[#7D4652] font-medium tabular-nums">
                {recentPostCount} recent
              </span>
            )}
          </div>

          {socialLinks.length > 0 && (
            <div
              role="list"
              aria-label={`${displayName}'s social links`}
              className="pt-1 flex flex-wrap items-center gap-2 text-xs"
            >
              {socialLinks.map((social) => (
                <a
                  key={social.id}
                  role="listitem"
                  href={social.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`${displayName} on ${social.label}`}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white border border-[#DFD5CA] hover:border-[#A56572] text-[#4A4643] hover:text-[#A56572] font-medium transition-colors"
                >
                  {social.icon}
                  <span>{social.label}</span>
                </a>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Recent Reviews Showcase */}
      {recentItems.length > 0 && (
        <div className="pt-5 border-t border-[#EAE1D8] space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-[11px] uppercase tracking-[0.18em] font-semibold text-[#7B736C]">
              {recentHeading}
            </h4>
            <Link
              to={viewMoreHref}
              className="group inline-flex items-center gap-1 text-xs font-medium text-[#A56572] hover:text-[#7D4652] transition-colors"
            >
              <span>{viewMoreLabel}</span>
              <ArrowRight
                className="w-3 h-3 transition-transform duration-200 group-hover:translate-x-0.5"
                aria-hidden="true"
              />
            </Link>
          </div>

          <div
            className={`grid grid-cols-1 gap-3.5 ${
              recentItems.length === 1
                ? 'sm:grid-cols-1'
                : recentItems.length === 2
                ? 'sm:grid-cols-2'
                : 'sm:grid-cols-3'
            }`}
          >
            {recentItems.map((item) => {
              const itemIsReview = isProductReviewArticle(item);
              const readMinutes = getReadingTimeMinutes(item);
              return (
                <Link
                  key={item.id}
                  to={getArticleUrl(item)}
                  className="group flex sm:flex-col gap-3 rounded-2xl bg-[#FFFDFA] border border-[#EAE1D8] hover:border-[#C9A98F] overflow-hidden p-2.5 sm:p-0 transition-colors"
                >
                  <div className="w-20 h-20 sm:w-full sm:h-auto sm:aspect-[16/10] rounded-xl sm:rounded-none overflow-hidden bg-[#F2EAE2] shrink-0">
                    <EditorialImage
                      src={item.featuredImage}
                      alt={resolveFeaturedImageAlt(
                        item.featuredImageAlt,
                        item.featuredImage,
                        item.title
                      )}
                      width={320}
                      height={200}
                      sizes="(max-width: 640px) 80px, 240px"
                      fallbackTitle={item.title}
                      className="w-full h-full object-cover matte-img-zoom"
                    />
                  </div>
                  <div className="min-w-0 flex-1 sm:px-3.5 sm:pb-3.5 sm:pt-0.5 flex flex-col justify-between gap-1.5">
                    <div className="space-y-1">
                      <span className="inline-block text-[10px] uppercase tracking-[0.14em] font-medium text-[#A56572]">
                        {itemIsReview ? 'Review' : 'Guide'}
                      </span>
                      <p className="font-serif text-[15px] sm:text-base font-semibold text-[#34312F] group-hover:text-[#A56572] line-clamp-2 leading-snug transition-colors">
                        {item.title}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 text-[11px] text-[#7B736C] tabular-nums">
                      {item.publishedAt && <span>{item.publishedAt.slice(0, 10)}</span>}
                      {item.publishedAt && <span aria-hidden="true">·</span>}
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3 h-3 shrink-0" aria-hidden="true" />
                        <span>{readMinutes} min</span>
                      </span>
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        </div>
      )}

      {/* Footer Navigation */}
      <div className="pt-4 border-t border-[#EAE1D8] flex flex-wrap items-center justify-between gap-3 text-xs">
        <Link
          to={profileUrl}
          className="group inline-flex items-center gap-1.5 font-medium text-[#34312F] hover:text-[#A56572] transition-colors"
        >
          <span>View Full Author Profile</span>
          <ArrowRight
            className="w-3.5 h-3.5 transition-transform duration-200 group-hover:translate-x-0.5"
            aria-hidden="true"
          />
        </Link>

        {showDirectoryLink && (
          <Link
            to="/authors"
            className="text-xs font-medium text-[#A56572] hover:text-[#7D4652] underline underline-offset-4"
          >
            Browse All Authors
          </Link>
        )}
      </div>
    </section>
  );
}
