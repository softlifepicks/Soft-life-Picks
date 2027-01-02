import { lazy, Suspense, useEffect } from 'react';
import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useNavigationType,
  useParams,
} from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { SiteDataProvider, useSiteData } from './context/SiteDataContext';
import { AdProvider, useAds } from './context/AdContext';
import { ThemeProvider } from './context/ThemeContext';
import { WishlistProvider } from './context/WishlistContext';
import { QuickViewProvider } from './context/QuickViewContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { SiteTagsInjector } from './components/SiteTagsInjector';
import { extractFileExtension } from './lib/imageFormats';
import { isSafeHttpUrl } from './lib/seo';
import { smoothScrollToHash, smoothScrollToTop } from './lib/smoothScroll';
import { recordRouteVisit, startWebVitalsCollection } from './lib/webVitalsMonitor';
import {
  loadAboutPage,
  loadAdminDashboardPage,
  loadAdminLoginPage,
  loadAffiliateDisclosurePage,
  loadAuthorProfilePage,
  loadAuthorsDirectoryPage,
  loadBlogPage,
  loadCategoryPage,
  loadContactPage,
  loadPrivacyPolicyPage,
  loadReviewDetailPage,
  loadReviewsPage,
  loadSearchPage,
  loadTermsConditionsPage,
  scheduleIdleRoutePrefetch,
} from './lib/routePrefetch';
import { HomePage } from './pages/HomePage';

// Code-split secondary public routes and Admin CMS with shared cached loaders for instant navigation
const BlogPage = lazy(loadBlogPage);
const CategoryPage = lazy(loadCategoryPage);
const ReviewsPage = lazy(loadReviewsPage);
const ReviewDetailPage = lazy(loadReviewDetailPage);
const SearchPage = lazy(loadSearchPage);
const AboutPage = lazy(loadAboutPage);
const AuthorsDirectoryPage = lazy(loadAuthorsDirectoryPage);
const AuthorProfilePage = lazy(loadAuthorProfilePage);
const ContactPage = lazy(loadContactPage);
const AffiliateDisclosurePage = lazy(loadAffiliateDisclosurePage);
const PrivacyPolicyPage = lazy(loadPrivacyPolicyPage);
const TermsConditionsPage = lazy(loadTermsConditionsPage);
const AdminLoginPage = lazy(loadAdminLoginPage);
const AdminDashboardPage = lazy(loadAdminDashboardPage);
const LandingPageView = lazy(() =>
  import('./pages/LandingPageView').then((m) => ({ default: m.LandingPageView }))
);

function RouteLoadingFallback() {
  return (
    <div
      className="min-h-screen bg-[#FCF9F4] flex flex-col items-center justify-center gap-3"
      role="status"
      aria-label="Loading page"
    >
      <span className="font-serif text-xl font-semibold text-[#34312F] tracking-tight">
        SoftLife<span className="italic text-[#A56572]">Picks</span>
      </span>
      <div className="w-6 h-6 rounded-full border-2 border-[#E8DDD4] border-t-[#A56572] animate-spin" />
    </div>
  );
}

function ScrollToTop() {
  const { pathname, hash } = useLocation();
  const navigationType = useNavigationType();

  useEffect(() => {
    if (hash) {
      smoothScrollToHash(hash);
      return;
    }
    if (navigationType === 'POP') {
      return;
    }
    smoothScrollToTop();
  }, [pathname, hash, navigationType]);

  // Smoothly handle in-page anchor links (<a href="#section">) site-wide
  useEffect(() => {
    const handleAnchorClick = (event: MouseEvent) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return;
      }
      const target = event.target as HTMLElement | null;
      const anchor = target?.closest('a[href^="#"]') as HTMLAnchorElement | null;
      if (!anchor) return;
      const href = anchor.getAttribute('href');
      if (!href || href === '#') return;
      const id = href.slice(1);
      if (!id) return;
      const el = document.getElementById(id) || document.getElementById(decodeURIComponent(id));
      if (!el) return;
      event.preventDefault();
      smoothScrollToHash(href);
      window.history.replaceState(null, '', href);
    };

    document.addEventListener('click', handleAnchorClick);
    return () => document.removeEventListener('click', handleAnchorClick);
  }, []);

  return null;
}

