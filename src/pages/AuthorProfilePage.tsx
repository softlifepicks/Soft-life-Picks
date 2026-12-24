import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  ExternalLink,
  FileText,
  Globe,
  Link2,
  MapPin,
  Rss,
} from 'lucide-react';
import { useSiteData } from '../context/SiteDataContext';
import { applySeoMeta, getArticleUrl, resolveAbsoluteUrl } from '../lib/seo';
import { isProductReviewArticle } from '../lib/articleKind';
import {
  buildAuthorPersonSchema,
  buildPublicAuthorsDirectory,
  findDirectoryAuthor,
  getAuthorRssPath,
  splitAuthorName,
} from '../lib/authors';
import { PublicLayout } from '../components/PublicLayout';
import { EditorialImage } from '../components/EditorialImage';
import { ArticleCard } from '../components/ArticleCard';
import { NewsletterSection } from '../components/NewsletterSection';
import { AdSlot } from '../components/ads/AdSlot';

type ContentTab = 'all' | 'reviews' | 'blog';

export function AuthorProfilePage() {
  const { authorSlug } = useParams<{ authorSlug: string }>();
  const { publicAuthors, articles, globalSettings, loading } = useSiteData();
  const [tab, setTab] = useState<ContentTab>('all');
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedRss, setCopiedRss] = useState(false);

  const directory = useMemo(
    () => buildPublicAuthorsDirectory(publicAuthors, articles),
    [publicAuthors, articles]
  );

  const author = useMemo(
    () => findDirectoryAuthor(directory, authorSlug || ''),
    [directory, authorSlug]
  );

  useEffect(() => {
    setTab('all');
  }, [authorSlug]);

  useEffect(() => {
    if (!author) return;
    const origin = window.location.origin;
    const canonical = `${origin}/authors/${encodeURIComponent(author.slug)}`;
    const organizationId = `${origin}/#organization`;
    const websiteId = `${origin}/#website`;
    const personId = `${canonical}#person`;
    const breadcrumbId = `${canonical}#breadcrumb`;
    const articlesListId = `${canonical}#articles`;
    const rssHref = `${origin}${getAuthorRssPath(author.slug)}`;

    const { firstName, lastName } = splitAuthorName(author.displayName);
    const brandSocials = [
      globalSettings.socialInstagram,
      globalSettings.socialPinterest,
      globalSettings.socialTiktok,
      globalSettings.socialYoutube,
    ].filter(Boolean);
    const publisherLogoUrl = resolveAbsoluteUrl(globalSettings.logoUrl, origin);
    const primaryImageUrl = resolveAbsoluteUrl(
      author.avatarUrl || author.coverImageUrl || globalSettings.seoOgImage,
      origin
    );
    const metaDescription = author.bio.replace(/\s+/g, ' ').trim().slice(0, 160);

    const personSchema = buildAuthorPersonSchema({
      author,
      origin,
      organizationId,
    });

    const publishedPortfolio = author.articles
      .filter((a) => a.status === 'published' && a.slug)
      .slice(0, 12);

    const profilePageSchema: Record<string, unknown> = {
      '@type': 'ProfilePage',
      '@id': canonical,
      url: canonical,
      name: `${author.displayName} – ${author.roleLabel} | ${globalSettings.brandName}`,
      description: metaDescription,
      inLanguage: 'en-US',
      isPartOf: { '@id': websiteId },
      breadcrumb: { '@id': breadcrumbId },
      mainEntity: { '@id': personId },
      relatedLink: rssHref,
      ...(author.latestPublishedAt ? { dateModified: author.latestPublishedAt } : {}),
      ...(primaryImageUrl
        ? {
            primaryImageOfPage: {
              '@type': 'ImageObject',
              url: primaryImageUrl,
              caption: author.displayName,
            },
          }
        : {}),
      ...(publishedPortfolio.length > 0 ? { hasPart: { '@id': articlesListId } } : {}),
    };

    const graph: Array<Record<string, unknown>> = [
      {
        '@type': 'Organization',
        '@id': organizationId,
        name: globalSettings.brandName,
        url: origin,
        publishingPrinciples: `${origin}/about`,
        ...(publisherLogoUrl
          ? {
              logo: {
                '@type': 'ImageObject',
                url: publisherLogoUrl,
              },
            }
          : {}),
        ...(globalSettings.contactEmail ? { email: globalSettings.contactEmail } : {}),
        ...(brandSocials.length > 0 ? { sameAs: brandSocials } : {}),
      },
      {
        '@type': 'WebSite',
        '@id': websiteId,
        name: globalSettings.brandName,
        url: origin,
        publisher: { '@id': organizationId },
      },
      personSchema,
      profilePageSchema,
      ...(publishedPortfolio.length > 0
        ? [
            {
              '@type': 'ItemList',
              '@id': articlesListId,
              name: `Published Stories & Reviews by ${author.displayName}`,
              numberOfItems: author.totalCount,
              itemListElement: publishedPortfolio.map((art, idx) => {
                const artUrl = `${origin}${getArticleUrl(art)}`;
                const artImg = resolveAbsoluteUrl(art.ogImage || art.featuredImage, origin);
                const isReview = isProductReviewArticle(art);
                return {
                  '@type': 'ListItem',
                  position: idx + 1,
                  item: {
                    '@type': isReview ? 'Review' : 'BlogPosting',
                    headline: art.title,
                    name: art.title,
                    url: artUrl,
                    ...(art.shortDescription ? { description: art.shortDescription } : {}),
                    ...(artImg ? { image: artImg } : {}),
                    ...(art.publishedAt ? { datePublished: art.publishedAt } : {}),
                    author: { '@id': personId },
                    publisher: { '@id': organizationId },
                  },
                };
              }),
            },
          ]
        : []),
      {
        '@type': 'BreadcrumbList',
        '@id': breadcrumbId,
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Home', item: origin },
          { '@type': 'ListItem', position: 2, name: 'Authors', item: `${origin}/authors` },
          { '@type': 'ListItem', position: 3, name: author.displayName, item: canonical },
        ],
      },
    ];

    applySeoMeta({
      title: `${author.displayName} – ${author.roleLabel} | ${globalSettings.brandName}`,
      description: metaDescription,
      canonicalUrl: canonical,
      ogType: 'profile',
      ogImage: primaryImageUrl || undefined,
      siteName: globalSettings.brandName,
      profileFirstName: firstName,
      profileLastName: lastName,
      profileUsername: author.slug,
      noIndex: !globalSettings.robotsAllowIndexing,
      googleSiteVerification: globalSettings.googleSiteVerification,
      structuredData: {
        '@context': 'https://schema.org',
        '@graph': graph,
      },
    });

    let rssLink = document.querySelector<HTMLLinkElement>('link[data-author-rss="true"]');
    if (!rssLink) {
      rssLink = document.createElement('link');
      rssLink.setAttribute('rel', 'alternate');
      rssLink.setAttribute('type', 'application/rss+xml');
      rssLink.setAttribute('data-author-rss', 'true');
      document.head.appendChild(rssLink);
    }
    rssLink.setAttribute('title', `${author.displayName} – ${globalSettings.brandName} RSS Feed`);
    rssLink.setAttribute('href', rssHref);

    return () => {
      document.querySelector('link[data-author-rss="true"]')?.remove();
    };
  }, [author, globalSettings]);

  const filteredArticles = useMemo(() => {
    if (!author) return [];
    if (tab === 'reviews') return author.articles.filter((a) => isProductReviewArticle(a));
    if (tab === 'blog') return author.articles.filter((a) => !isProductReviewArticle(a));
    return author.articles;
  }, [author, tab]);

  if (!author) {
    return (
      <PublicLayout>
        <section className="max-w-3xl mx-auto px-5 sm:px-8 py-24 text-center">
          <p className="text-xs uppercase tracking-widest text-[#A56572] font-medium mb-3">
            Authors Directory
          </p>
          <h1 className="font-serif text-4xl font-semibold text-[#34312F] mb-3">
            {loading ? 'Loading author profile...' : 'Author not found'}
          </h1>
          {!loading && (
            <>
              <p className="text-sm text-[#5E5751] mb-8">
                We couldn&apos;t find a contributor matching that link. Browse all authors and contributors instead.
              </p>
              <Link
                to="/authors"
                className="inline-flex items-center gap-2 px-6 py-2.5 bg-[#A56572] hover:bg-[#925562] text-white text-sm font-medium rounded-full transition-colors"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Back to All Authors</span>
              </Link>
            </>
          )}
        </section>
      </PublicLayout>
    );
  }

  const hasSocialLinks = Boolean(
    author.websiteUrl || author.socialInstagram || author.socialPinterest || author.socialLinkedin
  );

  const rssFeedPath = getAuthorRssPath(author.slug);

  const handleCopyProfileLink = async () => {
    const url = window.location.href;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2200);
    } catch {
      // Clipboard unavailable in restricted context
    }
  };

  const handleCopyRssLink = async () => {
    const url = `${window.location.origin}${rssFeedPath}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedRss(true);
      window.setTimeout(() => setCopiedRss(false), 2200);
    } catch {
      // Clipboard unavailable in restricted context
    }
  };

  return (
    <PublicLayout>
      {/* Author Profile Cover Banner + Social Header */}
      <section className="bg-[#F4ECE7] border-b border-[#E8DDD4] pb-12 sm:pb-14">
        {/* Full-Width Cover Banner */}
        <div className="relative h-48 sm:h-64 lg:h-72 w-full overflow-hidden border-b border-[#E8DDD4] bg-[#E8DDD4]">
          {author.coverImageUrl ? (
            <>
              <EditorialImage
                src={author.coverImageUrl}
                alt={`${author.displayName} cover banner`}
                eager
                fallbackTitle={author.displayName}
                className="w-full h-full object-cover"
              />
              <div
                aria-hidden="true"
                className="absolute inset-0 bg-gradient-to-t from-[#241E1B]/45 via-transparent to-[#241E1B]/20"
              />
            </>
          ) : (
            <div
              aria-hidden="true"
              className="w-full h-full bg-gradient-to-br from-[#F4E8E5] via-[#EAE0D7] to-[#DFD0C6] flex items-center justify-end pr-8 sm:pr-16 overflow-hidden select-none"
            >
              <span className="font-serif italic text-[8rem] sm:text-[13rem] leading-none text-[#A56572]/10 translate-y-4">
                {author.displayName.charAt(0).toUpperCase()}
              </span>
            </div>
          )}

          {/* Floating Back Link */}
          <div className="absolute inset-x-0 top-0 max-w-6xl mx-auto px-5 sm:px-8 pt-5">
            <Link
              to="/authors"
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#FFFDFA]/92 backdrop-blur-sm border border-[#E8DDD4] text-xs font-medium text-[#34312F] hover:text-[#A56572] hover:border-[#C9A98F] transition-colors matte-shadow-xs"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span>All Authors</span>
            </Link>
          </div>
        </div>

        {/* Profile Identity Card Overlapping Banner */}
        <div className="max-w-6xl mx-auto px-5 sm:px-8 -mt-14 sm:-mt-16 relative z-10">
          <div className="bg-[#FFFDFA] border border-[#E8DDD4] rounded-3xl p-6 sm:p-9 matte-shadow-sm space-y-6">
            {/* Top Row: Overlapping Avatar + Social Links Header */}
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-5">
              <div className="flex items-end gap-5">
                <div className="-mt-16 sm:-mt-20 w-24 h-24 sm:w-32 sm:h-32 rounded-full overflow-hidden border-4 border-[#FFFDFA] bg-[#F4E8E5] shrink-0 flex items-center justify-center font-serif text-4xl sm:text-5xl font-semibold text-[#A56572] matte-shadow-xs">
                  {author.avatarUrl ? (
                    <EditorialImage
                      src={author.avatarUrl}
                      alt={author.displayName}
                      eager
                      fallbackTitle={author.displayName}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span>{author.displayName.charAt(0).toUpperCase()}</span>
                  )}
                </div>

                <div className="pb-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <p className="text-[11px] sm:text-xs uppercase tracking-widest text-[#A56572] font-medium">
                      {author.roleLabel}
                    </p>
                    {author.location && (
                      <span className="inline-flex items-center gap-1 text-xs text-[#7B736C]">
                        <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{author.location}</span>
                      </span>
                    )}
                  </div>
                  <h1 className="font-serif text-3xl sm:text-4xl lg:text-5xl font-semibold text-[#34312F] leading-tight mt-0.5">
                    {author.displayName}
                  </h1>
                </div>
              </div>

              {/* Social Media Links Header Pills */}
              <div
                className="flex flex-wrap items-center gap-2 sm:justify-end"
                aria-label={`${author.displayName}'s social links`}
              >
                {author.websiteUrl && (
                  <a
                    href={author.websiteUrl}
                    target="_blank"
                    rel="me noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#A56572] hover:bg-[#925562] text-white text-xs font-medium transition-colors whitespace-nowrap"
                  >
                    <Globe className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Website</span>
                    <ExternalLink className="w-3 h-3 opacity-80" aria-hidden="true" />
                  </a>
                )}
                {author.socialInstagram && (
                  <a
                    href={author.socialInstagram}
                    target="_blank"
                    rel="me noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#FAF7F4] border border-[#DFD5CA] hover:border-[#A56572] hover:text-[#A56572] text-xs font-medium text-[#34312F] transition-colors whitespace-nowrap"
                  >
                    <span>Instagram</span>
                    <ExternalLink className="w-3 h-3 opacity-60" aria-hidden="true" />
                  </a>
                )}
                {author.socialPinterest && (
                  <a
                    href={author.socialPinterest}
                    target="_blank"
                    rel="me noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#FAF7F4] border border-[#DFD5CA] hover:border-[#A56572] hover:text-[#A56572] text-xs font-medium text-[#34312F] transition-colors whitespace-nowrap"
                  >
                    <span>Pinterest</span>
                    <ExternalLink className="w-3 h-3 opacity-60" aria-hidden="true" />
                  </a>
                )}
                {author.socialLinkedin && (
                  <a
                    href={author.socialLinkedin}
                    target="_blank"
                    rel="me noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#FAF7F4] border border-[#DFD5CA] hover:border-[#A56572] hover:text-[#A56572] text-xs font-medium text-[#34312F] transition-colors whitespace-nowrap"
                  >
                    <span>LinkedIn</span>
                    <ExternalLink className="w-3 h-3 opacity-60" aria-hidden="true" />
                  </a>
                )}
                <a
                  href={rssFeedPath}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={`Open RSS feed for ${author.displayName}`}
                  aria-label={`Subscribe to ${author.displayName}'s RSS feed`}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#FAF2EE] border border-[#E2C9C2] hover:bg-[#A56572] hover:border-[#A56572] hover:text-white text-xs font-medium text-[#A56572] transition-colors whitespace-nowrap"
                >
                  <Rss className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>RSS Feed</span>
                </a>
                <button
                  type="button"
                  onClick={handleCopyProfileLink}
                  aria-label={copiedLink ? 'Profile link copied' : 'Copy author profile link'}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#FAF7F4] border border-[#DFD5CA] hover:border-[#A56572] hover:text-[#A56572] text-xs font-medium text-[#5E5751] transition-colors whitespace-nowrap cursor-pointer"
                >
                  {copiedLink ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-[#2D5F36]" aria-hidden="true" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Share</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Bio & Expertise */}
            <div className="space-y-2.5 max-w-3xl">
              {author.expertise && (
                <p className="text-sm font-medium text-[#7B736C]">
                  Areas of expertise: <span className="text-[#34312F]">{author.expertise}</span>
                </p>
              )}

              <p className="text-base text-[#5E5751] leading-relaxed">{author.bio}</p>
            </div>

            {/* Stats & Feed Shortcuts */}
            <div className="space-y-3">
              {hasSocialLinks && <div className="sr-only">Social profiles listed above</div>}

              <div className="pt-5 mt-2 border-t border-[#EFE8E1] flex flex-wrap items-center justify-between gap-4">
                <div className="flex flex-wrap items-center gap-5 text-sm text-[#5E5751] tabular-nums">
                  <span className="inline-flex items-center gap-1.5">
                    <BookOpen className="w-4 h-4 text-[#A56572]" aria-hidden="true" />
                    <strong className="font-semibold text-[#34312F]">{author.blogCount}</strong>
                    <span>{author.blogCount === 1 ? 'Blog Post' : 'Blog Posts'}</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <FileText className="w-4 h-4 text-[#A56572]" aria-hidden="true" />
                    <strong className="font-semibold text-[#34312F]">{author.reviewCount}</strong>
                    <span>{author.reviewCount === 1 ? 'Review' : 'Reviews'}</span>
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs font-medium">
                  <button
                    type="button"
                    onClick={handleCopyRssLink}
                    aria-label={
                      copiedRss
                        ? 'RSS feed URL copied'
                        : `Copy RSS feed URL for ${author.displayName}`
                    }
                    className="inline-flex items-center gap-1.5 text-[#5E5751] hover:text-[#A56572] transition-colors cursor-pointer"
                  >
                    {copiedRss ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-[#2D5F36]" aria-hidden="true" />
                        <span>RSS URL Copied</span>
                      </>
                    ) : (
                      <>
                        <Rss className="w-3.5 h-3.5 text-[#A56572]" aria-hidden="true" />
                        <span>Copy RSS URL</span>
                      </>
                    )}
                  </button>
                  {author.reviewCount > 0 && (
                    <Link
                      to={`/reviews?author=${encodeURIComponent(author.key)}`}
                      className="inline-flex items-center gap-1 text-[#A56572] hover:text-[#7D4652] transition-colors"
                    >
                      <span>Filter in Reviews</span>
                      <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                    </Link>
                  )}
                  {author.blogCount > 0 && (
                    <Link
                      to={`/blog?author=${encodeURIComponent(author.key)}`}
                      className="inline-flex items-center gap-1 text-[#A56572] hover:text-[#7D4652] transition-colors"
                    >
                      <span>Filter in Blog</span>
                      <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                    </Link>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <AdSlot
        placement="author-page-banner"
        containerClassName="max-w-6xl mx-auto px-5 sm:px-8 pt-10"
      />

      {/* Author's Published Articles & Reviews */}
      <section className="max-w-6xl mx-auto px-5 sm:px-8 py-14 space-y-8">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <p className="text-xs uppercase tracking-widest text-[#A56572] font-medium mb-1">
              Published Archive
            </p>
            <h2 className="font-serif text-3xl font-semibold text-[#34312F]">
              Stories &amp; Reviews by {author.displayName}
            </h2>
          </div>

          {author.totalCount > 0 && (
            <div
              className="flex flex-wrap items-center gap-2"
              role="group"
              aria-label="Filter author posts by type"
            >
              {(
                [
                  { id: 'all', label: 'All', count: author.totalCount },
                  { id: 'reviews', label: 'Reviews', count: author.reviewCount },
                  { id: 'blog', label: 'Blog', count: author.blogCount },
                ] as const
              ).map((item) => {
                const active = tab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setTab(item.id)}
                    className={`inline-flex items-center gap-2 px-4 py-1.5 rounded-full border text-xs font-medium transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#A56572] border-[#A56572] text-white'
                        : 'bg-[#FFFDFA] border-[#DFD5CA] text-[#5E5751] hover:border-[#C9A98F] hover:text-[#34312F]'
                    }`}
                  >
                    <span>{item.label}</span>
                    <span
                      className={`inline-flex items-center justify-center min-w-[1.2rem] px-1 py-0.5 rounded-full text-[10px] leading-none font-semibold tabular-nums ${
                        active ? 'bg-white/15 text-white' : 'bg-[#F4ECE7] text-[#7B736C]'
                      }`}
                    >
                      {item.count}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {filteredArticles.length > 0 ? (
          <div
            key={`${author.slug}-${tab}`}
            className="panel-transition grid grid-cols-1 md:grid-cols-3 gap-7"
          >
            {filteredArticles.map((article) => (
              <ArticleCard key={article.id} article={article} showTypeLabel />
            ))}
          </div>
        ) : (
          <div className="bg-[#F8F4F0] border border-[#E7DFD7] rounded-3xl p-12 text-center">
            <h3 className="font-serif text-2xl font-semibold text-[#34312F] mb-2">
              {author.totalCount === 0
                ? 'No published posts yet'
                : `No ${tab === 'reviews' ? 'product reviews' : 'blog posts'} yet`}
            </h3>
            <p className="text-sm text-[#5E5751] mb-5">
              {author.totalCount === 0
                ? `Check back soon for upcoming stories and reviews from ${author.displayName}.`
                : 'Try switching tabs to view all published work by this author.'}
            </p>
            {author.totalCount > 0 ? (
              <button
                type="button"
                onClick={() => setTab('all')}
                className="px-6 py-2.5 bg-[#A56572] hover:bg-[#925562] text-white text-sm font-medium rounded-full transition-colors cursor-pointer"
              >
                Show All ({author.totalCount})
              </button>
            ) : (
              <Link
                to="/authors"
                className="inline-flex items-center gap-1.5 px-6 py-2.5 bg-[#A56572] hover:bg-[#925562] text-white text-sm font-medium rounded-full transition-colors"
              >
                <span>Explore All Authors</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
            )}
          </div>
        )}
      </section>

      <NewsletterSection source="author-profile" variant="banner" />
    </PublicLayout>
  );
}
