import { Link } from 'react-router-dom';
import { ArrowRight, BookOpen, Calendar, FileText, Globe, MapPin } from 'lucide-react';
import type { DirectoryAuthor } from '../lib/authors';
import { getArticleUrl, resolveFeaturedImageAlt } from '../lib/seo';
import { EditorialImage } from './EditorialImage';

function countRecentPosts(articles: DirectoryAuthor['articles'], days = 30): number {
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

interface AuthorProfileCardProps {
  author: DirectoryAuthor;
  variant?: 'directory' | 'editorial';
  showDirectoryLink?: boolean;
  /** Optional article-level snapshot overrides when displayed on a specific post */
  bioOverride?: string;
  avatarOverride?: string;
  nameOverride?: string;
  /** Exclude the currently viewed article from the author's recent posts preview */
  excludeArticleId?: string;
}

export function AuthorProfileCard({
  author,
  variant = 'directory',
  showDirectoryLink = false,
  bioOverride,
  avatarOverride,
  nameOverride,
  excludeArticleId,
}: AuthorProfileCardProps) {
  const displayName = (nameOverride || '').trim() || author.displayName;
  const bio = (bioOverride || '').trim() || author.bio;
  const avatarUrl = (avatarOverride || '').trim() || author.avatarUrl;
  const profileUrl = `/authors/${encodeURIComponent(author.slug)}`;
  const hasSocialLinks = Boolean(
    author.websiteUrl || author.socialInstagram || author.socialPinterest || author.socialLinkedin
  );
  const recentPostCount = countRecentPosts(author.articles, 30);
  const recentOtherArticles = author.articles
    .filter((a) => !excludeArticleId || (a.id !== excludeArticleId && a.slug !== excludeArticleId))
    .slice(0, 2);
  const firstName = displayName.split(/\s+/)[0] || displayName;

  if (variant === 'editorial') {
    return (
      <section
        aria-label="About the author"
        className="bg-[#FAF7F4] border border-[#EAE1D8] rounded-3xl p-6 sm:p-8 matte-shadow-xs space-y-5"
      >
        <div className="flex flex-col sm:flex-row items-start gap-5">
          <Link
            to={profileUrl}
            className="w-16 h-16 sm:w-20 sm:h-20 rounded-full overflow-hidden border border-[#E7DFD7] bg-[#F4E8E5] shrink-0 flex items-center justify-center font-serif text-2xl font-semibold text-[#A56572] hover:border-[#C9A98F] transition-colors"
            aria-label={`View ${displayName}'s author profile`}
          >
            {avatarUrl ? (
              <EditorialImage
                src={avatarUrl}
                alt={displayName}
                fallbackTitle={displayName}
                className="w-full h-full object-cover"
              />
            ) : (
              <span>{displayName.charAt(0).toUpperCase()}</span>
            )}
          </Link>

          <div className="space-y-2.5 min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <p className="text-[11px] uppercase tracking-widest text-[#A56572] font-medium">
                {author.roleLabel}
              </p>
              {author.location && (
                <span className="inline-flex items-center gap-1 text-[11px] text-[#7B736C]">
                  <MapPin className="w-3 h-3" aria-hidden="true" />
                  <span>{author.location}</span>
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="font-serif text-2xl font-semibold text-[#34312F]">
                <Link to={profileUrl} className="hover:text-[#A56572] transition-colors">
                  {displayName}
                </Link>
              </h3>
              {author.latestPublishedAt && (
                <span className="inline-flex items-center gap-1 text-[11px] text-[#7B736C] tabular-nums">
                  <Calendar className="w-3 h-3 text-[#A56572]" aria-hidden="true" />
                  <span>Latest {author.latestPublishedAt.slice(0, 10)}</span>
                </span>
              )}
            </div>

            {author.expertise && (
              <p className="text-xs font-medium text-[#7B736C]">
                Covers: <span className="text-[#5E5751]">{author.expertise}</span>
              </p>
            )}

            <p className="text-sm text-[#5E5751] leading-relaxed">{bio}</p>

            {/* Author Post Counts Summary */}
            {author.totalCount > 0 && (
              <div className="pt-1 flex flex-wrap items-center gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#FFFDFA] border border-[#E7DFD7] text-[#4A4643] font-medium tabular-nums">
                  <span>
                    {author.totalCount} {author.totalCount === 1 ? 'Post' : 'Posts'}
                  </span>
                </span>
                {author.reviewCount > 0 && (
                  <Link
                    to={`/reviews?author=${encodeURIComponent(author.key)}`}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#FFFDFA] border border-[#E7DFD7] hover:border-[#A56572] text-[#5E5751] hover:text-[#A56572] transition-colors tabular-nums"
                  >
                    <FileText className="w-3 h-3 text-[#A56572]" aria-hidden="true" />
                    <span>
                      {author.reviewCount} {author.reviewCount === 1 ? 'Review' : 'Reviews'}
                    </span>
                  </Link>
                )}
                {author.blogCount > 0 && (
                  <Link
                    to={`/blog?author=${encodeURIComponent(author.key)}`}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#FFFDFA] border border-[#E7DFD7] hover:border-[#A56572] text-[#5E5751] hover:text-[#A56572] transition-colors tabular-nums"
                  >
                    <BookOpen className="w-3 h-3 text-[#A56572]" aria-hidden="true" />
                    <span>
                      {author.blogCount} {author.blogCount === 1 ? 'Guide' : 'Guides'}
                    </span>
                  </Link>
                )}
                {recentPostCount > 0 && (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#F4E8E5] text-[#7D4652] font-medium tabular-nums">
                    <span>{recentPostCount} in last 30 days</span>
                  </span>
                )}
              </div>
            )}

            {/* Social Profile Links */}
            {hasSocialLinks && (
              <div className="pt-1 flex flex-wrap items-center gap-2 text-xs">
                {author.websiteUrl && (
                  <a
                    href={author.websiteUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white border border-[#DFD5CA] hover:border-[#A56572] text-[#4A4643] hover:text-[#A56572] font-medium transition-colors"
                  >
                    <Globe className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Website</span>
                  </a>
                )}
                {author.socialInstagram && (
                  <a
                    href={author.socialInstagram}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white border border-[#DFD5CA] hover:border-[#A56572] text-[#4A4643] hover:text-[#A56572] font-medium transition-colors"
                  >
                    <InstagramIcon />
                    <span>Instagram</span>
                  </a>
                )}
                {author.socialPinterest && (
                  <a
                    href={author.socialPinterest}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white border border-[#DFD5CA] hover:border-[#A56572] text-[#4A4643] hover:text-[#A56572] font-medium transition-colors"
                  >
                    <PinterestIcon />
                    <span>Pinterest</span>
                  </a>
                )}
                {author.socialLinkedin && (
                  <a
                    href={author.socialLinkedin}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white border border-[#DFD5CA] hover:border-[#A56572] text-[#4A4643] hover:text-[#A56572] font-medium transition-colors"
                  >
                    <LinkedInIcon />
                    <span>LinkedIn</span>
                  </a>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Recent Posts by This Author */}
        {recentOtherArticles.length > 0 && (
          <div className="pt-4 border-t border-[#EAE1D8]">
            <p className="text-[11px] uppercase tracking-wider font-medium text-[#7B736C] mb-2.5">
              More from {firstName}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {recentOtherArticles.map((art) => (
                <Link
                  key={art.id}
                  to={getArticleUrl(art)}
                  className="group flex items-center gap-3 rounded-xl bg-[#FFFDFA] border border-[#EAE1D8] hover:border-[#C9A98F] p-2.5 transition-colors"
                >
                  <div className="w-12 h-12 rounded-lg overflow-hidden bg-[#F2EAE2] shrink-0">
                    <EditorialImage
                      src={art.featuredImage}
                      alt={resolveFeaturedImageAlt(art.featuredImageAlt, art.featuredImage, art.title)}
                      fallbackTitle={art.title}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-medium text-[#34312F] group-hover:text-[#A56572] line-clamp-2 leading-snug transition-colors">
                      {art.title}
                    </p>
                    {art.publishedAt && (
                      <p className="text-[11px] text-[#7B736C] tabular-nums mt-0.5">
                        {art.publishedAt.slice(0, 10)}
                      </p>
                    )}
                  </div>
                </Link>
              ))}
            </div>
          </div>
        )}

        <div className="pt-4 border-t border-[#EAE1D8] flex flex-wrap items-center justify-between gap-3 text-xs">
          <Link
            to={profileUrl}
            className="group inline-flex items-center gap-1.5 font-medium text-[#34312F] hover:text-[#A56572] transition-colors"
          >
            <span>View Full Author Profile</span>
            <ArrowRight className="w-3.5 h-3.5 transition-transform duration-200 group-hover:translate-x-0.5" />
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

  return (
    <article className="group matte-card rounded-3xl p-6 sm:p-7 flex flex-col justify-between gap-5">
      <div className="space-y-4">
        <div className="flex items-start gap-4">
          <Link
            to={profileUrl}
            className="w-16 h-16 rounded-full overflow-hidden border border-[#E7DFD7] bg-[#F4E8E5] shrink-0 flex items-center justify-center font-serif text-2xl font-semibold text-[#A56572] group-hover:border-[#C9A98F] transition-colors"
            aria-label={`View ${displayName}'s profile`}
          >
            {avatarUrl ? (
              <EditorialImage
                src={avatarUrl}
                alt={displayName}
                fallbackTitle={displayName}
                className="w-full h-full object-cover matte-img-zoom"
              />
            ) : (
              <span>{displayName.charAt(0).toUpperCase()}</span>
            )}
          </Link>

          <div className="min-w-0 flex-1 space-y-1">
            <p className="text-[11px] uppercase tracking-widest text-[#A56572] font-medium truncate">
              {author.roleLabel}
            </p>
            <h2 className="font-serif text-2xl font-semibold text-[#34312F] leading-snug">
              <Link to={profileUrl} className="hover:text-[#A56572] transition-colors">
                {displayName}
              </Link>
            </h2>
            {author.location && (
              <p className="inline-flex items-center gap-1 text-xs text-[#7B736C]">
                <MapPin className="w-3 h-3 shrink-0" aria-hidden="true" />
                <span className="truncate">{author.location}</span>
              </p>
            )}
          </div>
        </div>

        {author.expertise && (
          <p className="text-xs font-medium text-[#7B736C]">
            Covers: <span className="text-[#5E5751]">{author.expertise}</span>
          </p>
        )}

        <p className="text-sm text-[#5E5751] leading-relaxed line-clamp-3">{bio}</p>

        {hasSocialLinks && (
          <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-xs">
            {author.websiteUrl && (
              <a
                href={author.websiteUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[#A56572] hover:text-[#925562] font-medium underline underline-offset-4"
              >
                <Globe className="w-3 h-3" aria-hidden="true" />
                <span>Website</span>
              </a>
            )}
            {author.socialInstagram && (
              <a
                href={author.socialInstagram}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[#5E5751] hover:text-[#A56572] underline underline-offset-4"
              >
                Instagram
              </a>
            )}
            {author.socialPinterest && (
              <a
                href={author.socialPinterest}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[#5E5751] hover:text-[#A56572] underline underline-offset-4"
              >
                Pinterest
              </a>
            )}
            {author.socialLinkedin && (
              <a
                href={author.socialLinkedin}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[#5E5751] hover:text-[#A56572] underline underline-offset-4"
              >
                LinkedIn
              </a>
            )}
          </div>
        )}
      </div>

      <div className="pt-4 border-t border-[#EFE8E1] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 text-xs text-[#7B736C] tabular-nums">
          <span className="inline-flex items-center gap-1">
            <BookOpen className="w-3.5 h-3.5 text-[#A56572]" aria-hidden="true" />
            <span>{author.blogCount} Blog</span>
          </span>
          <span aria-hidden="true">·</span>
          <span className="inline-flex items-center gap-1">
            <FileText className="w-3.5 h-3.5 text-[#A56572]" aria-hidden="true" />
            <span>{author.reviewCount} {author.reviewCount === 1 ? 'Review' : 'Reviews'}</span>
          </span>
        </div>

        <Link
          to={profileUrl}
          className="group/link inline-flex items-center gap-1.5 text-sm font-medium text-[#34312F] hover:text-[#A56572] transition-colors whitespace-nowrap"
        >
          <span>View Profile</span>
          <ArrowRight className="w-4 h-4 transition-transform duration-200 group-hover/link:translate-x-0.5" />
        </Link>
      </div>
    </article>
  );
}
