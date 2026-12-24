import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Search, X } from 'lucide-react';
import { useSiteData } from '../context/SiteDataContext';
import { applySeoMeta, resolveAbsoluteUrl } from '../lib/seo';
import { isProductReviewArticle } from '../lib/articleKind';
import { buildAuthorPersonSchema, buildPublicAuthorsDirectory } from '../lib/authors';
import { PublicLayout } from '../components/PublicLayout';
import { AuthorProfileCard } from '../components/AuthorProfileCard';
import { NewsletterSection } from '../components/NewsletterSection';
import { ScrollReveal } from '../components/ScrollReveal';
import { AdSlot } from '../components/ads/AdSlot';

type SpecialtyFilter = 'all' | 'reviews' | 'blog';

export function AuthorsDirectoryPage() {
  const { publicAuthors, articles, globalSettings } = useSiteData();
  const [query, setQuery] = useState('');
  const [specialty, setSpecialty] = useState<SpecialtyFilter>('all');

  const directory = useMemo(
    () => buildPublicAuthorsDirectory(publicAuthors, articles),
    [publicAuthors, articles]
  );

  const stats = useMemo(() => {
    const blogTotal = articles.filter((a) => !isProductReviewArticle(a)).length;
    const reviewTotal = articles.length - blogTotal;
    return {
      authors: directory.length,
      blog: blogTotal,
      reviews: reviewTotal,
    };
  }, [directory.length, articles]);

  const counts = useMemo(
    () => ({
      all: directory.length,
      reviews: directory.filter((a) => a.reviewCount > 0).length,
      blog: directory.filter((a) => a.blogCount > 0).length,
    }),
    [directory]
  );

  const filteredAuthors = useMemo(() => {
    const q = query.trim().toLowerCase();
    return directory.filter((author) => {
      if (specialty === 'reviews' && author.reviewCount === 0) return false;
      if (specialty === 'blog' && author.blogCount === 0) return false;
      if (!q) return true;
      return (
        author.displayName.toLowerCase().includes(q) ||
        author.roleLabel.toLowerCase().includes(q) ||
        author.expertise.toLowerCase().includes(q) ||
        author.location.toLowerCase().includes(q) ||
        author.bio.toLowerCase().includes(q)
      );
    });
  }, [directory, specialty, query]);

  useEffect(() => {
    const origin = window.location.origin;
    const canonical = `${origin}/authors`;
    const organizationId = `${origin}/#organization`;
    const breadcrumbId = `${canonical}#breadcrumb`;
    const publisherLogoUrl = resolveAbsoluteUrl(globalSettings.logoUrl, origin);
    const brandSocials = [
      globalSettings.socialInstagram,
      globalSettings.socialPinterest,
      globalSettings.socialTiktok,
      globalSettings.socialYoutube,
    ].filter(Boolean);

    applySeoMeta({
      title: `Authors & Contributors – ${globalSettings.brandName}`,
      description: `Meet the writers, editors, and everyday testers behind ${globalSettings.brandName}'s beauty, fashion, and home decor stories and product reviews.`,
      canonicalUrl: canonical,
      ogImage: globalSettings.seoOgImage,
      siteName: globalSettings.brandName,
      noIndex: !globalSettings.robotsAllowIndexing,
      googleSiteVerification: globalSettings.googleSiteVerification,
      structuredData: {
        '@context': 'https://schema.org',
        '@graph': [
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
            ...(brandSocials.length > 0 ? { sameAs: brandSocials } : {}),
          },
          {
            '@type': 'CollectionPage',
            '@id': canonical,
            name: `Authors & Contributors – ${globalSettings.brandName}`,
            url: canonical,
            inLanguage: 'en-US',
            breadcrumb: { '@id': breadcrumbId },
            about: { '@id': organizationId },
            mainEntity: {
              '@type': 'ItemList',
              numberOfItems: directory.length,
              itemListElement: directory.map((author, idx) => ({
                '@type': 'ListItem',
                position: idx + 1,
                item: buildAuthorPersonSchema({
                  author,
                  origin,
                  organizationId,
                  includeMainEntityOfPage: false,
                }),
              })),
            },
          },
          {
            '@type': 'BreadcrumbList',
            '@id': breadcrumbId,
            itemListElement: [
              { '@type': 'ListItem', position: 1, name: 'Home', item: origin },
              { '@type': 'ListItem', position: 2, name: 'Authors', item: canonical },
            ],
          },
        ],
      },
    });
  }, [globalSettings, directory]);

  const hasFilters = specialty !== 'all' || query.trim().length > 0;

  return (
    <PublicLayout>
      {/* Editorial Masthead */}
      <section className="bg-[#F4ECE7] border-b border-[#E8DDD4] py-14 sm:py-16 px-5 sm:px-8">
        <div className="max-w-6xl mx-auto">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-8">
            <div className="max-w-2xl">
              <p className="text-xs uppercase tracking-widest text-[#A56572] font-medium mb-3">
                Editorial Team
              </p>
              <h1 className="font-serif text-4xl sm:text-5xl font-semibold text-[#34312F] mb-4 text-balance">
                Meet Our Authors &amp; Contributors
              </h1>
              <p className="text-base text-[#5E5751] leading-relaxed">
                Get to know the editors and contributors testing everyday beauty essentials, timeless wardrobe staples, and serene home pieces.
              </p>
            </div>

            <div className="grid grid-cols-3 gap-6 sm:gap-8 shrink-0 border-t lg:border-t-0 lg:border-l border-[#DFD5CA] pt-5 lg:pt-0 lg:pl-8">
              <div>
                <p className="font-serif text-3xl font-semibold text-[#34312F] tabular-nums">
                  {stats.authors}
                </p>
                <p className="text-xs uppercase tracking-wider text-[#7B736C] mt-1">
                  {stats.authors === 1 ? 'Author' : 'Authors'}
                </p>
              </div>
              <div>
                <p className="font-serif text-3xl font-semibold text-[#34312F] tabular-nums">
                  {stats.blog}
                </p>
                <p className="text-xs uppercase tracking-wider text-[#7B736C] mt-1">
                  Blog Posts
                </p>
              </div>
              <div>
                <p className="font-serif text-3xl font-semibold text-[#34312F] tabular-nums">
                  {stats.reviews}
                </p>
                <p className="text-xs uppercase tracking-wider text-[#7B736C] mt-1">
                  Reviews
                </p>
              </div>
            </div>
          </div>

          <div className="mt-10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div
              className="flex flex-wrap items-center gap-2"
              role="group"
              aria-label="Filter authors by contribution type"
            >
              {(
                [
                  { id: 'all', label: 'All Contributors', count: counts.all },
                  { id: 'reviews', label: 'Product Reviewers', count: counts.reviews },
                  { id: 'blog', label: 'Blog Writers', count: counts.blog },
                ] as const
              ).map((tab) => {
                const active = specialty === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSpecialty(tab.id)}
                    className={`inline-flex items-center gap-2 px-4 py-2 rounded-full border text-xs font-medium transition-all duration-200 cursor-pointer ${
                      active
                        ? 'bg-[#A56572] border-[#A56572] text-white matte-shadow-xs'
                        : 'bg-[#FFFDFA] border-[#DFD5CA] text-[#5E5751] hover:text-[#34312F] hover:border-[#C9A98F]'
                    }`}
                  >
                    <span>{tab.label}</span>
                    <span
                      className={`inline-flex items-center justify-center min-w-[1.25rem] px-1.5 py-0.5 rounded-full text-[10px] leading-none font-semibold tabular-nums ${
                        active ? 'bg-white/15 text-white' : 'bg-[#F4ECE7] text-[#7B736C]'
                      }`}
                    >
                      {tab.count}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="relative w-full sm:w-72 shrink-0">
              <Search className="w-4 h-4 text-[#7B736C] absolute left-4 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search authors, roles, topics..."
                className="w-full pl-11 pr-4 py-2 bg-[#FFFDFA] border border-[#DFD5CA] rounded-full text-sm text-[#34312F] focus:outline-none focus:border-[#A56572]"
              />
            </div>
          </div>
        </div>
      </section>

      <AdSlot
        placement="author-page-banner"
        containerClassName="max-w-6xl mx-auto px-5 sm:px-8 pt-10"
      />

      {/* Authors Grid */}
      <section className="max-w-6xl mx-auto px-5 sm:px-8 py-14">
        {hasFilters && (
          <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs uppercase tracking-wider text-[#7B736C] font-medium tabular-nums">
              Showing {filteredAuthors.length} {filteredAuthors.length === 1 ? 'author' : 'authors'}
            </p>
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setSpecialty('all');
              }}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#A56572] hover:text-[#7D4652] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Clear filters</span>
            </button>
          </div>
        )}

        {filteredAuthors.length > 0 ? (
          <ScrollReveal
            stagger
            className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6"
          >
            {filteredAuthors.map((author) => (
              <AuthorProfileCard key={author.key} author={author} variant="directory" />
            ))}
          </ScrollReveal>
        ) : (
          <div className="bg-[#F8F4F0] border border-[#E7DFD7] rounded-3xl p-12 text-center">
            <h2 className="font-serif text-2xl font-semibold text-[#34312F] mb-2">
              {directory.length === 0 ? 'Author profiles are coming soon' : 'No matching authors found'}
            </h2>
            <p className="text-sm text-[#5E5751] mb-6">
              {directory.length === 0
                ? 'Explore our latest reviews and editorial stories while our team bios are being added.'
                : 'Try searching for another name, specialty, or clear your active filter.'}
            </p>
            {directory.length === 0 ? (
              <Link
                to="/blog"
                className="inline-flex items-center gap-1.5 px-6 py-2.5 bg-[#A56572] hover:bg-[#925562] text-white text-sm font-medium rounded-full transition-colors"
              >
                <span>Browse Blog</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setSpecialty('all');
                }}
                className="px-6 py-2.5 bg-[#A56572] hover:bg-[#925562] text-white text-sm font-medium rounded-full transition-colors cursor-pointer"
              >
                View All Authors
              </button>
            )}
          </div>
        )}
      </section>

      <NewsletterSection source="authors-directory" variant="banner" />
    </PublicLayout>
  );
}
