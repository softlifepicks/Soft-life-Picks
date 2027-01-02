import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowRight, ArrowUpDown, ChevronDown, Search, X } from 'lucide-react';
import { useSiteData } from '../context/SiteDataContext';
import { applySeoMeta, getArticleUrl, getReadingTimeMinutes } from '../lib/seo';
import { isProductReviewArticle } from '../lib/articleKind';
import { smoothScrollToElement } from '../lib/smoothScroll';
import { PublicLayout } from '../components/PublicLayout';
import { ArticleCard } from '../components/ArticleCard';
import { CategoryFilterPills } from '../components/CategoryFilterPills';
import {
  AuthorFilterDropdown,
  articleMatchesAuthorFilter,
  buildAuthorFilterOptions,
} from '../components/AuthorFilterDropdown';
import {
  ActiveAuthorBanner,
  AuthorBadgeFilters,
  BrowseAuthorsShelf,
} from '../components/AuthorSpotlightStrip';
import { buildPublicAuthorsDirectory } from '../lib/authors';
import { NewsletterSection } from '../components/NewsletterSection';
import { ScrollReveal } from '../components/ScrollReveal';
import { AdSlot } from '../components/ads/AdSlot';
import { SoftLifeQuizFinder } from '../components/SoftLifeQuizFinder';
import {
  ActiveProductFilterChips,
  ProductFilterBar,
  buildBrandOptions,
  buildProductLookupMap,
  getProductForArticle,
  matchesBrandFilter,
} from '../components/ProductFilterBar';

const PAGE_SIZE = 6;
type SortOption = 'newest' | 'trending' | 'reading-asc' | 'reading-desc' | 'featured';

