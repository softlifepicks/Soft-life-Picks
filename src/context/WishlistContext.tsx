import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { Article, Product } from '../types/cms';
import { getReadingTimeMinutes, isSafeHttpUrl } from '../lib/seo';

const WISHLIST_STORAGE_KEY = 'softlifepicks_wishlist_v1';
const RECENTLY_VIEWED_STORAGE_KEY = 'softlifepicks_recently_viewed_v1';
const CUSTOM_TAGS_STORAGE_KEY = 'softlifepicks_wishlist_tags_v1';
const MAX_RECENTLY_VIEWED = 12;
const MAX_TAGS_PER_ITEM = 8;
const MAX_CUSTOM_TAGS = 30;

export type WishlistItemKind = 'article' | 'product';
export type WishlistPriority = 'high' | 'medium' | 'low';

export const CURATED_WISHLIST_TAGS = [
  'Cozy',
  'Self-Care',
  'Weekend',
  'Inspiration',
  'Gift Idea',
  'Must Try',
] as const;

export function normalizeWishlistTag(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ').slice(0, 24);
}

export interface WishlistItem {
  id: string;
  slug: string;
  kind?: WishlistItemKind;
  title: string;
  categorySlug: string;
  subcategorySlug?: string;
  featuredImage: string;
  featuredImageAlt?: string;
  shortDescription: string;
  authorName: string;
  readingMinutes: number;
  savedAt: number;
  // User-defined organization metadata
  priority?: WishlistPriority;
  tags?: string[];
  // Product-specific metadata
  brand?: string;
  storeUrl?: string;
  affiliateLinkId?: string;
  relatedArticleSlug?: string;
}

export interface RecentlyViewedItem {
  id: string;
  slug: string;
  kind: WishlistItemKind;
  title: string;
  categorySlug: string;
  subcategorySlug?: string;
  featuredImage: string;
  featuredImageAlt?: string;
  brand?: string;
  relatedArticleSlug?: string;
  viewedAt: number;
}

interface WishlistContextValue {
  items: WishlistItem[];
  customTags: string[];
  recentlyViewed: RecentlyViewedItem[];
  drawerOpen: boolean;
  recentlyRemoved: WishlistItem | null;
  setDrawerOpen: (open: boolean) => void;
  openDrawer: () => void;
  closeDrawer: () => void;
  isSaved: (idOrSlug: string) => boolean;
  isProductSaved: (idOrSlug: string) => boolean;
  toggleWishlist: (article: Article) => void;
  toggleProductWishlist: (product: Product) => void;
  setItemPriority: (id: string, kind: WishlistItemKind, priority?: WishlistPriority) => void;
  toggleItemTag: (id: string, kind: WishlistItemKind, tag: string) => void;
  addCustomTagToItem: (id: string, kind: WishlistItemKind, rawTag: string) => string | null;
  removeFromWishlist: (idOrSlug: string) => void;
  undoRemove: () => void;
  dismissUndo: () => void;
  clearWishlist: () => void;
  trackRecentlyViewedArticle: (article: Article) => void;
  trackRecentlyViewedProduct: (product: Product) => void;
  removeRecentlyViewed: (id: string, kind: WishlistItemKind) => void;
  clearRecentlyViewed: () => void;
}

const WishlistContext = createContext<WishlistContextValue | null>(null);

function toArticleWishlistItem(article: Article): WishlistItem {
  return {
    id: article.id,
    slug: article.slug,
    kind: 'article',
    title: article.title,
    categorySlug: article.categorySlug,
    subcategorySlug: article.subcategorySlug,
    featuredImage: article.featuredImage || '',
    featuredImageAlt: article.featuredImageAlt,
    shortDescription: article.shortDescription || article.summary || '',
    authorName: article.authorName || 'SoftLifePicks',
    readingMinutes: getReadingTimeMinutes(article),
    savedAt: Date.now(),
  };
}

function toProductWishlistItem(product: Product): WishlistItem {
  const storeUrl = isSafeHttpUrl(product.brandStorefrontUrl)
    ? product.brandStorefrontUrl
    : isSafeHttpUrl(product.amazonUrl)
    ? product.amazonUrl
    : '';
  return {
    id: product.id,
    slug: product.relatedArticleSlug || product.id,
    kind: 'product',
    title: product.name,
    categorySlug: product.categorySlug,
    featuredImage: product.image || '',
    featuredImageAlt: product.imageAlt || product.name,
    shortDescription: product.description || '',
    authorName: product.brand || 'SoftLifePicks',
    readingMinutes: 1,
    savedAt: Date.now(),
    brand: product.brand,
    storeUrl,
    affiliateLinkId: product.affiliateLinkId,
    relatedArticleSlug: product.relatedArticleSlug,
  };
}

