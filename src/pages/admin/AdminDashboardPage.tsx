import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Database, RefreshCw } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useSiteData } from '../../context/SiteDataContext';
import {
  fetchActivityLogs,
  fetchAdminArticles,
  fetchContactMessages,
  fetchMediaLibrary,
  fetchQaQueueCounts,
  fetchPublicAuthors,
  fetchSubscribers,
  fetchUsersAndAssignments,
  initializeStarterCatalogInFirestore,
  publishDueScheduledArticles,
} from '../../lib/cmsService';
import { isProductReviewArticle } from '../../lib/articleKind';
import { DEFAULT_MEDIA } from '../../lib/defaults';
import { runSeoHealthAudit } from '../../lib/seoHealthAudit';
import {
  isSeoGradeBelowB,
  SeoGradeAlertBanner,
} from '../../components/admin/SeoGradeAlertBanner';
import type {
  ActivityLog,
  Article,
  ArticleStatus,
  CmsUser,
  ContactMessage,
  MediaItem,
  PublicAuthor,
  RoleAssignment,
  Subscriber,
} from '../../types/cms';
import { ADMIN_NAV_ITEMS, AdminShell, type AdminSection } from './AdminShell';
import type { CommentQueueFilter } from './AdminCommentsView';

const AdminDashboardView = lazy(() =>
  import('./AdminDashboardView').then((m) => ({ default: m.AdminDashboardView }))
);
const AdminArticlesView = lazy(() =>
  import('./AdminArticlesView').then((m) => ({ default: m.AdminArticlesView }))
);
const AdminAuthorsView = lazy(() =>
  import('./AdminAuthorsView').then((m) => ({ default: m.AdminAuthorsView }))
);
const AdminProductsView = lazy(() =>
  import('./AdminProductsView').then((m) => ({ default: m.AdminProductsView }))
);
const AdminCategoriesView = lazy(() =>
  import('./AdminCategoriesView').then((m) => ({ default: m.AdminCategoriesView }))
);
const AdminMediaView = lazy(() =>
  import('./AdminMediaView').then((m) => ({ default: m.AdminMediaView }))
);
const AdminHomepageView = lazy(() =>
  import('./AdminHomepageView').then((m) => ({ default: m.AdminHomepageView }))
);
const AdminLandingPagesView = lazy(() =>
  import('./AdminLandingPagesView').then((m) => ({ default: m.AdminLandingPagesView }))
);
const AdminSeoView = lazy(() =>
  import('./AdminSeoView').then((m) => ({ default: m.AdminSeoView }))
);
const AdminAffiliateView = lazy(() =>
  import('./AdminAffiliateView').then((m) => ({ default: m.AdminAffiliateView }))
);
const AdminAdsView = lazy(() =>
  import('./AdminAdsView').then((m) => ({ default: m.AdminAdsView }))
);
const AdminCommentsView = lazy(() =>
  import('./AdminCommentsView').then((m) => ({ default: m.AdminCommentsView }))
);
const AdminAnalyticsView = lazy(() =>
  import('./AdminAnalyticsView').then((m) => ({ default: m.AdminAnalyticsView }))
);
const AdminNewsletterView = lazy(() =>
  import('./AdminNewsletterView').then((m) => ({ default: m.AdminNewsletterView }))
);
const AdminMessagesView = lazy(() =>
  import('./AdminMessagesView').then((m) => ({ default: m.AdminMessagesView }))
);
const AdminSettingsView = lazy(() =>
  import('./AdminSettingsView').then((m) => ({ default: m.AdminSettingsView }))
);
const AdminUsersView = lazy(() =>
  import('./AdminUsersView').then((m) => ({ default: m.AdminUsersView }))
);
const AdminQuickSearchModal = lazy(() =>
  import('../../components/admin/AdminQuickSearchModal').then((m) => ({
    default: m.AdminQuickSearchModal,
  }))
);

function AdminViewFallback() {
  return (
    <div className="min-h-[320px] flex items-center justify-center" role="status" aria-label="Loading section">
      <div className="w-6 h-6 rounded-full border-2 border-[#E8DDD4] border-t-[#A56572] animate-spin" />
    </div>
  );
}

