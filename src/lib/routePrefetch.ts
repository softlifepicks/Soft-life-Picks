import type { ComponentType } from 'react';

type Loader<T = ComponentType<any>> = () => Promise<{ default: T }>;

function createCachedLoader<T extends Record<string, any>, K extends keyof T>(
  importer: () => Promise<T>,
  exportName: K
): Loader<T[K]> {
  let promise: Promise<{ default: T[K] }> | null = null;
  return () => {
    if (!promise) {
      promise = importer().then((m) => ({ default: m[exportName] }));
      // Clear cache if a chunk fetch fails transiently so a retry can succeed
      promise.catch(() => {
        promise = null;
      });
    }
    return promise;
  };
}

export const loadBlogPage = createCachedLoader(() => import('../pages/BlogPage'), 'BlogPage');
export const loadCategoryPage = createCachedLoader(
  () => import('../pages/CategoryPage'),
  'CategoryPage'
);
export const loadReviewsPage = createCachedLoader(
  () => import('../pages/ReviewsPage'),
  'ReviewsPage'
);
export const loadReviewDetailPage = createCachedLoader(
  () => import('../pages/ReviewDetailPage'),
  'ReviewDetailPage'
);
export const loadSearchPage = createCachedLoader(() => import('../pages/SearchPage'), 'SearchPage');
export const loadAboutPage = createCachedLoader(() => import('../pages/AboutPage'), 'AboutPage');
export const loadAuthorsDirectoryPage = createCachedLoader(
  () => import('../pages/AuthorsDirectoryPage'),
  'AuthorsDirectoryPage'
);
export const loadAuthorProfilePage = createCachedLoader(
  () => import('../pages/AuthorProfilePage'),
  'AuthorProfilePage'
);
export const loadContactPage = createCachedLoader(
  () => import('../pages/ContactPage'),
  'ContactPage'
);
export const loadAffiliateDisclosurePage = createCachedLoader(
  () => import('../pages/LegalPages'),
  'AffiliateDisclosurePage'
);
export const loadPrivacyPolicyPage = createCachedLoader(
  () => import('../pages/LegalPages'),
  'PrivacyPolicyPage'
);
export const loadTermsConditionsPage = createCachedLoader(
  () => import('../pages/LegalPages'),
  'TermsConditionsPage'
);
export const loadAdminLoginPage = createCachedLoader(
  () => import('../pages/admin/AdminLoginPage'),
  'AdminLoginPage'
);
export const loadAdminDashboardPage = createCachedLoader(
  () => import('../pages/admin/AdminDashboardPage'),
  'AdminDashboardPage'
);

const prefetchedPaths = new Set<string>();

/**
 * Warms the lazy JS chunk for a destination route on hover, focus, or touchStart
 * so navigation renders immediately without waiting for network round-trips.
 */
export function prefetchRoute(to: string): void {
  if (typeof window === 'undefined' || !to) return;
  const clean = to.split(/[?#]/)[0].replace(/\/+$/, '') || '/';
  if (clean === '/' || prefetchedPaths.has(clean)) return;
  prefetchedPaths.add(clean);

  // Respect Save-Data / very slow connections
  const conn = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  if (conn?.saveData || conn?.effectiveType === '2g' || conn?.effectiveType === 'slow-2g') {
    return;
  }

  let loader: Loader<any> | null = null;

  if (clean === '/blog') {
    loader = loadBlogPage;
  } else if (clean === '/reviews') {
    loader = loadReviewsPage;
  } else if (clean.startsWith('/reviews/')) {
    loader = loadReviewDetailPage;
  } else if (clean === '/search') {
    loader = loadSearchPage;
  } else if (clean === '/about') {
    loader = loadAboutPage;
  } else if (clean === '/authors') {
    loader = loadAuthorsDirectoryPage;
  } else if (clean.startsWith('/authors/')) {
    loader = loadAuthorProfilePage;
  } else if (clean === '/contact') {
    loader = loadContactPage;
  } else if (clean === '/affiliate-disclosure') {
    loader = loadAffiliateDisclosurePage;
  } else if (clean === '/privacy-policy') {
    loader = loadPrivacyPolicyPage;
  } else if (clean === '/terms-and-conditions') {
    loader = loadTermsConditionsPage;
  } else if (clean === '/admin/login') {
    loader = loadAdminLoginPage;
  } else if (clean === '/admin' || clean.startsWith('/admin/')) {
    loader = loadAdminDashboardPage;
  } else {
    const segments = clean.split('/').filter(Boolean);
    if (segments.length >= 3) {
      loader = loadReviewDetailPage;
    } else if (segments.length >= 1) {
      loader = loadCategoryPage;
    }
  }

  if (loader) {
    loader().catch(() => {
      prefetchedPaths.delete(clean);
    });
  }
}

/**
 * Quietly warms the highest-traffic public route chunks once the browser is idle.
 */
export function scheduleIdleRoutePrefetch(): () => void {
  if (typeof window === 'undefined') return () => {};
  const conn = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  if (conn?.saveData || conn?.effectiveType === '2g' || conn?.effectiveType === 'slow-2g') {
    return () => {};
  }

  const loaders: Array<() => Promise<unknown>> = [
    loadReviewsPage,
    loadReviewDetailPage,
    loadCategoryPage,
    loadBlogPage,
    loadSearchPage,
  ];
  const timers: number[] = [];
  let cancelled = false;

  const startQueue = () => {
    loaders.forEach((loader, idx) => {
      const t = window.setTimeout(() => {
        if (!cancelled) void loader().catch(() => {});
      }, idx * 450);
      timers.push(t);
    });
  };

  const w = window as Window & {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
    cancelIdleCallback?: (id: number) => void;
  };

  let idleId: number | null = null;
  if (typeof w.requestIdleCallback === 'function') {
    idleId = w.requestIdleCallback(startQueue, { timeout: 2400 });
  } else {
    timers.push(window.setTimeout(startQueue, 1400));
  }

  return () => {
    cancelled = true;
    if (idleId !== null) w.cancelIdleCallback?.(idleId);
    timers.forEach((t) => window.clearTimeout(t));
  };
}
