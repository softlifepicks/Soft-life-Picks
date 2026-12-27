import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Bookmark,
  Check,
  Clock,
  Copy,
  Highlighter,
  History,
  Mail,
  Plus,
  RotateCcw,
  Search,
  Share2,
  ShoppingBag,
  Store,
  Tag,
  Timer,
  Trash2,
  X,
} from 'lucide-react';
import { useSiteData } from '../context/SiteDataContext';
import {
  CURATED_WISHLIST_TAGS,
  useWishlist,
  type WishlistItemKind,
  type WishlistPriority,
} from '../context/WishlistContext';
import { trackAffiliateClick } from '../lib/cmsService';
import {
  HIGHLIGHTS_CHANGED_EVENT,
  HIGHLIGHT_PALETTE,
  getCategoryAccentMeta,
  loadAllHighlights,
  removeHighlight,
  saveAllHighlights,
  updateHighlight,
  type HighlightColor,
  type SavedPassage,
  type SavedPassagePatch,
} from '../lib/passageHighlights';
import { getArticleUrl, getReadingTimeStats, isSafeHttpUrl } from '../lib/seo';
import { EditorialImage } from './EditorialImage';
import { ReadingTimeBadge } from './ReadingTimeBadge';
import { ReadingSprintTimer } from './ReadingSprintTimer';
import { DailyReadingGoalWidget } from './DailyReadingGoalWidget';
import { ReadingThemeSelector } from './ReadingThemeSelector';
import { ReadingStreakTracker } from './ReadingStreakTracker';
import {
  DrawerHighlightsPanel,
  type ResolvedDrawerHighlight,
} from './DrawerHighlightsPanel';
import { HighlightCitationModal } from './HighlightCitationModal';
import type { CitationHighlightContext } from '../lib/highlightCitation';
import type { Article } from '../types/cms';

const WeeklyReadingChart = lazy(() =>
  import('./WeeklyReadingChart').then((m) => ({ default: m.WeeklyReadingChart }))
);

const CATEGORY_LABELS: Record<string, string> = {
  beauty: 'Beauty',
  fashion: 'Fashion',
  'home-decor': 'Home Decor',
};

function formatTimeAgo(timestamp: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 7) return `${diffDays}d ago`;
  return new Date(timestamp).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
  });
}

function formatTotalReadingTime(totalMinutes: number): string {
  const safe = Math.max(0, Math.round(totalMinutes));
  if (safe < 60) return `${safe} min`;
  const hours = Math.floor(safe / 60);
  const mins = safe % 60;
  return mins > 0 ? `${hours} hr ${mins} min` : `${hours} hr`;
}

type KindFilter = 'all' | WishlistItemKind | 'highlights';
type PriorityFilter = 'all' | WishlistPriority;
type SortMode = 'newest' | 'priority' | 'category';
type HighlightColorFilter = 'all' | HighlightColor;

const PRIORITY_META: Record<
  WishlistPriority,
  { label: string; rank: number; dotClass: string; badgeClass: string; activeClass: string }
> = {
  high: {
    label: 'High',
    rank: 3,
    dotClass: 'bg-[#A56572]',
    badgeClass: 'bg-[#FAF2EE] border-[#E2C9C2] text-[#A56572]',
    activeClass: 'bg-[#A56572] border-[#A56572] text-white',
  },
  medium: {
    label: 'Medium',
    rank: 2,
    dotClass: 'bg-[#C9922A]',
    badgeClass: 'bg-[#FFFBF2] border-[#EAD7B1] text-[#6B4F1D]',
    activeClass: 'bg-[#8C715B] border-[#8C715B] text-white',
  },
  low: {
    label: 'Low',
    rank: 1,
    dotClass: 'bg-[#8A8078]',
    badgeClass: 'bg-[#F8F4F0] border-[#EAE1D8] text-[#5E5751]',
    activeClass: 'bg-[#34312F] border-[#34312F] text-white',
  },
};

interface ResolvedWishlistItem {
  id: string;
  slug: string;
  kind: WishlistItemKind;
  title: string;
  categorySlug: string;
  featuredImage: string;
  featuredImageAlt: string;
  shortDescription: string;
  priority?: WishlistPriority;
  tags: string[];
  brand?: string;
  storeUrl?: string;
  affiliateLinkId?: string;
  href: string;
  savedAt: number;
  liveArticle?: Article;
}