const VALID_SECTIONS = new Set<AdminSection>([
  ...ADMIN_NAV_ITEMS.map((item) => item.id),
  'blog-categories',
]);

function parseSectionFromPath(pathname: string): AdminSection {
  const match = pathname.replace(/\/+$/, '').match(/^\/admin\/([^/]+)$/);
  if (match && VALID_SECTIONS.has(match[1] as AdminSection)) {
    return match[1] as AdminSection;
  }
  return 'dashboard';
}

export function AdminDashboardPage() {
  const { cmsUser, role, isAuthorizedTeamMember, authReady } = useAuth();
  const {
    categories,
    products,
    affiliateLinks,
    articleStats,
    globalSettings,
    homepageSettings,
    redirects,
    fromFirestore,
    refreshCatalog,
  } = useSiteData();
  const location = useLocation();
  const navigate = useNavigate();

  const rawSection = parseSectionFromPath(location.pathname);
  const section: AdminSection = useMemo(() => {
    if (!role) return 'dashboard';
    const lookupId: AdminSection = rawSection === 'blog-categories' ? 'categories' : rawSection;
    const meta = ADMIN_NAV_ITEMS.find((item) => item.id === lookupId);
    if (!meta || !meta.roles.includes(role)) return 'dashboard';
    return rawSection;
  }, [rawSection, role]);

  const setSection = useCallback(
    (next: AdminSection) => {
      const targetPath = next === 'dashboard' ? '/admin' : `/admin/${next}`;
      if (location.pathname !== targetPath) {
        navigate(targetPath);
      }
    },
    [location.pathname, navigate]
  );

  useEffect(() => {
    if (!authReady || !role) return;
    if (rawSection !== section && location.pathname !== '/admin') {
      navigate('/admin', { replace: true });
    }
  }, [authReady, role, rawSection, section, location.pathname, navigate]);

  const [selectedArticleId, setSelectedArticleId] = useState<string | null>(null);
  const [createTarget, setCreateTarget] = useState<
    'reviews' | 'blog' | 'products' | 'categories' | 'blog-categories' | null
  >(null);
  const [initialStatusFilter, setInitialStatusFilter] = useState<ArticleStatus | undefined>(undefined);
  const [initialCommentFilter, setInitialCommentFilter] = useState<CommentQueueFilter | undefined>(undefined);
  const [initialMessageFilter, setInitialMessageFilter] = useState<'unread' | undefined>(undefined);
  const [affiliateInitialView, setAffiliateInitialView] = useState<
    'breakdown' | 'calculator' | 'health' | 'headscan' | 'links' | undefined
  >(undefined);
  const [quickSearchOpen, setQuickSearchOpen] = useState(false);

  const [adminArticles, setAdminArticles] = useState<Article[]>([]);
  const [mediaItems, setMediaItems] = useState<MediaItem[]>(DEFAULT_MEDIA);
  const [subscribers, setSubscribers] = useState<Subscriber[]>([]);
  const [messages, setMessages] = useState<ContactMessage[]>([]);
  const [pendingCommentsCount, setPendingCommentsCount] = useState(0);
  const [openQuestionsCount, setOpenQuestionsCount] = useState(0);
  const [activityLogs, setActivityLogs] = useState<ActivityLog[]>([]);
  const [users, setUsers] = useState<CmsUser[]>([]);
  const [publicAuthors, setPublicAuthors] = useState<PublicAuthor[]>([]);
  const [assignments, setAssignments] = useState<RoleAssignment[]>([]);
  const [adminError, setAdminError] = useState<string | null>(null);
  const [initialLoading, setInitialLoading] = useState(true);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [syncingStarter, setSyncingStarter] = useState(false);

  const [dismissedSeoGradeKey, setDismissedSeoGradeKey] = useState<string | null>(null);

  const unreadMessagesCount = useMemo(
    () => messages.filter((m) => !m.read).length,
    [messages]
  );

  const seoAuditFingerprint = useMemo(() => {
    const latestArtTs = adminArticles.reduce((max, a) => {
      const ts = typeof a.updatedAt === 'string' ? a.updatedAt : '';
      return ts > max ? ts : max;
    }, '');
    return `${adminArticles.length}:${products.length}:${categories.length}:${publicAuthors.length}:${redirects.length}:${latestArtTs}:${globalSettings.seoDefaultTitle || ''}:${globalSettings.seoDefaultDescription || ''}`;
  }, [
    adminArticles,
    products.length,
    categories.length,
    publicAuthors.length,
    redirects.length,
    globalSettings.seoDefaultTitle,
    globalSettings.seoDefaultDescription,
  ]);

  const [seoGradeSummary, setSeoGradeSummary] = useState<ReturnType<typeof runSeoHealthAudit>['gradeSummary'] | null>(null);

  useEffect(() => {
    if (initialLoading || (role !== 'super_admin' && role !== 'editor')) {
      setSeoGradeSummary(null);
      return;
    }
    if (adminArticles.length === 0 && products.length === 0 && categories.length === 0) {
      setSeoGradeSummary(null);
      return;
    }

    const cacheKey = `slp_seo_grade_cache_v1:${seoAuditFingerprint}`;
    try {
      const cached = window.sessionStorage.getItem(cacheKey);
      if (cached) {
        setSeoGradeSummary(JSON.parse(cached));
        return;
      }
    } catch {
      // ignore storage errors
    }

    const runAudit = () => {
      const summary = runSeoHealthAudit({
        globalSettings,
        articles: adminArticles,
        categories,
        products,
        authors: publicAuthors,
        redirects,
      }).gradeSummary;
      setSeoGradeSummary(summary);
      try {
        window.sessionStorage.setItem(cacheKey, JSON.stringify(summary));
      } catch {
        // ignore quota errors
      }
    };

    const w = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof w.requestIdleCallback === 'function') {
      const id = w.requestIdleCallback(runAudit, { timeout: 2200 });
      return () => w.cancelIdleCallback?.(id);
    }
    const timer = window.setTimeout(runAudit, 900);
    return () => window.clearTimeout(timer);
  }, [
    initialLoading,
    role,
    seoAuditFingerprint,
    globalSettings,
    adminArticles,
    categories,
    products,
    publicAuthors,
    redirects,
  ]);

  const seoAlertKey = seoGradeSummary
    ? `${seoGradeSummary.grade}:${seoGradeSummary.score}`
    : null;
  const showSeoAlertBanner =
    Boolean(seoGradeSummary) &&
    Boolean(seoAlertKey) &&
    section !== 'seo' &&
    isSeoGradeBelowB(seoGradeSummary!) &&
    dismissedSeoGradeKey !== seoAlertKey;

  const loadAdminData = useCallback(async () => {
    if (!authReady || !isAuthorizedTeamMember || !cmsUser || !role) return;
    setAdminError(null);

    try {
      const [arts, media, logs, authors] = await Promise.all([
        fetchAdminArticles(role, cmsUser.uid),
        fetchMediaLibrary(),
        fetchActivityLogs(),
        fetchPublicAuthors(),
      ]);

      let finalArticles = arts;
      const publishedScheduled = await publishDueScheduledArticles(arts, role);
      if (publishedScheduled > 0) {
        finalArticles = await fetchAdminArticles(role, cmsUser.uid);
        await refreshCatalog();
      }

      setAdminArticles(finalArticles);
      setMediaItems(media.length > 0 ? media : fromFirestore ? [] : DEFAULT_MEDIA);
      setActivityLogs(logs);
      setPublicAuthors(authors);

      if (role === 'super_admin' || role === 'editor') {
        const qaCounts = await fetchQaQueueCounts();
        setPendingCommentsCount(qaCounts.pendingCount);
        setOpenQuestionsCount(qaCounts.openQuestionsCount);
      }

      if (role === 'super_admin') {
        const [subs, msgs, userBundle] = await Promise.all([
          fetchSubscribers(),
          fetchContactMessages(),
          fetchUsersAndAssignments(),
        ]);
        setSubscribers(subs);
        setMessages(msgs);
        setUsers(userBundle.users);
        setAssignments(userBundle.assignments);
      }

      setLastUpdated(new Date());
    } catch (err) {
      setAdminError(
        err instanceof Error
          ? err.message
          : 'Failed to load some dashboard data from Firestore. Please try refreshing.'
      );
    } finally {
      setInitialLoading(false);
    }
  }, [authReady, cmsUser, fromFirestore, isAuthorizedTeamMember, refreshCatalog, role]);

  useEffect(() => {
    loadAdminData();
  }, [loadAdminData]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setQuickSearchOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleRefreshAll = async () => {
    setRefreshing(true);
    try {
      await Promise.all([refreshCatalog(), loadAdminData()]);
    } finally {
      setRefreshing(false);
    }
  };

  const handleSyncStarterCatalog = async () => {
    setSyncingStarter(true);
    setAdminError(null);
    try {
      await initializeStarterCatalogInFirestore();
      await handleRefreshAll();
    } catch (err) {
      setAdminError(err instanceof Error ? err.message : 'Unable to sync starter catalog.');
    } finally {
      setSyncingStarter(false);
    }
  };

  const handleDashboardNavigate = (
    target: AdminSection,
    opts?: { statusFilter?: ArticleStatus; commentFilter?: CommentQueueFilter; messageFilter?: 'unread' }
  ) => {
    if (opts?.statusFilter) setInitialStatusFilter(opts.statusFilter);
    if (opts?.commentFilter) setInitialCommentFilter(opts.commentFilter);
    if (opts?.messageFilter) setInitialMessageFilter(opts.messageFilter);
    setSection(target);
  };

  const handleDirectCreate = (
    target: 'reviews' | 'blog' | 'products' | 'categories' | 'blog-categories'
  ) => {
    setSelectedArticleId(null);
    setCreateTarget(target);
    setSection(target);
  };

  const handleEditArticle = (articleId: string) => {
    const target = adminArticles.find((a) => a.id === articleId);
    setCreateTarget(null);
    setSelectedArticleId(articleId);
    setSection(target && !isProductReviewArticle(target) ? 'blog' : 'reviews');
  };

  const totalQaAttention = pendingCommentsCount + openQuestionsCount;
  const navBadges: Partial<Record<AdminSection, number>> = {
    ...(role === 'super_admin' && unreadMessagesCount > 0 ? { messages: unreadMessagesCount } : {}),
    ...((role === 'super_admin' || role === 'editor') && totalQaAttention > 0
      ? { comments: totalQaAttention }
      : {}),
  };

  return (
    <>
      <AdminShell
        activeSection={section}
        onSelectSection={setSection}
        navBadges={navBadges}
        onOpenSearch={() => setQuickSearchOpen(true)}
      >
        {showSeoAlertBanner && seoGradeSummary && (
          <SeoGradeAlertBanner
            gradeSummary={seoGradeSummary}
            onOpenSeoAudit={() => setSection('seo')}
            onDismiss={() => setDismissedSeoGradeKey(seoAlertKey)}
          />
        )}

        {adminError && (
          <div className="mb-6 max-w-6xl p-4 bg-[#FDF2F2] border border-[#F1D5D5] rounded-xl flex flex-wrap items-center justify-between gap-3 text-xs text-[#9E3535]">
            <span className="break-all">{adminError}</span>
            <button
              type="button"
              onClick={handleRefreshAll}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-[#E7C6C6] rounded-lg text-[#9E3535] font-medium hover:bg-[#FAF7F4] cursor-pointer shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span>Retry</span>
            </button>
          </div>
        )}

        {!fromFirestore && role === 'super_admin' && section !== 'dashboard' && (
          <div className="mb-6 max-w-6xl bg-[#F4E8E5]/70 border border-[#E2C9C2] rounded-xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-[#4A4643]">
              Starter catalog preview active. Sync starter posts, categories, products, and links to Firestore for full database control.
            </p>
            <button
              type="button"
              disabled={syncingStarter}
              onClick={handleSyncStarterCatalog}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 bg-[#34312F] text-white text-xs font-medium rounded-lg hover:bg-[#4B4643] disabled:opacity-60 cursor-pointer shrink-0"
            >
              <Database className="w-3.5 h-3.5" />
              <span>{syncingStarter ? 'Syncing...' : 'Sync Starter Catalog'}</span>
            </button>
          </div>
        )}

        <Suspense fallback={<AdminViewFallback />}>
        {section === 'dashboard' && role && (
          <AdminDashboardView
            articles={adminArticles}
            products={products}
            categories={categories}
            mediaItems={mediaItems}
            affiliateLinks={affiliateLinks}
            subscribers={subscribers}
            activityLogs={activityLogs}
            unreadMessagesCount={unreadMessagesCount}
            pendingCommentsCount={pendingCommentsCount}
            openQuestionsCount={openQuestionsCount}
            loading={initialLoading}
            lastUpdated={lastUpdated}
            fromFirestore={fromFirestore}
            role={role}
            onNavigate={handleDashboardNavigate}
            onCreate={handleDirectCreate}
            onEditArticle={handleEditArticle}
            onOpenAffiliateHealth={() => {
              setAffiliateInitialView('health');
              setSection('affiliate');
            }}
            onRefresh={handleRefreshAll}
          />
        )}

        {section === 'reviews' && cmsUser && role && (
          <AdminArticlesView
            key="reviews"
            mode="reviews"
            articles={adminArticles}
            categories={categories}
            products={products}
            mediaItems={mediaItems}
            publicAuthors={publicAuthors}
            users={users}
            currentUserId={cmsUser.uid}
            currentUserName={cmsUser.displayName}
            role={role}
            initialArticleId={selectedArticleId}
            onClearInitialArticle={() => setSelectedArticleId(null)}
            initialCreate={createTarget === 'reviews'}
            onClearInitialCreate={() => setCreateTarget(null)}
            initialStatusFilter={initialStatusFilter}
            onClearInitialStatusFilter={() => setInitialStatusFilter(undefined)}
            onRefresh={handleRefreshAll}
          />
        )}

        {section === 'blog' && cmsUser && role && (
          <AdminArticlesView
            key="blog"
            mode="blog"
            articles={adminArticles}
            categories={categories}
            products={products}
            mediaItems={mediaItems}
            publicAuthors={publicAuthors}
            users={users}
            currentUserId={cmsUser.uid}
            currentUserName={cmsUser.displayName}
            role={role}
            initialArticleId={selectedArticleId}
            onClearInitialArticle={() => setSelectedArticleId(null)}
            initialCreate={createTarget === 'blog'}
            onClearInitialCreate={() => setCreateTarget(null)}
            initialStatusFilter={initialStatusFilter}
            onClearInitialStatusFilter={() => setInitialStatusFilter(undefined)}
            onRefresh={handleRefreshAll}
          />
        )}

        {section === 'authors' && (role === 'super_admin' || role === 'editor') && (
          <AdminAuthorsView
            authors={publicAuthors}
            articles={adminArticles}
            mediaItems={mediaItems}
            onRefresh={handleRefreshAll}
          />
        )}

        {section === 'products' && (role === 'super_admin' || role === 'editor') && (
          <AdminProductsView
            products={products}
            categories={categories}
            articles={adminArticles}
            affiliateLinks={affiliateLinks}
            mediaItems={mediaItems}
            initialCreate={createTarget === 'products'}
            onClearInitialCreate={() => setCreateTarget(null)}
            onRefresh={handleRefreshAll}
          />
        )}

        {section === 'categories' && (role === 'super_admin' || role === 'editor') && (
          <AdminCategoriesView
            key="categories"
            scope="all"
            categories={categories}
            mediaItems={mediaItems}
            articles={adminArticles}
            initialCreate={createTarget === 'categories'}
            onClearInitialCreate={() => setCreateTarget(null)}
            onRefresh={handleRefreshAll}
          />
        )}

        {section === 'blog-categories' && (role === 'super_admin' || role === 'editor') && (
          <AdminCategoriesView
            key="blog-categories"
            scope="blog"
            categories={categories}
            mediaItems={mediaItems}
            articles={adminArticles}
            initialCreate={createTarget === 'blog-categories'}
            onClearInitialCreate={() => setCreateTarget(null)}
            onRefresh={handleRefreshAll}
          />
        )}

        {section === 'media' && (
          <AdminMediaView
            mediaItems={mediaItems}
            articles={adminArticles}
            products={products}
            onRefresh={handleRefreshAll}
          />
        )}

        {section === 'homepage' && role === 'super_admin' && (
          <AdminHomepageView
            settings={homepageSettings}
            mediaItems={mediaItems}
            onRefresh={handleRefreshAll}
          />
        )}

        {section === 'landing-pages' && (role === 'super_admin' || role === 'editor') && (
          <AdminLandingPagesView
            mediaItems={mediaItems}
            products={products}
            affiliateLinks={affiliateLinks}
            onRefreshGlobal={handleRefreshAll}
          />
        )}

        {section === 'seo' && (role === 'super_admin' || role === 'editor') && (
          <AdminSeoView
            globalSettings={globalSettings}
            articles={adminArticles}
            categories={categories}
            products={products}
            authors={publicAuthors}
            canEditGlobal={role === 'super_admin'}
            onEditArticle={(articleId?: string) => {
              if (articleId) {
                handleEditArticle(articleId);
              } else {
                setSection('reviews');
              }
            }}
            onNavigateAffiliateHealth={() => {
              setAffiliateInitialView('health');
              setSection('affiliate');
            }}
            onRefresh={handleRefreshAll}
          />
        )}

        {section === 'affiliate' && (role === 'super_admin' || role === 'editor') && (
          <AdminAffiliateView
            links={affiliateLinks}
            products={products}
            articles={adminArticles}
            articleStats={articleStats}
            initialViewMode={affiliateInitialView}
            onClearInitialViewMode={() => setAffiliateInitialView(undefined)}
            onRefresh={handleRefreshAll}
            onNavigateAds={() => setSection('ads')}
          />
        )}

        {section === 'ads' && (role === 'super_admin' || role === 'editor') && cmsUser && (
          <AdminAdsView
            currentUserId={cmsUser.uid}
            role={role}
            affiliateLinks={affiliateLinks}
            products={products}
            articles={adminArticles}
            articleStats={articleStats}
            onNavigateAffiliate={() => setSection('affiliate')}
          />
        )}

        {section === 'comments' && (role === 'super_admin' || role === 'editor') && (
          <AdminCommentsView
            initialFilter={initialCommentFilter}
            onClearInitialFilter={() => setInitialCommentFilter(undefined)}
            onCountsChanged={(counts) => {
              setPendingCommentsCount(counts.pendingCount);
              setOpenQuestionsCount(counts.openQuestionsCount);
            }}
          />
        )}

        {section === 'analytics' && (role === 'super_admin' || role === 'editor') && (
          <AdminAnalyticsView
            articles={adminArticles}
            products={products}
            onOpenComments={(commentFilter) => {
              if (commentFilter) setInitialCommentFilter(commentFilter);
              setSection('comments');
            }}
          />
        )}

        {section === 'newsletter' && role === 'super_admin' && (
          <AdminNewsletterView subscribers={subscribers} onRefresh={handleRefreshAll} />
        )}

        {section === 'messages' && role === 'super_admin' && (
          <AdminMessagesView
            messages={messages}
            initialFilter={initialMessageFilter}
            onClearInitialFilter={() => setInitialMessageFilter(undefined)}
            onRefresh={handleRefreshAll}
          />
        )}

        {section === 'settings' && role === 'super_admin' && (
          <AdminSettingsView
            settings={globalSettings}
            mediaItems={mediaItems}
            onRefresh={handleRefreshAll}
          />
        )}

        {section === 'users' && role === 'super_admin' && cmsUser && (
          <AdminUsersView
            users={users}
            assignments={assignments}
            currentUserId={cmsUser.uid}
            onRefresh={handleRefreshAll}
          />
        )}
        </Suspense>
      </AdminShell>

      {role && quickSearchOpen && (
        <Suspense fallback={null}>
          <AdminQuickSearchModal
            open={quickSearchOpen}
            onClose={() => setQuickSearchOpen(false)}
            navItems={ADMIN_NAV_ITEMS}
            articles={adminArticles}
            products={products}
            categories={categories}
            role={role}
            onSelectSection={setSection}
            onEditArticle={handleEditArticle}
          />
        </Suspense>
      )}
    </>
  );
}
