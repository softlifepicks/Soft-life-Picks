import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Bookmark,
  Clock,
  CornerDownLeft,
  Eye,
  FolderOpen,
  Search,
  Sparkles,
  TrendingUp,
  X,
} from 'lucide-react';
import { useSiteData } from '../context/SiteDataContext';
import { useQuickView } from '../context/QuickViewContext';
import { useWishlist } from '../context/WishlistContext';
import { isProductReviewArticle } from '../lib/articleKind';
import { getArticleUrl, resolveFeaturedImageAlt } from '../lib/seo';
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
import type { Article, Product } from '../types/cms';
import { EditorialImage } from './EditorialImage';
import { ReadingTimeBadge } from './ReadingTimeBadge';

interface LiveSearchModalProps {
  isOpen: boolean;
  onClose: () => void;
}

type ModalTypeFilter = 'all' | 'reviews' | 'journal' | 'products';

type NavigableItem =
  | { kind: 'category'; key: string; href: string }
  | { kind: 'article'; key: string; href: string }
  | { kind: 'product'; key: string; href: string; product: Product }
  | { kind: 'all'; key: string; href: string };

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Safely highlights matched query tokens in text without raw HTML injection.
 */
function HighlightText({ text, query }: { text: string; query: string }) {
  const tokens = useMemo(() => {
    const clean = query
      .trim()
      .split(/\s+/)
      .map((t) => t.trim())
      .filter((t) => t.length >= 2);
    return Array.from(new Set(clean)).slice(0, 6);
  }, [query]);

  if (!text || tokens.length === 0) {
    return <>{text}</>;
  }

  const pattern = new RegExp(`(${tokens.map(escapeRegExp).join('|')})`, 'gi');
  const parts = text.split(pattern);
  const tokenSet = new Set(tokens.map((t) => t.toLowerCase()));

  return (
    <>
      {parts.map((part, idx) =>
        tokenSet.has(part.toLowerCase()) ? (
          <mark
            key={`${part}-${idx}`}
            className="bg-[#F4E8E5] text-[#7D4652] rounded px-0.5 font-medium"
          >
            {part}
          </mark>
        ) : (
          <React.Fragment key={`${part}-${idx}`}>{part}</React.Fragment>
        )
      )}
    </>
  );
}