export function WishlistDrawer() {
  const {
    items,
    customTags,
    recentlyViewed,
    drawerOpen,
    recentlyRemoved,
    closeDrawer,
    isSaved,
    isProductSaved,
    toggleWishlist,
    toggleProductWishlist,
    setItemPriority,
    toggleItemTag,
    addCustomTagToItem,
    removeFromWishlist,
    undoRemove,
    dismissUndo,
    clearWishlist,
    removeRecentlyViewed,
    clearRecentlyViewed,
  } = useWishlist();
  const { articles, products, categories, globalSettings } = useSiteData();

  const [shouldRender, setShouldRender] = useState(drawerOpen);
  const [isClosing, setIsClosing] = useState(false);
  const [kindFilter, setKindFilter] = useState<KindFilter>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [priorityFilter, setPriorityFilter] = useState<PriorityFilter>('all');
  const [tagFilter, setTagFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortMode, setSortMode] = useState<SortMode>('newest');
  const [editingTagsKey, setEditingTagsKey] = useState<string | null>(null);
  const [newTagDraft, setNewTagDraft] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [timerOpen, setTimerOpen] = useState(false);
  const [sprintRunning, setSprintRunning] = useState(false);
  const [sprintCompleted, setSprintCompleted] = useState(false);
  const [copiedList, setCopiedList] = useState(false);
  const [savedHighlights, setSavedHighlights] = useState<SavedPassage[]>(() =>
    loadAllHighlights()
  );
  const [hlColorFilter, setHlColorFilter] = useState<HighlightColorFilter>('all');
  const [hlCategoryFilter, setHlCategoryFilter] = useState<string>('all');
  const [hlTagFilter, setHlTagFilter] = useState<string>('all');
  const [hlBookmarkedOnly, setHlBookmarkedOnly] = useState(false);
  const [hlSearchQuery, setHlSearchQuery] = useState('');
  const [citationContext, setCitationContext] = useState<CitationHighlightContext | null>(null);

  useEffect(() => {
    const sync = () => setSavedHighlights(loadAllHighlights());
    sync();
    window.addEventListener(HIGHLIGHTS_CHANGED_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(HIGHLIGHTS_CHANGED_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, [drawerOpen]);

  const handleSprintStatusChange = useCallback(
    (status: { running: boolean; started: boolean; completed: boolean }) => {
      setSprintRunning(status.running);
      setSprintCompleted(status.completed);
      if (status.running || status.started) {
        setTimerOpen(true);
      }
    },
    []
  );

  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  // Smooth enter & exit lifecycle
  useEffect(() => {
    if (drawerOpen) {
      previousFocusRef.current = document.activeElement as HTMLElement | null;
      setShouldRender(true);
      setIsClosing(false);
      setConfirmClear(false);
      setShareOpen(false);
      try {
        const raw = window.localStorage.getItem('slp_reading_sprint_v1');
        if (raw) {
          const parsed = JSON.parse(raw) as {
            durationSec?: number;
            remainingSec?: number;
            running?: boolean;
          };
          const isRunning = Boolean(parsed.running);
          const isFinished =
            !isRunning && typeof parsed.remainingSec === 'number' && parsed.remainingSec === 0;
          const isPausedMidway =
            typeof parsed.remainingSec === 'number' &&
            typeof parsed.durationSec === 'number' &&
            parsed.remainingSec > 0 &&
            parsed.remainingSec < parsed.durationSec;
          setSprintCompleted(isFinished);
          if (isRunning || isPausedMidway || isFinished) {
            setTimerOpen(true);
            setSprintRunning(isRunning);
          }
        }
      } catch {
        // Ignore storage errors
      }
      return;
    }
    if (!shouldRender) return;
    setCitationContext(null);
    setIsClosing(true);
    const timer = window.setTimeout(() => {
      setShouldRender(false);
      setIsClosing(false);
      previousFocusRef.current?.focus?.();
    }, 220);
    return () => window.clearTimeout(timer);
  }, [drawerOpen, shouldRender]);

  // Body scroll lock, Escape handling, initial focus
  useEffect(() => {
    if (!drawerOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (confirmClear) {
          setConfirmClear(false);
        } else if (shareOpen) {
          setShareOpen(false);
        } else if (editingTagsKey) {
          setEditingTagsKey(null);
          setNewTagDraft('');
        } else if (kindFilter === 'highlights' && hlSearchQuery.trim().length > 0) {
          setHlSearchQuery('');
        } else {
          closeDrawer();
        }
      }
    };

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKeyDown);
    const focusTimer = window.setTimeout(() => {
      closeButtonRef.current?.focus();
    }, 40);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
      window.clearTimeout(focusTimer);
    };
  }, [drawerOpen, closeDrawer, confirmClear, shareOpen, editingTagsKey, kindFilter, hlSearchQuery]);

  const categoryNameMap = useMemo(() => {
    const map = new Map<string, string>(Object.entries(CATEGORY_LABELS));
    for (const c of categories) {
      if (!c.parentSlug) map.set(c.slug, c.name);
    }
    return map;
  }, [categories]);

  const resolvedHighlights = useMemo<ResolvedDrawerHighlight[]>(() => {
    return [...savedHighlights]
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((hl) => {
        const liveArticle = articles.find(
          (a) => a.id === hl.articleId || a.slug === hl.articleSlug
        );
        const categorySlug = liveArticle?.categorySlug || 'lifestyle';
        const categoryName =
          categoryNameMap.get(categorySlug) ||
          categorySlug
            .split('-')
            .filter(Boolean)
            .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
            .join(' ');
        const baseHref = liveArticle ? getArticleUrl(liveArticle) : `/reviews/${hl.articleSlug}`;
        const href = hl.sectionId ? `${baseHref}#${encodeURIComponent(hl.sectionId)}` : baseHref;
        return {
          ...hl,
          articleTitle: liveArticle?.title || hl.articleTitle,
          categorySlug,
          categoryName,
          href,
        };
      });
  }, [savedHighlights, articles, categoryNameMap]);

  const highlightColorCounts = useMemo(() => {
    const counts: Record<HighlightColor, number> = {
      blush: 0,
      amber: 0,
      sage: 0,
      lavender: 0,
    };
    for (const hl of resolvedHighlights) {
      counts[hl.color] += 1;
    }
    return counts;
  }, [resolvedHighlights]);

  const highlightCategories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const hl of resolvedHighlights) {
      counts.set(hl.categorySlug, (counts.get(hl.categorySlug) || 0) + 1);
    }
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  }, [resolvedHighlights]);

  const highlightBookmarkedCount = useMemo(
    () => resolvedHighlights.filter((h) => h.bookmarked).length,
    [resolvedHighlights]
  );

  const availableHighlightTags = useMemo(() => {
    const counts = new Map<string, { label: string; count: number }>();
    for (const hl of resolvedHighlights) {
      for (const tag of hl.tags || []) {
        const key = tag.toLowerCase();
        const existing = counts.get(key);
        if (existing) {
          existing.count += 1;
        } else {
          counts.set(key, { label: tag, count: 1 });
        }
      }
    }
    return Array.from(counts.values()).sort(
      (a, b) => b.count - a.count || a.label.localeCompare(b.label)
    );
  }, [resolvedHighlights]);

  useEffect(() => {
    if (
      hlTagFilter !== 'all' &&
      !availableHighlightTags.some(
        (entry) => entry.label.toLowerCase() === hlTagFilter.toLowerCase()
      )
    ) {
      setHlTagFilter('all');
    }
  }, [availableHighlightTags, hlTagFilter]);

  const visibleHighlights = useMemo(() => {
    const terms = hlSearchQuery
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);
    const activeTagKey = hlTagFilter === 'all' ? '' : hlTagFilter.toLowerCase();
    return resolvedHighlights.filter((hl) => {
      if (hlColorFilter !== 'all' && hl.color !== hlColorFilter) return false;
      if (hlCategoryFilter !== 'all' && hl.categorySlug !== hlCategoryFilter) return false;
      if (hlBookmarkedOnly && !hl.bookmarked) return false;
      if (
        activeTagKey &&
        !(hl.tags || []).some((t) => t.toLowerCase() === activeTagKey)
      ) {
        return false;
      }
      if (terms.length > 0) {
        const hay = `${hl.text} ${hl.note || ''} ${hl.articleTitle} ${hl.sectionLabel || ''} ${hl.categoryName} ${(hl.tags || []).join(' ')}`.toLowerCase();
        if (!terms.every((term) => hay.includes(term))) return false;
      }
      return true;
    });
  }, [
    resolvedHighlights,
    hlColorFilter,
    hlCategoryFilter,
    hlTagFilter,
    hlBookmarkedOnly,
    hlSearchQuery,
  ]);

  const crossTabHighlightMatches = useMemo(() => {
    const terms = searchQuery
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);
    if (terms.length === 0 || resolvedHighlights.length === 0) return 0;
    return resolvedHighlights.filter((hl) => {
      const hay = `${hl.text} ${hl.note || ''} ${hl.articleTitle} ${hl.sectionLabel || ''} ${hl.categoryName} ${(hl.tags || []).join(' ')}`.toLowerCase();
      return terms.every((term) => hay.includes(term));
    }).length;
  }, [searchQuery, resolvedHighlights]);

  const hasActiveHighlightFilters =
    hlColorFilter !== 'all' ||
    hlCategoryFilter !== 'all' ||
    hlTagFilter !== 'all' ||
    hlBookmarkedOnly ||
    hlSearchQuery.trim().length > 0;

  const handleResetHighlightFilters = () => {
    setHlColorFilter('all');
    setHlCategoryFilter('all');
    setHlTagFilter('all');
    setHlBookmarkedOnly(false);
    setHlSearchQuery('');
  };

  const handleUpdateDrawerHighlight = (
    id: string,
    articleId: string,
    articleSlug: string,
    patch: SavedPassagePatch
  ) => {
    updateHighlight(id, articleId, articleSlug, patch);
    setSavedHighlights(loadAllHighlights());
  };

  const handleRemoveDrawerHighlight = (id: string, articleId: string, articleSlug: string) => {
    removeHighlight(id, articleId, articleSlug);
    setSavedHighlights(loadAllHighlights());
  };

  const handleClearAllHighlights = () => {
    saveAllHighlights([]);
    setSavedHighlights([]);
    handleResetHighlightFilters();
  };

  const handleShareDrawerHighlight = (hl: ResolvedDrawerHighlight) => {
    const liveArticle = articles.find(
      (a) => a.id === hl.articleId || a.slug === hl.articleSlug
    );
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const brandName = globalSettings.brandName?.trim() || 'SoftLifePicks';
    setCitationContext({
      highlight: hl,
      articleTitle: liveArticle?.title || hl.articleTitle,
      articleUrl: `${origin}${hl.href}`,
      brandName,
      categoryName: hl.categoryName,
      authorName: liveArticle?.authorName?.trim() || `${brandName} Editorial`,
      publishedDateIso: liveArticle?.publishedAt || undefined,
    });
  };

  const resolvedItems = useMemo<ResolvedWishlistItem[]>(() => {
    return items.map((saved) => {
      const kind: WishlistItemKind = saved.kind === 'product' ? 'product' : 'article';
      if (kind === 'product') {
        const liveProduct = products.find((p) => p.id === saved.id);
        const targetSlug =
          liveProduct?.relatedArticleSlug || saved.relatedArticleSlug;
        const linkedArticle = articles.find(
          (a) =>
            (liveProduct && a.productId === liveProduct.id) ||
            a.productId === saved.id ||
            (targetSlug && a.slug === targetSlug)
        );
        const href = linkedArticle
          ? getArticleUrl(linkedArticle)
          : targetSlug
          ? `/reviews/${targetSlug}`
          : '/reviews';
        const storeUrl = liveProduct
          ? isSafeHttpUrl(liveProduct.brandStorefrontUrl)
            ? liveProduct.brandStorefrontUrl
            : isSafeHttpUrl(liveProduct.amazonUrl)
            ? liveProduct.amazonUrl
            : ''
          : isSafeHttpUrl(saved.storeUrl)
          ? saved.storeUrl
          : '';
        return {
          id: liveProduct?.id || saved.id,
          slug: liveProduct?.relatedArticleSlug || saved.slug,
          kind: 'product',
          title: liveProduct?.name || saved.title,
          categorySlug: liveProduct?.categorySlug || saved.categorySlug,
          featuredImage: liveProduct?.image || saved.featuredImage || '',
          featuredImageAlt:
            liveProduct?.imageAlt || saved.featuredImageAlt || saved.title,
          shortDescription: liveProduct?.description || saved.shortDescription || '',
          priority: saved.priority,
          tags: saved.tags || [],
          brand: liveProduct?.brand || saved.brand,
          storeUrl: storeUrl || undefined,
          affiliateLinkId: liveProduct?.affiliateLinkId || saved.affiliateLinkId,
          href,
          savedAt: saved.savedAt || 0,
        };
      }

      const live = articles.find(
        (a) => a.id === saved.id || a.slug === saved.slug
      );
      if (live) {
        return {
          id: live.id,
          slug: live.slug,
          kind: 'article',
          title: live.title,
          categorySlug: live.categorySlug,
          featuredImage: live.featuredImage || '',
          featuredImageAlt: live.featuredImageAlt || live.title,
          shortDescription: live.shortDescription || live.summary || '',
          priority: saved.priority,
          tags: saved.tags || [],
          href: getArticleUrl(live),
          savedAt: saved.savedAt || 0,
          liveArticle: live,
        };
      }
      const fallbackHref =
        saved.categorySlug && saved.subcategorySlug
          ? `/${saved.categorySlug}/${saved.subcategorySlug}/${saved.slug}`
          : `/reviews/${saved.slug}`;
      return {
        id: saved.id,
        slug: saved.slug,
        kind: 'article',
        title: saved.title,
        categorySlug: saved.categorySlug,
        featuredImage: saved.featuredImage,
        featuredImageAlt: saved.featuredImageAlt || saved.title,
        shortDescription: saved.shortDescription || '',
        priority: saved.priority,
        tags: saved.tags || [],
        href: fallbackHref,
        savedAt: saved.savedAt || 0,
      };
    });
  }, [items, products, articles]);

  const resolvedRecentlyViewed = useMemo(() => {
    return recentlyViewed.map((entry) => {
      if (entry.kind === 'product') {
        const liveProduct = products.find((p) => p.id === entry.id);
        const targetSlug = liveProduct?.relatedArticleSlug || entry.relatedArticleSlug;
        const linkedArticle = articles.find(
          (a) =>
            (liveProduct && a.productId === liveProduct.id) ||
            a.productId === entry.id ||
            (targetSlug && a.slug === targetSlug)
        );
        const href = linkedArticle
          ? getArticleUrl(linkedArticle)
          : targetSlug
          ? `/reviews/${targetSlug}`
          : '/reviews';
        return {
          ...entry,
          title: liveProduct?.name || entry.title,
          categorySlug: liveProduct?.categorySlug || entry.categorySlug,
          featuredImage: liveProduct?.image || entry.featuredImage || '',
          featuredImageAlt: liveProduct?.imageAlt || entry.featuredImageAlt || entry.title,
          brand: liveProduct?.brand || entry.brand,
          href,
          liveProduct,
          liveArticle: undefined,
        };
      }
      const liveArticle = articles.find(
        (a) => a.id === entry.id || a.slug === entry.slug
      );
      const href = liveArticle
        ? getArticleUrl(liveArticle)
        : entry.categorySlug && entry.subcategorySlug
        ? `/${entry.categorySlug}/${entry.subcategorySlug}/${entry.slug}`
        : `/reviews/${entry.slug}`;
      return {
        ...entry,
        title: liveArticle?.title || entry.title,
        categorySlug: liveArticle?.categorySlug || entry.categorySlug,
        featuredImage: liveArticle?.featuredImage || entry.featuredImage || '',
        featuredImageAlt: liveArticle?.featuredImageAlt || entry.featuredImageAlt || entry.title,
        href,
        liveProduct: undefined,
        liveArticle,
      };
    });
  }, [recentlyViewed, products, articles]);

  const productCount = useMemo(
    () => resolvedItems.filter((i) => i.kind === 'product').length,
    [resolvedItems]
  );
  const articleCount = resolvedItems.length - productCount;

  const availableCategories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of resolvedItems) {
      if (kindFilter !== 'all' && item.kind !== kindFilter) continue;
      if (item.categorySlug) {
        counts.set(item.categorySlug, (counts.get(item.categorySlug) || 0) + 1);
      }
    }
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  }, [resolvedItems, kindFilter]);

  const priorityCounts = useMemo(() => {
    const counts: Record<WishlistPriority, number> = { high: 0, medium: 0, low: 0 };
    for (const item of resolvedItems) {
      if (kindFilter !== 'all' && item.kind !== kindFilter) continue;
      if (item.priority) counts[item.priority] += 1;
    }
    return counts;
  }, [resolvedItems, kindFilter]);

  const availableItemTags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of resolvedItems) {
      if (kindFilter !== 'all' && item.kind !== kindFilter) continue;
      for (const t of item.tags) {
        counts.set(t, (counts.get(t) || 0) + 1);
      }
    }
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [resolvedItems, kindFilter]);

  const suggestionTags = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const tag of [...CURATED_WISHLIST_TAGS, ...customTags]) {
      const lower = tag.toLowerCase();
      if (seen.has(lower)) continue;
      seen.add(lower);
      list.push(tag);
    }
    return list;
  }, [customTags]);

  // Reset filters if selected priority/tag/category disappears from current view
  useEffect(() => {
    if (
      categoryFilter !== 'all' &&
      !availableCategories.some(([slug]) => slug === categoryFilter)
    ) {
      setCategoryFilter('all');
    }
  }, [availableCategories, categoryFilter]);

  useEffect(() => {
    if (priorityFilter !== 'all' && priorityCounts[priorityFilter] === 0) {
      setPriorityFilter('all');
    }
  }, [priorityCounts, priorityFilter]);

  useEffect(() => {
    if (tagFilter !== 'all' && !availableItemTags.some(([tag]) => tag === tagFilter)) {
      setTagFilter('all');
    }
  }, [availableItemTags, tagFilter]);

  const visibleItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return resolvedItems
      .filter((item) => {
        if (kindFilter !== 'all' && item.kind !== kindFilter) return false;
        if (categoryFilter !== 'all' && item.categorySlug !== categoryFilter) {
          return false;
        }
        if (priorityFilter !== 'all' && item.priority !== priorityFilter) {
          return false;
        }
        if (tagFilter !== 'all' && !item.tags.includes(tagFilter)) {
          return false;
        }
        if (q) {
          const hit =
            item.title.toLowerCase().includes(q) ||
            (item.brand || '').toLowerCase().includes(q) ||
            item.categorySlug.toLowerCase().includes(q) ||
            (item.priority ? PRIORITY_META[item.priority].label.toLowerCase().includes(q) : false) ||
            item.tags.some((t) => t.toLowerCase().includes(q));
          if (!hit) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (sortMode === 'priority') {
          const rankA = a.priority ? PRIORITY_META[a.priority].rank : 0;
          const rankB = b.priority ? PRIORITY_META[b.priority].rank : 0;
          if (rankB !== rankA) return rankB - rankA;
        } else if (sortMode === 'category') {
          const catCmp = a.categorySlug.localeCompare(b.categorySlug);
          if (catCmp !== 0) return catCmp;
        }
        return (b.savedAt || 0) - (a.savedAt || 0);
      });
  }, [resolvedItems, kindFilter, categoryFilter, priorityFilter, tagFilter, searchQuery, sortMode]);

  const totalReadingStats = useMemo(() => {
    let minutes = 0;
    let wordCount = 0;
    let count = 0;
    for (const item of resolvedItems) {
      if (item.kind !== 'article') continue;
      const stats = item.liveArticle
        ? getReadingTimeStats(item.liveArticle)
        : getReadingTimeStats({ title: item.title, shortDescription: item.shortDescription });
      minutes += stats.minutes;
      wordCount += stats.wordCount;
      count += 1;
    }
    return { minutes, wordCount, count };
  }, [resolvedItems]);

  const visibleReadingStats = useMemo(() => {
    let minutes = 0;
    let wordCount = 0;
    let count = 0;
    for (const item of visibleItems) {
      if (item.kind !== 'article') continue;
      const stats = item.liveArticle
        ? getReadingTimeStats(item.liveArticle)
        : getReadingTimeStats({ title: item.title, shortDescription: item.shortDescription });
      minutes += stats.minutes;
      wordCount += stats.wordCount;
      count += 1;
    }
    return { minutes, wordCount, count };
  }, [visibleItems]);

  const isReadingFiltered =
    visibleReadingStats.count !== totalReadingStats.count &&
    (categoryFilter !== 'all' ||
      priorityFilter !== 'all' ||
      tagFilter !== 'all' ||
      searchQuery.trim().length > 0);

  const hasPriorityOrTagFilters =
    priorityCounts.high + priorityCounts.medium + priorityCounts.low > 0 ||
    availableItemTags.length > 0;

  const handleCopyList = async () => {
    if (visibleItems.length === 0) return;
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const header =
      visibleReadingStats.count > 0
        ? `Saved Reading List (${visibleReadingStats.count} ${
            visibleReadingStats.count === 1 ? 'article' : 'articles'
          } · ~${formatTotalReadingTime(visibleReadingStats.minutes)} read)\n\n`
        : '';
    const body = visibleItems
      .map((item) => {
        const prefix = item.kind === 'product' ? '[Product Pick]' : '[Review]';
        const brandPart = item.brand ? ` (${item.brand})` : '';
        const metaParts: string[] = [];
        if (item.priority) metaParts.push(`${PRIORITY_META[item.priority].label} priority`);
        if (item.tags.length > 0) metaParts.push(item.tags.join(', '));
        const metaSuffix = metaParts.length > 0 ? ` [${metaParts.join(' · ')}]` : '';
        const link = item.storeUrl || `${origin}${item.href}`;
        return `${prefix} ${item.title}${brandPart}${metaSuffix}\n${link}`;
      })
      .join('\n\n');
    try {
      await navigator.clipboard.writeText(header + body);
      setCopiedList(true);
      window.setTimeout(() => setCopiedList(false), 2000);
    } catch {
      // Clipboard API unavailable
    }
  };

  const sharePayload = useMemo(() => {
    const brand = globalSettings.brandName?.trim() || 'SoftLifePicks';
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const onlyArticles =
      visibleItems.length > 0 && visibleItems.every((i) => i.kind === 'article');
    const shareUrl = `${origin}${onlyArticles ? '/blog' : '/reviews'}`;

    const readingSuffix =
      visibleReadingStats.count > 0
        ? ` · ~${formatTotalReadingTime(visibleReadingStats.minutes)} read`
        : '';
    const countLabel = `${visibleItems.length} ${
      visibleItems.length === 1 ? 'saved pick' : 'saved picks'
    }`;
    const title = `My ${brand} Reading List`;
    const listPreview = visibleItems
      .slice(0, 8)
      .map((item) => `• ${item.title}`)
      .join('\n');
    const moreLine =
      visibleItems.length > 8 ? `\n+ ${visibleItems.length - 8} more saved` : '';

    const shortText = `Check out my curated ${brand} list (${countLabel}${readingSuffix}):`;
    const fullMessage = `${title} (${countLabel}${readingSuffix})\n\n${listPreview}${moreLine}\n\nExplore more: ${shareUrl}`;
    const mediaCandidate = visibleItems.find((i) => isSafeHttpUrl(i.featuredImage))?.featuredImage;

    return {
      title,
      shortText,
      fullMessage,
      shareUrl,
      xHref: `https://twitter.com/intent/tweet?text=${encodeURIComponent(
        `${shortText}\n${visibleItems
          .slice(0, 3)
          .map((i) => `• ${i.title}`)
          .join('\n')}`
      )}&url=${encodeURIComponent(shareUrl)}`,
      facebookHref: `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(
        shareUrl
      )}&quote=${encodeURIComponent(shortText)}`,
      pinterestHref: `https://pinterest.com/pin/create/button/?url=${encodeURIComponent(
        shareUrl
      )}&description=${encodeURIComponent(`${title} (${countLabel}${readingSuffix})`)}${
        mediaCandidate ? `&media=${encodeURIComponent(mediaCandidate)}` : ''
      }`,
      whatsappHref: `https://api.whatsapp.com/send?text=${encodeURIComponent(fullMessage)}`,
      emailHref: `mailto:?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(
        fullMessage
      )}`,
    };
  }, [globalSettings.brandName, visibleItems, visibleReadingStats]);

  const canNativeShare =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  const handleNativeShare = async () => {
    if (!canNativeShare || visibleItems.length === 0) return;
    try {
      await navigator.share({
        title: sharePayload.title,
        text: sharePayload.fullMessage,
        url: sharePayload.shareUrl,
      });
    } catch {
      // User dismissed share sheet or sharing blocked in context
    }
  };

  if (!shouldRender || typeof document === 'undefined') return null;

  const summaryText =
    resolvedItems.length === 0 && resolvedHighlights.length === 0
      ? 'Save your favorite product picks, stories & highlights'
      : [
          productCount > 0
            ? `${productCount} ${productCount === 1 ? 'product' : 'products'}`
            : '',
          articleCount > 0
            ? `${articleCount} ${articleCount === 1 ? 'article' : 'articles'}`
            : '',
          resolvedHighlights.length > 0
            ? `${resolvedHighlights.length} ${
                resolvedHighlights.length === 1 ? 'highlight' : 'highlights'
              }`
            : '',
        ]
          .filter(Boolean)
          .join(' · ') +
        (totalReadingStats.count > 0
          ? ` · ${formatTotalReadingTime(totalReadingStats.minutes)} read`
          : '');

  return (
    <>
      {createPortal(
        <div
          className="fixed inset-0 z-50 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-labelledby="wishlist-drawer-title"
    >
      {/* Backdrop */}
      <div
        onClick={closeDrawer}
        aria-hidden="true"
        className={`fixed inset-0 bg-[#312D2A]/35 ${
          isClosing ? 'modal-backdrop-exit' : 'modal-backdrop-transition'
        }`}
      />

      {/* Slide-Over Panel */}
      <aside
        className={`relative z-10 w-full max-w-md h-full bg-[#FCF9F4] border-l border-[#EAE1D6] matte-shadow-md flex flex-col ${
          isClosing ? 'drawer-panel-exit' : 'drawer-panel-transition'
        }`}
      >
        {/* Header */}
        <div className="px-6 py-5 border-b border-[#EAE1D6] bg-[#FCF9F4] space-y-4">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2
                id="wishlist-drawer-title"
                className="font-serif text-2xl font-semibold text-[#34312F]"
              >
                Saved Wishlist
              </h2>
              <p className="text-xs text-[#7B736C] mt-0.5 tabular-nums">
                {summaryText}
              </p>
            </div>
            <button
              ref={closeButtonRef}
              type="button"
              onClick={closeDrawer}
              aria-label="Close wishlist drawer"
              className="p-2 rounded-full text-[#6B645E] hover:text-[#34312F] hover:bg-[#F8F4F0] transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Interactive Kind Filter Pills */}
          {(resolvedItems.length > 0 || resolvedHighlights.length > 0) && (
            <div className="space-y-2.5">
              <div
                className="flex flex-wrap items-center gap-1.5"
                role="group"
                aria-label="Filter wishlist and reading list by type"
              >
                {(
                  [
                    { id: 'all', label: 'All', count: resolvedItems.length },
                    { id: 'product', label: 'Product Picks', count: productCount },
                    { id: 'article', label: 'Reviews', count: articleCount },
                    { id: 'highlights', label: 'Highlights', count: resolvedHighlights.length },
                  ] as Array<{ id: KindFilter; label: string; count: number }>
                ).map((tab) => {
                  const active = kindFilter === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setKindFilter(tab.id)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-medium transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#A56572] border-[#A56572] text-white'
                          : 'bg-[#FFFDFA] border-[#DFD5CA] text-[#5E5751] hover:border-[#C9A98F] hover:text-[#34312F]'
                      }`}
                    >
                      {tab.id === 'highlights' && (
                        <Highlighter
                          className="w-3 h-3 shrink-0"
                          strokeWidth={1.85}
                          aria-hidden="true"
                        />
                      )}
                      <span>{tab.label}</span>
                      <span
                        className={`px-1.5 py-0.5 rounded-full text-[10px] leading-none font-semibold tabular-nums ${
                          active
                            ? 'bg-white/15 text-white'
                            : 'bg-[#F4ECE7] text-[#7B736C]'
                        }`}
                      >
                        {tab.count}
                      </span>
                    </button>
                  );
                })}
              </div>

              {kindFilter === 'highlights' ? (
                resolvedHighlights.length > 0 && (
                  <div className="space-y-2">
                    {/* Color-Coded Highlight Color Filter Tabs */}
                    <div
                      className="flex flex-wrap items-center gap-1.5"
                      role="group"
                      aria-label="Filter highlights by color"
                    >
                      <button
                        type="button"
                        aria-pressed={hlColorFilter === 'all'}
                        onClick={() => setHlColorFilter('all')}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-[11px] font-medium transition-colors cursor-pointer ${
                          hlColorFilter === 'all'
                            ? 'bg-[#34312F] border-[#34312F] text-white'
                            : 'bg-[#FFFDFA] border-[#EAE1D8] text-[#5E5751] hover:border-[#C9A98F]'
                        }`}
                      >
                        <span>All colors</span>
                        <span className="tabular-nums opacity-75">{resolvedHighlights.length}</span>
                      </button>
                      {HIGHLIGHT_PALETTE.map((swatch) => {
                        const count = highlightColorCounts[swatch.id];
                        const active = hlColorFilter === swatch.id;
                        return (
                          <button
                            key={swatch.id}
                            type="button"
                            aria-pressed={active}
                            onClick={() =>
                              setHlColorFilter((prev) => (prev === swatch.id ? 'all' : swatch.id))
                            }
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-medium transition-colors cursor-pointer ${
                              active ? swatch.pillActiveClass : swatch.pillIdleClass
                            } ${count === 0 && !active ? 'opacity-55' : ''}`}
                          >
                            <span
                              aria-hidden="true"
                              className={`w-2 h-2 rounded-full ${
                                active ? 'bg-white' : swatch.dotClass
                              }`}
                            />
                            <span>{swatch.label.split(' ')[1] || swatch.label}</span>
                            <span className="tabular-nums opacity-80">{count}</span>
                          </button>
                        );
                      })}
                    </div>

                    {/* Color-Coded Category & Bookmarked Filter Tabs */}
                    {(highlightCategories.length > 0 || highlightBookmarkedCount > 0) && (
                      <div
                        className="flex flex-wrap items-center gap-1.5"
                        role="group"
                        aria-label="Filter highlights by category or bookmark status"
                      >
                        {highlightCategories.length > 1 && (
                          <button
                            type="button"
                            aria-pressed={hlCategoryFilter === 'all'}
                            onClick={() => setHlCategoryFilter('all')}
                            className={`px-2.5 py-1 rounded-full border text-[11px] font-medium transition-colors cursor-pointer ${
                              hlCategoryFilter === 'all'
                                ? 'bg-[#34312F] border-[#34312F] text-white'
                                : 'bg-[#FFFDFA] border-[#EAE1D8] text-[#5E5751] hover:border-[#C9A98F]'
                            }`}
                          >
                            All categories
                          </button>
                        )}
                        {highlightCategories.map(([slug, count]) => {
                          const active = hlCategoryFilter === slug;
                          const accent = getCategoryAccentMeta(slug);
                          const label =
                            categoryNameMap.get(slug) ||
                            slug
                              .split('-')
                              .filter(Boolean)
                              .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
                              .join(' ');
                          return (
                            <button
                              key={slug}
                              type="button"
                              aria-pressed={active}
                              onClick={() =>
                                setHlCategoryFilter((prev) => (prev === slug ? 'all' : slug))
                              }
                              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-medium transition-colors cursor-pointer ${
                                active ? accent.activeClass : accent.badgeClass
                              }`}
                            >
                              <span
                                aria-hidden="true"
                                className={`w-1.5 h-1.5 rounded-full ${
                                  active ? 'bg-white' : accent.dotClass
                                }`}
                              />
                              <span>{label}</span>
                              <span className="tabular-nums opacity-80">{count}</span>
                            </button>
                          );
                        })}
                        {highlightBookmarkedCount > 0 && (
                          <button
                            type="button"
                            aria-pressed={hlBookmarkedOnly}
                            onClick={() => setHlBookmarkedOnly((prev) => !prev)}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-[11px] font-medium transition-colors cursor-pointer ${
                              hlBookmarkedOnly
                                ? 'bg-[#A56572] border-[#A56572] text-white'
                                : 'bg-[#FAF2EE] border-[#E2C9C2] text-[#7D4652] hover:border-[#A56572]'
                            }`}
                          >
                            <Bookmark
                              className={`w-2.5 h-2.5 ${hlBookmarkedOnly ? 'fill-current' : ''}`}
                              strokeWidth={2}
                              aria-hidden="true"
                            />
                            <span>Bookmarked</span>
                            <span className="tabular-nums opacity-80">
                              {highlightBookmarkedCount}
                            </span>
                          </button>
                        )}
                      </div>
                    )}

                    {/* Custom Collection Tag Filter Tabs */}
                    {availableHighlightTags.length > 0 && (
                      <div
                        className="flex flex-wrap items-center gap-1.5"
                        role="group"
                        aria-label="Filter highlights by custom collection tag"
                      >
                        {availableHighlightTags.length > 1 && (
                          <button
                            type="button"
                            aria-pressed={hlTagFilter === 'all'}
                            onClick={() => setHlTagFilter('all')}
                            className={`px-2.5 py-1 rounded-full border text-[11px] font-medium transition-colors cursor-pointer ${
                              hlTagFilter === 'all'
                                ? 'bg-[#34312F] border-[#34312F] text-white'
                                : 'bg-[#FFFDFA] border-[#EAE1D8] text-[#5E5751] hover:border-[#C9A98F]'
                            }`}
                          >
                            All collections
                          </button>
                        )}
                        {availableHighlightTags.map(({ label, count }) => {
                          const active = hlTagFilter.toLowerCase() === label.toLowerCase();
                          return (
                            <button
                              key={label}
                              type="button"
                              aria-pressed={active}
                              onClick={() =>
                                setHlTagFilter((prev) =>
                                  prev.toLowerCase() === label.toLowerCase() ? 'all' : label
                                )
                              }
                              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-[11px] font-medium transition-colors cursor-pointer ${
                                active
                                  ? 'bg-[#A56572] border-[#A56572] text-white'
                                  : 'bg-[#F4E8E5] border-[#E2C9C2] text-[#7D4652] hover:border-[#A56572]'
                              }`}
                            >
                              <Tag className="w-2.5 h-2.5 opacity-80" aria-hidden="true" />
                              <span>{label}</span>
                              <span className="tabular-nums opacity-80">{count}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {/* Real-time Search Highlights & Notes */}
                    <div className="pt-0.5 space-y-1.5">
                      <div className="relative">
                        <Search
                          className="w-3.5 h-3.5 text-[#7B736C] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                          aria-hidden="true"
                        />
                        <input
                          type="search"
                          value={hlSearchQuery}
                          onChange={(e) => setHlSearchQuery(e.target.value)}
                          placeholder="Search inside saved highlights & notes..."
                          aria-label="Search saved highlights and notes"
                          className={`w-full pl-8 ${
                            hlSearchQuery ? 'pr-20' : 'pr-3'
                          } py-1.5 bg-[#FFFDFA] border border-[#DFD5CA] rounded-full text-xs text-[#34312F] focus:outline-none focus:border-[#A56572] transition-colors`}
                        />
                        {hlSearchQuery && (
                          <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1">
                            <span
                              aria-live="polite"
                              className="text-[10px] font-medium text-[#7B736C] tabular-nums"
                            >
                              {visibleHighlights.length}/{resolvedHighlights.length}
                            </span>
                            <button
                              type="button"
                              onClick={() => setHlSearchQuery('')}
                              aria-label="Clear highlight search"
                              className="p-0.5 rounded-full text-[#7B736C] hover:text-[#34312F] hover:bg-[#F4ECE7] transition-colors cursor-pointer"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        )}
                      </div>
                      {hlSearchQuery.trim().length > 0 && (
                        <p aria-live="polite" className="text-[11px] text-[#7B736C] px-1">
                          Showing{' '}
                          <span className="font-semibold text-[#34312F] tabular-nums">
                            {visibleHighlights.length}
                          </span>{' '}
                          {visibleHighlights.length === 1 ? 'match' : 'matches'} for &ldquo;
                          {hlSearchQuery.trim()}&rdquo;
                        </p>
                      )}
                    </div>
                  </div>
                )
              ) : (
                resolvedItems.length > 0 && (
                  <>
                    {/* Category Filter Pills when 2+ categories exist */}
                    {availableCategories.length > 1 && (
                      <div
                        className="flex flex-wrap items-center gap-1.5"
                        role="group"
                        aria-label="Filter wishlist by category"
                      >
                        <button
                          type="button"
                          aria-pressed={categoryFilter === 'all'}
                          onClick={() => setCategoryFilter('all')}
                          className={`px-2.5 py-1 rounded-full border text-[11px] font-medium transition-colors cursor-pointer ${
                            categoryFilter === 'all'
                              ? 'bg-[#34312F] border-[#34312F] text-white'
                              : 'bg-[#FFFDFA] border-[#EAE1D8] text-[#5E5751] hover:border-[#C9A98F]'
                          }`}
                        >
                          All categories
                        </button>
                        {availableCategories.map(([slug, count]) => {
                          const active = categoryFilter === slug;
                          const accent = getCategoryAccentMeta(slug);
                          return (
                            <button
                              key={slug}
                              type="button"
                              aria-pressed={active}
                              onClick={() => setCategoryFilter(slug)}
                              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-medium transition-colors cursor-pointer ${
                                active ? accent.activeClass : accent.badgeClass
                              }`}
                            >
                              <span
                                aria-hidden="true"
                                className={`w-1.5 h-1.5 rounded-full ${
                                  active ? 'bg-white' : accent.dotClass
                                }`}
                              />
                              <span>{categoryNameMap.get(slug) || slug}</span>
                              <span className="tabular-nums opacity-75">{count}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {/* Priority & Mood / Custom Tag Filter Pills */}
                    {hasPriorityOrTagFilters && (
                      <div
                        className="flex flex-wrap items-center gap-1.5"
                        role="group"
                        aria-label="Filter wishlist by priority or tag"
                      >
                        {(['high', 'medium', 'low'] as WishlistPriority[]).map((level) => {
                          const count = priorityCounts[level];
                          if (count === 0) return null;
                          const meta = PRIORITY_META[level];
                          const active = priorityFilter === level;
                          return (
                            <button
                              key={level}
                              type="button"
                              aria-pressed={active}
                              onClick={() =>
                                setPriorityFilter((prev) => (prev === level ? 'all' : level))
                              }
                              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-medium transition-colors cursor-pointer ${
                                active
                                  ? meta.activeClass
                                  : 'bg-[#FFFDFA] border-[#EAE1D8] text-[#5E5751] hover:border-[#C9A98F]'
                              }`}
                            >
                              <span
                                aria-hidden="true"
                                className={`w-1.5 h-1.5 rounded-full ${
                                  active ? 'bg-white' : meta.dotClass
                                }`}
                              />
                              <span>{meta.label}</span>
                              <span className="tabular-nums opacity-75">{count}</span>
                            </button>
                          );
                        })}
                        {availableItemTags.map(([tag, count]) => {
                          const active = tagFilter === tag;
                          return (
                            <button
                              key={tag}
                              type="button"
                              aria-pressed={active}
                              onClick={() => setTagFilter((prev) => (prev === tag ? 'all' : tag))}
                              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-[11px] font-medium transition-colors cursor-pointer ${
                                active
                                  ? 'bg-[#A56572] border-[#A56572] text-white'
                                  : 'bg-[#FAF2EE] border-[#E2C9C2] text-[#7D4652] hover:border-[#A56572]'
                              }`}
                            >
                              <Tag className="w-2.5 h-2.5" aria-hidden="true" />
                              <span>{tag}</span>
                              <span className="tabular-nums opacity-75">{count}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {/* Quick search + sort when 3+ saved items */}
                    {resolvedItems.length >= 3 && (
                      <div className="space-y-1.5 pt-0.5">
                        <div className="flex items-center gap-2">
                          <div className="relative flex-1">
                            <Search className="w-3.5 h-3.5 text-[#7B736C] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                            <input
                              type="search"
                              value={searchQuery}
                              onChange={(e) => setSearchQuery(e.target.value)}
                              placeholder="Filter by title, priority, or tag..."
                              aria-label="Filter saved items"
                              className={`w-full pl-8 ${
                                searchQuery ? 'pr-7' : 'pr-3'
                              } py-1.5 bg-[#FFFDFA] border border-[#DFD5CA] rounded-full text-xs text-[#34312F] focus:outline-none focus:border-[#A56572]`}
                            />
                            {searchQuery && (
                              <button
                                type="button"
                                onClick={() => setSearchQuery('')}
                                aria-label="Clear wishlist search"
                                className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 rounded-full text-[#7B736C] hover:text-[#34312F] hover:bg-[#F4ECE7] cursor-pointer"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                          <select
                            value={sortMode}
                            onChange={(e) => setSortMode(e.target.value as SortMode)}
                            aria-label="Sort wishlist items"
                            className="px-3 py-1.5 bg-[#FFFDFA] border border-[#DFD5CA] rounded-full text-xs text-[#34312F] focus:outline-none focus:border-[#A56572] cursor-pointer"
                          >
                            <option value="newest">Recent</option>
                            <option value="priority">Priority</option>
                            <option value="category">Category</option>
                          </select>
                        </div>
                        {crossTabHighlightMatches > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setHlSearchQuery(searchQuery);
                              setKindFilter('highlights');
                            }}
                            className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#A56572] hover:text-[#7D4652] transition-colors px-1 cursor-pointer"
                          >
                            <Highlighter className="w-3 h-3" aria-hidden="true" />
                            <span>
                              {crossTabHighlightMatches} matching{' '}
                              {crossTabHighlightMatches === 1 ? 'highlight' : 'highlights'}. View
                              in Highlights
                            </span>
                            <ArrowRight className="w-3 h-3" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    )}
                  </>
                )
              )}
            </div>
          )}
        </div>

        {/* Inline Undo Banner */}
        {recentlyRemoved && (
          <div className="panel-transition mx-6 mt-4 px-4 py-2.5 rounded-2xl bg-[#F4E8E5] border border-[#E2C9C2] flex items-center justify-between gap-3 text-xs">
            <span className="text-[#34312F] truncate">
              Removed &ldquo;{recentlyRemoved.title}&rdquo;
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={undoRemove}
                className="inline-flex items-center gap-1 font-semibold text-[#A56572] hover:text-[#7D4652] cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Undo</span>
              </button>
              <button
                type="button"
                onClick={dismissUndo}
                aria-label="Dismiss undo notification"
                className="p-0.5 text-[#7B736C] hover:text-[#34312F] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5">
          {/* Quick Reading Session Background Theme Selector */}
          <ReadingThemeSelector />

          {/* Total Reading Time Summary Bar + Reading Sprint Timer */}
          {totalReadingStats.count > 0 && (
            <div
              aria-label="Total estimated reading time for saved articles"
              className="mb-4 px-4 py-3 rounded-2xl bg-[#F8F4F0] border border-[#EAE1D8]"
            >
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-full bg-[#F4E8E5] text-[#A56572] flex items-center justify-center shrink-0">
                    <Clock className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[11px] uppercase tracking-wider font-medium text-[#8C715B]">
                      {isReadingFiltered ? 'Filtered Reading Time' : 'Total Reading Time'}
                    </p>
                    <p className="text-xs text-[#34312F] font-semibold tabular-nums truncate">
                      {formatTotalReadingTime(
                        isReadingFiltered ? visibleReadingStats.minutes : totalReadingStats.minutes
                      )}{' '}
                      <span className="font-normal text-[#6B645E]">
                        ·{' '}
                        {isReadingFiltered
                          ? `${visibleReadingStats.count} of ${totalReadingStats.count}`
                          : totalReadingStats.count}{' '}
                        {(isReadingFiltered ? visibleReadingStats.count : totalReadingStats.count) === 1
                          ? 'saved read'
                          : 'saved reads'}
                        {(isReadingFiltered
                          ? visibleReadingStats.wordCount
                          : totalReadingStats.wordCount) > 0 && (
                          <>
                            {' '}
                            (~
                            {(isReadingFiltered
                              ? visibleReadingStats.wordCount
                              : totalReadingStats.wordCount
                            ).toLocaleString()}{' '}
                            words)
                          </>
                        )}
                      </span>
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setTimerOpen((prev) => !prev)}
                    aria-expanded={timerOpen}
                    aria-label={
                      timerOpen ? 'Hide reading sprint timer' : 'Open reading sprint timer'
                    }
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-medium transition-all duration-200 cursor-pointer whitespace-nowrap ${
                      sprintCompleted
                        ? 'bg-[#FAF2EE] border-[#E2C9C2] text-[#A56572] badge-pulse-rose badge-pop-in'
                        : timerOpen || sprintRunning
                        ? 'bg-[#A56572] border-[#A56572] text-white'
                        : 'bg-[#FFFDFA] border-[#DFD5CA] text-[#34312F] hover:border-[#A56572] hover:text-[#A56572]'
                    }`}
                  >
                    {sprintRunning ? (
                      <span
                        aria-hidden="true"
                        className="badge-ping-dot w-1.5 h-1.5 rounded-full bg-white text-white"
                      />
                    ) : sprintCompleted ? (
                      <Check className="w-3 h-3" strokeWidth={2.4} aria-hidden="true" />
                    ) : (
                      <Timer className="w-3 h-3" aria-hidden="true" />
                    )}
                    <span>{sprintRunning ? 'Active' : sprintCompleted ? 'Done' : 'Sprint'}</span>
                  </button>
                  {kindFilter !== 'article' && (
                    <button
                      type="button"
                      onClick={() => setKindFilter('article')}
                      className="text-[11px] font-medium text-[#A56572] hover:text-[#7D4652] underline underline-offset-4 whitespace-nowrap cursor-pointer"
                    >
                      Reads
                    </button>
                  )}
                </div>
              </div>

              <div
                className="drawer-accordion"
                data-open={timerOpen ? 'true' : 'false'}
                aria-hidden={!timerOpen}
              >
                <div className="drawer-accordion-inner">
                  <ReadingSprintTimer
                    suggestedMinutes={
                      isReadingFiltered ? visibleReadingStats.minutes : totalReadingStats.minutes
                    }
                    onStatusChange={handleSprintStatusChange}
                  />
                </div>
              </div>
            </div>
          )}

          {/* Daily Reading Goal Tracker */}
          <DailyReadingGoalWidget />

          {/* Daily Reading Streak & Achievement Badges */}
          <ReadingStreakTracker />

          {/* Weekly Reading Habit Statistics Chart */}
          <Suspense
            fallback={
              <div className="h-32 rounded-2xl border border-[#EAE1D6] bg-[#FAF7F4] animate-pulse" />
            }
          >
            <WeeklyReadingChart />
          </Suspense>

          {kindFilter === 'highlights' ? (
            <DrawerHighlightsPanel
              highlights={visibleHighlights}
              totalCount={resolvedHighlights.length}
              searchQuery={hlSearchQuery}
              hasActiveFilters={hasActiveHighlightFilters}
              onResetFilters={handleResetHighlightFilters}
              onUpdateHighlight={handleUpdateDrawerHighlight}
              onRemoveHighlight={handleRemoveDrawerHighlight}
              onClearAllHighlights={handleClearAllHighlights}
              onTagClick={(tag) =>
                setHlTagFilter((prev) =>
                  prev.toLowerCase() === tag.toLowerCase() ? 'all' : tag
                )
              }
              onShareHighlight={handleShareDrawerHighlight}
              onCloseDrawer={closeDrawer}
              formatTimeAgo={formatTimeAgo}
            />
          ) : resolvedItems.length === 0 ? (
            <div className="flex flex-col items-center justify-center text-center py-8 px-4">
              <div className="w-14 h-14 rounded-full bg-[#F4E8E5] text-[#A56572] flex items-center justify-center mb-4">
                <Bookmark className="w-6 h-6" strokeWidth={1.65} />
              </div>
              <h3 className="font-serif text-2xl font-semibold text-[#34312F] mb-2">
                Your wishlist is empty
              </h3>
              <p className="text-sm text-[#5E5751] leading-relaxed max-w-xs mb-6">
                Tap the bookmark icon on any product pick or review card to save your favorites here for easy comparison and quick shopping.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2.5">
                <Link
                  to="/reviews"
                  onClick={closeDrawer}
                  className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#A56572] hover:bg-[#925562] text-white text-xs font-medium rounded-full transition-colors"
                >
                  <span>Browse Reviews</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
                <Link
                  to="/blog"
                  onClick={closeDrawer}
                  className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#FFFDFA] border border-[#DFD5CA] hover:border-[#A56572] hover:text-[#A56572] text-[#34312F] text-xs font-medium rounded-full transition-colors"
                >
                  <span>Explore Blog</span>
                </Link>
              </div>
            </div>
          ) : visibleItems.length === 0 ? (
            <div className="text-center py-12 px-4 bg-[#F8F4F0] border border-[#E7DFD7] rounded-2xl">
              <p className="font-serif text-xl font-semibold text-[#34312F] mb-1.5">
                No matching saved items
              </p>
              <p className="text-xs text-[#5E5751] mb-4">
                Try switching tabs or clearing your filter inside the wishlist.
              </p>
              <button
                type="button"
                onClick={() => {
                  setKindFilter('all');
                  setCategoryFilter('all');
                  setPriorityFilter('all');
                  setTagFilter('all');
                  setSearchQuery('');
                }}
                className="px-4 py-2 bg-[#A56572] hover:bg-[#925562] text-white text-xs font-medium rounded-full transition-colors cursor-pointer"
              >
                Show All Saved
              </button>
            </div>
          ) : (
            <ul
              key={`${kindFilter}-${categoryFilter}-${priorityFilter}-${tagFilter}-${sortMode}`}
              className="space-y-3.5"
            >
              {visibleItems.map((item, idx) => {
                const itemKey = `${item.kind}-${item.id}`;
                const isEditingTags = editingTagsKey === itemKey;
                const priorityMeta = item.priority ? PRIORITY_META[item.priority] : null;
                const itemDelay = `${Math.min(idx, 6) * 40}ms`;

                return (
                  <li
                    key={itemKey}
                    style={{ '--item-delay': itemDelay } as CSSProperties}
                    className="drawer-item-enter group matte-card rounded-2xl p-3.5"
                  >
                    <div className="flex gap-3.5 items-start">
                      <Link
                        to={item.href}
                        onClick={closeDrawer}
                        className="w-20 h-20 rounded-xl overflow-hidden bg-[#F2EAE2] border border-[#EAE1D6] shrink-0 block"
                      >
                        <EditorialImage
                          src={item.featuredImage}
                          alt={item.featuredImageAlt || item.title}
                          fallbackTitle={item.title}
                          className="w-full h-full object-cover matte-img-zoom"
                        />
                      </Link>

                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <span className="text-[10px] uppercase tracking-wider font-medium text-[#A56572] truncate">
                            {categoryNameMap.get(item.categorySlug) || item.categorySlug}
                            {item.kind === 'product' && item.brand
                              ? ` · ${item.brand}`
                              : ''}
                          </span>
                          {item.kind === 'product' ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#F4E8E5] text-[#7D4652] text-[10px] font-medium whitespace-nowrap shrink-0">
                              <ShoppingBag className="w-2.5 h-2.5" strokeWidth={1.8} />
                              <span>Product</span>
                            </span>
                          ) : item.liveArticle ? (
                            <ReadingTimeBadge article={item.liveArticle} size="xs" />
                          ) : (
                            <ReadingTimeBadge
                              article={{
                                title: item.title,
                                shortDescription: item.shortDescription,
                              }}
                              size="xs"
                            />
                          )}
                        </div>

                        <h3 className="font-serif text-lg font-semibold text-[#34312F] leading-snug line-clamp-2 mb-1.5">
                          <Link
                            to={item.href}
                            onClick={closeDrawer}
                            className="hover:text-[#A56572] transition-colors"
                          >
                            {item.title}
                          </Link>
                        </h3>

                        {/* Assigned Priority & Custom Mood/Purpose Tags */}
                        {(priorityMeta || item.tags.length > 0) && (
                          <div className="flex flex-wrap items-center gap-1 mb-1.5">
                            {priorityMeta && (
                              <button
                                type="button"
                                onClick={() =>
                                  setPriorityFilter((prev) =>
                                    prev === item.priority ? 'all' : item.priority || 'all'
                                  )
                                }
                                title={`Filter by ${priorityMeta.label} priority`}
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-medium transition-colors cursor-pointer ${priorityMeta.badgeClass}`}
                              >
                                <span
                                  aria-hidden="true"
                                  className={`w-1.5 h-1.5 rounded-full ${priorityMeta.dotClass}`}
                                />
                                <span>{priorityMeta.label}</span>
                              </button>
                            )}
                            {item.tags.map((tag) => (
                              <span
                                key={tag}
                                className="inline-flex items-center gap-1 pl-2 pr-1 py-0.5 rounded-full bg-[#F8F4F0] border border-[#EAE1D8] text-[10px] font-medium text-[#5E5751]"
                              >
                                <button
                                  type="button"
                                  onClick={() =>
                                    setTagFilter((prev) => (prev === tag ? 'all' : tag))
                                  }
                                  title={`Filter by "${tag}"`}
                                  className="hover:text-[#A56572] transition-colors cursor-pointer"
                                >
                                  {tag}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => toggleItemTag(item.id, item.kind, tag)}
                                  aria-label={`Remove tag ${tag} from ${item.title}`}
                                  className="p-0.5 rounded-full text-[#8A8078] hover:text-[#9E3535] transition-colors cursor-pointer"
                                >
                                  <X className="w-2.5 h-2.5" aria-hidden="true" />
                                </button>
                              </span>
                            ))}
                          </div>
                        )}

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                          <div className="flex items-center gap-2.5">
                            <Link
                              to={item.href}
                              onClick={closeDrawer}
                              className="inline-flex items-center gap-1 text-xs font-medium text-[#34312F] hover:text-[#A56572] transition-colors"
                            >
                              <span>{item.kind === 'product' ? 'Details' : 'Read'}</span>
                              <ArrowRight className="w-3 h-3" />
                            </Link>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingTagsKey((prev) => (prev === itemKey ? null : itemKey));
                                setNewTagDraft('');
                              }}
                              aria-expanded={isEditingTags}
                              aria-label={
                                isEditingTags
                                  ? `Close tags editor for ${item.title}`
                                  : `Organize tags and priority for ${item.title}`
                              }
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[11px] font-medium transition-colors cursor-pointer ${
                                isEditingTags
                                  ? 'bg-[#A56572] border-[#A56572] text-white'
                                  : 'bg-[#FAF7F4] border-[#EAE1D8] text-[#5E5751] hover:border-[#A56572] hover:text-[#A56572]'
                              }`}
                            >
                              <Tag className="w-2.5 h-2.5" aria-hidden="true" />
                              <span>Tag</span>
                            </button>
                            {item.kind !== 'product' && (
                              <Link
                                to={`${item.href}#comments`}
                                onClick={closeDrawer}
                                className="inline-flex items-center gap-1 text-[11px] font-medium text-[#7B736C] hover:text-[#A56572] transition-colors"
                              >
                                <span>Q&amp;A</span>
                              </Link>
                            )}
                            {item.kind === 'product' && item.storeUrl && (
                              <a
                                href={item.storeUrl}
                                target="_blank"
                                rel="noopener noreferrer sponsored nofollow"
                                onClick={() =>
                                  trackAffiliateClick({
                                    affiliateLinkId: item.affiliateLinkId,
                                    productId: item.id,
                                    productName: item.title,
                                    source: 'wishlist-drawer-store',
                                  })
                                }
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#F4E8E5] hover:bg-[#A56572] text-[#7D4652] hover:text-white text-[11px] font-medium transition-colors"
                              >
                                <Store className="w-3 h-3 shrink-0" />
                                <span>Visit Store</span>
                              </a>
                            )}
                            {item.kind !== 'product' &&
                              item.liveArticle?.amazonUrl &&
                              isSafeHttpUrl(item.liveArticle.amazonUrl) && (
                                <a
                                  href={item.liveArticle.amazonUrl}
                                  target="_blank"
                                  rel="noopener noreferrer sponsored nofollow"
                                  onClick={() =>
                                    trackAffiliateClick({
                                      affiliateLinkId: item.liveArticle?.affiliateLinkId,
                                      productId: item.liveArticle?.productId,
                                      productName: item.liveArticle?.productName || item.title,
                                      articleId: item.liveArticle?.id,
                                      articleSlug: item.liveArticle?.slug,
                                      source: 'wishlist-drawer-review',
                                    })
                                  }
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#F4E8E5] hover:bg-[#A56572] text-[#7D4652] hover:text-white text-[11px] font-medium transition-colors"
                                >
                                  <ShoppingBag className="w-3 h-3 shrink-0" />
                                  <span>Visit Store</span>
                                </a>
                              )}
                          </div>

                          <button
                            type="button"
                            onClick={() => removeFromWishlist(item.id)}
                            aria-label={`Remove ${item.title} from wishlist`}
                            title="Remove from wishlist"
                            className="inline-flex items-center gap-1 text-[11px] text-[#7B736C] hover:text-[#A56572] transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Remove</span>
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Smooth Inline Priority & Mood Tag Editor Accordion */}
                    <div
                      className={`drawer-accordion ${isEditingTags ? 'mt-2.5' : 'mt-0'}`}
                      data-open={isEditingTags ? 'true' : 'false'}
                      aria-hidden={!isEditingTags}
                    >
                      <div className="drawer-accordion-inner">
                        <div
                          aria-label={`Organize ${item.title}`}
                          className="pt-2.5 border-t border-[#F0E8E0] space-y-2.5"
                        >
                          {/* Priority Selector */}
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[10px] uppercase tracking-wider font-medium text-[#8C715B] mr-0.5">
                              Priority:
                            </span>
                            <button
                              type="button"
                              tabIndex={isEditingTags ? 0 : -1}
                              aria-pressed={!item.priority}
                              onClick={() => setItemPriority(item.id, item.kind, undefined)}
                              className={`px-2 py-0.5 rounded-full border text-[10px] font-medium transition-colors cursor-pointer ${
                                !item.priority
                                  ? 'bg-[#34312F] border-[#34312F] text-white'
                                  : 'bg-[#FAF7F4] border-[#EAE1D8] text-[#6B645E] hover:border-[#C9A98F]'
                              }`}
                            >
                              None
                            </button>
                            {(['high', 'medium', 'low'] as WishlistPriority[]).map((level) => {
                              const meta = PRIORITY_META[level];
                              const active = item.priority === level;
                              return (
                                <button
                                  key={level}
                                  type="button"
                                  tabIndex={isEditingTags ? 0 : -1}
                                  aria-pressed={active}
                                  onClick={() => setItemPriority(item.id, item.kind, level)}
                                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-medium transition-colors cursor-pointer ${
                                    active
                                      ? meta.activeClass
                                      : 'bg-[#FAF7F4] border-[#EAE1D8] text-[#5E5751] hover:border-[#C9A98F]'
                                  }`}
                                >
                                  <span
                                    aria-hidden="true"
                                    className={`w-1.5 h-1.5 rounded-full ${
                                      active ? 'bg-white' : meta.dotClass
                                    }`}
                                  />
                                  <span>{meta.label}</span>
                                </button>
                              );
                            })}
                          </div>

                          {/* Mood & Custom Tag Selector */}
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[10px] uppercase tracking-wider font-medium text-[#8C715B] mr-0.5">
                              Mood / Tag:
                            </span>
                            {suggestionTags.map((tag) => {
                              const active = item.tags.some(
                                (t) => t.toLowerCase() === tag.toLowerCase()
                              );
                              return (
                                <button
                                  key={tag}
                                  type="button"
                                  tabIndex={isEditingTags ? 0 : -1}
                                  aria-pressed={active}
                                  onClick={() => toggleItemTag(item.id, item.kind, tag)}
                                  className={`px-2 py-0.5 rounded-full border text-[10px] font-medium transition-colors cursor-pointer ${
                                    active
                                      ? 'bg-[#A56572] border-[#A56572] text-white'
                                      : 'bg-[#FAF7F4] border-[#EAE1D8] text-[#5E5751] hover:border-[#A56572] hover:text-[#A56572]'
                                  }`}
                                >
                                  {tag}
                                </button>
                              );
                            })}
                          </div>

                          {/* Add Custom Tag Input */}
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              const added = addCustomTagToItem(item.id, item.kind, newTagDraft);
                              if (added) setNewTagDraft('');
                            }}
                            className="flex items-center gap-1.5"
                          >
                            <input
                              type="text"
                              tabIndex={isEditingTags ? 0 : -1}
                              value={newTagDraft}
                              onChange={(e) => setNewTagDraft(e.target.value)}
                              maxLength={24}
                              placeholder="Add custom tag (e.g. Travel, Rainy Day)..."
                              aria-label={`Add custom tag to ${item.title}`}
                              className="flex-1 px-3 py-1 rounded-full bg-[#FAF7F4] border border-[#DFD5CA] text-[11px] text-[#34312F] focus:outline-none focus:border-[#A56572]"
                            />
                            <button
                              type="submit"
                              tabIndex={isEditingTags ? 0 : -1}
                              disabled={!newTagDraft.trim()}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#34312F] hover:bg-[#4B4643] disabled:opacity-40 text-white text-[11px] font-medium transition-colors cursor-pointer shrink-0"
                            >
                              <Plus className="w-3 h-3" aria-hidden="true" />
                              <span>Add</span>
                            </button>
                          </form>
                        </div>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          {/* Recently Viewed Section */}
          {resolvedRecentlyViewed.length > 0 && (
            <section
              aria-label="Recently viewed lifestyle picks"
              className="mt-7 pt-6 border-t border-[#EAE1D6] space-y-3.5"
            >
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <History className="w-4 h-4 text-[#A56572]" strokeWidth={1.75} />
                  <h3 className="font-serif text-xl font-semibold text-[#34312F]">
                    Recently Viewed
                  </h3>
                  <span className="px-2 py-0.5 rounded-full bg-[#F4ECE7] text-[10px] font-semibold text-[#7B736C] tabular-nums">
                    {resolvedRecentlyViewed.length}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={clearRecentlyViewed}
                  className="text-[11px] font-medium text-[#7B736C] hover:text-[#34312F] underline underline-offset-4 transition-colors cursor-pointer"
                >
                  Clear
                </button>
              </div>

              <ul className="space-y-2.5">
                {resolvedRecentlyViewed.map((rv) => {
                  const savedNow =
                    rv.kind === 'product'
                      ? isProductSaved(rv.id)
                      : isSaved(rv.id) || isSaved(rv.slug);
                  const canToggleSave = Boolean(rv.liveProduct || rv.liveArticle);

                  return (
                    <li
                      key={`rv-${rv.kind}-${rv.id}`}
                      className="group bg-[#FFFDFA] border border-[#EAE1D6] hover:border-[#D9CBBF] rounded-2xl p-2.5 flex items-center gap-3 transition-colors"
                    >
                      <Link
                        to={rv.href}
                        onClick={closeDrawer}
                        className="w-14 h-14 rounded-xl overflow-hidden bg-[#F2EAE2] border border-[#EAE1D6] shrink-0 block"
                      >
                        <EditorialImage
                          src={rv.featuredImage}
                          alt={rv.featuredImageAlt || rv.title}
                          fallbackTitle={rv.title}
                          className="w-full h-full object-cover matte-img-zoom"
                        />
                      </Link>

                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2 text-[10px] mb-0.5">
                          <span className="uppercase tracking-wider font-medium text-[#A56572] truncate">
                            {categoryNameMap.get(rv.categorySlug) || rv.categorySlug}
                            {rv.kind === 'product' && rv.brand ? ` · ${rv.brand}` : ''}
                          </span>
                          <span className="text-[#8A8078] tabular-nums shrink-0">
                            {formatTimeAgo(rv.viewedAt)}
                          </span>
                        </div>
                        <Link
                          to={rv.href}
                          onClick={closeDrawer}
                          className="block font-serif text-base font-semibold text-[#34312F] hover:text-[#A56572] leading-snug line-clamp-1 transition-colors"
                        >
                          {rv.title}
                        </Link>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        {canToggleSave && (
                          <button
                            type="button"
                            aria-pressed={savedNow}
                            aria-label={
                              savedNow
                                ? `Remove ${rv.title} from wishlist`
                                : `Save ${rv.title} to wishlist`
                            }
                            title={savedNow ? 'Saved in wishlist' : 'Save to wishlist'}
                            onClick={() => {
                              if (rv.kind === 'product' && rv.liveProduct) {
                                toggleProductWishlist(rv.liveProduct);
                              } else if (rv.liveArticle) {
                                toggleWishlist(rv.liveArticle);
                              }
                            }}
                            className={`p-1.5 rounded-full transition-colors cursor-pointer ${
                              savedNow
                                ? 'text-[#A56572] bg-[#F4E8E5]'
                                : 'text-[#7B736C] hover:text-[#A56572] hover:bg-[#F8F4F0]'
                            }`}
                          >
                            <Bookmark
                              className={`w-3.5 h-3.5 ${savedNow ? 'fill-current' : ''}`}
                              strokeWidth={1.75}
                            />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => removeRecentlyViewed(rv.id, rv.kind)}
                          aria-label={`Remove ${rv.title} from recently viewed`}
                          title="Remove from recently viewed"
                          className="p-1.5 rounded-full text-[#8A8078] hover:text-[#34312F] hover:bg-[#F8F4F0] transition-colors cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </div>

        {/* Footer */}
        {resolvedItems.length > 0 && (
          <div className="px-6 py-4 border-t border-[#EAE1D6] bg-[#F8F4F0] space-y-3">
            {/* Smooth Inline Social Share Tray Accordion */}
            {(() => {
              const shareTrayVisible = shareOpen && !confirmClear && visibleItems.length > 0;
              return (
                <div
                  className="drawer-accordion"
                  data-open={shareTrayVisible ? 'true' : 'false'}
                  aria-hidden={!shareTrayVisible}
                >
                  <div className="drawer-accordion-inner">
                    <div
                      aria-label="Share your curated reading list"
                      className="rounded-2xl bg-[#FFFDFA] border border-[#EAE1D8] p-3.5 space-y-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-[#34312F]">
                            Share Reading List
                          </p>
                          <p className="text-[11px] text-[#7B736C] truncate tabular-nums">
                            {visibleItems.length}{' '}
                            {visibleItems.length === 1 ? 'item' : 'items'}
                            {visibleReadingStats.count > 0
                              ? ` · ~${formatTotalReadingTime(visibleReadingStats.minutes)} read`
                              : ''}
                          </p>
                        </div>
                        <button
                          type="button"
                          tabIndex={shareTrayVisible ? 0 : -1}
                          onClick={() => setShareOpen(false)}
                          aria-label="Close share menu"
                          className="p-1 rounded-full text-[#7B736C] hover:text-[#34312F] hover:bg-[#F8F4F0] transition-colors cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {canNativeShare && (
                          <button
                            type="button"
                            tabIndex={shareTrayVisible ? 0 : -1}
                            onClick={handleNativeShare}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#A56572] hover:bg-[#925562] text-white text-[11px] font-medium transition-colors cursor-pointer"
                          >
                            <Share2 className="w-3 h-3" aria-hidden="true" />
                            <span>Share</span>
                          </button>
                        )}
                        <a
                          href={sharePayload.whatsappHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          tabIndex={shareTrayVisible ? 0 : -1}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#FAF7F4] border border-[#DFD5CA] hover:border-[#A56572] hover:text-[#A56572] text-[11px] font-medium text-[#34312F] transition-colors"
                        >
                          <span>WhatsApp</span>
                        </a>
                        <a
                          href={sharePayload.xHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          tabIndex={shareTrayVisible ? 0 : -1}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#FAF7F4] border border-[#DFD5CA] hover:border-[#A56572] hover:text-[#A56572] text-[11px] font-medium text-[#34312F] transition-colors"
                        >
                          <span>X</span>
                        </a>
                        <a
                          href={sharePayload.facebookHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          tabIndex={shareTrayVisible ? 0 : -1}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#FAF7F4] border border-[#DFD5CA] hover:border-[#A56572] hover:text-[#A56572] text-[11px] font-medium text-[#34312F] transition-colors"
                        >
                          <span>Facebook</span>
                        </a>
                        <a
                          href={sharePayload.pinterestHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          tabIndex={shareTrayVisible ? 0 : -1}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#FAF7F4] border border-[#DFD5CA] hover:border-[#A56572] hover:text-[#A56572] text-[11px] font-medium text-[#34312F] transition-colors"
                        >
                          <span>Pinterest</span>
                        </a>
                        <a
                          href={sharePayload.emailHref}
                          tabIndex={shareTrayVisible ? 0 : -1}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#FAF7F4] border border-[#DFD5CA] hover:border-[#A56572] hover:text-[#A56572] text-[11px] font-medium text-[#34312F] transition-colors"
                        >
                          <Mail className="w-3 h-3" aria-hidden="true" />
                          <span>Email</span>
                        </a>
                        <button
                          type="button"
                          tabIndex={shareTrayVisible ? 0 : -1}
                          onClick={handleCopyList}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#FAF7F4] border border-[#DFD5CA] hover:border-[#A56572] hover:text-[#A56572] text-[11px] font-medium text-[#34312F] transition-colors cursor-pointer"
                        >
                          {copiedList ? (
                            <>
                              <Check className="w-3 h-3 text-[#2D5F36]" aria-hidden="true" />
                              <span>Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3" aria-hidden="true" />
                              <span>Copy text</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })()}

            {confirmClear ? (
              <div className="panel-transition flex items-center justify-between gap-3">
                <span className="text-xs font-medium text-[#34312F]">
                  Clear all {resolvedItems.length} saved items?
                </span>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setConfirmClear(false)}
                    className="px-3 py-1.5 rounded-full border border-[#DFD5CA] bg-[#FFFDFA] text-xs font-medium text-[#5E5751] hover:text-[#34312F] cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      clearWishlist();
                      setConfirmClear(false);
                      setShareOpen(false);
                    }}
                    className="px-3.5 py-1.5 rounded-full bg-[#9E3535] hover:bg-[#842A2A] text-white text-xs font-medium cursor-pointer"
                  >
                    Clear All
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 flex-wrap">
                  <button
                    type="button"
                    onClick={() => {
                      setShareOpen((prev) => !prev);
                      setConfirmClear(false);
                    }}
                    disabled={visibleItems.length === 0}
                    aria-expanded={shareOpen}
                    aria-label="Share your reading list on social media"
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-medium transition-colors disabled:opacity-40 cursor-pointer ${
                      shareOpen
                        ? 'bg-[#A56572] border-[#A56572] text-white'
                        : 'bg-[#FFFDFA] border-[#DFD5CA] text-[#34312F] hover:border-[#A56572] hover:text-[#A56572]'
                    }`}
                  >
                    <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Share</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleCopyList}
                    disabled={visibleItems.length === 0}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#5E5751] hover:text-[#34312F] transition-colors disabled:opacity-40 cursor-pointer"
                  >
                    {copiedList ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-[#A56572]" />
                        <span className="text-[#A56572]">Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                  <span aria-hidden="true" className="text-[#DFD5CA]">
                    ·
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmClear(true);
                      setShareOpen(false);
                    }}
                    className="text-xs font-medium text-[#7B736C] hover:text-[#9E3535] transition-colors cursor-pointer"
                  >
                    Clear
                  </button>
                </div>

                <Link
                  to="/reviews"
                  onClick={closeDrawer}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#A56572] hover:bg-[#925562] text-white text-xs font-medium rounded-full transition-colors whitespace-nowrap shrink-0"
                >
                  <span>Explore More</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>
            )}
          </div>
        )}
      </aside>
    </div>,
    document.body
      )}
      <HighlightCitationModal
        context={citationContext}
        onClose={() => setCitationContext(null)}
      />
    </>
  );
}
