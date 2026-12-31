import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { MouseEvent as ReactMouseEvent } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Eye, Lock } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useSiteData } from '../context/SiteDataContext';
import { useAds } from '../context/AdContext';
import {
  fetchLandingPageBySlug,
  lookupLandingRedirectTarget,
  readCachedLandingPage,
  readSsrInjectedLandingPage,
  recordLandingPageAbConversion,
  recordLandingPageAbView,
  recordLandingPageHeatmapClick,
  resolveLandingVariantForVisitor,
} from '../lib/landingPageService';
import { buildVariantPageSnapshot } from '../lib/landingPageAbMath';
import { captureLandingUtmParams } from '../lib/utmTracking';
import { LandingPageRenderer } from '../components/landing/LandingPageRenderer';
import type {
  LandingHeatmapTargetKind,
  LandingPage,
  LandingVariantKey,
} from '../types/landingPage';

const PublicLayout = lazy(() =>
  import('../components/PublicLayout').then((m) => ({ default: m.PublicLayout }))
);

function readInitialLandingPage(slug: string): LandingPage | null {
  return readSsrInjectedLandingPage(slug) || readCachedLandingPage(slug);
}

export function LandingPageView() {
  const { slug = '' } = useParams<{ slug: string }>();
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { role, authReady } = useAuth();
  const { ensureCatalogLoaded } = useSiteData();
  const { ensureAdsLoaded } = useAds();
  const trackWrapperRef = useRef<HTMLDivElement | null>(null);

  const utmParams = useMemo(
    () => captureLandingUtmParams(slug, location.search),
    [slug, location.search]
  );

  const initialPage = useMemo(() => readInitialLandingPage(slug), [slug]);
  const [page, setPage] = useState<LandingPage | null>(initialPage);
  const [loading, setLoading] = useState(!initialPage);
  const [assignedVariant, setAssignedVariant] = useState<LandingVariantKey>(() => {
    if (!initialPage) return 'A';
    return resolveLandingVariantForVisitor(initialPage, null).variant;
  });
  const [shouldTrackStats, setShouldTrackStats] = useState(false);
  const [shouldTrackHeatmap, setShouldTrackHeatmap] = useState(false);
  const trackedKeyRef = useRef<string>('');
  const retriedAsStaffRef = useRef<string>('');

  const isStaff = role === 'super_admin' || role === 'editor';
  const variantParam = searchParams.get('variant');

  // 1) Fetch landing page IMMEDIATELY on mount without blocking on Firebase Auth.
  // If no page exists at this slug, check for an automatic old-slug redirect (preserving UTM params).
  useEffect(() => {
    let active = true;
    const hydrated = readInitialLandingPage(slug);
    if (hydrated) {
      setPage(hydrated);
      setLoading(false);
      // If hydrated from fresh SSR payload, skip redundant immediate network fetch.
      const fromSsr = readSsrInjectedLandingPage(slug);
      if (fromSsr) {
        return () => {
          active = false;
        };
      }
    } else {
      setPage(null);
      setLoading(true);
    }

    fetchLandingPageBySlug(slug)
      .then(async (result) => {
        if (!active) return;
        if (result) {
          setPage(result);
          setLoading(false);
          return;
        }
        // Only check old-slug redirects when the slug itself wasn't found.
        const redirectTarget = await lookupLandingRedirectTarget(slug);
        if (!active) return;
        if (redirectTarget) {
          const nextPath =
            location.search && !redirectTarget.includes('?')
              ? `${redirectTarget}${location.search}`
              : redirectTarget;
          if (nextPath !== `${location.pathname}${location.search}`) {
            navigate(nextPath, { replace: true });
            return;
          }
        }
        setPage(null);
        setLoading(false);
      })
      .catch(() => {
        if (!active) return;
        if (!hydrated) {
          setPage(null);
        }
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [slug, location.pathname, location.search, navigate]);

  // 2) Once authReady resolves, retry ONCE if initial unauthenticated read returned null
  // and the visitor is actually a signed-in admin/editor previewing a draft.
  useEffect(() => {
    if (!authReady || !isStaff || loading || page) return;
    if (retriedAsStaffRef.current === slug) return;
    retriedAsStaffRef.current = slug;
    let active = true;
    setLoading(true);
    fetchLandingPageBySlug(slug)
      .then((result) => {
        if (!active) return;
        setPage(result);
        setLoading(false);
      })
      .catch(() => {
        if (!active) return;
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [authReady, isStaff, loading, page, slug]);

  // 3) Resolve A/B variant and fire non-blocking tracking once auth state is known
  // so staff visits never pollute public campaign metrics.
  useEffect(() => {
    if (!page) return;
    const resolved = resolveLandingVariantForVisitor(
      page,
      authReady && isStaff ? variantParam : null
    );
    setAssignedVariant(resolved.variant);

    if (!authReady) return;
    const canTrackLive = page.status === 'published' && !isStaff && !variantParam;
    setShouldTrackStats(canTrackLive);
    setShouldTrackHeatmap(canTrackLive && resolved.shouldTrack);

    if (canTrackLive) {
      const trackKey = `${page.slug}:${resolved.variant}`;
      if (trackedKeyRef.current !== trackKey) {
        trackedKeyRef.current = trackKey;
        void recordLandingPageAbView(page.slug, resolved.variant);
      }
    }
  }, [page, authReady, isStaff, variantParam]);

  // 4) Load main site catalog/ads only when this landing page explicitly enables site chrome.
  useEffect(() => {
    if (page && !page.hideSiteChrome) {
      ensureCatalogLoaded();
      ensureAdsLoaded();
    }
  }, [page, ensureCatalogLoaded, ensureAdsLoaded]);

  const effectivePage = useMemo(() => {
    if (!page) return null;
    return buildVariantPageSnapshot(page, assignedVariant);
  }, [page, assignedVariant]);

  const handleConversionClick = useCallback(() => {
    if (!page || !shouldTrackStats) return;
    void recordLandingPageAbConversion(page.slug, assignedVariant);
  }, [page, shouldTrackStats, assignedVariant]);

  const handleHeatmapClickCapture = useCallback(
    (e: ReactMouseEvent<HTMLDivElement>) => {
      if (!page || page.status !== 'published' || isStaff || variantParam) return;
      if (!shouldTrackHeatmap) return;
      const wrapper = trackWrapperRef.current;
      const target = e.target as HTMLElement | null;
      if (!wrapper || !target) return;

      const wrapRect = wrapper.getBoundingClientRect();
      if (wrapRect.width <= 0 || wrapRect.height <= 0) return;

      const xPct = ((e.clientX - wrapRect.left) / wrapRect.width) * 100;
      const yPct = ((e.clientY - wrapRect.top) / Math.max(wrapRect.height, wrapper.scrollHeight)) * 100;

      const blockEl = target.closest<HTMLElement>('[data-lp-block-id]');
      const blockId = blockEl?.dataset.lpBlockId || '';
      const blockType = blockEl?.dataset.lpBlockType || 'other';
      let blockX = xPct;
      let blockY = yPct;
      if (blockEl) {
        const bRect = blockEl.getBoundingClientRect();
        if (bRect.width > 0 && bRect.height > 0) {
          blockX = ((e.clientX - bRect.left) / bRect.width) * 100;
          blockY = ((e.clientY - bRect.top) / bRect.height) * 100;
        }
      }

      const ctaEl = target.closest<HTMLElement>('[data-lp-target="cta"]');
      const linkOrBtnEl = target.closest<HTMLElement>('a, button');
      const imgEl = target.closest<HTMLImageElement>('img');

      let targetKind: LandingHeatmapTargetKind = 'content';
      let targetLabel = '';

      if (ctaEl) {
        targetKind = 'cta';
        targetLabel = ctaEl.dataset.lpLabel || ctaEl.textContent || '';
      } else if (linkOrBtnEl) {
        targetKind = 'link';
        targetLabel = linkOrBtnEl.textContent || linkOrBtnEl.getAttribute('aria-label') || '';
      } else if (imgEl) {
        targetKind = 'image';
        targetLabel = imgEl.alt || 'Image';
      } else if (blockEl) {
        targetKind = 'content';
        targetLabel = blockType.replace('-', ' ');
      }

      const device = typeof window !== 'undefined' && window.innerWidth < 768 ? 'mobile' : 'desktop';

      void recordLandingPageHeatmapClick({
        slug: page.slug,
        variant: assignedVariant,
        xPct,
        yPct,
        blockId,
        blockType,
        blockX,
        blockY,
        targetKind,
        targetLabel,
        device,
      });
    },
    [page, isStaff, variantParam, shouldTrackHeatmap, assignedVariant]
  );

  // Ensure every direct-link landing page is strictly excluded from search engine indexing
  useEffect(() => {
    const prevTitle = document.title;
    let robotsMeta = document.querySelector<HTMLMetaElement>('meta[name="robots"]');
    const createdRobots = !robotsMeta;
    const prevRobots = robotsMeta?.content || '';
    if (!robotsMeta) {
      robotsMeta = document.createElement('meta');
      robotsMeta.name = 'robots';
      document.head.appendChild(robotsMeta);
    }
    robotsMeta.content = 'noindex, nofollow';

    let descMeta = document.querySelector<HTMLMetaElement>('meta[name="description"]');
    const createdDesc = !descMeta;
    const prevDesc = descMeta?.content || '';

    if (page) {
      document.title = page.title;
      if (page.metaDescription) {
        if (!descMeta) {
          descMeta = document.createElement('meta');
          descMeta.name = 'description';
          document.head.appendChild(descMeta);
        }
        descMeta.content = page.metaDescription;
      }
    }

    return () => {
      document.title = prevTitle;
      if (robotsMeta) {
        if (createdRobots) robotsMeta.remove();
        else robotsMeta.content = prevRobots;
      }
      if (descMeta) {
        if (createdDesc) descMeta.remove();
        else descMeta.content = prevDesc;
      }
    };
  }, [page]);

  if (loading) {
    return (
      <div
        className="min-h-screen bg-[#FAF7F4] flex items-center justify-center"
        role="status"
        aria-label="Loading page"
      >
        <div className="w-7 h-7 rounded-full border-2 border-[#E8DDD4] border-t-[#A56572] animate-spin" />
      </div>
    );
  }

  if (!page || !effectivePage) {
    return (
      <div className="min-h-screen bg-[#FAF7F4] flex items-center justify-center px-6">
        <div className="max-w-md w-full bg-white border border-[#EAE1D8] rounded-2xl p-8 text-center shadow-sm">
          <div className="w-11 h-11 rounded-full bg-[#F4ECE6] text-[#A56572] flex items-center justify-center mx-auto mb-4">
            <Lock className="w-5 h-5" />
          </div>
          <h1 className="font-serif text-2xl font-semibold text-[#34312F]">
            Page Unavailable
          </h1>
          <p className="text-sm text-[#6E665F] mt-2 leading-relaxed">
            This campaign link may have expired, moved, or not been published yet.
          </p>
        </div>
      </div>
    );
  }

  const isDraftPreview = page.status === 'draft';
  const showStaffBar = isStaff && (isDraftPreview || Boolean(variantParam));

  return (
    <div className="min-h-screen flex flex-col">
      {showStaffBar && (
        <div className="sticky top-0 z-50 bg-[#34312F] text-[#FAF7F4] px-4 py-2 text-xs flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2 font-medium">
            <Eye className="w-3.5 h-3.5 text-[#E3B7C0]" />
            {isDraftPreview
              ? `Draft Preview (Variation ${assignedVariant}) — only visible to signed-in admins and editors until published.`
              : `Staff Preview: Variation ${assignedVariant} (tracking paused for preview visits).`}
          </span>
          <div className="flex items-center gap-3">
            {page.abTest && (
              <div className="inline-flex items-center gap-1.5">
                <Link
                  to={`/lp/${page.slug}?variant=A`}
                  className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                    assignedVariant === 'A'
                      ? 'bg-[#A56572] text-white'
                      : 'bg-white/10 text-[#FAF7F4] hover:bg-white/20'
                  }`}
                >
                  View A
                </Link>
                <Link
                  to={`/lp/${page.slug}?variant=B`}
                  className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                    assignedVariant === 'B'
                      ? 'bg-[#A56572] text-white'
                      : 'bg-white/10 text-[#FAF7F4] hover:bg-white/20'
                  }`}
                >
                  View B
                </Link>
              </div>
            )}
            <Link
              to="/admin/landing-pages"
              className="underline underline-offset-2 text-[#F3D5DB] hover:text-white"
            >
              Back to Landing Pages
            </Link>
          </div>
        </div>
      )}

      {page.hideSiteChrome ? (
        <div
          ref={trackWrapperRef}
          onClickCapture={handleHeatmapClickCapture}
          className="flex-1"
        >
          <LandingPageRenderer
            page={effectivePage}
            variantTag={page.abTest?.enabled ? assignedVariant : undefined}
            utmParams={utmParams}
            onConversionClick={handleConversionClick}
          />
        </div>
      ) : (
        <Suspense
          fallback={
            <div
              className="min-h-screen bg-[#FAF7F4] flex items-center justify-center"
              role="status"
              aria-label="Loading page"
            >
              <div className="w-7 h-7 rounded-full border-2 border-[#E8DDD4] border-t-[#A56572] animate-spin" />
            </div>
          }
        >
          <PublicLayout>
            <div
              ref={trackWrapperRef}
              onClickCapture={handleHeatmapClickCapture}
            >
              <LandingPageRenderer
                page={effectivePage}
                variantTag={page.abTest?.enabled ? assignedVariant : undefined}
                utmParams={utmParams}
                onConversionClick={handleConversionClick}
              />
            </div>
          </PublicLayout>
        </Suspense>
      )}
    </div>
  );
}
