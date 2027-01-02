import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { fetchPublicCatalog } from '../lib/cmsService';
import {
  DEFAULT_AFFILIATE_LINKS,
  DEFAULT_ARTICLES,
  DEFAULT_CATEGORIES,
  DEFAULT_GLOBAL_SETTINGS,
  DEFAULT_HOMEPAGE_SETTINGS,
  DEFAULT_PRODUCTS,
} from '../lib/defaults';
import { stripEmDashes, stripEmDashesFromList } from '../lib/textNormalize';
import type {
  AffiliateLink,
  Article,
  ArticleStat,
  Category,
  GlobalSettingsData,
  HomepageSettingsData,
  Product,
  PublicAuthor,
  RedirectRule,
} from '../types/cms';

const CATALOG_CACHE_KEY = 'slp_public_catalog_cache_v2';
const CATALOG_CACHE_MAX_AGE_MS = 5 * 60 * 1000;

function isLandingPageRoute(): boolean {
  return typeof window !== 'undefined' && /^\/lp(\/|$)/.test(window.location.pathname);
}

function normalizeArticleCopy(article: Article): Article {
  return {
    ...article,
    title: stripEmDashes(article.title),
    shortDescription: stripEmDashes(article.shortDescription),
    summary: article.summary ? stripEmDashes(article.summary) : article.summary,
    featuredImageAlt: article.featuredImageAlt ? stripEmDashes(article.featuredImageAlt) : article.featuredImageAlt,
    productName: article.productName ? stripEmDashes(article.productName) : article.productName,
    productOverview: article.productOverview ? stripEmDashes(article.productOverview) : article.productOverview,
    designQuality: article.designQuality ? stripEmDashes(article.designQuality) : article.designQuality,
    performanceExperience: article.performanceExperience ? stripEmDashes(article.performanceExperience) : article.performanceExperience,
    whoShouldBuy: article.whoShouldBuy ? stripEmDashes(article.whoShouldBuy) : article.whoShouldBuy,
    whoMightSkip: article.whoMightSkip ? stripEmDashes(article.whoMightSkip) : article.whoMightSkip,
    finalVerdict: article.finalVerdict ? stripEmDashes(article.finalVerdict) : article.finalVerdict,
    authorBio: article.authorBio ? stripEmDashes(article.authorBio) : article.authorBio,
    seoTitle: article.seoTitle ? stripEmDashes(article.seoTitle) : article.seoTitle,
    metaDescription: article.metaDescription ? stripEmDashes(article.metaDescription) : article.metaDescription,
    pros: stripEmDashesFromList(article.pros),
    cons: stripEmDashesFromList(article.cons),
    tags: article.tags
      ? Array.from(
          article.tags.reduce((map, raw) => {
            const clean = stripEmDashes(String(raw)).trim();
            const key = clean.toLowerCase();
            if (clean && !map.has(key)) map.set(key, clean);
            return map;
          }, new Map<string, string>()).values()
        )
      : article.tags,
    specs: article.specs?.map((s) => ({
      ...s,
      label: stripEmDashes(s.label),
      value: stripEmDashes(s.value),
    })),
    faqs: article.faqs?.map((f) => ({
      ...f,
      question: stripEmDashes(f.question),
      answer: stripEmDashes(f.answer),
    })),
  };
}

function normalizeProductCopy(product: Product): Product {
  return {
    ...product,
    name: stripEmDashes(product.name),
    description: stripEmDashes(product.description),
    pros: stripEmDashesFromList(product.pros) || product.pros,
    cons: stripEmDashesFromList(product.cons) || product.cons,
  };
}

function normalizePublicAuthorCopy(author: PublicAuthor): PublicAuthor {
  return {
    ...author,
    displayName: stripEmDashes(author.displayName),
    bio: author.bio ? stripEmDashes(author.bio) : author.bio,
    roleLabel: author.roleLabel ? stripEmDashes(author.roleLabel) : author.roleLabel,
    expertise: author.expertise ? stripEmDashes(author.expertise) : author.expertise,
  };
}

function normalizeCategoryCopy(category: Category): Category {
  return {
    ...category,
    name: stripEmDashes(category.name),
    description: stripEmDashes(category.description),
    seoTitle: category.seoTitle ? stripEmDashes(category.seoTitle) : category.seoTitle,
    seoDescription: category.seoDescription ? stripEmDashes(category.seoDescription) : category.seoDescription,
  };
}