function RedirectMonitor() {
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const { redirects } = useSiteData();

  useEffect(() => {
    if (!redirects.length) return;
    const normalized = pathname.replace(/\/+$/, '') || '/';
    const match = redirects.find((r) => {
      if (!r.active || !r.fromPath || !r.toPath) return false;
      const cleanFrom = r.fromPath.replace(/\/+$/, '') || '/';
      return cleanFrom === normalized;
    });
    if (!match) return;
    if (/^https?:\/\//i.test(match.toPath)) {
      const targetUrl = search && !match.toPath.includes('?') ? `${match.toPath}${search}` : match.toPath;
      window.location.replace(targetUrl);
    } else if (match.toPath !== pathname) {
      const targetPath = search && !match.toPath.includes('?') ? `${match.toPath}${search}` : match.toPath;
      navigate(targetPath, { replace: true });
    }
  }, [pathname, search, redirects, navigate]);

  return null;
}

const DEFAULT_FAVICON_URL = '/assets/aistudio/SITE_FEVICON_85313967.png';
const DEFAULT_APPLE_TOUCH_ICON_URL = '/apple-touch-icon.png';

const FAVICON_MIME_BY_EXT: Record<string, string> = {
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.gif': 'image/gif',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.avif': 'image/avif',
};

function getExplicitFaviconMimeType(url: string): string | undefined {
  const ext = extractFileExtension(url);
  return ext ? FAVICON_MIME_BY_EXT[ext] : undefined;
}

function resolveHref(url: string): string {
  try {
    return new URL(url, window.location.origin).href;
  } catch {
    return url;
  }
}

function applyFaviconLinks(
  faviconUrl: string,
  appleTouchUrl: string,
  isDefault: boolean
) {
  const mimeType = getExplicitFaviconMimeType(faviconUrl);
  const targetIconHref = resolveHref(faviconUrl);
  const targetAppleHref = resolveHref(appleTouchUrl);

  const setLink = (rel: string, href: string, resolvedHref: string, type?: string, sizes?: string) => {
    let link = document.querySelector<HTMLLinkElement>(`link[rel="${rel}"]`);
    if (!link) {
      link = document.createElement('link');
      link.rel = rel;
      document.head.appendChild(link);
    }

    // Avoid mutating <link> when it already points to the exact same icon,
    // which prevents browsers from clearing/flashing the tab logo mid-load.
    if (link.href !== resolvedHref) {
      link.href = href;
    }

    if (type) {
      if (link.type !== type) link.type = type;
    } else if (link.hasAttribute('type')) {
      link.removeAttribute('type');
    }

    if (sizes) {
      if (link.getAttribute('sizes') !== sizes) link.setAttribute('sizes', sizes);
    } else if (!isDefault && link.hasAttribute('sizes')) {
      link.removeAttribute('sizes');
    }
  };

  setLink('icon', faviconUrl, targetIconHref, mimeType, isDefault ? '48x48' : undefined);
  setLink('shortcut icon', faviconUrl, targetIconHref, mimeType);
  setLink('apple-touch-icon', appleTouchUrl, targetAppleHref, undefined, isDefault ? '500x500' : undefined);
}

function FaviconSync() {
  const { globalSettings } = useSiteData();
  const customFaviconUrl = globalSettings.faviconUrl?.trim() || '';
  const hasCustomFavicon =
    Boolean(customFaviconUrl) &&
    isSafeHttpUrl(customFaviconUrl) &&
    customFaviconUrl !== DEFAULT_FAVICON_URL &&
    resolveHref(customFaviconUrl) !== resolveHref(DEFAULT_FAVICON_URL);

  useEffect(() => {
    if (!hasCustomFavicon) {
      applyFaviconLinks(DEFAULT_FAVICON_URL, DEFAULT_APPLE_TOUCH_ICON_URL, true);
      return;
    }

    // Verify the custom favicon actually loads before swapping out the working default tab logo.
    let cancelled = false;
    const probe = new Image();
    probe.onload = () => {
      if (cancelled || probe.naturalWidth <= 0) return;
      applyFaviconLinks(customFaviconUrl, customFaviconUrl, false);
    };
    probe.onerror = () => {
      if (cancelled) return;
      applyFaviconLinks(DEFAULT_FAVICON_URL, DEFAULT_APPLE_TOUCH_ICON_URL, true);
    };
    probe.src = customFaviconUrl;

    return () => {
      cancelled = true;
      probe.onload = null;
      probe.onerror = null;
    };
  }, [hasCustomFavicon, customFaviconUrl]);

  return null;
}