function toRecentlyViewedArticle(article: Article): RecentlyViewedItem {
  return {
    id: article.id,
    slug: article.slug,
    kind: 'article',
    title: article.title,
    categorySlug: article.categorySlug,
    subcategorySlug: article.subcategorySlug,
    featuredImage: article.featuredImage || '',
    featuredImageAlt: article.featuredImageAlt || article.title,
    viewedAt: Date.now(),
  };
}

function toRecentlyViewedProduct(product: Product): RecentlyViewedItem {
  return {
    id: product.id,
    slug: product.relatedArticleSlug || product.id,
    kind: 'product',
    title: product.name,
    categorySlug: product.categorySlug,
    featuredImage: product.image || '',
    featuredImageAlt: product.imageAlt || product.name,
    brand: product.brand,
    relatedArticleSlug: product.relatedArticleSlug,
    viewedAt: Date.now(),
  };
}

function readStoredWishlist(): WishlistItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(WISHLIST_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is WishlistItem =>
          Boolean(
            item &&
              typeof item === 'object' &&
              typeof item.id === 'string' &&
              typeof item.slug === 'string' &&
              typeof item.title === 'string'
          )
      )
      .map((item) => {
        const cleanPriority: WishlistPriority | undefined =
          item.priority === 'high' || item.priority === 'medium' || item.priority === 'low'
            ? item.priority
            : undefined;
        const cleanTags = Array.isArray(item.tags)
          ? Array.from(
              new Set(
                item.tags
                  .filter((t): t is string => typeof t === 'string')
                  .map(normalizeWishlistTag)
                  .filter(Boolean)
              )
            ).slice(0, MAX_TAGS_PER_ITEM)
          : undefined;
        return {
          ...item,
          ...(cleanPriority ? { priority: cleanPriority } : {}),
          ...(cleanTags && cleanTags.length > 0 ? { tags: cleanTags } : {}),
        };
      });
  } catch {
    return [];
  }
}

function readStoredCustomTags(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(CUSTOM_TAGS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return Array.from(
      new Set(
        parsed
          .filter((t): t is string => typeof t === 'string')
          .map(normalizeWishlistTag)
          .filter(Boolean)
      )
    ).slice(0, MAX_CUSTOM_TAGS);
  } catch {
    return [];
  }
}

function writeStoredCustomTags(tags: string[]) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(CUSTOM_TAGS_STORAGE_KEY, JSON.stringify(tags));
  } catch {
    // Ignore storage quota or private-mode access errors
  }
}

function writeStoredWishlist(items: WishlistItem[]) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(WISHLIST_STORAGE_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage quota or private-mode access errors
  }
}

function readStoredRecentlyViewed(): RecentlyViewedItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(RECENTLY_VIEWED_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is RecentlyViewedItem =>
          Boolean(
            item &&
              typeof item === 'object' &&
              typeof item.id === 'string' &&
              typeof item.slug === 'string' &&
              typeof item.title === 'string' &&
              (item.kind === 'article' || item.kind === 'product')
          )
      )
      .slice(0, MAX_RECENTLY_VIEWED);
  } catch {
    return [];
  }
}

function writeStoredRecentlyViewed(items: RecentlyViewedItem[]) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(RECENTLY_VIEWED_STORAGE_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage quota or private-mode access errors
  }
}

