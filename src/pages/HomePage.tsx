import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Flame } from 'lucide-react';
import { useSiteData } from '../context/SiteDataContext';
import { applySeoMeta, getArticleUrl, resolveFeaturedImageAlt } from '../lib/seo';
import { isProductReviewArticle } from '../lib/articleKind';
import { prefetchRoute } from '../lib/routePrefetch';
import { PublicLayout } from '../components/PublicLayout';
import { EditorialImage } from '../components/EditorialImage';
import { ProductCard } from '../components/ProductCard';
import { ArticleCard } from '../components/ArticleCard';
import { CategoryFilterPills } from '../components/CategoryFilterPills';
import { ReadingTimeBadge } from '../components/ReadingTimeBadge';
import { NewsletterSection } from '../components/NewsletterSection';
import { WriterOfTheMonthCard } from '../components/WriterOfTheMonthCard';
import { ScrollReveal } from '../components/ScrollReveal';
import { AdSlot } from '../components/ads/AdSlot';
import { SoftLifeQuizFinder } from '../components/SoftLifeQuizFinder';

export function HomePage() {
  const { categories, products, articles, articleStats, globalSettings, homepageSettings } =
    useSiteData();
  const [selectedFeaturedCategory, setSelectedFeaturedCategory] = useState<string>('all');
  const [selectedReviewCategory, setSelectedReviewCategory] = useState<string>('all');

  useEffect(() => {
    const origin = window.location.origin;
    const sameAs = [
      globalSettings.socialInstagram,
      globalSettings.socialPinterest,
      globalSettings.socialTiktok,
      globalSettings.socialYoutube,
    ].filter((u): u is string => Boolean(u && u.trim()));

    applySeoMeta({
      title: globalSettings.seoDefaultTitle || 'SoftLifePicks – Soft, Simple Picks for a Beautiful Life',
      description: globalSettings.seoDefaultDescription,
      canonicalUrl: origin,
      ogImage: globalSettings.seoOgImage || homepageSettings.heroImage,
      noIndex: !globalSettings.robotsAllowIndexing,
      googleSiteVerification: globalSettings.googleSiteVerification,
      siteName: globalSettings.brandName,
      structuredData: {
        '@context': 'https://schema.org',
        '@graph': [
          {
            '@type': 'WebSite',
            '@id': `${origin}/#website`,
            name: globalSettings.brandName,
            description: globalSettings.seoDefaultDescription,
            url: origin,
            potentialAction: {
              '@type': 'SearchAction',
              target: `${origin}/search?q={search_term_string}`,
              'query-input': 'required name=search_term_string',
            },
          },
          {
            '@type': 'Organization',
            '@id': `${origin}/#organization`,
            name: globalSettings.brandName,
            url: origin,
            ...(globalSettings.logoUrl ? { logo: globalSettings.logoUrl } : {}),
            ...(globalSettings.contactEmail ? { email: globalSettings.contactEmail } : {}),
            ...(sameAs.length > 0 ? { sameAs } : {}),
          },
        ],
      },
    });
  }, [globalSettings, homepageSettings.heroImage]);

  const bestPickProductIds = useMemo(
    () =>
      new Set(
        articles
          .filter((a) => (a.bestPick || a.featured) && a.productId)
          .map((a) => a.productId as string)
      ),
    [articles]
  );
  const topCategories = useMemo(
    () =>
      categories
        .filter((c) => !c.parentSlug)
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .slice(0, 6),
    [categories]
  );
  const allFeaturedProducts = useMemo(
    () => products.filter((p) => p.featured || bestPickProductIds.has(p.id)),
    [products, bestPickProductIds]
  );
  const reviewArticles = useMemo(
    () => articles.filter((a) => isProductReviewArticle(a)),
    [articles]
  );
  const blogArticles = useMemo(
    () => articles.filter((a) => !isProductReviewArticle(a)),
    [articles]
  );
  const allBestPickStandaloneArticles = useMemo(
    () =>
      reviewArticles.filter(
        (a) =>
          (a.pinned || a.featured || a.bestPick) &&
          (!a.productId || !allFeaturedProducts.some((p) => p.id === a.productId))
      ),
    [reviewArticles, allFeaturedProducts]
  );
  const featuredCategoryCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of allFeaturedProducts) {
      map.set(p.categorySlug, (map.get(p.categorySlug) || 0) + 1);
    }
    for (const a of allBestPickStandaloneArticles) {
      map.set(a.categorySlug, (map.get(a.categorySlug) || 0) + 1);
    }
    return map;
  }, [allFeaturedProducts, allBestPickStandaloneArticles]);
  const totalFeaturedCount = allFeaturedProducts.length + allBestPickStandaloneArticles.length;
  const featuredProducts = useMemo(
    () =>
      allFeaturedProducts
        .filter((p) =>
          selectedFeaturedCategory === 'all' ? true : p.categorySlug === selectedFeaturedCategory
        )
        .slice(0, 4),
    [allFeaturedProducts, selectedFeaturedCategory]
  );
  const bestPickStandaloneArticles = useMemo(
    () =>
      allBestPickStandaloneArticles
        .filter((a) =>
          selectedFeaturedCategory === 'all' ? true : a.categorySlug === selectedFeaturedCategory
        )
        .slice(0, Math.max(0, 4 - featuredProducts.length)),
    [allBestPickStandaloneArticles, selectedFeaturedCategory, featuredProducts.length]
  );

  const editorsFavorites = useMemo(
    () => products.filter((p) => p.editorsFavorite).slice(0, 3),
    [products]
  );
  const articleCategoryCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const a of reviewArticles) {
      map.set(a.categorySlug, (map.get(a.categorySlug) || 0) + 1);
    }
    return map;
  }, [reviewArticles]);
  const sortedReviews = useMemo(
    () =>
      [...reviewArticles].sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return (b.publishedAt || '').localeCompare(a.publishedAt || '');
      }),
    [reviewArticles]
  );
  const latestReviews = useMemo(
    () =>
      sortedReviews
        .filter((a) =>
          selectedReviewCategory === 'all' ? true : a.categorySlug === selectedReviewCategory
        )
        .slice(0, 3),
    [sortedReviews, selectedReviewCategory]
  );

  const viewsMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of articleStats) map.set(s.articleId, s.views || 0);
    return map;
  }, [articleStats]);

  const trendingArticles = useMemo(
    () =>
      [...blogArticles]
        .sort((a, b) => {
          const va = viewsMap.get(a.id) || 0;
          const vb = viewsMap.get(b.id) || 0;
          if (vb !== va) return vb - va;
          return (b.publishedAt || '').localeCompare(a.publishedAt || '');
        })
        .slice(0, 3),
    [blogArticles, viewsMap]
  );

  return (
    <PublicLayout>
      {/* Hero Section */}
      {homepageSettings.showHero && (
        <section className="bg-[#F4ECE7] border-b border-[#E8DDD4]">
          <div className="max-w-6xl mx-auto px-5 sm:px-8 py-12 sm:py-16 lg:py-20">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
              <div className="lg:col-span-6 flex flex-col justify-center">
                <p className="hero-enter-eyebrow text-xs uppercase tracking-widest text-[#A56572] font-medium mb-4">
                  Curated Lifestyle Editorial
                </p>
                <h1 className="hero-enter-title font-serif text-4xl sm:text-5xl lg:text-[3.4rem] font-semibold text-[#34312F] leading-[1.12] tracking-tight text-balance mb-5">
                  {homepageSettings.heroHeading}
                </h1>
                <p className="hero-enter-copy text-base sm:text-lg text-[#5E5751] leading-relaxed max-w-xl mb-8">
                  {homepageSettings.heroDescription}
                </p>
                <div className="hero-enter-actions flex flex-wrap items-center gap-4">
                  <a
                    href="#featured-picks"
                    className="px-7 py-3 bg-[#A56572] hover:bg-[#925562] text-white text-sm font-medium rounded-full transition-all duration-200 hover:-translate-y-0.5 active:translate-y-0 whitespace-nowrap shrink-0 matte-shadow-xs"
                  >
                    {homepageSettings.heroPrimaryCta || 'Explore Top Picks'}
                  </a>
                  <Link
                    to="/reviews"
                    className="px-7 py-3 bg-[#FFFDFA] border border-[#DDD1C5] text-[#34312F] text-sm font-medium rounded-full hover:bg-[#F2EAE2] transition-all duration-200 hover:-translate-y-0.5 active:translate-y-0 whitespace-nowrap shrink-0"
                  >
                    {homepageSettings.heroSecondaryCta || 'Latest Reviews'}
                  </Link>
                </div>
              </div>

              <div className="lg:col-span-6">
                <div className="group h-full min-h-[300px] sm:min-h-[380px] rounded-3xl overflow-hidden border border-[#E8DDD4] bg-[#F2EAE2] matte-shadow-xs">
                  <EditorialImage
                    src={homepageSettings.heroImage}
                    alt={homepageSettings.heroImageAlt}
                    eager
                    fetchPriority="high"
                    width={1200}
                    height={670}
                    sizes="(max-width: 1024px) 100vw, 560px"
                    fallbackTitle={homepageSettings.heroHeading}
                    className="w-full h-full object-cover matte-img-zoom"
                  />
                </div>
              </div>
            </div>
          </div>
        </section>
      )}

      <AdSlot
        placement="home-top"
        containerClassName="max-w-6xl mx-auto px-5 sm:px-8 pt-10"
      />

      {/* Featured Picks */}
      {homepageSettings.showFeaturedPicks && totalFeaturedCount > 0 && (
          <section id="featured-picks" className="max-w-6xl mx-auto px-5 sm:px-8 py-16 sm:py-20">
            <ScrollReveal className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
              <div>
                <p className="text-xs uppercase tracking-widest text-[#A56572] font-medium mb-2">
                  Tried &amp; Trusted
                </p>
                <h2 className="font-serif text-3xl sm:text-4xl font-semibold text-[#34312F]">
                  {homepageSettings.featuredTitle || 'Featured Picks'}
                </h2>
              </div>
              <Link
                to={
                  selectedFeaturedCategory === 'all'
                    ? '/reviews'
                    : `/reviews?category=${selectedFeaturedCategory}`
                }
                className="group inline-flex items-center gap-1.5 text-sm font-medium text-[#34312F] hover:text-[#A56572] transition-colors whitespace-nowrap"
              >
                <span>
                  {selectedFeaturedCategory === 'all'
                    ? 'Browse All Reviews'
                    : `Browse ${
                        topCategories.find((c) => c.slug === selectedFeaturedCategory)?.name || ''
                      } Reviews`}
                </span>
                <ArrowRight className="w-4 h-4 transition-transform duration-200 group-hover:translate-x-0.5" />
              </Link>
            </ScrollReveal>

            {topCategories.length > 0 && (
              <div className="mb-8">
                <CategoryFilterPills
                  categories={topCategories}
                  selectedCategory={selectedFeaturedCategory}
                  totalCount={totalFeaturedCount}
                  categoryCounts={featuredCategoryCounts}
                  allLabel="All"
                  ariaLabel="Filter featured picks by category"
                  compact
                  singleRow
                  onSelectCategory={setSelectedFeaturedCategory}
                />
              </div>
            )}

            {featuredProducts.length > 0 || bestPickStandaloneArticles.length > 0 ? (
              <div
                key={selectedFeaturedCategory}
                className="panel-transition grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6"
              >
                {featuredProducts.map((product) => (
                  <ProductCard key={product.id} product={product} />
                ))}
                {bestPickStandaloneArticles.map((article) => (
                  <ArticleCard key={`best-${article.id}`} article={article} />
                ))}
              </div>
            ) : (
              <div className="panel-transition bg-[#F8F4F0] border border-[#E7DFD7] rounded-3xl p-10 text-center">
                <p className="text-sm text-[#5E5751] mb-4">
                  No featured picks in{' '}
                  {topCategories.find((c) => c.slug === selectedFeaturedCategory)?.name ||
                    'this category'}{' '}
                  yet.
                </p>
                <button
                  type="button"
                  onClick={() => setSelectedFeaturedCategory('all')}
                  className="px-5 py-2 bg-[#A56572] hover:bg-[#925562] text-white text-xs font-medium rounded-full transition-colors cursor-pointer"
                >
                  Show All Featured Picks
                </button>
              </div>
            )}
          </section>
        )}

      {/* Shop by Category */}
      {homepageSettings.showCategories && topCategories.length > 0 && (
        <section id="shop-by-category" className="cv-auto bg-[#F4ECE7] border-y border-[#E8DDD4] py-16 sm:py-20">
          <div className="max-w-6xl mx-auto px-5 sm:px-8">
            <ScrollReveal className="text-center max-w-2xl mx-auto mb-12">
              <p className="text-xs uppercase tracking-widest text-[#A56572] font-medium mb-2">
                Curated Guides
              </p>
              <h2 className="font-serif text-3xl sm:text-4xl font-semibold text-[#34312F]">
                {homepageSettings.categoriesTitle || 'Shop by Category'}
              </h2>
            </ScrollReveal>

            <ScrollReveal stagger className="grid grid-cols-1 md:grid-cols-3 gap-7">
              {topCategories.map((cat) => (
                <Link
                  key={cat.id}
                  to={`/${cat.slug}`}
                  onMouseEnter={() => prefetchRoute(`/${cat.slug}`)}
                  onFocus={() => prefetchRoute(`/${cat.slug}`)}
                  onTouchStart={() => prefetchRoute(`/${cat.slug}`)}
                  className="group relative rounded-2xl overflow-hidden matte-card flex flex-col"
                >
                  <div className="aspect-[4/3] overflow-hidden bg-[#F2EAE2]">
                    <EditorialImage
                      src={cat.bannerImage}
                      alt={cat.bannerAlt || cat.name}
                      fallbackTitle={cat.name}
                      width={640}
                      height={480}
                      sizes="(max-width: 768px) 100vw, 33vw"
                      className="w-full h-full object-cover matte-img-zoom"
                    />
                  </div>
                  <div className="p-6 flex-1 flex flex-col justify-between">
                    <div>
                      <h3 className="font-serif text-2xl font-semibold text-[#34312F] mb-2">
                        {cat.name}
                      </h3>
                      <p className="text-sm text-[#5E5751] leading-relaxed line-clamp-2 mb-4">
                        {cat.description}
                      </p>
                    </div>
                    <span className="inline-flex items-center gap-1.5 text-sm font-medium text-[#A56572] group-hover:text-[#34312F] transition-colors">
                      <span>Explore {cat.name}</span>
                      <ArrowRight className="w-4 h-4 transition-transform duration-200 group-hover:translate-x-0.5" />
                    </span>
                  </div>
                </Link>
              ))}
            </ScrollReveal>
          </div>
        </section>
      )}

      {/* Interactive Quiz Finder */}
      <SoftLifeQuizFinder />

      {/* Latest Reviews */}
      {homepageSettings.showLatestReviews &&
        (reviewArticles.length > 0 || trendingArticles.length > 0) && (
        <section id="latest-reviews" className="cv-auto max-w-6xl mx-auto px-5 sm:px-8 py-16 sm:py-20">
          {reviewArticles.length > 0 && (
            <>
              <ScrollReveal className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
                <div>
                  <p className="text-xs uppercase tracking-widest text-[#A56572] font-medium mb-2">
                    Editorial Notes
                  </p>
                  <h2 className="font-serif text-3xl sm:text-4xl font-semibold text-[#34312F]">
                    {homepageSettings.latestReviewsTitle || 'Latest Reviews'}
                  </h2>
                </div>
                <Link
                  to={
                    selectedReviewCategory === 'all'
                      ? '/reviews'
                      : `/reviews?category=${selectedReviewCategory}`
                  }
                  className="group inline-flex items-center gap-1.5 text-sm font-medium text-[#34312F] hover:text-[#A56572] transition-colors whitespace-nowrap"
                >
                  <span>
                    {selectedReviewCategory === 'all'
                      ? 'View All Reviews'
                      : `View All ${
                          topCategories.find((c) => c.slug === selectedReviewCategory)?.name || ''
                        }`}
                  </span>
                  <ArrowRight className="w-4 h-4 transition-transform duration-200 group-hover:translate-x-0.5" />
                </Link>
              </ScrollReveal>

              {topCategories.length > 0 && (
                <div className="mb-8">
                  <CategoryFilterPills
                    categories={topCategories}
                    selectedCategory={selectedReviewCategory}
                    totalCount={reviewArticles.length}
                    categoryCounts={articleCategoryCounts}
                    allLabel="All"
                    ariaLabel="Filter latest reviews by category"
                    compact
                    singleRow
                    onSelectCategory={setSelectedReviewCategory}
                  />
                </div>
              )}

              {latestReviews.length > 0 ? (
                <div
                  key={selectedReviewCategory}
                  className="panel-transition grid grid-cols-1 md:grid-cols-3 gap-7"
                >
                  {latestReviews.map((article) => (
                    <ArticleCard key={article.id} article={article} />
                  ))}
                </div>
              ) : (
                <div className="panel-transition bg-[#F8F4F0] border border-[#E7DFD7] rounded-3xl p-10 text-center">
                  <p className="text-sm text-[#5E5751] mb-4">
                    No reviews in{' '}
                    {topCategories.find((c) => c.slug === selectedReviewCategory)?.name ||
                      'this category'}{' '}
                    yet.
                  </p>
                  <button
                    type="button"
                    onClick={() => setSelectedReviewCategory('all')}
                    className="px-5 py-2 bg-[#A56572] hover:bg-[#925562] text-white text-xs font-medium rounded-full transition-colors cursor-pointer"
                  >
                    Show All Reviews
                  </button>
                </div>
              )}
            </>
          )}

          {trendingArticles.length > 0 && (
            <div className={reviewArticles.length > 0 ? 'mt-14 pt-10 border-t border-[#EAE1D6]' : ''}>
              <ScrollReveal className="flex flex-wrap items-center justify-between gap-4 mb-6">
                <p className="inline-flex items-center gap-2 text-xs uppercase tracking-widest text-[#A56572] font-medium">
                  <Flame className="w-3.5 h-3.5" />
                  <span>Trending in the Journal</span>
                </p>
                <Link
                  to="/blog"
                  className="text-xs font-medium text-[#34312F] hover:text-[#A56572] inline-flex items-center gap-1"
                >
                  <span>Visit Blog Hub</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </ScrollReveal>
              <ScrollReveal stagger className="grid grid-cols-1 md:grid-cols-3 gap-7">
                {trendingArticles.map((art, i) => {
                  const views = viewsMap.get(art.id) || 0;
                  const excerpt = art.shortDescription || art.summary || '';
                  const categoryLabel = (art.categorySlug || '')
                    .split('-')
                    .filter(Boolean)
                    .map((s) => s.charAt(0).toUpperCase() + s.slice(1))
                    .join(' ');
                  return (
                    <Link
                      key={`home-trend-${art.id}`}
                      to={getArticleUrl(art)}
                      onMouseEnter={() => prefetchRoute(getArticleUrl(art))}
                      onFocus={() => prefetchRoute(getArticleUrl(art))}
                      className="group matte-card rounded-2xl overflow-hidden flex flex-col"
                    >
                      <div className="relative aspect-[16/10] overflow-hidden bg-[#F2EAE2]">
                        <EditorialImage
                          src={art.featuredImage}
                          alt={resolveFeaturedImageAlt(
                            art.featuredImageAlt,
                            art.featuredImage,
                            art.title
                          )}
                          fallbackTitle={art.title}
                          width={640}
                          height={400}
                          sizes="(max-width: 768px) 100vw, 33vw"
                          className="w-full h-full object-cover matte-img-zoom"
                        />
                        <span
                          aria-hidden="true"
                          className="absolute top-3 left-3 inline-flex items-center justify-center w-8 h-8 rounded-full bg-[#FCF9F4]/95 border border-[#EAE1D6] font-serif text-sm font-semibold text-[#A56572] matte-shadow-xs tabular-nums transition-transform duration-300 md:group-hover:scale-105"
                        >
                          0{i + 1}
                        </span>
                      </div>
                      <div className="p-4 sm:p-5 flex-1 flex flex-col">
                        {categoryLabel && (
                          <span className="text-[11px] uppercase tracking-wider font-medium text-[#A56572] mb-1.5">
                            {categoryLabel}
                          </span>
                        )}
                        <h3 className="font-serif text-lg font-semibold text-[#34312F] group-hover:text-[#A56572] transition-colors line-clamp-2 leading-snug">
                          {art.title}
                        </h3>
                        {excerpt && (
                          <p className="mt-2 text-xs text-[#6E665F] line-clamp-2 leading-relaxed">
                            {excerpt}
                          </p>
                        )}
                        <div className="mt-auto pt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#7B736C]">
                          <ReadingTimeBadge article={art} size="xs" />
                          {views > 0 && (
                            <span className="tabular-nums">{views.toLocaleString()} readers</span>
                          )}
                        </div>
                      </div>
                    </Link>
                  );
                })}
              </ScrollReveal>
            </div>
          )}
        </section>
      )}

      {/* Writer of the Month Spotlight */}
      <WriterOfTheMonthCard />

      <AdSlot
        placement="home-mid"
        containerClassName="max-w-6xl mx-auto px-5 sm:px-8 pb-10"
      />

      {/* Editor's Favorites */}
      {homepageSettings.showEditorsFavorites && editorsFavorites.length > 0 && (
        <section id="editors-favorites" className="cv-auto max-w-6xl mx-auto px-5 sm:px-8 pb-8">
          <div className="border-t border-[#EAE1D6] pt-16">
            <ScrollReveal className="mb-10">
              <p className="text-xs uppercase tracking-widest text-[#A56572] font-medium mb-2">
                Personally Chosen
              </p>
              <h2 className="font-serif text-3xl sm:text-4xl font-semibold text-[#34312F]">
                {homepageSettings.editorsFavoritesTitle || "Editor's Favorites"}
              </h2>
            </ScrollReveal>
            <ScrollReveal stagger className="grid grid-cols-1 md:grid-cols-3 gap-7">
              {editorsFavorites.map((product) => (
                <ProductCard key={`fav-${product.id}`} product={product} />
              ))}
            </ScrollReveal>
          </div>
        </section>
      )}

      {/* Newsletter */}
      {homepageSettings.showNewsletter && (
        <NewsletterSection source="homepage" variant="banner" />
      )}
    </PublicLayout>
  );
}