function normalizeGlobalSettingsCopy(settings: GlobalSettingsData): GlobalSettingsData {
  return {
    ...settings,
    tagline: stripEmDashes(settings.tagline),
    footerDescription: stripEmDashes(settings.footerDescription),
    affiliateDisclosureShort: stripEmDashes(settings.affiliateDisclosureShort),
    seoDefaultTitle: stripEmDashes(settings.seoDefaultTitle),
    seoDefaultDescription: stripEmDashes(settings.seoDefaultDescription),
  };
}

function normalizeHomepageSettingsCopy(settings: HomepageSettingsData): HomepageSettingsData {
  return {
    ...settings,
    heroHeading: stripEmDashes(settings.heroHeading),
    heroDescription: stripEmDashes(settings.heroDescription),
    promoBannerText: stripEmDashes(settings.promoBannerText),
    newsletterHeading: stripEmDashes(settings.newsletterHeading),
    newsletterDescription: stripEmDashes(settings.newsletterDescription),
    featuredTitle: stripEmDashes(settings.featuredTitle),
    categoriesTitle: stripEmDashes(settings.categoriesTitle),
    latestReviewsTitle: stripEmDashes(settings.latestReviewsTitle),
    editorsFavoritesTitle: stripEmDashes(settings.editorsFavoritesTitle),
  };
}

interface CachedCatalogPayload {
  ts: number;
  categories: Category[];
  products: Product[];
  articles: Article[];
  affiliateLinks: AffiliateLink[];
  articleStats: ArticleStat[];
  publicAuthors: PublicAuthor[];
  redirects: RedirectRule[];
  globalSettings: GlobalSettingsData;
  homepageSettings: HomepageSettingsData;
  fromFirestore: boolean;
}