export function ReviewsPage() {
  const { articles, products, categories, articleStats, publicAuthors, globalSettings } =
    useSiteData();
  const [searchParams, setSearchParams] = useSearchParams();

  const initialCategory = searchParams.get('category') || 'all';
  const initialSubcategory = searchParams.get('subcategory') || 'all';
  const initialTag = searchParams.get('tag') || '';
  const initialAuthor = searchParams.get('author') || 'all';
  const initialBrand = searchParams.get('brand') || 'all';
  const paramSort = searchParams.get('sort');
  const initialSort: SortOption =
    paramSort === 'trending' ||
    paramSort === 'reading-asc' ||
    paramSort === 'reading-desc' ||
    paramSort === 'featured'
      ? paramSort
      : 'newest';

  const [selectedCategory, setSelectedCategory] = useState<string>(initialCategory);
  const [selectedSubcategory, setSelectedSubcategory] = useState<string>(initialSubcategory);
  const [selectedTag, setSelectedTag] = useState<string>(initialTag);
  const [selectedAuthor, setSelectedAuthor] = useState<string>(initialAuthor);
  const [selectedBrand, setSelectedBrand] = useState<string>(initialBrand);
  const [query, setQuery] = useState('');
  const [sortBy, setSortBy] = useState<SortOption>(initialSort);
  const [page, setPage] = useState(1);

  useEffect(() => {
    const paramCat = searchParams.get('category') || 'all';
    const paramSub = searchParams.get('subcategory') || 'all';
    const paramTag = searchParams.get('tag') || '';
    const paramAuthor = searchParams.get('author') || 'all';
    const paramBrand = searchParams.get('brand') || 'all';
    const nextSort = searchParams.get('sort');
    setSelectedCategory(paramCat);
    setSelectedSubcategory(paramSub);
    setSelectedTag(paramTag);
    setSelectedAuthor(paramAuthor);
    setSelectedBrand(paramBrand);
    setSortBy(
      nextSort === 'trending' ||
        nextSort === 'reading-asc' ||
        nextSort === 'reading-desc' ||
        nextSort === 'featured'
        ? nextSort
        : 'newest'
    );
  }, [searchParams]);

  const updateUrlFilters = (
    nextCategory: string,
    nextSubcategory: string,
    nextSort: SortOption = sortBy,
    nextTag: string = selectedTag,
    nextAuthor: string = selectedAuthor,
    nextBrand: string = selectedBrand
  ) => {
    const next = new URLSearchParams();
    if (nextCategory !== 'all') next.set('category', nextCategory);
    if (nextSubcategory !== 'all') next.set('subcategory', nextSubcategory);
    if (nextTag) next.set('tag', nextTag);
    if (nextAuthor && nextAuthor !== 'all') next.set('author', nextAuthor);
    if (nextBrand && nextBrand !== 'all') next.set('brand', nextBrand);
    if (nextSort !== 'newest') next.set('sort', nextSort);
    setSearchParams(next, { replace: true });
  };

  const topCategories = useMemo(
    () =>
      categories
        .filter((c) => !c.parentSlug && (c.categoryType || 'all') !== 'blog')
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [categories]
  );

  const subcategoriesByParent = useMemo(() => {
    const map = new Map<string, typeof categories>();
    categories
      .filter((c) => Boolean(c.parentSlug) && (c.categoryType || 'all') !== 'blog')
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .forEach((sub) => {
        const list = map.get(sub.parentSlug) || [];
        list.push(sub);
        map.set(sub.parentSlug, list);
      });
    return map;
  }, [categories]);

  useEffect(() => {
    const origin = window.location.origin;
    const isThinFiltered = Boolean(
      selectedTag ||
        selectedAuthor !== 'all' ||
        selectedBrand !== 'all' ||
        query.trim()
    );
    const topReviews = articles.filter((a) => isProductReviewArticle(a)).slice(0, 12);
    applySeoMeta({
      title: selectedTag
        ? `Reviews tagged “${selectedTag}” – ${globalSettings.brandName}`
        : `Product Reviews – ${globalSettings.brandName}`,
      description:
        'Browse all thoughtfully tested beauty, fashion, and home decor product reviews from SoftLifePicks.',
      canonicalUrl: `${origin}/reviews`,
      ogImage: topReviews[0]?.featuredImage || globalSettings.seoOgImage,
      siteName: globalSettings.brandName,
      noIndex: isThinFiltered || !globalSettings.robotsAllowIndexing,
      googleSiteVerification: globalSettings.googleSiteVerification,
      structuredData: {
        '@context': 'https://schema.org',
        '@graph': [
          {
            '@type': 'CollectionPage',
            name: `Product Reviews – ${globalSettings.brandName}`,
            description:
              'Browse all thoughtfully tested beauty, fashion, and home decor product reviews from SoftLifePicks.',
            url: `${origin}/reviews`,
            ...(topReviews.length > 0
              ? {
                  mainEntity: {
                    '@type': 'ItemList',
                    itemListElement: topReviews.map((rev, idx) => ({
                      '@type': 'ListItem',
                      position: idx + 1,
                      name: rev.title,
                      url: `${origin}${getArticleUrl(rev)}`,
                    })),
                  },
                }
              : {}),
          },
          {
            '@type': 'BreadcrumbList',
            itemListElement: [
              { '@type': 'ListItem', position: 1, name: 'Home', item: origin },
              { '@type': 'ListItem', position: 2, name: 'Reviews', item: `${origin}/reviews` },
            ],
          },
        ],
      },
    });
  }, [
    articles,
    globalSettings,
    selectedTag,
    selectedAuthor,
    selectedBrand,
    query,
  ]);

  // Strictly show product review articles on the Reviews feed
  const reviewArticles = useMemo(
    () => articles.filter((a) => isProductReviewArticle(a)),
    [articles]
  );

  const blogArticleCount = articles.length - reviewArticles.length;

  const authorOptions = useMemo(
    () => buildAuthorFilterOptions(reviewArticles, publicAuthors),
    [reviewArticles, publicAuthors]
  );

  const reviewAuthors = useMemo(
    () =>
      buildPublicAuthorsDirectory(publicAuthors, articles)
        .filter((a) => a.reviewCount > 0)
        .sort((a, b) => {
          if (b.reviewCount !== a.reviewCount) return b.reviewCount - a.reviewCount;
          return a.displayName.localeCompare(b.displayName);
        }),
    [publicAuthors, articles]
  );

  const activeAuthorOption = useMemo(() => {
    if (!selectedAuthor || selectedAuthor === 'all') return null;
    const lower = selectedAuthor.trim().toLowerCase();
    return (
      authorOptions.find((opt) => opt.key.toLowerCase() === lower) ||
      authorOptions.find((opt) => opt.displayName.toLowerCase() === lower) ||
      null
    );
  }, [authorOptions, selectedAuthor]);

  const activeDirectoryAuthor = useMemo(() => {
    if (!selectedAuthor || selectedAuthor === 'all') return null;
    const lower = selectedAuthor.trim().toLowerCase();
    return (
      reviewAuthors.find((a) => a.key.toLowerCase() === lower) ||
      reviewAuthors.find((a) => a.displayName.toLowerCase() === lower) ||
      null
    );
  }, [reviewAuthors, selectedAuthor]);

  const productForArticleMap = useMemo(() => {
    const lookup = buildProductLookupMap(products);
    const map = new Map<string, (typeof products)[number]>();
    reviewArticles.forEach((a) => {
      const matched = getProductForArticle(a, lookup);
      if (matched) map.set(a.id, matched);
    });
    return map;
  }, [products, reviewArticles]);

  const brandOptions = useMemo(
    () => buildBrandOptions(reviewArticles.map((a) => productForArticleMap.get(a.id))),
    [reviewArticles, productForArticleMap]
  );

  const searchMatchedArticles = useMemo(() => {
    const q = query.trim().toLowerCase();

    return reviewArticles.filter((a) => {
      if (
        selectedAuthor !== 'all' &&
        !articleMatchesAuthorFilter(a, selectedAuthor, publicAuthors)
      ) {
        return false;
      }

      const prod = productForArticleMap.get(a.id);

      if (!matchesBrandFilter(prod, selectedBrand)) {
        return false;
      }

      if (!q) return true;
      return (
        a.title.toLowerCase().includes(q) ||
        a.shortDescription.toLowerCase().includes(q) ||
        (a.summary || '').toLowerCase().includes(q) ||
        (a.productName || '').toLowerCase().includes(q) ||
        (prod?.brand || '').toLowerCase().includes(q) ||
        (a.subcategorySlug || '').toLowerCase().includes(q) ||
        (a.tags || []).some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [
    reviewArticles,
    selectedAuthor,
    selectedBrand,
    publicAuthors,
    productForArticleMap,
    query,
  ]);

  const categoryCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const a of searchMatchedArticles) {
      map.set(a.categorySlug, (map.get(a.categorySlug) || 0) + 1);
    }
    return map;
  }, [searchMatchedArticles]);

  const subcategoryCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const a of searchMatchedArticles) {
      if (a.categorySlug && a.subcategorySlug) {
        const key = `${a.categorySlug}:${a.subcategorySlug}`;
        map.set(key, (map.get(key) || 0) + 1);
      }
    }
    return map;
  }, [searchMatchedArticles]);

  const readingTimeMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const a of reviewArticles) {
      map.set(a.id, getReadingTimeMinutes(a));
    }
    return map;
  }, [reviewArticles]);

  const featuredLookup = useMemo(() => {
    const productIds = new Set<string>();
    const slugs = new Set<string>();
    for (const p of products) {
      if (p.featured || p.editorsFavorite) {
        productIds.add(p.id);
        if (p.relatedArticleSlug) slugs.add(p.relatedArticleSlug);
      }
    }
    return { productIds, slugs };
  }, [products]);

  const viewsMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of articleStats) map.set(s.articleId, s.views || 0);
    return map;
  }, [articleStats]);

  const filtered = useMemo(() => {
    const tagLower = selectedTag.trim().toLowerCase();
    const list = searchMatchedArticles.filter((a) => {
      if (selectedCategory !== 'all' && a.categorySlug !== selectedCategory) return false;
      if (selectedSubcategory !== 'all' && a.subcategorySlug !== selectedSubcategory) return false;
      if (tagLower && !(a.tags || []).some((t) => t.toLowerCase() === tagLower)) return false;
      return true;
    });
    return [...list].sort((a, b) => {
      const dateCompare = (b.publishedAt || '').localeCompare(a.publishedAt || '');
      if (sortBy === 'trending') {
        const diff = (viewsMap.get(b.id) || 0) - (viewsMap.get(a.id) || 0);
        return diff !== 0 ? diff : dateCompare;
      }
      if (sortBy === 'reading-asc') {
        const diff = (readingTimeMap.get(a.id) || 1) - (readingTimeMap.get(b.id) || 1);
        return diff !== 0 ? diff : dateCompare;
      }
      if (sortBy === 'reading-desc') {
        const diff = (readingTimeMap.get(b.id) || 1) - (readingTimeMap.get(a.id) || 1);
        return diff !== 0 ? diff : dateCompare;
      }
      if (sortBy === 'featured') {
        const aFeat =
          Boolean(a.bestPick || a.featured || a.pinned) ||
          (a.productId ? featuredLookup.productIds.has(a.productId) : false) ||
          featuredLookup.slugs.has(a.slug);
        const bFeat =
          Boolean(b.bestPick || b.featured || b.pinned) ||
          (b.productId ? featuredLookup.productIds.has(b.productId) : false) ||
          featuredLookup.slugs.has(b.slug);
        if (aFeat !== bFeat) return aFeat ? -1 : 1;
        return dateCompare;
      }
      return dateCompare;
    });
  }, [
    searchMatchedArticles,
    selectedCategory,
    selectedSubcategory,
    selectedTag,
    sortBy,
    readingTimeMap,
    featuredLookup,
    viewsMap,
  ]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const paginated = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const handleSelectCategory = (catSlug: string) => {
    setSelectedCategory(catSlug);
    setSelectedSubcategory('all');
    setPage(1);
    updateUrlFilters(catSlug, 'all');
  };

  const handleSelectSubcategoryForCategory = (catSlug: string, subSlug: string) => {
    setSelectedCategory(catSlug);
    setSelectedSubcategory(subSlug);
    setPage(1);
    updateUrlFilters(catSlug, subSlug);
  };

  const handleSelectAuthor = (authorKey: string) => {
    setSelectedAuthor(authorKey);
    setPage(1);
    updateUrlFilters(selectedCategory, selectedSubcategory, sortBy, selectedTag, authorKey);
  };

  const handleSortChange = (nextSort: SortOption) => {
    setSortBy(nextSort);
    setPage(1);
    updateUrlFilters(selectedCategory, selectedSubcategory, nextSort);
  };

  const handleSelectBrand = (nextBrand: string) => {
    setSelectedBrand(nextBrand);
    setPage(1);
    updateUrlFilters(
      selectedCategory,
      selectedSubcategory,
      sortBy,
      selectedTag,
      selectedAuthor,
      nextBrand
    );
  };

  const handleResetFilters = () => {
    setSelectedCategory('all');
    setSelectedSubcategory('all');
    setSelectedTag('');
    setSelectedAuthor('all');
    setSelectedBrand('all');
    setQuery('');
    setSortBy('newest');
    setPage(1);
    updateUrlFilters('all', 'all', 'newest', '', 'all', 'all');
  };

  const hasActiveFilters =
    selectedCategory !== 'all' ||
    selectedSubcategory !== 'all' ||
    selectedAuthor !== 'all' ||
    selectedBrand !== 'all' ||
    Boolean(selectedTag) ||
    query.trim().length > 0;

  return (
    <PublicLayout>
      <section className="bg-[#F4ECE7] border-b border-[#E8DDD4] py-14 px-5 sm:px-8">
        <div className="max-w-6xl mx-auto">
          <p className="text-xs uppercase tracking-widest text-[#A56572] font-medium mb-3">
            Editorial Archive
          </p>
          <h1 className="font-serif text-4xl sm:text-5xl font-semibold text-[#34312F] mb-4">
            Product Reviews
          </h1>
          <p className="text-base text-[#5E5751] max-w-2xl leading-relaxed">
            Hands-on tested beauty, wardrobe, and home recommendations, each with honest pros, cons, and everyday verdicts.
          </p>
          {blogArticleCount > 0 && (
            <div className="mt-4">
              <Link
                to="/blog"
                className="group inline-flex items-center gap-1.5 text-xs font-medium text-[#A56572] hover:text-[#7D4652] transition-colors"
              >
                <span>Looking for editorial guides &amp; stories? Visit the Blog ({blogArticleCount})</span>
                <ArrowRight className="w-3.5 h-3.5 transition-transform duration-200 group-hover:translate-x-0.5" />
              </Link>
            </div>
          )}

          <div className="mt-8 flex flex-col lg:flex-row lg:items-start justify-between gap-4">
            <CategoryFilterPills
              categories={topCategories}
              subcategoriesByParent={subcategoriesByParent}
              selectedCategory={selectedCategory}
              selectedSubcategory={selectedSubcategory}
              totalCount={searchMatchedArticles.length}
              categoryCounts={categoryCounts}
              subcategoryCounts={subcategoryCounts}
              allLabel="All Reviews"
              ariaLabel="Filter reviews by category"
              showSubcategoryPills
              onSelectCategory={handleSelectCategory}
              onSelectSubcategory={handleSelectSubcategoryForCategory}
            />

            <div className="flex flex-wrap items-center gap-2.5 lg:justify-end">
              <div className="relative flex-1 sm:flex-none min-w-[200px]">
                <Search className="w-4 h-4 text-[#7B736C] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Filter reviews..."
                  className="pl-10 pr-4 py-2 bg-white border border-[#DFD5CA] rounded-full text-sm text-[#34312F] focus:outline-none focus:border-[#A56572] w-full sm:w-56"
                />
              </div>

              <AuthorFilterDropdown
                options={authorOptions}
                selectedAuthor={selectedAuthor}
                totalCount={reviewArticles.length}
                allLabel="All Authors"
                ariaLabel="Filter reviews by author"
                onSelectAuthor={handleSelectAuthor}
              />

              <div className="relative">
                <ArrowUpDown className="w-3.5 h-3.5 text-[#A56572] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <select
                  value={sortBy}
                  onChange={(e) => handleSortChange(e.target.value as SortOption)}
                  aria-label="Sort reviews"
                  className="appearance-none pl-9 pr-9 py-2 bg-white border border-[#DFD5CA] hover:border-[#C9A98F] rounded-full text-sm text-[#34312F] focus:outline-none focus:border-[#A56572] cursor-pointer w-full sm:w-auto"
                >
                  <option value="newest">Sort: Newest</option>
                  <option value="trending">Sort: Most Read</option>
                  <option value="featured">Sort: Featured Picks</option>
                  <option value="reading-asc">Reading Time: Quickest</option>
                  <option value="reading-desc">Reading Time: Longest</option>
                </select>
                <ChevronDown className="w-4 h-4 text-[#7B736C] absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>
            </div>
          </div>

          {/* Brand Filter */}
          <ProductFilterBar
            selectedBrand={selectedBrand}
            brandOptions={brandOptions}
            onSelectBrand={handleSelectBrand}
            ariaScope="reviews"
            className="mt-4 pt-4 border-t border-[#E8DDD4]/80"
          />

          {reviewAuthors.length > 0 && (
            <div className="mt-6 pt-5 border-t border-[#E8DDD4]">
              <AuthorBadgeFilters
                authors={reviewAuthors}
                selectedAuthor={selectedAuthor}
                feedType="reviews"
                totalCount={reviewArticles.length}
                onSelectAuthor={handleSelectAuthor}
                scrollTargetId="reviews-results"
              />
            </div>
          )}
        </div>
      </section>

      <section id="reviews-results" className="max-w-6xl mx-auto px-5 sm:px-8 py-14">
        <SoftLifeQuizFinder variant="compact" />
        <div className="mb-8 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-xs uppercase tracking-wider text-[#7B736C] font-medium tabular-nums">
              Showing {filtered.length} {filtered.length === 1 ? 'review' : 'reviews'}
            </p>
            {selectedTag && (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#F4E8E5] text-xs font-medium text-[#A56572]">
                <span>#{selectedTag}</span>
              </span>
            )}
            {selectedAuthor !== 'all' && activeAuthorOption && (
              <button
                type="button"
                onClick={() => handleSelectAuthor('all')}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#F4E8E5] text-xs font-medium text-[#A56572] hover:bg-[#ECDAD5] transition-colors cursor-pointer"
              >
                <span>Author: {activeAuthorOption.displayName}</span>
                <X className="w-3 h-3" aria-hidden="true" />
              </button>
            )}
            <ActiveProductFilterChips
              selectedBrand={selectedBrand}
              onClearBrand={() => handleSelectBrand('all')}
            />
          </div>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={handleResetFilters}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#A56572] hover:text-[#7D4652] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              <span>Clear filters</span>
            </button>
          )}
        </div>

        {/* Active Author Interactive Profile Card */}
        {activeDirectoryAuthor && (
          <div className="mb-8">
            <ActiveAuthorBanner
              author={activeDirectoryAuthor}
              onClear={() => handleSelectAuthor('all')}
            />
          </div>
        )}

        <AdSlot
          placement="reviews-top"
          subcategoryKey={
            selectedCategory !== 'all'
              ? selectedSubcategory !== 'all'
                ? `${selectedCategory}/${selectedSubcategory}`
                : selectedCategory
              : undefined
          }
          className="mb-8"
        />

        {topCategories.length > 0 && (
          <div className="mb-7 pb-4 border-b border-[#EAE1D8] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <CategoryFilterPills
              categories={topCategories}
              selectedCategory={selectedCategory}
              selectedSubcategory={selectedSubcategory}
              totalCount={searchMatchedArticles.length}
              categoryCounts={categoryCounts}
              allLabel="All"
              ariaLabel="Quick filter reviews by category"
              compact
              singleRow
              onSelectCategory={handleSelectCategory}
            />
            {selectedCategory !== 'all' && selectedSubcategory !== 'all' && (
              <button
                type="button"
                onClick={() => handleSelectSubcategoryForCategory(selectedCategory, 'all')}
                className="inline-flex items-center gap-1 self-start sm:self-center text-xs font-medium text-[#A56572] hover:text-[#7D4652] whitespace-nowrap cursor-pointer"
              >
                <span>All {topCategories.find((c) => c.slug === selectedCategory)?.name || 'category'}</span>
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        )}

        {paginated.length > 0 ? (
          <>
            <div
              key={`${selectedCategory}-${selectedSubcategory}-${selectedAuthor}-${selectedBrand}-${sortBy}-${page}`}
              className="panel-transition grid grid-cols-1 md:grid-cols-3 gap-7"
            >
              {paginated.map((article) => (
                <ArticleCard key={article.id} article={article} />
              ))}
            </div>

            {totalPages > 1 && (
              <div className="mt-12 flex items-center justify-center gap-2">
                <button
                  type="button"
                  disabled={page === 1}
                  onClick={() => {
                    setPage((p) => Math.max(1, p - 1));
                    smoothScrollToElement('reviews-results');
                  }}
                  className="px-5 py-2 border border-[#DFD5CA] bg-white hover:bg-[#F8F4F0] rounded-full text-sm disabled:opacity-40 cursor-pointer"
                >
                  Previous
                </button>
                <span className="px-4 text-sm text-[#5E5751] tabular-nums">
                  Page {page} of {totalPages}
                </span>
                <button
                  type="button"
                  disabled={page === totalPages}
                  onClick={() => {
                    setPage((p) => Math.min(totalPages, p + 1));
                    smoothScrollToElement('reviews-results');
                  }}
                  className="px-5 py-2 border border-[#DFD5CA] bg-white hover:bg-[#F8F4F0] rounded-full text-sm disabled:opacity-40 cursor-pointer"
                >
                  Next
                </button>
              </div>
            )}
          </>
        ) : (
          <div className="bg-[#F8F4F0] border border-[#E7DFD7] rounded-3xl p-12 text-center">
            <h2 className="font-serif text-2xl font-semibold text-[#34312F] mb-2">
              {reviewArticles.length === 0 ? 'Product reviews are coming soon' : 'No matching reviews found'}
            </h2>
            <p className="text-sm text-[#5E5751] mb-6">
              {reviewArticles.length === 0
                ? 'In the meantime, explore our latest editorial stories and guides in the Blog.'
                : 'Try clearing your filter or searching for another beauty, fashion, or home keyword.'}
            </p>
            {reviewArticles.length === 0 ? (
              <Link
                to="/blog"
                className="inline-flex items-center gap-1.5 px-6 py-2.5 bg-[#A56572] hover:bg-[#925562] text-white text-sm font-medium rounded-full transition-colors"
              >
                <span>Visit Editorial Blog</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
            ) : (
              <button
                type="button"
                onClick={handleResetFilters}
                className="px-6 py-2.5 bg-[#A56572] hover:bg-[#925562] text-white text-sm font-medium rounded-full transition-colors cursor-pointer"
              >
                Reset Filters
              </button>
            )}
          </div>
        )}
      </section>

      {/* Interactive Reviewer Discovery Cards */}
      {!activeDirectoryAuthor && reviewAuthors.length > 0 && (
        <BrowseAuthorsShelf
          authors={reviewAuthors}
          feedType="reviews"
          onSelectAuthor={handleSelectAuthor}
          scrollTargetId="reviews-results"
        />
      )}

      <NewsletterSection source="reviews-archive" />
    </PublicLayout>
  );
}