export function WishlistProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<WishlistItem[]>(() => readStoredWishlist());
  const [customTags, setCustomTags] = useState<string[]>(() => readStoredCustomTags());
  const [recentlyViewed, setRecentlyViewed] = useState<RecentlyViewedItem[]>(() =>
    readStoredRecentlyViewed()
  );
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [recentlyRemoved, setRecentlyRemoved] = useState<WishlistItem | null>(null);
  const undoTimerRef = useRef<number | null>(null);

  useEffect(() => {
    writeStoredWishlist(items);
  }, [items]);

  useEffect(() => {
    writeStoredCustomTags(customTags);
  }, [customTags]);

  useEffect(() => {
    writeStoredRecentlyViewed(recentlyViewed);
  }, [recentlyViewed]);

  useEffect(() => {
    const handleStorage = (e: StorageEvent) => {
      if (e.key === WISHLIST_STORAGE_KEY) {
        setItems(readStoredWishlist());
      } else if (e.key === CUSTOM_TAGS_STORAGE_KEY) {
        setCustomTags(readStoredCustomTags());
      } else if (e.key === RECENTLY_VIEWED_STORAGE_KEY) {
        setRecentlyViewed(readStoredRecentlyViewed());
      }
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, []);

  useEffect(() => {
    return () => {
      if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
    };
  }, []);

  const openDrawer = useCallback(() => setDrawerOpen(true), []);
  const closeDrawer = useCallback(() => setDrawerOpen(false), []);

  const savedLookup = useMemo(() => {
    const set = new Set<string>();
    for (const item of items) {
      if ((item.kind ?? 'article') === 'article') {
        set.add(item.id);
        set.add(item.slug);
      }
    }
    return set;
  }, [items]);

  const savedProductLookup = useMemo(() => {
    const set = new Set<string>();
    for (const item of items) {
      if (item.kind === 'product') {
        set.add(item.id);
      }
    }
    return set;
  }, [items]);

  const isSaved = useCallback(
    (idOrSlug: string) => savedLookup.has(idOrSlug),
    [savedLookup]
  );

  const isProductSaved = useCallback(
    (idOrSlug: string) => savedProductLookup.has(idOrSlug),
    [savedProductLookup]
  );

  const clearUndoTimer = useCallback(() => {
    if (undoTimerRef.current) {
      window.clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
  }, []);

  const scheduleUndoExpiry = useCallback(() => {
    clearUndoTimer();
    undoTimerRef.current = window.setTimeout(() => {
      setRecentlyRemoved(null);
      undoTimerRef.current = null;
    }, 6000);
  }, [clearUndoTimer]);

  const toggleWishlist = useCallback((article: Article) => {
    setItems((prev) => {
      const exists = prev.some(
        (item) => (item.kind ?? 'article') === 'article' && (item.id === article.id || item.slug === article.slug)
      );
      if (exists) {
        return prev.filter(
          (item) => !((item.kind ?? 'article') === 'article' && (item.id === article.id || item.slug === article.slug))
        );
      }
      return [toArticleWishlistItem(article), ...prev];
    });
  }, []);

  const toggleProductWishlist = useCallback((product: Product) => {
    setItems((prev) => {
      const exists = prev.some(
        (item) => item.kind === 'product' && item.id === product.id
      );
      if (exists) {
        return prev.filter(
          (item) => !(item.kind === 'product' && item.id === product.id)
        );
      }
      return [toProductWishlistItem(product), ...prev];
    });
  }, []);

  const setItemPriority = useCallback(
    (id: string, kind: WishlistItemKind, priority?: WishlistPriority) => {
      setItems((prev) =>
        prev.map((item) => {
          const itemKind: WishlistItemKind = item.kind === 'product' ? 'product' : 'article';
          if (item.id !== id || itemKind !== kind) return item;
          if (!priority) {
            const { priority: _removed, ...rest } = item;
            return rest;
          }
          return { ...item, priority };
        })
      );
    },
    []
  );

  const toggleItemTag = useCallback(
    (id: string, kind: WishlistItemKind, rawTag: string) => {
      const clean = normalizeWishlistTag(rawTag);
      if (!clean) return;
      const lower = clean.toLowerCase();
      setItems((prev) =>
        prev.map((item) => {
          const itemKind: WishlistItemKind = item.kind === 'product' ? 'product' : 'article';
          if (item.id !== id || itemKind !== kind) return item;
          const existing = item.tags || [];
          const hasTag = existing.some((t) => t.toLowerCase() === lower);
          const nextTags = hasTag
            ? existing.filter((t) => t.toLowerCase() !== lower)
            : existing.length >= MAX_TAGS_PER_ITEM
            ? existing
            : [...existing, clean];
          if (nextTags.length === 0) {
            const { tags: _removed, ...rest } = item;
            return rest;
          }
          return { ...item, tags: nextTags };
        })
      );
    },
    []
  );

  const addCustomTagToItem = useCallback(
    (id: string, kind: WishlistItemKind, rawTag: string): string | null => {
      const clean = normalizeWishlistTag(rawTag);
      if (!clean) return null;
      const lower = clean.toLowerCase();

      const curatedMatch = CURATED_WISHLIST_TAGS.find((t) => t.toLowerCase() === lower);
      const canonical = curatedMatch || clean;

      if (!curatedMatch) {
        setCustomTags((prev) => {
          if (prev.some((t) => t.toLowerCase() === lower)) return prev;
          return [...prev, canonical].slice(-MAX_CUSTOM_TAGS);
        });
      }

      setItems((prev) =>
        prev.map((item) => {
          const itemKind: WishlistItemKind = item.kind === 'product' ? 'product' : 'article';
          if (item.id !== id || itemKind !== kind) return item;
          const existing = item.tags || [];
          if (existing.some((t) => t.toLowerCase() === lower)) return item;
          if (existing.length >= MAX_TAGS_PER_ITEM) return item;
          return { ...item, tags: [...existing, canonical] };
        })
      );

      return canonical;
    },
    []
  );

  const removeFromWishlist = useCallback(
    (idOrSlug: string) => {
      setItems((prev) => {
        const target =
          prev.find((item) => item.id === idOrSlug) ||
          prev.find((item) => item.slug === idOrSlug);
        if (!target) return prev;
        setRecentlyRemoved(target);
        scheduleUndoExpiry();
        return prev.filter((item) => item.id !== target.id);
      });
    },
    [scheduleUndoExpiry]
  );

  const undoRemove = useCallback(() => {
    if (!recentlyRemoved) return;
    clearUndoTimer();
    const restored = recentlyRemoved;
    setRecentlyRemoved(null);
    setItems((prev) => {
      if (prev.some((i) => i.id === restored.id)) return prev;
      return [restored, ...prev].sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
    });
  }, [recentlyRemoved, clearUndoTimer]);

  const dismissUndo = useCallback(() => {
    clearUndoTimer();
    setRecentlyRemoved(null);
  }, [clearUndoTimer]);

  const clearWishlist = useCallback(() => {
    clearUndoTimer();
    setRecentlyRemoved(null);
    setItems([]);
  }, [clearUndoTimer]);

  const pushRecentlyViewed = useCallback((entry: RecentlyViewedItem) => {
    setRecentlyViewed((prev) => {
      const top = prev[0];
      if (
        top &&
        top.id === entry.id &&
        top.kind === entry.kind &&
        entry.viewedAt - top.viewedAt < 5000
      ) {
        return prev;
      }
      const rest = prev.filter(
        (item) => !(item.id === entry.id && item.kind === entry.kind)
      );
      return [entry, ...rest].slice(0, MAX_RECENTLY_VIEWED);
    });
  }, []);

  const trackRecentlyViewedArticle = useCallback(
    (article: Article) => {
      pushRecentlyViewed(toRecentlyViewedArticle(article));
    },
    [pushRecentlyViewed]
  );

  const trackRecentlyViewedProduct = useCallback(
    (product: Product) => {
      pushRecentlyViewed(toRecentlyViewedProduct(product));
    },
    [pushRecentlyViewed]
  );

  const removeRecentlyViewed = useCallback((id: string, kind: WishlistItemKind) => {
    setRecentlyViewed((prev) =>
      prev.filter((item) => !(item.id === id && item.kind === kind))
    );
  }, []);

  const clearRecentlyViewed = useCallback(() => {
    setRecentlyViewed([]);
  }, []);

  const value = useMemo(
    () => ({
      items,
      customTags,
      recentlyViewed,
      drawerOpen,
      recentlyRemoved,
      setDrawerOpen,
      openDrawer,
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
      trackRecentlyViewedArticle,
      trackRecentlyViewedProduct,
      removeRecentlyViewed,
      clearRecentlyViewed,
    }),
    [
      items,
      customTags,
      recentlyViewed,
      drawerOpen,
      recentlyRemoved,
      openDrawer,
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
      trackRecentlyViewedArticle,
      trackRecentlyViewedProduct,
      removeRecentlyViewed,
      clearRecentlyViewed,
    ]
  );

  return <WishlistContext.Provider value={value}>{children}</WishlistContext.Provider>;
}

export function useWishlist() {
  const ctx = useContext(WishlistContext);
  if (!ctx) throw new Error('useWishlist must be used inside WishlistProvider');
  return ctx;
}