export function LiveSearchModal({ isOpen, onClose }: LiveSearchModalProps) {
  const { articles, products, categories, articleStats } = useSiteData();
  const { openQuickView } = useQuickView();
  const { isSaved, toggleWishlist, trackRecentlyViewedProduct } = useWishlist();
  const navigate = useNavigate();

  const [query, setQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [typeFilter, setTypeFilter] = useState<ModalTypeFilter>('all');
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  const [activeIndex, setActiveIndex] = useState<number>(-1);
  const [closing, setClosing] = useState(false);

  const inputRef = useRef<HTMLInputElement>(null);
  const listContainerRef = useRef<HTMLDivElement>(null);
  const closeTimerRef = useRef<number | null>(null);

  const finishClose = useCallback(() => {
    setClosing(false);
    onClose();
  }, [onClose]);

  const handleClose = useCallback(() => {
    if (closing) return;
    setClosing(true);
    if (closeTimerRef.current) {
      window.clearTimeout(closeTimerRef.current);
    }
    closeTimerRef.current = window.setTimeout(() => {
      finishClose();
    }, 170);
  }, [closing, finishClose]);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current) {
        window.clearTimeout(closeTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    setClosing(false);
    setRecentSearches(getRecentSearches());
    setActiveIndex(-1);

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const focusTimer = window.setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 60);

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        handleClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = prevOverflow;
    };
  }, [isOpen, handleClose]);

  // Reset active highlight when filters or query change
  useEffect(() => {
    setActiveIndex(-1);
  }, [query, selectedCategory, typeFilter]);

  // Auto-scroll highlighted keyboard row into view
  useEffect(() => {
    if (activeIndex < 0 || !listContainerRef.current) return;
    const node = listContainerRef.current.querySelector<HTMLElement>(
      `[data-search-index="${activeIndex}"]`
    );
    if (node) {
      node.scrollIntoView({ block: 'nearest' });
    }
  }, [activeIndex]);

  const topCategories = useMemo(
    () => categories.filter((c) => !c.parentSlug).sort((a, b) => a.sortOrder - b.sortOrder),
    [categories]
  );

  const popularTerms = useMemo(
    () => getPopularSearchTerms(categories, articles, 6),
    [categories, articles]
  );

  const viewsMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of articleStats) map.set(s.articleId, s.views || 0);
    return map;
  }, [articleStats]);

  const trimmed = query.trim();

  // Instant base relevance matches across all categories
  const matchedArticlesAll = useMemo(() => {
    if (!trimmed) {
      return [...articles]
        .sort((a, b) => {
          const pinDiff = Number(Boolean(b.pinned)) - Number(Boolean(a.pinned));
          if (pinDiff !== 0) return pinDiff;
          const viewDiff = (viewsMap.get(b.id) || 0) - (viewsMap.get(a.id) || 0);
          if (viewDiff !== 0) return viewDiff;
          return (b.publishedAt || '').localeCompare(a.publishedAt || '');
        })
        .map((article) => ({ article, score: 0 }));
    }
    return articles
      .map((article) => ({ article, score: scoreArticleMatch(article, trimmed) }))
      .filter((x) => x.score > 0)
      .sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        return (b.article.publishedAt || '').localeCompare(a.article.publishedAt || '');
      });
  }, [articles, trimmed, viewsMap]);

  const matchedProductsAll = useMemo(() => {
    if (!trimmed) {
      return [...products]
        .sort((a, b) => {
          const featDiff =
            Number(Boolean(b.featured || b.editorsFavorite)) -
            Number(Boolean(a.featured || a.editorsFavorite));
          return featDiff !== 0 ? featDiff : a.name.localeCompare(b.name);
        })
        .map((product) => ({ product, score: 0 }));
    }
    return products
      .map((product) => ({ product, score: scoreProductMatch(product, trimmed) }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score);
  }, [products, trimmed]);

  const matchedCategories = useMemo(() => {
    if (!trimmed || selectedCategory !== 'all' || typeFilter !== 'all') return [];
    return categories
      .map((c) => ({ c, score: scoreCategoryMatch(c, trimmed) }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 3)
      .map((x) => x.c);
  }, [categories, trimmed, selectedCategory, typeFilter]);

  // Live counts per top-level category (respecting active type filter)
  const categoryCounts = useMemo(() => {
    const map = new Map<string, number>();
    if (typeFilter === 'all' || typeFilter === 'reviews' || typeFilter === 'journal') {
      for (const { article } of matchedArticlesAll) {
        const isRev = isProductReviewArticle(article);
        if (typeFilter === 'reviews' && !isRev) continue;
        if (typeFilter === 'journal' && isRev) continue;
        map.set(article.categorySlug, (map.get(article.categorySlug) || 0) + 1);
      }
    }
    if (typeFilter === 'all' || typeFilter === 'products') {
      for (const { product } of matchedProductsAll) {
        map.set(product.categorySlug, (map.get(product.categorySlug) || 0) + 1);
      }
    }
    return map;
  }, [matchedArticlesAll, matchedProductsAll, typeFilter]);

  const totalAcrossCategories = useMemo(() => {
    let sum = 0;
    categoryCounts.forEach((value) => {
      sum += value;
    });
    return sum;
  }, [categoryCounts]);

  // Category-filtered pools
  const catFilteredArticles = useMemo(
    () =>
      selectedCategory === 'all'
        ? matchedArticlesAll
        : matchedArticlesAll.filter((x) => x.article.categorySlug === selectedCategory),
    [matchedArticlesAll, selectedCategory]
  );

  const catFilteredProducts = useMemo(
    () =>
      selectedCategory === 'all'
        ? matchedProductsAll
        : matchedProductsAll.filter((x) => x.product.categorySlug === selectedCategory),
    [matchedProductsAll, selectedCategory]
  );

  const reviewMatches = useMemo(
    () => catFilteredArticles.filter((x) => isProductReviewArticle(x.article)).map((x) => x.article),
    [catFilteredArticles]
  );
  const journalMatches = useMemo(
    () => catFilteredArticles.filter((x) => !isProductReviewArticle(x.article)).map((x) => x.article),
    [catFilteredArticles]
  );
  const productMatches = useMemo(
    () => catFilteredProducts.map((x) => x.product),
    [catFilteredProducts]
  );

  const typeCounts = useMemo(
    () => ({
      all: reviewMatches.length + journalMatches.length + productMatches.length,
      reviews: reviewMatches.length,
      journal: journalMatches.length,
      products: productMatches.length,
    }),
    [reviewMatches.length, journalMatches.length, productMatches.length]
  );

  // Slices shown cleanly inside the modal
  const visibleReviews =
    typeFilter === 'all'
      ? reviewMatches.slice(0, trimmed ? 4 : 3)
      : typeFilter === 'reviews'
      ? reviewMatches.slice(0, 6)
      : [];

  const visibleJournal =
    typeFilter === 'all'
      ? journalMatches.slice(0, trimmed ? 3 : 2)
      : typeFilter === 'journal'
      ? journalMatches.slice(0, 6)
      : [];

  const visibleProducts =
    typeFilter === 'all'
      ? productMatches.slice(0, trimmed ? 3 : 2)
      : typeFilter === 'products'
      ? productMatches.slice(0, 6)
      : [];

  const resolveProductHref = useCallback(
    (prod: Product) => {
      const linked = articles.find(
        (a) => a.slug === prod.relatedArticleSlug || a.productId === prod.id
      );
      if (linked) return getArticleUrl(linked);
      if (prod.relatedArticleSlug) return `/reviews/${prod.relatedArticleSlug}`;
      return `/search?q=${encodeURIComponent(prod.name)}`;
    },
    [articles]
  );

  const fullResultsHref = useMemo(() => {
    const params = new URLSearchParams();
    if (trimmed) params.set('q', trimmed);
    if (selectedCategory !== 'all') params.set('category', selectedCategory);
    if (typeFilter !== 'all') params.set('type', typeFilter);
    const qs = params.toString();
    return qs ? `/search?${qs}` : '/search';
  }, [trimmed, selectedCategory, typeFilter]);

  const navigableItems = useMemo<NavigableItem[]>(() => {
    const items: NavigableItem[] = [];
    for (const c of matchedCategories) {
      items.push({
        kind: 'category',
        key: `cat-${c.id}`,
        href: c.parentSlug ? `/${c.parentSlug}/${c.slug}` : `/${c.slug}`,
      });
    }
    for (const a of visibleReviews) {
      items.push({ kind: 'article', key: `rev-${a.id}`, href: getArticleUrl(a) });
    }
    for (const a of visibleJournal) {
      items.push({ kind: 'article', key: `jrn-${a.id}`, href: getArticleUrl(a) });
    }
    for (const p of visibleProducts) {
      items.push({
        kind: 'product',
        key: `prod-${p.id}`,
        href: resolveProductHref(p),
        product: p,
      });
    }
    if (typeCounts[typeFilter] > 0) {
      items.push({ kind: 'all', key: 'see-all', href: fullResultsHref });
    }
    return items;
  }, [
    matchedCategories,
    visibleReviews,
    visibleJournal,
    visibleProducts,
    resolveProductHref,
    typeCounts,
    typeFilter,
    fullResultsHref,
  ]);

  const getItemIndex = (key: string) => navigableItems.findIndex((i) => i.key === key);

  const navigateTo = (href: string, recordTerm?: string) => {
    const termToSave = (recordTerm ?? trimmed).trim();
    if (termToSave.length >= 2) {
      setRecentSearches(addRecentSearch(termToSave));
    }
    handleClose();
    navigate(href);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (activeIndex >= 0 && navigableItems[activeIndex]) {
      const target = navigableItems[activeIndex];
      if (target.kind === 'product') {
        trackRecentlyViewedProduct(target.product);
      }
      navigateTo(target.href);
      return;
    }
    navigateTo(fullResultsHref);
  };

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (navigableItems.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % navigableItems.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (prev <= 0 ? navigableItems.length - 1 : prev - 1));
    }
  };

  const handleResetFilters = () => {
    setQuery('');
    setSelectedCategory('all');
    setTypeFilter('all');
    inputRef.current?.focus();
  };

  const renderArticleRow = (art: Article, keyPrefix: 'rev' | 'jrn') => {
    const key = `${keyPrefix}-${art.id}`;
    const idx = getItemIndex(key);
    const isActive = idx === activeIndex;
    const isReview = isProductReviewArticle(art);
    const saved = isSaved(art.id) || isSaved(art.slug);

    return (
      <li
        key={key}
        data-search-index={idx}
        onMouseEnter={() => setActiveIndex(idx)}
        className={`group flex items-center gap-3 px-3 py-2.5 rounded-xl transition-colors ${
          isActive ? 'bg-[#F4E8E5]' : 'hover:bg-[#F8F4F0]'
        }`}
      >
        <button
          type="button"
          onClick={() => navigateTo(getArticleUrl(art))}
          className="flex items-center gap-3 flex-1 min-w-0 text-left cursor-pointer"
        >
          <div className="w-12 h-12 rounded-xl overflow-hidden border border-[#EAE1D6] bg-[#F2EAE2] shrink-0">
            <EditorialImage
              src={art.featuredImage}
              alt={resolveFeaturedImageAlt(art.featuredImageAlt, art.featuredImage, art.title)}
              fallbackTitle={art.title}
              className="w-full h-full object-cover"
            />
          </div>
          <div className="min-w-0 flex-1 space-y-0.5">
            <p className="text-sm font-medium text-[#34312F] truncate">
              <HighlightText text={art.title} query={trimmed} />
            </p>
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#7B736C]">
              <span className="font-medium text-[#A56572]">
                {isReview ? 'Review' : 'Journal'}
              </span>
              <span aria-hidden="true">·</span>
              <span className="capitalize truncate">
                {art.categorySlug.replace(/-/g, ' ')}
              </span>
              <span aria-hidden="true">·</span>
              <ReadingTimeBadge article={art} size="xs" />
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => toggleWishlist(art)}
          aria-label={saved ? `Remove ${art.title} from wishlist` : `Save ${art.title}`}
          aria-pressed={saved}
          title={saved ? 'Saved to wishlist' : 'Save to wishlist'}
          className={`w-8 h-8 rounded-full border flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
            saved
              ? 'bg-[#A56572] border-[#A56572] text-white'
              : 'bg-[#FCF9F4] border-[#E7DFD7] text-[#7B736C] hover:border-[#A56572] hover:text-[#A56572]'
          }`}
        >
          <Bookmark className={`w-3.5 h-3.5 ${saved ? 'fill-current' : ''}`} strokeWidth={1.75} />
        </button>
      </li>
    );
  };

  if (!isOpen) return null;

  const hasVisibleResults =
    matchedCategories.length > 0 ||
    visibleReviews.length > 0 ||
    visibleJournal.length > 0 ||
    visibleProducts.length > 0;

  return (
    <div
      className="fixed inset-0 z-[75] flex items-start justify-center pt-[6vh] sm:pt-[9vh] px-3 sm:px-6 pb-4"
      role="dialog"
      aria-modal="true"
      aria-label="Live search"
    >
      {/* Backdrop */}
      <button
        type="button"
        aria-label="Close search modal"
        onClick={handleClose}
        className={`fixed inset-0 bg-[#34312F]/45 backdrop-blur-[3px] cursor-pointer ${
          closing ? 'modal-backdrop-exit' : 'modal-backdrop-transition'
        }`}
      />

      {/* Modal Panel */}
      <div
        className={`relative z-10 w-full max-w-3xl max-h-[85vh] flex flex-col bg-[#FFFDFA] border border-[#EAE1D6] rounded-3xl matte-shadow-md overflow-hidden ${
          closing ? 'modal-backdrop-exit' : 'modal-panel-transition'
        }`}
      >
        {/* Top Search Input Row */}
        <form
          onSubmit={handleSubmit}
          className="px-4 sm:px-6 py-4 border-b border-[#EFE8E1] flex items-center gap-3 bg-[#FFFDFA]"
        >
          <Search className="w-5 h-5 text-[#A56572] shrink-0" strokeWidth={1.85} />
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleInputKeyDown}
            placeholder="Search reviews, journal guides, brands, or products..."
            aria-label="Search reviews, journal guides, and products"
            aria-autocomplete="list"
            className="flex-1 bg-transparent text-base text-[#34312F] placeholder:text-[#999088] focus:outline-none min-w-0"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                inputRef.current?.focus();
              }}
              aria-label="Clear search query"
              className="p-1.5 rounded-full text-[#8A8078] hover:text-[#34312F] hover:bg-[#F8F4F0] transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close search"
            className="px-2.5 py-1 rounded-full bg-[#F8F4F0] border border-[#EAE1D6] text-[11px] font-medium text-[#7B736C] hover:text-[#34312F] hover:border-[#C9A98F] transition-colors cursor-pointer shrink-0"
          >
            Esc
          </button>
        </form>

        {/* Category & Type Filter Strip */}
        <div className="px-4 sm:px-6 py-3 border-b border-[#EFE8E1] bg-[#FCF9F4] space-y-2.5">
          {/* Category Pills */}
          {topCategories.length > 0 && (
            <div
              role="group"
              aria-label="Filter search by category"
              className="flex items-center gap-1.5 overflow-x-auto pb-0.5"
            >
              <button
                type="button"
                aria-pressed={selectedCategory === 'all'}
                onClick={() => setSelectedCategory('all')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  selectedCategory === 'all'
                    ? 'bg-[#A56572] border-[#A56572] text-white'
                    : 'bg-[#FFFDFA] border-[#E7DFD7] text-[#5E5751] hover:border-[#C9A98F] hover:text-[#34312F]'
                }`}
              >
                <span>All</span>
                <span
                  className={`tabular-nums text-[10px] ${
                    selectedCategory === 'all' ? 'text-white/85' : 'text-[#8A8078]'
                  }`}
                >
                  {totalAcrossCategories}
                </span>
              </button>
              {topCategories.map((cat) => {
                const active = selectedCategory === cat.slug;
                const count = categoryCounts.get(cat.slug) || 0;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSelectedCategory(active ? 'all' : cat.slug)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#A56572] border-[#A56572] text-white'
                        : 'bg-[#FFFDFA] border-[#E7DFD7] text-[#5E5751] hover:border-[#C9A98F] hover:text-[#34312F]'
                    }`}
                  >
                    <span>{cat.name}</span>
                    <span
                      className={`tabular-nums text-[10px] ${
                        active ? 'text-white/85' : 'text-[#8A8078]'
                      }`}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Content Type Switcher */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div
              role="group"
              aria-label="Filter search by content type"
              className="flex items-center gap-1 overflow-x-auto"
            >
              {(
                [
                  { key: 'all', label: 'All Types' },
                  { key: 'reviews', label: 'Reviews' },
                  { key: 'journal', label: 'Journal' },
                  { key: 'products', label: 'Products' },
                ] as const
              ).map((tab) => {
                const active = typeFilter === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setTypeFilter(tab.key)}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#F4E8E5] text-[#7D4652]'
                        : 'text-[#7B736C] hover:text-[#34312F] hover:bg-[#F8F4F0]'
                    }`}
                  >
                    <span>{tab.label}</span>
                    <span className="tabular-nums opacity-75">{typeCounts[tab.key]}</span>
                  </button>
                );
              })}
            </div>

            {(selectedCategory !== 'all' || typeFilter !== 'all' || Boolean(trimmed)) && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="text-[11px] font-medium text-[#A56572] hover:text-[#7D4652] whitespace-nowrap cursor-pointer"
              >
                Reset filters
              </button>
            )}
          </div>
        </div>

        {/* Scrollable Instant Results Body */}
        <div
          ref={listContainerRef}
          className="flex-1 overflow-y-auto overscroll-contain divide-y divide-[#EFE8E1]"
        >
          {/* Recent & Popular Chips (shown when query is empty) */}
          {!trimmed && (recentSearches.length > 0 || popularTerms.length > 0) && (
            <div className="px-4 sm:px-6 py-4 space-y-3.5">
              {recentSearches.length > 0 && (
                <div>
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <span className="inline-flex items-center gap-1.5 text-[10px] uppercase tracking-widest font-medium text-[#8A8078]">
                      <Clock className="w-3 h-3 text-[#A56572]" />
                      <span>Recent Searches</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        clearRecentSearches();
                        setRecentSearches([]);
                      }}
                      className="text-[11px] text-[#A56572] hover:text-[#7D4652] cursor-pointer"
                    >
                      Clear
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {recentSearches.map((term) => (
                      <span
                        key={term}
                        className="inline-flex items-center gap-1 pl-3 pr-1.5 py-1 rounded-full bg-[#F8F4F0] border border-[#EAE1D6] text-xs text-[#34312F]"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setQuery(term);
                            inputRef.current?.focus();
                          }}
                          className="hover:text-[#A56572] cursor-pointer"
                        >
                          {term}
                        </button>
                        <button
                          type="button"
                          onClick={() => setRecentSearches(removeRecentSearch(term))}
                          aria-label={`Remove recent search ${term}`}
                          className="p-0.5 text-[#8A8078] hover:text-[#34312F] cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {popularTerms.length > 0 && (
                <div>
                  <p className="inline-flex items-center gap-1.5 text-[10px] uppercase tracking-widest font-medium text-[#8A8078] mb-2">
                    <TrendingUp className="w-3 h-3 text-[#A56572]" />
                    <span>Popular Topics</span>
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {popularTerms.map((term) => (
                      <button
                        key={term}
                        type="button"
                        onClick={() => {
                          setQuery(term);
                          inputRef.current?.focus();
                        }}
                        className="px-3 py-1 rounded-full bg-[#FCF9F4] border border-[#E7DFD7] hover:border-[#A56572] hover:text-[#A56572] text-xs text-[#4A4643] transition-colors cursor-pointer"
                      >
                        {term}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* No Results */}
          {!hasVisibleResults ? (
            <div className="px-6 py-12 text-center space-y-3">
              <p className="font-serif text-2xl font-semibold text-[#34312F]">
                No matches found{trimmed ? ` for “${trimmed}”` : ''}
              </p>
              <p className="text-xs text-[#7B736C] max-w-sm mx-auto">
                Try a different keyword, switch to All Types, or reset your category filter.
              </p>
              <button
                type="button"
                onClick={handleResetFilters}
                className="px-5 py-2 rounded-full bg-[#A56572] hover:bg-[#925562] text-white text-xs font-medium transition-colors cursor-pointer"
              >
                Reset Search &amp; Filters
              </button>
            </div>
          ) : (
            <>
              {/* Matching Categories */}
              {matchedCategories.length > 0 && (
                <div className="px-4 sm:px-5 py-3">
                  <p className="px-1 pb-2 text-[10px] uppercase tracking-widest font-medium text-[#8A8078]">
                    Categories
                  </p>
                  <div className="flex flex-wrap gap-2 px-1">
                    {matchedCategories.map((cat) => {
                      const key = `cat-${cat.id}`;
                      const idx = getItemIndex(key);
                      const isActive = idx === activeIndex;
                      const href = cat.parentSlug
                        ? `/${cat.parentSlug}/${cat.slug}`
                        : `/${cat.slug}`;
                      return (
                        <button
                          key={key}
                          type="button"
                          data-search-index={idx}
                          onMouseEnter={() => setActiveIndex(idx)}
                          onClick={() => navigateTo(href)}
                          className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs border transition-colors cursor-pointer ${
                            isActive
                              ? 'bg-[#F4E8E5] border-[#A56572] text-[#7D4652]'
                              : 'bg-[#FCF9F4] border-[#EAE1D6] text-[#34312F] hover:border-[#C9A98F]'
                          }`}
                        >
                          <FolderOpen className="w-3.5 h-3.5 text-[#A56572]" />
                          <span>
                            <HighlightText text={cat.name} query={trimmed} />
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Product Reviews */}
              {visibleReviews.length > 0 && (
                <div className="p-3 sm:p-4">
                  <p className="px-3 pb-1.5 text-[10px] uppercase tracking-widest font-medium text-[#8A8078] flex items-center gap-1.5">
                    {!trimmed && <Sparkles className="w-3 h-3 text-[#A56572]" />}
                    <span>{trimmed ? 'Product Reviews' : 'Popular Reviews'}</span>
                  </p>
                  <ul className="space-y-1">
                    {visibleReviews.map((art) => renderArticleRow(art, 'rev'))}
                  </ul>
                </div>
              )}

              {/* Editorial Journal Stories */}
              {visibleJournal.length > 0 && (
                <div className="p-3 sm:p-4">
                  <p className="px-3 pb-1.5 text-[10px] uppercase tracking-widest font-medium text-[#8A8078]">
                    {trimmed ? 'Editorial Journal' : 'From the Journal'}
                  </p>
                  <ul className="space-y-1">
                    {visibleJournal.map((art) => renderArticleRow(art, 'jrn'))}
                  </ul>
                </div>
              )}

              {/* Curated Product Picks */}
              {visibleProducts.length > 0 && (
                <div className="p-3 sm:p-4">
                  <p className="px-3 pb-1.5 text-[10px] uppercase tracking-widest font-medium text-[#8A8078]">
                    {trimmed ? 'Curated Products' : 'Featured Picks'}
                  </p>
                  <ul className="space-y-1">
                    {visibleProducts.map((prod) => {
                      const key = `prod-${prod.id}`;
                      const idx = getItemIndex(key);
                      const isActive = idx === activeIndex;
                      const href = resolveProductHref(prod);
                      return (
                        <li
                          key={key}
                          data-search-index={idx}
                          onMouseEnter={() => setActiveIndex(idx)}
                          className={`flex items-center gap-3 px-3 py-2.5 rounded-xl transition-colors ${
                            isActive ? 'bg-[#F4E8E5]' : 'hover:bg-[#F8F4F0]'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              trackRecentlyViewedProduct(prod);
                              navigateTo(href);
                            }}
                            className="flex items-center gap-3 flex-1 min-w-0 text-left cursor-pointer"
                          >
                            <div className="w-12 h-12 rounded-xl overflow-hidden border border-[#EAE1D6] bg-[#F2EAE2] shrink-0">
                              <EditorialImage
                                src={prod.image}
                                alt={prod.imageAlt || prod.name}
                                fallbackTitle={prod.name}
                                className="w-full h-full object-cover"
                              />
                            </div>
                            <div className="min-w-0 flex-1 space-y-0.5">
                              <p className="text-sm font-medium text-[#34312F] truncate">
                                <HighlightText text={prod.name} query={trimmed} />
                              </p>
                              <p className="text-[11px] text-[#7B736C] truncate">
                                {prod.brand ? (
                                  <>
                                    <HighlightText text={prod.brand} query={trimmed} /> ·{' '}
                                  </>
                                ) : null}
                                <span className="capitalize">
                                  {prod.categorySlug.replace(/-/g, ' ')}
                                </span>
                              </p>
                            </div>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              if (trimmed.length >= 2) {
                                setRecentSearches(addRecentSearch(trimmed));
                              }
                              handleClose();
                              openQuickView(prod);
                            }}
                            aria-label={`Quick view ${prod.name}`}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#FCF9F4] border border-[#E7DFD7] hover:border-[#A56572] text-[11px] font-medium text-[#5E5751] hover:text-[#A56572] transition-colors shrink-0 cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span className="hidden sm:inline">Preview</span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer Action & Keyboard Hints */}
        <div className="px-4 sm:px-6 py-3 border-t border-[#EFE8E1] bg-[#FCF9F4] flex flex-wrap items-center justify-between gap-3">
          {typeCounts[typeFilter] > 0 ? (
            <button
              type="button"
              data-search-index={getItemIndex('see-all')}
              onClick={() => navigateTo(fullResultsHref)}
              onMouseEnter={() => setActiveIndex(getItemIndex('see-all'))}
              className={`inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-full transition-colors cursor-pointer ${
                activeIndex === getItemIndex('see-all') && activeIndex >= 0
                  ? 'bg-[#F4E8E5] text-[#7D4652]'
                  : 'text-[#34312F] hover:text-[#A56572]'
              }`}
            >
              <span>
                {trimmed
                  ? `See all ${typeCounts[typeFilter]} results for “${trimmed}”`
                  : `Browse all ${typeCounts[typeFilter]} entries`}
              </span>
              <ArrowRight className="w-3.5 h-3.5 text-[#A56572]" />
            </button>
          ) : (
            <span className="text-xs text-[#8A8078]">No matching results</span>
          )}

          <div className="hidden sm:flex items-center gap-3 text-[11px] text-[#8A8078]">
            <span className="inline-flex items-center gap-1">
              <kbd className="px-1.5 py-0.5 rounded bg-[#FFFDFA] border border-[#E7DFD7] font-sans text-[10px]">
                ↑↓
              </kbd>
              <span>Navigate</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <kbd className="px-1.5 py-0.5 rounded bg-[#FFFDFA] border border-[#E7DFD7] font-sans text-[10px] inline-flex items-center">
                <CornerDownLeft className="w-2.5 h-2.5" />
              </kbd>
              <span>Open</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <kbd className="px-1.5 py-0.5 rounded bg-[#FFFDFA] border border-[#E7DFD7] font-sans text-[10px]">
                Esc
              </kbd>
              <span>Close</span>
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