function readCatalogCache(): CachedCatalogPayload | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(CATALOG_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedCatalogPayload;
    if (!parsed || typeof parsed.ts !== 'number') return null;
    if (Date.now() - parsed.ts > CATALOG_CACHE_MAX_AGE_MS) return null;
    if (!Array.isArray(parsed.categories) || !Array.isArray(parsed.articles)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeCatalogCache(payload: Omit<CachedCatalogPayload, 'ts'>): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(
      CATALOG_CACHE_KEY,
      JSON.stringify({ ...payload, ts: Date.now() })
    );
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

interface SiteDataContextValue {
  categories: Category[];
  products: Product[];
  articles: Article[];
  affiliateLinks: AffiliateLink[];
  articleStats: ArticleStat[];
  publicAuthors: PublicAuthor[];
  redirects: RedirectRule[];
  globalSettings: GlobalSettingsData;
  homepageSettings: HomepageSettingsData;
  loading: boolean;
  fromFirestore: boolean;
  refreshCatalog: () => Promise<void>;
  ensureCatalogLoaded: () => void;
}

const SiteDataContext = createContext<SiteDataContextValue | null>(null);

export function SiteDataProvider({ children }: { children: React.ReactNode }) {
  const initialCache = useMemo(() => readCatalogCache(), []);

  const [categories, setCategories] = useState<Category[]>(
    initialCache?.categories ?? DEFAULT_CATEGORIES
  );
  const [products, setProducts] = useState<Product[]>(initialCache?.products ?? DEFAULT_PRODUCTS);
  const [articles, setArticles] = useState<Article[]>(initialCache?.articles ?? DEFAULT_ARTICLES);
  const [affiliateLinks, setAffiliateLinks] = useState<AffiliateLink[]>(
    initialCache?.affiliateLinks ?? DEFAULT_AFFILIATE_LINKS
  );
  const [articleStats, setArticleStats] = useState<ArticleStat[]>(
    initialCache?.articleStats ?? []
  );
  const [publicAuthors, setPublicAuthors] = useState<PublicAuthor[]>(
    initialCache?.publicAuthors ?? []
  );
  const [redirects, setRedirects] = useState<RedirectRule[]>(initialCache?.redirects ?? []);
  const [globalSettings, setGlobalSettings] = useState<GlobalSettingsData>(
    initialCache?.globalSettings ?? DEFAULT_GLOBAL_SETTINGS
  );
  const [homepageSettings, setHomepageSettings] = useState<HomepageSettingsData>(
    initialCache?.homepageSettings ?? DEFAULT_HOMEPAGE_SETTINGS
  );
  const [loading, setLoading] = useState(!initialCache && !isLandingPageRoute());
  const [fromFirestore, setFromFirestore] = useState(initialCache?.fromFirestore ?? false);
  const catalogRequestedRef = React.useRef(false);

  const refreshCatalog = useCallback(async (opts?: { silent?: boolean }) => {
    if (!opts?.silent) setLoading(true);
    try {
      const data = await fetchPublicCatalog();
      const normalizedCategories = data.categories.map(normalizeCategoryCopy);
      const normalizedProducts = data.products.map(normalizeProductCopy);
      const normalizedArticles = data.articles.map(normalizeArticleCopy);
      const normalizedAuthors = data.publicAuthors.map(normalizePublicAuthorCopy);
      const normalizedGlobalSettings = normalizeGlobalSettingsCopy(data.globalSettings);
      const normalizedHomepageSettings = normalizeHomepageSettingsCopy(data.homepageSettings);
      setCategories(normalizedCategories);
      setProducts(normalizedProducts);
      setArticles(normalizedArticles);
      setAffiliateLinks(data.affiliateLinks);
      setArticleStats(data.articleStats);
      setPublicAuthors(normalizedAuthors);
      setRedirects(data.redirects);
      setGlobalSettings(normalizedGlobalSettings);
      setHomepageSettings(normalizedHomepageSettings);
      setFromFirestore(data.fromFirestore);
      if (data.fromFirestore) {
        writeCatalogCache({
          categories: normalizedCategories,
          products: normalizedProducts,
          articles: normalizedArticles,
          affiliateLinks: data.affiliateLinks,
          articleStats: data.articleStats,
          publicAuthors: normalizedAuthors,
          redirects: data.redirects,
          globalSettings: normalizedGlobalSettings,
          homepageSettings: normalizedHomepageSettings,
          fromFirestore: data.fromFirestore,
        });
      }
    } finally {
      setLoading(false);
    }
  }, []);

  const ensureCatalogLoaded = useCallback(() => {
    if (catalogRequestedRef.current) return;
    catalogRequestedRef.current = true;
    void refreshCatalog({ silent: Boolean(initialCache) });
  }, [refreshCatalog, initialCache]);

  useEffect(() => {
    // Standalone /lp/ landing pages do not need the full blog/product catalog to paint.
    if (isLandingPageRoute()) return;
    catalogRequestedRef.current = true;
    if (!initialCache) {
      void refreshCatalog({ silent: false });
      return;
    }
    const cacheAgeMs = Date.now() - initialCache.ts;
    // Skip redundant network + full-tree re-render when the catalog was just fetched.
    if (cacheAgeMs < 60_000) return;

    const w = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    const runSilent = () => {
      void refreshCatalog({ silent: true });
    };
    if (typeof w.requestIdleCallback === 'function') {
      const id = w.requestIdleCallback(runSilent, { timeout: 2500 });
      return () => w.cancelIdleCallback?.(id);
    }
    const timer = window.setTimeout(runSilent, 1500);
    return () => window.clearTimeout(timer);
  }, [refreshCatalog, initialCache]);

  const value = useMemo(
    () => ({
      categories,
      products,
      articles,
      affiliateLinks,
      articleStats,
      publicAuthors,
      redirects,
      globalSettings,
      homepageSettings,
      loading,
      fromFirestore,
      refreshCatalog,
      ensureCatalogLoaded,
    }),
    [
      categories,
      products,
      articles,
      affiliateLinks,
      articleStats,
      publicAuthors,
      redirects,
      globalSettings,
      homepageSettings,
      loading,
      fromFirestore,
      refreshCatalog,
      ensureCatalogLoaded,
    ]
  );

  return <SiteDataContext.Provider value={value}>{children}</SiteDataContext.Provider>;
}

export function useSiteData() {
  const ctx = useContext(SiteDataContext);
  if (!ctx) throw new Error('useSiteData must be used inside SiteDataProvider');
  return ctx;
}
