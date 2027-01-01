import { useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ArrowUpRight, MessageCircleQuestion, X } from 'lucide-react';
import { useSiteData } from '../context/SiteDataContext';
import { applySeoMeta, formatSlugLabel, getArticleUrl } from '../lib/seo';
import { isProductReviewArticle } from '../lib/articleKind';
import { fetchApprovedCommentsForArticles } from '../lib/cmsService';
import type { ArticleComment } from '../types/cms';
import { PublicLayout } from '../components/PublicLayout';
import { EditorialImage } from '../components/EditorialImage';
import { CategoryQaModal } from '../components/CategoryQaModal';
import { CategoryReaderPoll } from '../components/CategoryReaderPoll';
import { ProductCard } from '../components/ProductCard';
import { ArticleCard } from '../components/ArticleCard';
import { NewsletterSection } from '../components/NewsletterSection';
import { ScrollReveal } from '../components/ScrollReveal';
import { AdSlot } from '../components/ads/AdSlot';
import {
  ActiveProductFilterChips,
  ProductFilterBar,
  buildBrandOptions,
  buildProductLookupMap,
  getProductForArticle,
  matchesBrandFilter,
} from '../components/ProductFilterBar';
import type { AdPlacementId } from '../types/ads';

const CATEGORY_PAGE_SIZE = 6;

