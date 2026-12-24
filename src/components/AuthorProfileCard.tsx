import { Link } from 'react-router-dom';
import { ArrowRight, BookOpen, FileText, Globe, MapPin } from 'lucide-react';
import type { DirectoryAuthor } from '../lib/authors';
import { EditorialImage } from './EditorialImage';

interface AuthorProfileCardProps {
  author: DirectoryAuthor;
  variant?: 'directory' | 'editorial';
  showDirectoryLink?: boolean;
  /** Optional article-level snapshot overrides when displayed on a specific post */
  bioOverride?: string;
  avatarOverride?: string;
  nameOverride?: string;
}

export function AuthorProfileCard({
  author,
  variant = 'directory',
  showDirectoryLink = false,
  bioOverride,
  avatarOverride,
  nameOverride,
}: AuthorProfileCardProps) {
  const displayName = (nameOverride || '').trim() || author.displayName;
  const bio = (bioOverride || '').trim() || author.bio;
  const avatarUrl = (avatarOverride || '').trim() || author.avatarUrl;
  const profileUrl = `/authors/${encodeURIComponent(author.slug)}`;
  const hasSocialLinks = Boolean(
    author.websiteUrl || author.socialInstagram || author.socialPinterest || author.socialLinkedin
  );

  if (variant === 'editorial') {
    return (
      <section
        aria-label="About the author"
        className="bg-[#FAF7F4] border border-[#EAE1D8] rounded-2xl p-6 sm:p-7 flex flex-col sm:flex-row items-start gap-5"
      >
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

        <div className="space-y-2 min-w-0 flex-1">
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
            <h3 className="font-serif text-xl sm:text-2xl font-semibold text-[#34312F]">
              <Link to={profileUrl} className="hover:text-[#A56572] transition-colors">
                {displayName}
              </Link>
            </h3>
            {author.totalCount > 0 && (
              <span className="text-[11px] text-[#7B736C] tabular-nums">
                {author.totalCount} {author.totalCount === 1 ? 'published piece' : 'published pieces'}
              </span>
            )}
          </div>

          {author.expertise && (
            <p className="text-xs font-medium text-[#7B736C]">
              Covers: <span className="text-[#5E5751]">{author.expertise}</span>
            </p>
          )}

          <p className="text-sm text-[#5E5751] leading-relaxed">{bio}</p>

          {hasSocialLinks && (
            <div className="pt-1 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
              {author.websiteUrl && (
                <a
                  href={author.websiteUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[#A56572] hover:text-[#925562] font-medium underline underline-offset-4"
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
                  className="text-[#5E5751] hover:text-[#A56572] font-medium underline underline-offset-4"
                >
                  Instagram
                </a>
              )}
              {author.socialPinterest && (
                <a
                  href={author.socialPinterest}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[#5E5751] hover:text-[#A56572] font-medium underline underline-offset-4"
                >
                  Pinterest
                </a>
              )}
              {author.socialLinkedin && (
                <a
                  href={author.socialLinkedin}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[#5E5751] hover:text-[#A56572] font-medium underline underline-offset-4"
                >
                  LinkedIn
                </a>
              )}
            </div>
          )}

          <div className="pt-3 mt-1 border-t border-[#EAE1D8] flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
              <Link
                to={profileUrl}
                className="group inline-flex items-center gap-1.5 font-medium text-[#34312F] hover:text-[#A56572] transition-colors"
              >
                <span>View Author Profile</span>
                <ArrowRight className="w-3.5 h-3.5 transition-transform duration-200 group-hover:translate-x-0.5" />
              </Link>
              {author.reviewCount > 0 && (
                <Link
                  to={`/reviews?author=${encodeURIComponent(author.key)}`}
                  className="inline-flex items-center gap-1 text-[#7B736C] hover:text-[#A56572] transition-colors tabular-nums"
                >
                  <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Reviews ({author.reviewCount})</span>
                </Link>
              )}
              {author.blogCount > 0 && (
                <Link
                  to={`/blog?author=${encodeURIComponent(author.key)}`}
                  className="inline-flex items-center gap-1 text-[#7B736C] hover:text-[#A56572] transition-colors tabular-nums"
                >
                  <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Blog ({author.blogCount})</span>
                </Link>
              )}
            </div>

            {showDirectoryLink && (
              <Link
                to="/authors"
                className="text-xs font-medium text-[#A56572] hover:text-[#7D4652] underline underline-offset-4"
              >
                All Authors
              </Link>
            )}
          </div>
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
