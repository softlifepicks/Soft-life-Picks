import React, { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowUpDown, ChevronDown, Clock, Search, TrendingUp, X } from 'lucide-react';
import { useSiteData } from '../context/SiteDataContext';
import { applySeoMeta, getReadingTimeMinutes } from '../lib/seo';
import { isProductReviewArticle } from '../lib/articleKind';
import {
  addRecentSearch,
  clearRecentSearches,
  getPopularSearchTerms,
  getRecentSearches,
  removeRecentSearch,
  scoreArticleMatch,
  scoreCategoryMatch,
  scoreProductMatch,
} from '../lib/searchHistory';
import { PublicLayout } from '../components/PublicLayout';
import { ArticleCard } from '../components/ArticleCard';
import { ProductCard } from '../components/ProductCard';
import { CategoryFilterPills } from '../components/CategoryFilterPills';
import { ScrollReveal } from '../components/ScrollReveal';

type ResultTypeFilter = 'all' | 'reviews' | 'journal' | 'products';
type SortOption = 'relevant' | 'newest' | 'trending' | 'reading-asc';

export function SearchPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialQuery = searchParams.get('q') || '';
  const initialType = (searchParams.get('type') as ResultTypeFilter) || 'all';
  const initialCategory = searchParams.get('category') || 'all';
  const initialSort = (searchParams.get('sort') as SortOption) || 'relevant';

  const [inputValue, setInputValue] = useState(initialQuery);
  const [typeFilter, setTypeFilter] = useState<ResultTypeFilter>(
    ['all', 'reviews', 'journal', 'products'].includes(initialType) ? initialType : 'all'
  );
  const [selectedCategory, setSelectedCategory] = useState<string>(initialCategory);
  const [sortBy, setSortBy] = useState<SortOption>(
    ['relevant', 'newest', 'trending', 'reading-asc'].includes(initialSort)
      ? initialSort
      : 'relevant'
  );
  const [recentSearches, setRecentSearches] = useState<string[]>([]);

  const { articles, products, categories, articleStats, globalSettings } = useSiteData();

  useEffect(() => {
    setRecentSearches(getRecentSearches());
  }, []);

  useEffect(() => {
    setInputValue(initialQuery);
    if (initialQuery.trim().length >= 2) {
      setRecentSearches(addRecentSearch(initialQuery));
    }
  }, [initialQuery]);

  useEffect(() => {
    const t = searchParams.get('type') as ResultTypeFilter;
    const c = searchParams.get('category') || 'all';
    const s = searchParams.get('sort') as SortOption;
    setTypeFilter(['all', 'reviews', 'journal', 'products'].includes(t) ? t : 'all');
    setSelectedCategory(c);
    setSortBy(
      ['relevant', 'newest', 'trending', 'reading-asc'].includes(s) ? s : 'relevant'
    );
  }, [searchParams]);

  useEffect(() => {
    applySeoMeta({
      title: initialQuery
        ? `Search: ${initialQuery} – ${globalSettings.brandName}`
        : `Search – ${globalSettings.brandName}`,
      description:
        'Search product reviews, editorial journal stories, beauty essentials, fashion staples, and home decor picks.',
      noIndex: true,
    });
  }, [globalSettings.brandName, initialQuery]);

  const topCategories = useMemo(
    () => categories.filter((c) => !c.parentSlug).sort((a, b) => a.sortOrder - b.sortOrder),
    [categories]
  );

  const popularTerms = useMemo(
    () => getPopularSearchTerms(categories, articles, 8),
    [categories, articles]
  );

  const viewsMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of articleStats) map.set(s.articleId, s.views || 0);
    return map;
  }, [articleStats]);

  const readingTimeMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const a of articles) map.set(a.id, getReadingTimeMinutes(a));
    return map;
  }, [articles]);

  const term = initialQuery.trim();

  const updateParams = (next: {
    q?: string;
    type?: ResultTypeFilter;
    category?: string;
    sort?: SortOption;
  }) => {
    const params = new URLSearchParams();
    const q = next.q !== undefined ? next.q : initialQuery;
    const type = next.type !== undefined ? next.type : typeFilter;
    const category = next.category !== undefined ? next.category : selectedCategory;
    const sort = next.sort !== undefined ? next.sort : sortBy;

    if (q.trim()) params.set('q', q.trim());
    if (type !== 'all') params.set('type', type);
    if (category !== 'all') params.set('category', category);
    if (sort !== 'relevant') params.set('sort', sort);
    setSearchParams(params, { replace: true });
  };

  // Base relevance-matched results across ALL categories (before category/type pills)
  const scoredArticles = useMemo(() => {
    if (!term) {
      return articles.map((article) => ({ article, score: 0 }));
    }
    return articles
      .map((article) => ({ article, score: scoreArticleMatch(article, term) }))
      .filter((x) => x.score > 0);
  }, [articles, term]);

  const scoredProducts = useMemo(() => {
    if (!term) {
      return products.map((product) => ({ product, score: 0 }));
    }
    return products
      .map((product) => ({ product, score: scoreProductMatch(product, term) }))
      .filter((x) => x.score > 0);
  }, [products, term]);

  const matchingCategories = useMemo(() => {
    if (!term) return [];
    return categories
      .map((c) => ({ c, score: scoreCategoryMatch(c, term) }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .map((x) => x.c);
  }, [categories, term]);

  // Apply category filter for tab counts
  const categoryFilteredArticles = useMemo(
    () =>
      selectedCategory === 'all'
        ? scoredArticles
        : scoredArticles.filter((x) => x.article.categorySlug === selectedCategory),
    [scoredArticles, selectedCategory]
  );

  const categoryFilteredProducts = useMemo(
    () =>
      selectedCategory === 'all'
        ? scoredProducts
        : scoredProducts.filter((x) => x.product.categorySlug === selectedCategory),
    [scoredProducts, selectedCategory]
  );

  // Live counts for CategoryFilterPills (computed across matching type scope)
  const categoryCounts = useMemo(() => {
    const map = new Map<string, number>();
    if (typeFilter === 'all' || typeFilter === 'reviews' || typeFilter === 'journal') {
      for (const { article } of scoredArticles) {
        const isRev = isProductReviewArticle(article);
        if (typeFilter === 'reviews' && !isRev) continue;
        if (typeFilter === 'journal' && isRev) continue;
        map.set(article.categorySlug, (map.get(article.categorySlug) || 0) + 1);
      }
    }
    if (typeFilter === 'all' || typeFilter === 'products') {
      for (const { product } of scoredProducts) {
        map.set(product.categorySlug, (map.get(product.categorySlug) || 0) + 1);
      }
    }
    return map;
  }, [scoredArticles, scoredProducts, typeFilter]);

  const totalAcrossCategories = useMemo(() => {
    let sum = 0;
    categoryCounts.forEach((v) => {
      sum += v;
    });
    return sum;
  }, [categoryCounts]);

  const sortArticles = (list: typeof categoryFilteredArticles) => {
    return [...list].sort((a, b) => {
      const dateCompare = (b.article.publishedAt || '').localeCompare(a.article.publishedAt || '');
      if (sortBy === 'trending') {
        const diff = (viewsMap.get(b.article.id) || 0) - (viewsMap.get(a.article.id) || 0);
        return diff !== 0 ? diff : dateCompare;
      }
      if (sortBy === 'reading-asc') {
        const diff =
          (readingTimeMap.get(a.article.id) || 1) - (readingTimeMap.get(b.article.id) || 1);
        return diff !== 0 ? diff : dateCompare;
      }
      if (sortBy === 'newest') {
        return dateCompare;
      }
      // relevant
      if (term && b.score !== a.score) return b.score - a.score;
      return dateCompare;
    });
  };

  const reviewResults = useMemo(
    () =>
      sortArticles(
        categoryFilteredArticles.filter((x) => isProductReviewArticle(x.article))
      ).map((x) => x.article),
    [categoryFilteredArticles, sortBy, term, viewsMap, readingTimeMap]
  );

  const journalResults = useMemo(
    () =>
      sortArticles(
        categoryFilteredArticles.filter((x) => !isProductReviewArticle(x.article))
      ).map((x) => x.article),
    [categoryFilteredArticles, sortBy, term, viewsMap, readingTimeMap]
  );

  const productResults = useMemo(() => {
    return [...categoryFilteredProducts]
      .sort((a, b) => {
        if (term && sortBy === 'relevant' && b.score !== a.score) return b.score - a.score;
        const featDiff =
          Number(Boolean(b.product.featured || b.product.editorsFavorite)) -
          Number(Boolean(a.product.featured || a.product.editorsFavorite));
        return featDiff !== 0 ? featDiff : a.product.name.localeCompare(b.product.name);
      })
      .map((x) => x.product);
  }, [categoryFilteredProducts, sortBy, term]);

  const totalMatching = reviewResults.length + journalResults.length + productResults.length;

  const fallbackPopularArticles = useMemo(
    () =>
      [...articles]
        .sort((a, b) => {
          const diff = (viewsMap.get(b.id) || 0) - (viewsMap.get(a.id) || 0);
          return diff !== 0 ? diff : (b.publishedAt || '').localeCompare(a.publishedAt || '');
        })
        .slice(0, 3),
    [articles, viewsMap]
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = inputValue.trim();
    if (clean.length >= 2) {
      setRecentSearches(addRecentSearch(clean));
    }
    updateParams({ q: clean });
  };

  const handleQuickTerm = (nextTerm: string) => {
    setInputValue(nextTerm);
    setRecentSearches(addRecentSearch(nextTerm));
    updateParams({ q: nextTerm, category: 'all', type: 'all' });
  };

  const handleResetAll = () => {
    setInputValue('');
    setTypeFilter('all');
    setSelectedCategory('all');
    setSortBy('relevant');
    setSearchParams({}, { replace: true });
  };

  const showReviews =
    (typeFilter === 'all' || typeFilter === 'reviews') && reviewResults.length > 0;
  const showJournal =
    (typeFilter === 'all' || typeFilter === 'journal') && journalResults.length > 0;
  const showProducts =
    (typeFilter === 'all' || typeFilter === 'products') && productResults.length > 0;

  const visibleCountForCurrentTab =
    typeFilter === 'reviews'
      ? reviewResults.length
      : typeFilter === 'journal'
      ? journalResults.length
      : typeFilter === 'products'
      ? productResults.length
      : totalMatching;

  const hasActiveFilters =
    Boolean(term) || typeFilter !== 'all' || selectedCategory !== 'all' || sortBy !== 'relevant';

  return (
    <PublicLayout>
      <section className="bg-[#F4ECE7] border-b border-[#E8DDD4] py-12 sm:py-14 px-5 sm:px-8">
        <div className="max-w-5xl mx-auto">
          <p className="text-xs uppercase tracking-widest text-[#A56572] font-medium mb-2.5">
            Search Editorial Catalog
          </p>
          <h1 className="font-serif text-3xl sm:text-5xl font-semibold text-[#34312F] mb-5">
            {term ? `Results for “${initialQuery}”` : 'Search SoftLifePicks'}
          </h1>

          <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[#7B736C] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={inputValue}
                onChange={(e) => setInputValue(e.target.value)}
                placeholder="Search skincare, reviews, journal guides, brands..."
                className="w-full pl-11 pr-10 py-3 bg-[#FFFDFA] border border-[#DFD5CA] rounded-full text-sm text-[#34312F] placeholder:text-[#999088] focus:outline-none focus:border-[#A56572]"
              />
              {inputValue && (
                <button
                  type="button"
                  onClick={() => {
                    setInputValue('');
                    updateParams({ q: '' });
                  }}
                  aria-label="Clear search query"
                  className="absolute right-3.5 top-1/2 -translate-y-1/2 p-1 text-[#8A8078] hover:text-[#34312F] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
            <button
              type="submit"
              className="px-7 py-3 bg-[#A56572] hover:bg-[#925562] text-white text-sm font-medium rounded-full transition-colors whitespace-nowrap cursor-pointer"
            >
              Search
            </button>
          </form>

          {/* Recent & Popular Discovery Chips */}
          {(recentSearches.length > 0 || (!term && popularTerms.length > 0)) && (
            <div className="mt-6 space-y-3">
              {recentSearches.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[11px] uppercase tracking-wider font-medium text-[#7B736C] mr-1">
                    <Clock className="w-3 h-3 text-[#A56572]" />
                    <span>Recent:</span>
                  </span>
                  {recentSearches.map((item) => (
                    <span
                      key={item}
                      className="inline-flex items-center gap-1 pl-3 pr-2 py-1 rounded-full bg-[#FFFDFA] border border-[#E7DFD7] text-xs text-[#34312F]"
                    >
                      <button
                        type="button"
                        onClick={() => handleQuickTerm(item)}
                        className="hover:text-[#A56572] cursor-pointer"
                      >
                        {item}
                      </button>
                      <button
                        type="button"
                        onClick={() => setRecentSearches(removeRecentSearch(item))}
                        aria-label={`Remove ${item} from recent searches`}
                        className="p-0.5 text-[#8A8078] hover:text-[#34312F] cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                  <button
                    type="button"
                    onClick={() => {
                      clearRecentSearches();
                      setRecentSearches([]);
                    }}
                    className="text-[11px] text-[#A56572] hover:text-[#7D4652] ml-1 cursor-pointer"
                  >
                    Clear
                  </button>
                </div>
              )}

              {!term && popularTerms.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[11px] uppercase tracking-wider font-medium text-[#7B736C] mr-1">
                    <TrendingUp className="w-3 h-3 text-[#A56572]" />
                    <span>Popular:</span>
                  </span>
                  {popularTerms.map((item) => (
                    <button
                      key={item}
                      type="button"
                      onClick={() => handleQuickTerm(item)}
                      className="px-3.5 py-1 rounded-full bg-[#FCF9F4] border border-[#DFD5CA] hover:border-[#A56572] hover:text-[#A56572] text-xs text-[#4A4643] transition-colors cursor-pointer"
                    >
                      {item}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      <section className="max-w-6xl mx-auto px-5 sm:px-8 py-10 sm:py-12 space-y-10">
        {/* Filter & Sort Toolbar */}
        <div className="space-y-5 border-b border-[#EFE8E1] pb-6">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            {/* Result Type Tabs */}
            <div
              role="group"
              aria-label="Filter results by content type"
              className="flex flex-wrap items-center gap-2"
            >
              {[
                { key: 'all' as const, label: 'All Results', count: totalMatching },
                { key: 'reviews' as const, label: 'Reviews', count: reviewResults.length },
                { key: 'journal' as const, label: 'Journal', count: journalResults.length },
                { key: 'products' as const, label: 'Products', count: productResults.length },
              ].map((tab) => {
                const active = typeFilter === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      setTypeFilter(tab.key);
                      updateParams({ type: tab.key });
                    }}
                    className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-[#A56572] border-[#A56572] text-white'
                        : 'bg-[#FFFDFA] border-[#DFD5CA] text-[#4A4643] hover:border-[#C9A98F]'
                    }`}
                  >
                    <span>{tab.label}</span>
                    <span
                      className={`tabular-nums text-[11px] ${
                        active ? 'text-white/85' : 'text-[#8A8078]'
                      }`}
                    >
                      {tab.count}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Sort Control & Clear */}
            <div className="flex items-center gap-3 self-start lg:self-auto">
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={handleResetAll}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#A56572] hover:text-[#7D4652] cursor-pointer whitespace-nowrap"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Reset</span>
                </button>
              )}

              <div className="relative">
                <ArrowUpDown className="w-3.5 h-3.5 text-[#A56572] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <select
                  value={sortBy}
                  onChange={(e) => {
                    const next = e.target.value as SortOption;
                    setSortBy(next);
                    updateParams({ sort: next });
                  }}
                  aria-label="Sort search results"
                  className="appearance-none pl-9 pr-9 py-2 bg-[#FFFDFA] border border-[#DFD5CA] hover:border-[#C9A98F] rounded-full text-xs font-medium text-[#34312F] focus:outline-none focus:border-[#A56572] cursor-pointer"
                >
                  <option value="relevant">Sort: Most Relevant</option>
                  <option value="newest">Sort: Newest</option>
                  <option value="trending">Sort: Most Read</option>
                  <option value="reading-asc">Sort: Quickest Read</option>
                </select>
                <ChevronDown className="w-3.5 h-3.5 text-[#7B736C] absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>
            </div>
          </div>

          {topCategories.length > 0 && (
            <CategoryFilterPills
              categories={topCategories}
              selectedCategory={selectedCategory}
              totalCount={totalAcrossCategories}
              categoryCounts={categoryCounts}
              allLabel="All Categories"
              ariaLabel="Filter search results by category"
              compact
              onSelectCategory={(cat) => {
                setSelectedCategory(cat);
                updateParams({ category: cat });
              }}
            />
          )}
        </div>

        {/* Matching Categories */}
        {matchingCategories.length > 0 && selectedCategory === 'all' && typeFilter === 'all' && (
          <div>
            <h2 className="font-serif text-2xl font-semibold text-[#34312F] mb-3.5">
              Matching Categories
            </h2>
            <div className="flex flex-wrap gap-2.5">
              {matchingCategories.map((c) => (
                <Link
                  key={c.id}
                  to={c.parentSlug ? `/${c.parentSlug}/${c.slug}` : `/${c.slug}`}
                  className="px-4 py-2 bg-[#F8F4F0] border border-[#E7DFD7] rounded-full text-sm font-medium text-[#34312F] hover:bg-[#F4E8E5] hover:border-[#C9A98F] transition-colors"
                >
                  {c.name}
                </Link>
              ))}
            </div>
          </div>
        )}

        {/* Zero Results State + Fallback Picks */}
        {visibleCountForCurrentTab === 0 ? (
          <div className="space-y-12">
            <div className="bg-[#F8F4F0] border border-[#E7DFD7] rounded-3xl p-10 sm:p-12 text-center">
              <h2 className="font-serif text-2xl sm:text-3xl font-semibold text-[#34312F] mb-2">
                No matching results found
              </h2>
              <p className="text-sm text-[#5E5751] max-w-md mx-auto mb-6">
                Try broadening your search term, switching tabs, or clearing your category filter.
              </p>
              <button
                type="button"
                onClick={handleResetAll}
                className="px-6 py-2.5 bg-[#A56572] hover:bg-[#925562] text-white text-sm font-medium rounded-full transition-colors cursor-pointer"
              >
                Clear All Filters
              </button>
            </div>

            {fallbackPopularArticles.length > 0 && (
              <div>
                <p className="text-xs uppercase tracking-widest text-[#A56572] font-medium mb-1.5">
                  Popular Reads
                </p>
                <h3 className="font-serif text-2xl sm:text-3xl font-semibold text-[#34312F] mb-6">
                  Explore Reader Favorites Instead
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-7">
                  {fallbackPopularArticles.map((art) => (
                    <ArticleCard key={`fallback-${art.id}`} article={art} showTypeLabel />
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-14">
            {showReviews && (
              <div>
                <div className="flex items-baseline justify-between gap-4 mb-6">
                  <h2 className="font-serif text-3xl font-semibold text-[#34312F]">
                    Product Reviews
                  </h2>
                  <span className="text-xs text-[#7B736C] tabular-nums">
                    {reviewResults.length} {reviewResults.length === 1 ? 'review' : 'reviews'}
                  </span>
                </div>
                <ScrollReveal stagger className="grid grid-cols-1 md:grid-cols-3 gap-7">
                  {reviewResults.map((art) => (
                    <ArticleCard key={art.id} article={art} showTypeLabel={typeFilter === 'all'} />
                  ))}
                </ScrollReveal>
              </div>
            )}

            {showJournal && (
              <div>
                <div className="flex items-baseline justify-between gap-4 mb-6">
                  <h2 className="font-serif text-3xl font-semibold text-[#34312F]">
                    Editorial Journal
                  </h2>
                  <span className="text-xs text-[#7B736C] tabular-nums">
                    {journalResults.length} {journalResults.length === 1 ? 'story' : 'stories'}
                  </span>
                </div>
                <ScrollReveal stagger className="grid grid-cols-1 md:grid-cols-3 gap-7">
                  {journalResults.map((art) => (
                    <ArticleCard key={art.id} article={art} showTypeLabel={typeFilter === 'all'} />
                  ))}
                </ScrollReveal>
              </div>
            )}

            {showProducts && (
              <div>
                <div className="flex items-baseline justify-between gap-4 mb-6">
                  <h2 className="font-serif text-3xl font-semibold text-[#34312F]">
                    Curated Products
                  </h2>
                  <span className="text-xs text-[#7B736C] tabular-nums">
                    {productResults.length} {productResults.length === 1 ? 'pick' : 'picks'}
                  </span>
                </div>
                <ScrollReveal stagger className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-7">
                  {productResults.map((prod) => (
                    <ProductCard key={prod.id} product={prod} />
                  ))}
                </ScrollReveal>
              </div>
            )}
          </div>
        )}
      </section>
    </PublicLayout>
  );
}