export function CategoryPage({ mainSlug: propMainSlug }: { mainSlug?: string }) {
  const { mainSlug: paramMainSlug, subslug } = useParams<{ mainSlug?: string; subslug?: string }>();
  const mainSlug = propMainSlug || paramMainSlug || 'beauty';
  const { categories, products, articles, globalSettings } = useSiteData();
  const [searchParams, setSearchParams] = useSearchParams();
  const [visibleReviewsCount, setVisibleReviewsCount] = useState(CATEGORY_PAGE_SIZE);
  const [visibleBlogsCount, setVisibleBlogsCount] = useState(CATEGORY_PAGE_SIZE);
  const [qaOpen, setQaOpen] = useState(false);
  const [categoryComments, setCategoryComments] = useState<ArticleComment[]>([]);
  const [loadingQaComments, setLoadingQaComments] = useState(false);

  const selectedBrand = searchParams.get('brand') || 'all';
  const productFiltersActive = selectedBrand !== 'all';

  const updateBrandFilter = (nextBrand: string) => {
    const next = new URLSearchParams(searchParams);
    if (nextBrand && nextBrand !== 'all') next.set('brand', nextBrand);
    else next.delete('brand');
    setSearchParams(next, { replace: true });
    setVisibleReviewsCount(CATEGORY_PAGE_SIZE);
    setVisibleBlogsCount(CATEGORY_PAGE_SIZE);
  };

  const handleResetProductFilters = () => {
    updateBrandFilter('all');
  };

  useEffect(() => {
    setVisibleReviewsCount(CATEGORY_PAGE_SIZE);
    setVisibleBlogsCount(CATEGORY_PAGE_SIZE);
    setQaOpen(false);
  }, [mainSlug, subslug]);

  useEffect(() => {
    setVisibleReviewsCount(CATEGORY_PAGE_SIZE);
    setVisibleBlogsCount(CATEGORY_PAGE_SIZE);
  }, [selectedBrand]);

  const mainCategory = categories.find((c) => c.slug === mainSlug && !c.parentSlug);
  const subcategories = categories
    .filter((c) => c.parentSlug === mainSlug)
    .sort((a, b) => a.sortOrder - b.sortOrder);
  const activeSubcategory = subslug
    ? subcategories.find((c) => c.slug === subslug)
    : undefined;

  const activeEntity = activeSubcategory || mainCategory;
  const pageTitle = activeEntity?.name || formatSlugLabel(mainSlug);
  const pageDesc =
    activeEntity?.description ||
    `Explore curated ${pageTitle.toLowerCase()} guides, honest reviews, and everyday picks from ${globalSettings.brandName}.`;
  const bannerImage = activeEntity?.bannerImage || mainCategory?.bannerImage;
  const bannerAlt =
    activeEntity?.bannerAlt ||
    mainCategory?.bannerAlt ||
    `${pageTitle} curated product reviews and editorial guide`;

  const categoryProducts = useMemo(
    () =>
      products.filter(
        (p) =>
          p.categorySlug === mainSlug &&
          (!subslug || p.subcategorySlug === subslug)
      ),
    [products, mainSlug, subslug]
  );

  const categoryArticles = useMemo(
    () =>
      articles
        .filter(
          (a) =>
            a.categorySlug === mainSlug &&
            (!subslug || a.subcategorySlug === subslug)
        )
        .sort((a, b) => {
          if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
          return (b.publishedAt || '').localeCompare(a.publishedAt || '');
        }),
    [articles, mainSlug, subslug]
  );

  const productForArticleMap = useMemo(() => {
    const lookup = buildProductLookupMap(products);
    const map = new Map<string, (typeof products)[number]>();
    categoryArticles.forEach((a) => {
      const matched = getProductForArticle(a, lookup);
      if (matched) map.set(a.id, matched);
    });
    return map;
  }, [products, categoryArticles]);

  const brandOptions = useMemo(() => {
    const uniqueById = new Map<string, (typeof products)[number]>();
    categoryProducts.forEach((p) => uniqueById.set(p.id, p));
    productForArticleMap.forEach((p) => uniqueById.set(p.id, p));
    return buildBrandOptions(Array.from(uniqueById.values()));
  }, [categoryProducts, productForArticleMap]);

  const filteredProducts = useMemo(
    () =>
      categoryProducts.filter((p) => matchesBrandFilter(p, selectedBrand)),
    [categoryProducts, selectedBrand]
  );

  const categoryArticleIdsKey = useMemo(
    () => categoryArticles.map((a) => a.id).join(','),
    [categoryArticles]
  );

  useEffect(() => {
    let active = true;
    const ids = categoryArticles.map((a) => a.id);
    if (ids.length === 0) {
      setCategoryComments([]);
      setLoadingQaComments(false);
      return;
    }
    setLoadingQaComments(true);
    fetchApprovedCommentsForArticles(ids)
      .then((rows) => {
        if (active) setCategoryComments(rows);
      })
      .finally(() => {
        if (active) setLoadingQaComments(false);
      });
    return () => {
      active = false;
    };
  }, [categoryArticleIdsKey]);

  const qaStats = useMemo(() => {
    const readerQuestions = categoryComments.filter(
      (c) => !c.parentId && c.kind === 'question'
    );
    const repliedParentIds = new Set(
      categoryComments.filter((c) => Boolean(c.parentId)).map((c) => c.parentId as string)
    );
    const answeredReader = readerQuestions.filter((q) => repliedParentIds.has(q.id)).length;
    const faqCount = categoryArticles.reduce(
      (sum, art) =>
        sum +
        (Array.isArray(art.faqs)
          ? art.faqs.filter((f) => f?.question?.trim() && f?.answer?.trim()).length
          : 0),
      0
    );
    return {
      total: readerQuestions.length + faqCount,
      answered: answeredReader + faqCount,
    };
  }, [categoryArticles, categoryComments]);

  const reviewCount = useMemo(
    () => categoryArticles.filter((a) => isProductReviewArticle(a)).length,
    [categoryArticles]
  );
  const journalCount = categoryArticles.length - reviewCount;
  const hasMixedTypes = reviewCount > 0 && journalCount > 0;

  const productMatchedArticles = useMemo(() => {
    if (!productFiltersActive) return categoryArticles;
    return categoryArticles.filter((a) =>
      matchesBrandFilter(productForArticleMap.get(a.id), selectedBrand)
    );
  }, [
    categoryArticles,
    productFiltersActive,
    productForArticleMap,
    selectedBrand,
  ]);

  const reviewArticles = useMemo(
    () => productMatchedArticles.filter((a) => isProductReviewArticle(a)),
    [productMatchedArticles]
  );
  const blogArticles = useMemo(
    () => productMatchedArticles.filter((a) => !isProductReviewArticle(a)),
    [productMatchedArticles]
  );

  const visibleReviewArticles = reviewArticles.slice(0, visibleReviewsCount);
  const hasMoreReviews = visibleReviewsCount < reviewArticles.length;
  const visibleBlogArticles = blogArticles.slice(0, visibleBlogsCount);
  const hasMoreBlogs = visibleBlogsCount < blogArticles.length;
  const isEmptyThinPage = categoryArticles.length === 0 && categoryProducts.length === 0;

  useEffect(() => {
    const origin = window.location.origin;
    const categoryUrl = activeSubcategory
      ? `${origin}/${mainSlug}/${activeSubcategory.slug}`
      : `${origin}/${mainSlug}`;
    const mainLabel = mainCategory?.name || formatSlugLabel(mainSlug);

    const defaultTitleSuffix =
      hasMixedTypes
        ? 'Reviews & Guides'
        : journalCount > 0 && reviewCount === 0
        ? 'Guides'
        : 'Reviews';

    applySeoMeta({
      title: activeEntity?.seoTitle || `${pageTitle} ${defaultTitleSuffix} – ${globalSettings.brandName}`,
      description: activeEntity?.seoDescription || pageDesc,
      canonicalUrl: categoryUrl,
      ogImage: bannerImage || globalSettings.seoOgImage,
      siteName: globalSettings.brandName,
      noIndex: isEmptyThinPage || productFiltersActive || !globalSettings.robotsAllowIndexing,
      googleSiteVerification: globalSettings.googleSiteVerification,
      structuredData: {
        '@context': 'https://schema.org',
        '@graph': [
          {
            '@type': 'CollectionPage',
            name: `${pageTitle} – ${globalSettings.brandName}`,
            description: activeEntity?.seoDescription || pageDesc,
            url: categoryUrl,
            ...(categoryArticles.length > 0
              ? {
                  mainEntity: {
                    '@type': 'ItemList',
                    itemListElement: categoryArticles.slice(0, 12).map((art, idx) => ({
                      '@type': 'ListItem',
                      position: idx + 1,
                      name: art.title,
                      url: `${origin}${getArticleUrl(art)}`,
                    })),
                  },
                }
              : {}),
          },
          {
            '@type': 'BreadcrumbList',
            itemListElement: [
              { '@type': 'ListItem', position: 1, name: 'Home', item: origin },
              {
                '@type': 'ListItem',
                position: 2,
                name: mainLabel,
                item: `${origin}/${mainSlug}`,
              },
              ...(activeSubcategory
                ? [
                    {
                      '@type': 'ListItem',
                      position: 3,
                      name: activeSubcategory.name,
                      item: `${origin}/${mainSlug}/${activeSubcategory.slug}`,
                    },
                  ]
                : []),
            ],
          },
        ],
      },
    });
  }, [
    activeEntity,
    activeSubcategory,
    bannerImage,
    categoryArticles,
    globalSettings.brandName,
    globalSettings.googleSiteVerification,
    globalSettings.robotsAllowIndexing,
    globalSettings.seoOgImage,
    hasMixedTypes,
    isEmptyThinPage,
    journalCount,
    mainCategory?.name,
    mainSlug,
    pageDesc,
    pageTitle,
    productFiltersActive,
    reviewCount,
  ]);

  return (
    <PublicLayout>
      {/* Category Banner */}
      <section className="bg-[#F4ECE7] border-b border-[#E8DDD4]">
        <div className="max-w-6xl mx-auto px-5 sm:px-8 py-14 sm:py-20">
          <nav aria-label="Breadcrumb" className="text-[11px] uppercase tracking-[0.14em] text-[#7B736C] mb-7 flex items-center gap-2.5">
            <Link to="/" className="hover:text-[#34312F] transition-colors">
              Home
            </Link>
            <span aria-hidden="true" className="opacity-50">/</span>
            <Link to={`/${mainSlug}`} className="hover:text-[#34312F] transition-colors">
              {mainCategory?.name || mainSlug}
            </Link>
            {activeSubcategory && (
              <>
                <span aria-hidden="true" className="opacity-50">/</span>
                <span className="text-[#34312F] font-medium">{activeSubcategory.name}</span>
              </>
            )}
          </nav>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-center lg:pr-4">
              <p className="text-[11px] uppercase tracking-[0.2em] text-[#A56572] font-medium mb-4">
                Category Guide
              </p>
              <h1 className="font-serif text-4xl sm:text-[3.25rem] font-semibold text-[#34312F] leading-[1.08] tracking-[-0.015em] mb-5 text-balance capitalize">
                {pageTitle}
              </h1>
              <p className="text-[15px] sm:text-base text-[#5E5751] leading-[1.75] max-w-[33rem]">
                {pageDesc}
              </p>
            </div>

            <div className="lg:col-span-6 flex flex-col gap-4">
              <div className="group relative aspect-[16/10] min-h-[260px] rounded-3xl overflow-hidden border border-[#E8DDD4] bg-[#F2EAE2] matte-shadow-xs">
                <EditorialImage
                  src={bannerImage}
                  alt={bannerAlt}
                  eager
                  fallbackTitle={pageTitle}
                  className="w-full h-full object-cover matte-img-zoom"
                />
                {/* Soft editorial vignette to ground the Q&A trigger legibly */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 bottom-0 h-2/5 bg-gradient-to-t from-[#2C2420]/55 via-[#2C2420]/18 to-transparent"
                />
                {/* Interactive Q&A Engagement Trigger */}
                <button
                  type="button"
                  onClick={() => setQaOpen(true)}
                  aria-label={`Open ${pageTitle} shopper Q&A`}
                  className="absolute inset-x-3.5 bottom-3.5 sm:inset-x-5 sm:bottom-5 w-[calc(100%-1.75rem)] sm:w-[calc(100%-2.5rem)] flex items-center justify-between gap-3.5 rounded-2xl border border-[#E8DDD4] bg-[#FFFCF8]/95 hover:bg-white px-4 py-3 sm:px-5 sm:py-3.5 text-left shadow-sm hover:border-[#C9A98F] transition-all cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#A56572]"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="h-9 w-9 rounded-xl bg-[#F4ECE7] border border-[#E8DDD4] flex items-center justify-center text-[#A56572] shrink-0">
                      <MessageCircleQuestion className="h-4.5 w-4.5" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-[10px] sm:text-[11px] uppercase tracking-[0.16em] text-[#A56572] font-medium leading-none truncate">
                        {qaStats.answered > 0
                          ? `${qaStats.answered} Answered ${qaStats.answered === 1 ? 'Question' : 'Questions'}`
                          : 'Editor & Reader Q&A'}
                      </p>
                      <p className="font-serif text-[15px] sm:text-[16px] font-medium text-[#34312F] leading-snug mt-1 truncate">
                        {qaStats.total > 0
                          ? `Deciding on a pick? Browse Q&A or ask us`
                          : `Unsure which pick fits? Ask our editors`}
                      </p>
                    </div>
                  </div>
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#A56572] group-hover:bg-[#925562] text-white px-3.5 py-2 text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors">
                    <span>Ask Q&A</span>
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </span>
                </button>
              </div>

              <CategoryReaderPoll
                categorySlug={activeEntity?.slug || mainSlug}
                categoryName={pageTitle}
                parentSlug={activeSubcategory ? mainSlug : undefined}
              />
            </div>
          </div>

          {/* Subcategory Guide Navigation Links */}
          {subcategories.length > 0 && (
            <div className="mt-12 pt-7 border-t border-[#E7DFD7] flex flex-wrap items-center gap-2.5">
              <Link
                to={`/${mainSlug}`}
                className={`px-4 py-2 rounded-full text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  !subslug
                    ? 'bg-[#A56572] text-white shadow-2xs'
                    : 'bg-white border border-[#DFD5CA] text-[#5E5751] hover:text-[#34312F] hover:border-[#C9A98F]'
                }`}
              >
                All {mainCategory?.name || mainSlug}
              </Link>
              {subcategories.map((sub) => (
                <Link
                  key={sub.id}
                  to={`/${mainSlug}/${sub.slug}`}
                  className={`px-4 py-2 rounded-full text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    subslug === sub.slug
                      ? 'bg-[#A56572] text-white shadow-2xs'
                      : 'bg-white border border-[#DFD5CA] text-[#5E5751] hover:text-[#34312F] hover:border-[#C9A98F]'
                  }`}
                >
                  {sub.name}
                </Link>
              ))}
            </div>
          )}

          {/* Brand Filter */}
          {!isEmptyThinPage && (brandOptions.length > 0 || productFiltersActive) && (
            <ProductFilterBar
              selectedBrand={selectedBrand}
              brandOptions={brandOptions}
              onSelectBrand={updateBrandFilter}
              ariaScope={`${pageTitle.toLowerCase()} picks`}
              showResetWhenActive
              onReset={handleResetProductFilters}
              className={`${subcategories.length > 0 ? 'mt-5 pt-5' : 'mt-10 pt-6'} border-t border-[#E7DFD7]/80`}
            />
          )}
        </div>
      </section>

      {(mainSlug === 'beauty' || mainSlug === 'fashion' || mainSlug === 'home-decor') && (
        <AdSlot
          placement={`${mainSlug}-top` as AdPlacementId}
          subcategoryKey={subslug ? `${mainSlug}/${subslug}` : mainSlug}
          containerClassName="max-w-6xl mx-auto px-5 sm:px-8 pt-10"
        />
      )}

      {/* Product Reviews Section */}
      <section id="category-reviews" className="max-w-6xl mx-auto px-5 sm:px-8 py-14 space-y-14">
        <div>
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
            <div>
              <p className="text-[11px] uppercase tracking-[0.18em] text-[#A56572] font-medium mb-1">
                Product Reviews
              </p>
              <h2 className="font-serif text-3xl font-semibold text-[#34312F] capitalize">
                {pageTitle} Reviews
              </h2>
              <span className="text-xs text-[#7B736C] tabular-nums">
                {reviewArticles.length} {reviewArticles.length === 1 ? 'review' : 'reviews'}
              </span>
            </div>

            {blogArticles.length > 0 && (
              <a
                href="#category-blog-posts"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#A56572] hover:text-[#34312F] transition-colors self-start sm:self-auto whitespace-nowrap"
              >
                <span>
                  Jump to Blog Posts ({blogArticles.length})
                </span>
                <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
              </a>
            )}
          </div>

          {productFiltersActive && (
            <div className="mb-8 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <ActiveProductFilterChips
                  selectedBrand={selectedBrand}
                  onClearBrand={() => updateBrandFilter('all')}
                />
              </div>
              <button
                type="button"
                onClick={handleResetProductFilters}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#A56572] hover:text-[#7D4652] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Clear filters</span>
              </button>
            </div>
          )}

          {visibleReviewArticles.length > 0 ? (
            <>
              <ScrollReveal stagger className="grid grid-cols-1 md:grid-cols-3 gap-7">
                {visibleReviewArticles.map((art) => (
                  <ArticleCard key={art.id} article={art} />
                ))}
              </ScrollReveal>
              {hasMoreReviews && (
                <div className="mt-10 text-center">
                  <button
                    type="button"
                    onClick={() => setVisibleReviewsCount((c) => c + CATEGORY_PAGE_SIZE)}
                    className="px-7 py-2.5 bg-[#FFFDFA] border border-[#DFD5CA] hover:border-[#A56572] hover:text-[#A56572] text-sm font-medium text-[#34312F] rounded-full transition-colors cursor-pointer"
                  >
                    Load More Reviews ({reviewArticles.length - visibleReviewsCount} remaining)
                  </button>
                </div>
              )}
            </>
          ) : (
            <div className="bg-[#F4ECE7] border border-[#E8DDD4] rounded-3xl p-10 text-center">
              {productFiltersActive ? (
                <>
                  <p className="font-serif text-2xl text-[#34312F] mb-2">
                    No matching reviews found
                  </p>
                  <p className="text-sm text-[#5E5751] mb-5">
                    Try clearing the brand filter to explore more {pageTitle.toLowerCase()} reviews.
                  </p>
                  <button
                    type="button"
                    onClick={handleResetProductFilters}
                    className="inline-block px-6 py-2.5 bg-[#A56572] hover:bg-[#925562] text-white text-sm font-medium rounded-full transition-colors cursor-pointer"
                  >
                    Reset Filters
                  </button>
                </>
              ) : (
                <>
                  <p className="font-serif text-2xl text-[#34312F] mb-2">New reviews coming soon</p>
                  <p className="text-sm text-[#5E5751] mb-5">
                    Our editors are currently testing picks in {pageTitle}. Explore all published reviews below.
                  </p>
                  <Link
                    to="/reviews"
                    className="inline-block px-6 py-2.5 bg-[#A56572] hover:bg-[#925562] text-white text-sm font-medium rounded-full transition-colors"
                  >
                    Browse All Reviews
                  </Link>
                </>
              )}
            </div>
          )}
        </div>

        {/* Separate Blog Posts Section */}
        {blogArticles.length > 0 && (
          <div id="category-blog-posts" className="border-t border-[#EAE1D6] pt-14 scroll-mt-24">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
              <div>
                <p className="text-[11px] uppercase tracking-[0.18em] text-[#A56572] font-medium mb-1">
                  Editorial Blog
                </p>
                <h2 className="font-serif text-3xl font-semibold text-[#34312F] capitalize">
                  {pageTitle} Blog Posts
                </h2>
                <span className="text-xs text-[#7B736C] tabular-nums">
                  {blogArticles.length} {blogArticles.length === 1 ? 'post' : 'posts'}
                </span>
              </div>

              <Link
                to={`/blog?category=${encodeURIComponent(mainSlug)}${
                  subslug ? `&subcategory=${encodeURIComponent(subslug)}` : ''
                }`}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#A56572] hover:text-[#34312F] transition-colors self-start sm:self-auto whitespace-nowrap"
              >
                <span>View all in Blog</span>
                <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
              </Link>
            </div>

            <ScrollReveal stagger className="grid grid-cols-1 md:grid-cols-3 gap-7">
              {visibleBlogArticles.map((art) => (
                <ArticleCard key={art.id} article={art} />
              ))}
            </ScrollReveal>

            {hasMoreBlogs && (
              <div className="mt-10 text-center">
                <button
                  type="button"
                  onClick={() => setVisibleBlogsCount((c) => c + CATEGORY_PAGE_SIZE)}
                  className="px-7 py-2.5 bg-[#FFFDFA] border border-[#DFD5CA] hover:border-[#A56572] hover:text-[#A56572] text-sm font-medium text-[#34312F] rounded-full transition-colors cursor-pointer"
                >
                  Load More Posts ({blogArticles.length - visibleBlogsCount} remaining)
                </button>
              </div>
            )}
          </div>
        )}
      </section>

      {(mainSlug === 'beauty' || mainSlug === 'fashion' || mainSlug === 'home-decor') && (
        <AdSlot
          placement={`${mainSlug}-mid` as AdPlacementId}
          subcategoryKey={subslug ? `${mainSlug}/${subslug}` : mainSlug}
          containerClassName="max-w-6xl mx-auto px-5 sm:px-8 pb-10"
        />
      )}

      {/* Curated Products in Category */}
      {categoryProducts.length > 0 && (
        <section id="category-products" className="max-w-6xl mx-auto px-5 sm:px-8 pb-10">
          <div className="border-t border-[#EAE1D6] pt-14">
            <ScrollReveal>
              <div className="flex flex-wrap items-baseline justify-between gap-3 mb-8">
                <h2 className="font-serif text-3xl font-semibold text-[#34312F] capitalize">
                  Top {pageTitle} Picks
                </h2>
                {productFiltersActive && (
                  <span className="text-xs text-[#7B736C] tabular-nums">
                    {filteredProducts.length} of {categoryProducts.length}{' '}
                    {categoryProducts.length === 1 ? 'pick' : 'picks'} matching
                  </span>
                )}
              </div>
            </ScrollReveal>
            {filteredProducts.length > 0 ? (
              <ScrollReveal stagger className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-7">
                {filteredProducts.map((prod) => (
                  <ProductCard key={prod.id} product={prod} />
                ))}
              </ScrollReveal>
            ) : (
              <div className="bg-[#F4ECE7] border border-[#E8DDD4] rounded-3xl p-8 text-center">
                <p className="font-serif text-xl text-[#34312F] mb-1.5">
                  No matching {pageTitle.toLowerCase()} picks
                </p>
                <p className="text-sm text-[#5E5751] mb-4">
                  Clear one of your active filters to see all {categoryProducts.length} curated picks.
                </p>
                <button
                  type="button"
                  onClick={handleResetProductFilters}
                  className="px-5 py-2 bg-[#A56572] hover:bg-[#925562] text-white text-xs font-medium rounded-full transition-colors cursor-pointer"
                >
                  Reset Filters
                </button>
              </div>
            )}
          </div>
        </section>
      )}

      <NewsletterSection source={`category-${mainSlug}`} />

      <CategoryQaModal
        open={qaOpen}
        onClose={() => setQaOpen(false)}
        categoryName={pageTitle}
        articles={categoryArticles}
        products={categoryProducts}
        comments={categoryComments}
        loadingComments={loadingQaComments}
        initialTab={qaStats.total > 0 ? 'browse' : 'ask'}
      />
    </PublicLayout>
  );
}
