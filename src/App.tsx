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
import { AdProvider } from './context/AdContext';
import { ThemeProvider } from './context/ThemeContext';
import { WishlistProvider } from './context/WishlistContext';
import { QuickViewProvider } from './context/QuickViewContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { inferImageMimeType } from './lib/imageFormats';
import { isSafeHttpUrl } from './lib/seo';
import { smoothScrollToHash, smoothScrollToTop } from './lib/smoothScroll';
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

function RouteLoadingFallback() {
  return (
    <div
      className="min-h-screen bg-[#FCF9F4] flex items-center justify-center"
      role="status"
      aria-label="Loading page"
    >
      <div className="w-7 h-7 rounded-full border-2 border-[#E8DDD4] border-t-[#A56572] animate-spin" />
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
  const { pathname } = useLocation();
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
      window.location.replace(match.toPath);
    } else if (match.toPath !== pathname) {
      navigate(match.toPath, { replace: true });
    }
  }, [pathname, redirects, navigate]);

  return null;
}

const DEFAULT_FAVICON_URL = '/assets/aistudio/SITE_FEVICON_85313967.png';
const DEFAULT_APPLE_TOUCH_ICON_URL = '/apple-touch-icon.png';

function FaviconSync() {
  const { globalSettings } = useSiteData();
  const customFaviconUrl = globalSettings.faviconUrl?.trim() || '';
  const hasCustomFavicon =
    Boolean(customFaviconUrl) &&
    isSafeHttpUrl(customFaviconUrl) &&
    customFaviconUrl !== DEFAULT_FAVICON_URL;
  const faviconUrl = hasCustomFavicon ? customFaviconUrl : DEFAULT_FAVICON_URL;
  const appleTouchUrl = hasCustomFavicon ? customFaviconUrl : DEFAULT_APPLE_TOUCH_ICON_URL;

  useEffect(() => {
    const mimeType = inferImageMimeType(faviconUrl);
    const setLink = (rel: string, href: string, type?: string) => {
      let link = document.querySelector<HTMLLinkElement>(`link[rel="${rel}"]`);
      if (!link) {
        link = document.createElement('link');
        link.rel = rel;
        document.head.appendChild(link);
      }
      link.href = href;
      if (type) {
        link.type = type;
      } else {
        link.removeAttribute('type');
      }
    };

    setLink('icon', faviconUrl, mimeType);
    setLink('shortcut icon', faviconUrl, mimeType);
    setLink('apple-touch-icon', appleTouchUrl);
  }, [faviconUrl, appleTouchUrl]);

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

export default function App() {
  useEffect(() => {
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
                  <ScrollToTop />
                  <RedirectMonitor />
                  <FaviconSync />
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
