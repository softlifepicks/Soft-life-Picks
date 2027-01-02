import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Award, BookOpen, FileText, MapPin } from 'lucide-react';
import { useSiteData } from '../context/SiteDataContext';
import { buildPublicAuthorsDirectory } from '../lib/authors';
import { getArticleUrl, resolveFeaturedImageAlt } from '../lib/seo';
import { isProductReviewArticle } from '../lib/articleKind';
import { EditorialImage } from './EditorialImage';
import { ReadingTimeBadge } from './ReadingTimeBadge';
import { ScrollReveal } from './ScrollReveal';

export function WriterOfTheMonthCard() {
  const { publicAuthors, articles, articleStats } = useSiteData();

  const spotlight = useMemo(() => {
    const directory = buildPublicAuthorsDirectory(publicAuthors, articles);
    if (directory.length === 0) return null;

    const viewsById = new Map<string, number>();
    const viewsBySlug = new Map<string, number>();
    for (const stat of articleStats) {
      const v = stat.views || 0;
      if (stat.articleId) viewsById.set(stat.articleId, (viewsById.get(stat.articleId) || 0) + v);
      if (stat.slug) viewsBySlug.set(stat.slug, (viewsBySlug.get(stat.slug) || 0) + v);
    }

    const scored = directory.map((author) => {
      const totalViews = author.articles.reduce((sum, art) => {
        const v =
          viewsById.get(art.id) ?? (art.slug ? viewsBySlug.get(art.slug) : undefined) ?? 0;
        return sum + v;
      }, 0);
      return { author, totalViews };
    });

    scored.sort((a, b) => {
      if (b.totalViews !== a.totalViews) return b.totalViews - a.totalViews;
      if (b.author.totalCount !== a.author.totalCount) {
        return b.author.totalCount - a.author.totalCount;
      }
      if (a.author.isFromDirectory !== b.author.isFromDirectory) {
        return a.author.isFromDirectory ? -1 : 1;
      }
      return a.author.displayName.localeCompare(b.author.displayName);
    });

    const winner = scored[0];
    if (!winner) return null;
    return {
      author: winner.author,
      totalViews: winner.totalViews,
      recentPicks: winner.author.articles.slice(0, 2),
      totalAuthors: directory.length,
    };
  }, [publicAuthors, articles, articleStats]);

  if (!spotlight) return null;

  const { author, totalViews, recentPicks, totalAuthors } = spotlight;
  const profileUrl = `/authors/${encodeURIComponent(author.slug)}`;
  const monthLabel = new Date().toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
  });

  return (
    <section
      id="writer-of-the-month"
      aria-label="Writer of the Month"
      className="cv-auto max-w-6xl mx-auto px-5 sm:px-8 py-12 sm:py-16"
    >
      <ScrollReveal>
        <div className="flex flex-wrap items-end justify-between gap-4 mb-7">
          <div>
            <p className="inline-flex items-center gap-1.5 text-xs uppercase tracking-widest text-[#A56572] font-medium mb-1.5">
              <Award className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Writer of the Month · {monthLabel}</span>
            </p>
            <h2 className="font-serif text-3xl sm:text-4xl font-semibold text-[#34312F]">
              Featured Contributor
            </h2>
          </div>

          {totalAuthors > 1 && (
            <Link
              to="/authors"
              className="group inline-flex items-center gap-1.5 text-sm font-medium text-[#34312F] hover:text-[#A56572] transition-colors whitespace-nowrap"
            >
              <span>Meet All Authors ({totalAuthors})</span>
              <ArrowRight className="w-4 h-4 transition-transform duration-200 group-hover:translate-x-0.5" />
            </Link>
          )}
        </div>

        <article className="bg-[#FFFDFA] border border-[#E8DDD4] rounded-3xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 matte-shadow-xs">
          {/* Portrait Panel */}
          <div className="lg:col-span-4 bg-[#F4ECE7] border-b lg:border-b-0 lg:border-r border-[#E8DDD4] p-8 sm:p-10 flex flex-col items-center justify-center text-center">
            <Link
              to={profileUrl}
              aria-label={`View ${author.displayName}'s profile`}
              className="w-28 h-28 sm:w-36 sm:h-36 rounded-full overflow-hidden border-2 border-[#FFFDFA] bg-[#F4E8E5] text-[#A56572] font-serif text-5xl font-semibold flex items-center justify-center matte-shadow-xs hover:scale-[1.03] transition-transform duration-300"
            >
              {author.avatarUrl ? (
                <EditorialImage
                  src={author.avatarUrl}
                  alt={author.displayName}
                  fallbackTitle={author.displayName}
                  className="w-full h-full object-cover"
                />
              ) : (
                <span>{author.displayName.charAt(0).toUpperCase()}</span>
              )}
            </Link>

            <p className="mt-5 text-[11px] uppercase tracking-widest text-[#A56572] font-medium">
              {author.roleLabel}
            </p>
            {author.location && (
              <p className="mt-1.5 inline-flex items-center gap-1 text-xs text-[#7B736C]">
                <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{author.location}</span>
              </p>
            )}

            <div className="mt-6 pt-5 border-t border-[#DFD5CA] w-full flex items-center justify-center gap-6 text-xs text-[#5E5751] tabular-nums">
              <div>
                <p className="font-serif text-2xl font-semibold text-[#34312F]">
                  {author.reviewCount}
                </p>
                <p className="text-[11px] text-[#7B736C]">
                  {author.reviewCount === 1 ? 'Review' : 'Reviews'}
                </p>
              </div>
              <div className="h-8 w-px bg-[#DFD5CA]" aria-hidden="true" />
              <div>
                <p className="font-serif text-2xl font-semibold text-[#34312F]">
                  {author.blogCount}
                </p>
                <p className="text-[11px] text-[#7B736C]">
                  {author.blogCount === 1 ? 'Story' : 'Stories'}
                </p>
              </div>
              {totalViews > 0 && (
                <>
                  <div className="h-8 w-px bg-[#DFD5CA]" aria-hidden="true" />
                  <div>
                    <p className="font-serif text-2xl font-semibold text-[#34312F]">
                      {totalViews.toLocaleString()}
                    </p>
                    <p className="text-[11px] text-[#7B736C]">Readers</p>
                  </div>
                </>
              )}
            </div>
          </div>

          {/* Editorial Bio + Recent Picks + Actions */}
          <div className="lg:col-span-8 p-7 sm:p-10 flex flex-col justify-between gap-6">
            <div className="space-y-3">
              <h3 className="font-serif text-3xl sm:text-4xl font-semibold text-[#34312F] leading-tight">
                <Link to={profileUrl} className="hover:text-[#A56572] transition-colors">
                  {author.displayName}
                </Link>
              </h3>

              {author.expertise && (
                <p className="text-xs font-medium text-[#7B736C]">
                  Specializes in: <span className="text-[#34312F]">{author.expertise}</span>
                </p>
              )}

              <p className="text-sm sm:text-base text-[#5E5751] leading-relaxed line-clamp-3 max-w-2xl">
                {author.bio}
              </p>

              {recentPicks.length > 0 && (
                <div className="pt-3 space-y-2">
                  <p className="text-[11px] uppercase tracking-wider text-[#7B736C] font-medium">
                    Latest Picks by {author.displayName}
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {recentPicks.map((item) => {
                      const isReview = isProductReviewArticle(item);
                      return (
                        <Link
                          key={item.id}
                          to={getArticleUrl(item)}
                          className="group/pick bg-[#FAF7F4] border border-[#EAE1D8] hover:border-[#C9A98F] rounded-2xl p-3 flex items-center gap-3 transition-colors min-w-0"
                        >
                          <div className="w-12 h-12 rounded-xl overflow-hidden bg-[#F2EAE2] shrink-0">
                            <EditorialImage
                              src={item.featuredImage}
                              alt={resolveFeaturedImageAlt(item.featuredImageAlt, item.featuredImage, item.title)}
                              fallbackTitle={item.title}
                              className="w-full h-full object-cover matte-img-zoom"
                            />
                          </div>
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="flex items-center justify-between gap-2">
                              <p className="text-[10px] uppercase tracking-wider text-[#A56572] font-medium">
                                {isReview ? 'Review' : 'Journal'}
                              </p>
                              <ReadingTimeBadge article={item} size="xs" />
                            </div>
                            <p className="text-xs font-medium text-[#34312F] group-hover/pick:text-[#A56572] transition-colors truncate">
                              {item.title}
                            </p>
                          </div>
                        </Link>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            <div className="pt-5 border-t border-[#EFE8E1] flex flex-wrap items-center gap-3">
              <Link
                to={profileUrl}
                className="inline-flex items-center gap-2 px-6 py-2.5 bg-[#A56572] hover:bg-[#925562] text-white text-sm font-medium rounded-full transition-colors matte-shadow-xs whitespace-nowrap"
              >
                <span>View Author Profile</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </Link>

              {author.reviewCount > 0 && (
                <Link
                  to={`/reviews?author=${encodeURIComponent(author.key)}`}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-[#FFFDFA] border border-[#DFD5CA] hover:border-[#A56572] hover:text-[#A56572] text-xs font-medium text-[#34312F] rounded-full transition-colors whitespace-nowrap tabular-nums"
                >
                  <FileText className="w-3.5 h-3.5 text-[#A56572]" aria-hidden="true" />
                  <span>Reviews ({author.reviewCount})</span>
                </Link>
              )}

              {author.blogCount > 0 && (
                <Link
                  to={`/blog?author=${encodeURIComponent(author.key)}`}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-[#FFFDFA] border border-[#DFD5CA] hover:border-[#A56572] hover:text-[#A56572] text-xs font-medium text-[#34312F] rounded-full transition-colors whitespace-nowrap tabular-nums"
                >
                  <BookOpen className="w-3.5 h-3.5 text-[#A56572]" aria-hidden="true" />
                  <span>Blog ({author.blogCount})</span>
                </Link>
              )}
            </div>
          </div>
        </article>
      </ScrollReveal>
    </section>
  );
}
