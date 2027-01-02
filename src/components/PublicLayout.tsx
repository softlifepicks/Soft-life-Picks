import React, { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { Bookmark, ChevronDown, Menu, Search, X } from 'lucide-react';
import { useSiteData } from '../context/SiteDataContext';
import { useWishlist } from '../context/WishlistContext';
import { useQuickView } from '../context/QuickViewContext';
import { smoothScrollToTop } from '../lib/smoothScroll';
import { prefetchRoute } from '../lib/routePrefetch';
import { buildResponsiveImageAttrs } from '../lib/responsiveImages';
import { ScrollToTopButton } from './ScrollToTopButton';
import { ThemeToggleButton } from './ThemeToggleButton';
import { AdSlot } from './ads/AdSlot';

const WishlistDrawer = lazy(() =>
  import('./WishlistDrawer').then((m) => ({ default: m.WishlistDrawer }))
);
const ProductQuickViewModal = lazy(() =>
  import('./ProductQuickViewModal').then((m) => ({ default: m.ProductQuickViewModal }))
);
const LiveSearchModal = lazy(() =>
  import('./LiveSearchModal').then((m) => ({ default: m.LiveSearchModal }))
);

const CORE_NAV_LINKS = [
  { to: '/', label: 'Home' },
  { to: '/reviews', label: 'Reviews' },
  { to: '/blog', label: 'Blog' },
  { to: '/about', label: 'About' },
];

function BrandWordmark({ brandName }: { brandName: string }) {
  if (!brandName || brandName.toLowerCase() === 'softlifepicks') {
    return (
      <span>
        SoftLife<span className="italic text-[#A56572]">Picks</span>
      </span>
    );
  }
  return <span>{brandName}</span>;
}

export function PublicLayout({ children }: { children: React.ReactNode }) {
  const { categories, globalSettings, homepageSettings } = useSiteData();
  const { items: wishlistItems, drawerOpen, openDrawer } = useWishlist();
  const { activeProduct } = useQuickView();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [hasOpenedSearch, setHasOpenedSearch] = useState(false);
  const [hasOpenedWishlist, setHasOpenedWishlist] = useState(false);
  const [hasOpenedQuickView, setHasOpenedQuickView] = useState(false);
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const [moreNavOpen, setMoreNavOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const location = useLocation();

  useEffect(() => {
    if (searchOpen && !hasOpenedSearch) setHasOpenedSearch(true);
  }, [searchOpen, hasOpenedSearch]);

  useEffect(() => {
    if (drawerOpen && !hasOpenedWishlist) setHasOpenedWishlist(true);
  }, [drawerOpen, hasOpenedWishlist]);

  useEffect(() => {
    if (activeProduct && !hasOpenedQuickView) setHasOpenedQuickView(true);
  }, [activeProduct, hasOpenedQuickView]);

  useEffect(() => {
    let ticking = false;
    const update = () => {
      ticking = false;
      const next = window.scrollY > 24;
      setScrolled((prev) => (prev === next ? prev : next));
    };
    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      window.requestAnimationFrame(update);
    };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    setMobileMenuOpen(false);
    setSearchOpen(false);
    setMoreNavOpen(false);
  }, [location.pathname]);

  // Global Cmd/Ctrl+K and '/' keyboard shortcuts for instant search
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const isEditable =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT' ||
        Boolean(target?.isContentEditable);

      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setSearchOpen((prev) => !prev);
      } else if (event.key === '/' && !isEditable && !event.metaKey && !event.ctrlKey && !event.altKey) {
        event.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const topCategories = useMemo(
    () => categories.filter((c) => !c.parentSlug).sort((a, b) => a.sortOrder - b.sortOrder),
    [categories]
  );

  const primaryCategories = useMemo(() => topCategories.slice(0, 5), [topCategories]);
  const overflowCategories = useMemo(() => topCategories.slice(5), [topCategories]);

  const desktopNavLinks = useMemo(() => {
    const catLinks = primaryCategories.map((c) => ({ to: `/${c.slug}`, label: c.name }));
    return [
      CORE_NAV_LINKS[0],
      ...catLinks,
      CORE_NAV_LINKS[1],
      CORE_NAV_LINKS[2],
      CORE_NAV_LINKS[3],
    ];
  }, [primaryCategories]);

  const navLinks = useMemo(() => {
    const catLinks = topCategories.map((c) => ({ to: `/${c.slug}`, label: c.name }));
    return [
      CORE_NAV_LINKS[0],
      ...catLinks,
      CORE_NAV_LINKS[1],
      CORE_NAV_LINKS[2],
      CORE_NAV_LINKS[3],
    ];
  }, [topCategories]);

  const handleLogoClick = () => {
    setMobileMenuOpen(false);
    if (location.pathname === '/') {
      smoothScrollToTop();
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#FCF9F4] text-[#34312F]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[120] focus:px-4 focus:py-2 focus:rounded-full focus:bg-[#34312F] focus:text-white focus:text-sm focus:font-medium focus:shadow-lg"
      >
        Skip to main content
      </a>
      {homepageSettings.promoBannerEnabled && !bannerDismissed && homepageSettings.promoBannerText && (
        <div className="bg-[#F4ECE7] text-[#34312F] text-xs py-2 px-4 flex items-center justify-center relative border-b border-[#E8DDD4]">
          <span className="truncate max-w-2xl text-center">{homepageSettings.promoBannerText}</span>
          <button
            type="button"
            onClick={() => setBannerDismissed(true)}
            aria-label="Dismiss announcement"
            className="absolute right-4 p-1 text-[#6B645E] hover:text-[#34312F] cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <header
        className={`sticky top-0 z-40 transition-[background-color,border-color,box-shadow] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          scrolled || searchOpen || mobileMenuOpen
            ? 'bg-[#FCF9F4] border-b border-[#EAE1D6] matte-shadow-xs'
            : 'bg-transparent border-b border-transparent'
        }`}
      >
        <div className="max-w-6xl mx-auto px-5 sm:px-8 h-16 flex items-center justify-between gap-8">
          {/* Brand Wordmark */}
          <Link
            to="/"
            onClick={handleLogoClick}
            className="font-serif text-2xl sm:text-[1.7rem] font-semibold tracking-tight text-[#34312F] whitespace-nowrap shrink-0 flex items-center gap-2.5"
          >
            {globalSettings.logoUrl ? (() => {
              const logoAttrs = buildResponsiveImageAttrs(globalSettings.logoUrl, '160px', [160, 320]);
              return (
                <img
                  src={logoAttrs.src}
                  srcSet={logoAttrs.srcSet}
                  sizes={logoAttrs.sizes}
                  alt={globalSettings.brandName}
                  decoding="async"
                  className="h-8 w-auto object-contain"
                  referrerPolicy="no-referrer"
                />
              );
            })() : null}
            <BrandWordmark brandName={globalSettings.brandName} />
          </Link>

          {/* Desktop Navigation */}
          <nav
            className="hidden md:flex items-center gap-6 text-sm font-medium text-[#5E5751]"
            aria-label="Main navigation"
          >
            {desktopNavLinks.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                onMouseEnter={() => prefetchRoute(item.to)}
                onFocus={() => prefetchRoute(item.to)}
                onTouchStart={() => prefetchRoute(item.to)}
                className={({ isActive }) =>
                  `nav-link-underline whitespace-nowrap shrink-0 py-1.5 transition-colors ${
                    isActive
                      ? 'text-[#34312F]'
                      : 'hover:text-[#34312F]'
                  }`
                }
              >
                {item.label}
              </NavLink>
            ))}
            {overflowCategories.length > 0 && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setMoreNavOpen((v) => !v)}
                  aria-expanded={moreNavOpen}
                  aria-haspopup="menu"
                  className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 py-1.5 text-[#5E5751] hover:text-[#34312F] transition-colors cursor-pointer"
                >
                  <span>More</span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 transition-transform duration-200 ${moreNavOpen ? 'rotate-180' : ''}`}
                    aria-hidden="true"
                  />
                </button>
                {moreNavOpen && (
                  <div
                    role="menu"
                    className="dropdown-panel-transition absolute left-0 top-full mt-2 min-w-[180px] rounded-2xl bg-[#FFFDFA] border border-[#E8DDD4] py-2 matte-shadow-sm z-50"
                  >
                    {overflowCategories.map((cat) => (
                      <NavLink
                        key={cat.id}
                        role="menuitem"
                        to={`/${cat.slug}`}
                        onMouseEnter={() => prefetchRoute(`/${cat.slug}`)}
                        onFocus={() => prefetchRoute(`/${cat.slug}`)}
                        onClick={() => setMoreNavOpen(false)}
                        className={({ isActive }) =>
                          `block px-4 py-2 text-sm transition-colors ${
                            isActive
                              ? 'bg-[#F4E8E5] text-[#34312F] font-medium'
                              : 'text-[#5E5751] hover:bg-[#FAF7F4] hover:text-[#34312F]'
                          }`
                        }
                      >
                        {cat.name}
                      </NavLink>
                    ))}
                  </div>
                )}
              </div>
            )}
          </nav>

          {/* Wishlist + Search + Mobile Menu */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={openDrawer}
              aria-label={`Open wishlist (${wishlistItems.length} saved)`}
              className="relative px-3 py-2 rounded-full text-[#34312F] hover:bg-[#F8F4F0] transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-2 text-sm cursor-pointer"
            >
              <Bookmark
                className={`w-4 h-4 text-[#A56572] ${wishlistItems.length > 0 ? 'fill-current' : ''}`}
                strokeWidth={1.75}
              />
              <span className="hidden lg:inline">Wishlist</span>
              {wishlistItems.length > 0 && (
                <span className="min-w-[1.15rem] h-[1.15rem] px-1 rounded-full bg-[#A56572] text-white text-[10px] font-semibold inline-flex items-center justify-center tabular-nums leading-none">
                  {wishlistItems.length}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              aria-label="Search reviews and products"
              aria-keyshortcuts="Control+k Meta+k /"
              className="px-3 sm:px-3.5 py-2 rounded-full text-[#34312F] hover:bg-[#F8F4F0] transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-2 text-sm cursor-pointer"
            >
              <Search className="w-4 h-4 text-[#A56572]" strokeWidth={1.75} />
              <span className="hidden lg:inline">Search</span>
              <kbd className="hidden xl:inline-flex items-center px-1.5 py-0.5 rounded bg-[#F8F4F0] border border-[#E7DFD7] text-[10px] font-sans font-medium text-[#7B736C] leading-none">
                ⌘K
              </kbd>
            </button>

            <ThemeToggleButton />

            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label={mobileMenuOpen ? 'Close menu' : 'Open menu'}
              className="md:hidden p-2.5 rounded-full text-[#34312F] hover:bg-[#F8F4F0] transition-colors cursor-pointer"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Mobile Drawer (smooth open & close) */}
        <div
          aria-hidden={!mobileMenuOpen}
          className={`md:hidden grid transition-[grid-template-rows,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
            mobileMenuOpen ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0 pointer-events-none'
          }`}
        >
          <div className="overflow-hidden">
            <nav
              className="border-t border-[#EFE8E1] bg-[#FFFDFC] px-5 py-4 space-y-1 max-h-[75vh] overflow-y-auto overscroll-contain"
              aria-label="Mobile navigation"
            >
              {navLinks.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.to === '/'}
                  tabIndex={mobileMenuOpen ? 0 : -1}
                  onMouseEnter={() => prefetchRoute(item.to)}
                  onFocus={() => prefetchRoute(item.to)}
                  onTouchStart={() => prefetchRoute(item.to)}
                  onClick={() => setMobileMenuOpen(false)}
                  className={({ isActive }) =>
                    `block px-4 py-2.5 rounded-full text-sm font-medium transition-colors ${
                      isActive ? 'bg-[#F4E8E5] text-[#34312F]' : 'text-[#5E5751] hover:bg-[#F8F4F0]'
                    }`
                  }
                >
                  {item.label}
                </NavLink>
              ))}
              <div className="pt-2 border-t border-[#EFE8E1] mt-2 space-y-1">
                <Link
                  to="/authors"
                  tabIndex={mobileMenuOpen ? 0 : -1}
                  onClick={() => setMobileMenuOpen(false)}
                  className="block px-4 py-2.5 rounded-full text-sm text-[#5E5751] hover:bg-[#F8F4F0] transition-colors"
                >
                  Authors
                </Link>
                <Link
                  to="/contact"
                  tabIndex={mobileMenuOpen ? 0 : -1}
                  onClick={() => setMobileMenuOpen(false)}
                  className="block px-4 py-2.5 rounded-full text-sm text-[#5E5751] hover:bg-[#F8F4F0] transition-colors"
                >
                  Contact
                </Link>
              </div>
            </nav>
          </div>
        </div>
      </header>

      <main id="main-content" tabIndex={-1} key={location.pathname} className="flex-1 page-transition focus:outline-none">
        {children}
      </main>

      <AdSlot
        placement="global-footer"
        containerClassName="max-w-6xl mx-auto px-5 sm:px-8 pt-10"
      />

      <footer className="bg-[#F4ECE7] border-t border-[#E8DDD4] mt-20">
        <div className="max-w-6xl mx-auto px-5 sm:px-8 py-14">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-10 pb-12 border-b border-[#E7DFD7]">
            <div className="md:col-span-5">
              <Link to="/" className="font-serif text-2xl font-semibold text-[#34312F]">
                <BrandWordmark brandName={globalSettings.brandName} />
              </Link>
              <p className="mt-2 text-xs text-[#A56572] font-medium">{globalSettings.tagline}</p>
              <p className="mt-4 text-sm text-[#5E5751] leading-relaxed max-w-md">
                {globalSettings.footerDescription}
              </p>
            </div>

            <div className="md:col-span-2">
              <h2 className="font-sans text-xs font-semibold uppercase tracking-widest text-[#7B736C] mb-4">
                Explore
              </h2>
              <ul className="space-y-2.5 text-sm text-[#4A4643]">
                <li>
                  <Link to="/" className="hover:text-[#A56572] transition-colors">
                    Home
                  </Link>
                </li>
                <li>
                  <Link
                    to="/blog"
                    onMouseEnter={() => prefetchRoute('/blog')}
                    onFocus={() => prefetchRoute('/blog')}
                    className="hover:text-[#A56572] transition-colors"
                  >
                    Editorial Blog
                  </Link>
                </li>
                <li>
                  <Link
                    to="/reviews"
                    onMouseEnter={() => prefetchRoute('/reviews')}
                    onFocus={() => prefetchRoute('/reviews')}
                    className="hover:text-[#A56572] transition-colors"
                  >
                    All Reviews
                  </Link>
                </li>
                <li>
                  <Link
                    to="/authors"
                    onMouseEnter={() => prefetchRoute('/authors')}
                    onFocus={() => prefetchRoute('/authors')}
                    className="hover:text-[#A56572] transition-colors"
                  >
                    Authors
                  </Link>
                </li>
                <li>
                  <Link
                    to="/about"
                    onMouseEnter={() => prefetchRoute('/about')}
                    onFocus={() => prefetchRoute('/about')}
                    className="hover:text-[#A56572] transition-colors"
                  >
                    About Us
                  </Link>
                </li>
                <li>
                  <Link
                    to="/contact"
                    onMouseEnter={() => prefetchRoute('/contact')}
                    onFocus={() => prefetchRoute('/contact')}
                    className="hover:text-[#A56572] transition-colors"
                  >
                    Contact
                  </Link>
                </li>
              </ul>
            </div>

            <div className="md:col-span-2">
              <h2 className="font-sans text-xs font-semibold uppercase tracking-widest text-[#7B736C] mb-4">
                Categories
              </h2>
              <ul className="space-y-2.5 text-sm text-[#4A4643]">
                {topCategories.slice(0, 5).map((cat) => (
                  <li key={cat.id}>
                    <Link
                      to={`/${cat.slug}`}
                      onMouseEnter={() => prefetchRoute(`/${cat.slug}`)}
                      onFocus={() => prefetchRoute(`/${cat.slug}`)}
                      className="hover:text-[#A56572] transition-colors"
                    >
                      {cat.name}
                    </Link>
                  </li>
                ))}
                <li>
                  <Link
                    to="/search"
                    onMouseEnter={() => prefetchRoute('/search')}
                    onFocus={() => prefetchRoute('/search')}
                    className="hover:text-[#A56572] transition-colors"
                  >
                    Search Picks
                  </Link>
                </li>
              </ul>
            </div>

            <div className="md:col-span-3">
              <h2 className="font-sans text-xs font-semibold uppercase tracking-widest text-[#7B736C] mb-4">
                Connect &amp; Legal
              </h2>
              <ul className="space-y-2.5 text-sm text-[#4A4643]">
                <li>
                  <a
                    href={`mailto:${globalSettings.contactEmail}`}
                    className="hover:text-[#A56572] transition-colors"
                  >
                    {globalSettings.contactEmail}
                  </a>
                </li>
                <li className="text-xs text-[#7B736C]">{globalSettings.contactLocation}</li>
                <li className="pt-1 flex items-center gap-4 text-xs font-medium text-[#6B5A4C]">
                  {globalSettings.socialInstagram && (
                    <a
                      href={globalSettings.socialInstagram}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="hover:text-[#A56572] transition-colors"
                    >
                      Instagram
                    </a>
                  )}
                  {globalSettings.socialPinterest && (
                    <a
                      href={globalSettings.socialPinterest}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="hover:text-[#A56572] transition-colors"
                    >
                      Pinterest
                    </a>
                  )}
                  {globalSettings.socialTiktok && (
                    <a
                      href={globalSettings.socialTiktok}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="hover:text-[#A56572] transition-colors"
                    >
                      TikTok
                    </a>
                  )}
                </li>
              </ul>
              <p className="mt-4 text-xs text-[#7B736C] leading-relaxed">
                This post contains affiliate links. If you buy through them, we may earn a small commission at no extra cost to you. We only recommend products we truly love.{' '}
                <Link
                  to="/affiliate-disclosure"
                  className="underline underline-offset-2 hover:text-[#A56572] transition-colors"
                >
                  Learn more
                </Link>
              </p>
            </div>
          </div>

          <div className="pt-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-[#7B736C]">
            <p>
              © {new Date().getFullYear()} {globalSettings.brandName}. All rights reserved.
            </p>
            <div className="flex flex-wrap items-center gap-5">
              <Link to="/affiliate-disclosure" className="hover:text-[#34312F]">
                Affiliate Disclosure
              </Link>
              <Link to="/privacy-policy" className="hover:text-[#34312F]">
                Privacy Policy
              </Link>
              <Link to="/terms-and-conditions" className="hover:text-[#34312F]">
                Terms &amp; Conditions
              </Link>
              <a href="/sitemap.xml" className="hover:text-[#34312F]">
                Sitemap
              </a>
            </div>
          </div>
        </div>
      </footer>

      <Suspense fallback={null}>
        {hasOpenedSearch && (
          <LiveSearchModal isOpen={searchOpen} onClose={() => setSearchOpen(false)} />
        )}
        {hasOpenedWishlist && <WishlistDrawer />}
        {hasOpenedQuickView && <ProductQuickViewModal />}
      </Suspense>
      <ScrollToTopButton />
    </div>
  );
}