function DynamicCategoryRoute() {
  const { mainSlug } = useParams<{ mainSlug: string }>();
  const { categories, loading } = useSiteData();
  const exists = categories.some((c) => !c.parentSlug && c.slug === mainSlug);
  if (!loading && !exists) {
    return <Navigate to="/" replace />;
  }
  return <CategoryPage mainSlug={mainSlug} />;
}

function RouteAwareDataLoader() {
  const { pathname } = useLocation();
  const { ensureCatalogLoaded } = useSiteData();
  const { ensureAdsLoaded } = useAds();

  useEffect(() => {
    if (/^\/lp(\/|$)/.test(pathname)) return;
    ensureCatalogLoaded();
    ensureAdsLoaded();
  }, [pathname, ensureCatalogLoaded, ensureAdsLoaded]);

  return null;
}

function WebVitalsCollector() {
  const { pathname } = useLocation();

  useEffect(() => {
    startWebVitalsCollection();
  }, []);

  useEffect(() => {
    recordRouteVisit(pathname);
  }, [pathname]);

  return null;
}

export default function App() {
  useEffect(() => {
    if (typeof window !== 'undefined' && /^\/lp(\/|$)/.test(window.location.pathname)) {
      return;
    }
    return scheduleIdleRoutePrefetch();
  }, []);

  return (
    <ErrorBoundary>
      <ThemeProvider>
        <AuthProvider>
          <SiteDataProvider>
            <AdProvider>
            <WishlistProvider>
              <QuickViewProvider>
                <BrowserRouter>
                  <RouteAwareDataLoader />
                  <WebVitalsCollector />
                  <ScrollToTop />
                  <RedirectMonitor />
                  <FaviconSync />
                  <SiteTagsInjector />
                  <Suspense fallback={<RouteLoadingFallback />}>
                    <Routes>
                      <Route path="/" element={<HomePage />} />
                      <Route path="/blog" element={<BlogPage />} />
                      <Route path="/about" element={<AboutPage />} />
                      <Route path="/authors" element={<AuthorsDirectoryPage />} />
                      <Route path="/authors/:authorSlug" element={<AuthorProfilePage />} />
                      <Route path="/beauty" element={<CategoryPage mainSlug="beauty" />} />
                      <Route path="/beauty/:subslug" element={<CategoryPage mainSlug="beauty" />} />
                      <Route path="/fashion" element={<CategoryPage mainSlug="fashion" />} />
                      <Route path="/fashion/:subslug" element={<CategoryPage mainSlug="fashion" />} />
                      <Route path="/home-decor" element={<CategoryPage mainSlug="home-decor" />} />
                      <Route path="/home-decor/:subslug" element={<CategoryPage mainSlug="home-decor" />} />
                      <Route path="/reviews" element={<ReviewsPage />} />
                      <Route path="/reviews/:slug" element={<ReviewDetailPage />} />
                      <Route path="/search" element={<SearchPage />} />
                      <Route path="/contact" element={<ContactPage />} />
                      <Route path="/affiliate-disclosure" element={<AffiliateDisclosurePage />} />
                      <Route path="/privacy-policy" element={<PrivacyPolicyPage />} />
                      <Route path="/terms-and-conditions" element={<TermsConditionsPage />} />
                      <Route path="/admin/login" element={<AdminLoginPage />} />
                      <Route path="/admin" element={<AdminDashboardPage />} />
                      <Route path="/admin/*" element={<AdminDashboardPage />} />
                      <Route path="/lp/:slug" element={<LandingPageView />} />
                      <Route path="/:categorySlug/:subcategorySlug/:slug" element={<ReviewDetailPage />} />
                      <Route path="/:mainSlug" element={<DynamicCategoryRoute />} />
                      <Route path="/:mainSlug/:subslug" element={<DynamicCategoryRoute />} />
                      <Route path="*" element={<Navigate to="/" replace />} />
                    </Routes>
                  </Suspense>
                </BrowserRouter>
              </QuickViewProvider>
            </WishlistProvider>
            </AdProvider>
          </SiteDataProvider>
        </AuthProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}
