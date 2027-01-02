import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  BarChart3,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  Database,
  ExternalLink,
  FileText,
  FolderTree,
  Link2,
  MessageCircle,
  MessageSquare,
  Plus,
  RefreshCw,
  SearchCheck,
  Trash2,
} from 'lucide-react';
import {
  deleteActivityLogById,
  deleteActivityLogsBatch,
  initializeStarterCatalogInFirestore,
} from '../../lib/cmsService';
import { loadLinkHealthStore } from '../../lib/affiliateHealth';
import type {
  ActivityLog,
  AffiliateLink,
  Article,
  ArticleStatus,
  Category,
  MediaItem,
  Product,
  Subscriber,
  UserRole,
} from '../../types/cms';
import { isProductReviewArticle } from '../../lib/articleKind';
import type { AdminSection } from './AdminShell';
import { ConfirmDialog } from '../../components/admin/ConfirmDialog';
import { ReadingTimeBadge } from '../../components/ReadingTimeBadge';
const DashboardOverviewCharts = lazy(() =>
  import('../../components/admin/DashboardOverviewCharts').then((m) => ({
    default: m.DashboardOverviewCharts,
  }))
);
const AffiliateAuditDashboardWidget = lazy(() =>
  import('../../components/admin/AffiliateAuditDashboardWidget').then((m) => ({
    default: m.AffiliateAuditDashboardWidget,
  }))
);
const SeoMetaHealthDashboardWidget = lazy(() =>
  import('../../components/admin/SeoMetaHealthDashboardWidget').then((m) => ({
    default: m.SeoMetaHealthDashboardWidget,
  }))
);
const PerformanceMonitorDashboardWidget = lazy(() =>
  import('../../components/admin/PerformanceMonitorDashboardWidget').then((m) => ({
    default: m.PerformanceMonitorDashboardWidget,
  }))
);

function WidgetFallback({ heightClass = 'h-56' }: { heightClass?: string }) {
  return (
    <div
      className={`${heightClass} bg-white border border-[#EAE1D8] rounded-xl animate-pulse flex items-center justify-center`}
      role="status"
      aria-label="Loading dashboard module"
    >
      <div className="w-5 h-5 rounded-full border-2 border-[#E8DDD4] border-t-[#A56572] animate-spin" />
    </div>
  );
}

const DASHBOARD_TAB_STORAGE_KEY = 'slp_admin_dashboard_tab_v1';

interface AdminDashboardViewProps {
  articles: Article[];
  products: Product[];
  categories: Category[];
  mediaItems?: MediaItem[];
  affiliateLinks?: AffiliateLink[];
  subscribers: Subscriber[];
  activityLogs: ActivityLog[];
  unreadMessagesCount: number;
  pendingCommentsCount: number;
  openQuestionsCount?: number;
  loading?: boolean;
  lastUpdated?: Date | null;
  fromFirestore: boolean;
  role: UserRole;
  onNavigate: (
    section: AdminSection,
    opts?: { statusFilter?: ArticleStatus; commentFilter?: 'pending' | 'unanswered'; messageFilter?: 'unread' }
  ) => void;
  onCreate: (section: 'reviews' | 'blog' | 'products' | 'categories' | 'blog-categories') => void;
  onEditArticle?: (articleId: string) => void;
  onOpenAffiliateHealth?: () => void;
  onRefresh: () => Promise<void>;
}

function formatRelativeTime(createdAt: unknown): string {
  if (!createdAt) return '';
  let date: Date | null = null;
  if (createdAt instanceof Date) {
    date = createdAt;
  } else if (typeof createdAt === 'object' && createdAt !== null) {
    const ts = createdAt as { toDate?: () => Date; toMillis?: () => number };
    if (typeof ts.toDate === 'function') {
      date = ts.toDate();
    } else if (typeof ts.toMillis === 'function') {
      date = new Date(ts.toMillis());
    }
  } else if (typeof createdAt === 'string' || typeof createdAt === 'number') {
    const parsed = new Date(createdAt);
    if (!Number.isNaN(parsed.getTime())) date = parsed;
  }
  if (!date || Number.isNaN(date.getTime())) return '';

  const diffSec = Math.floor((Date.now() - date.getTime()) / 1000);
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d ago`;
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function DashboardSkeleton() {
  return (
    <div className="space-y-8 max-w-6xl animate-pulse" aria-busy="true" aria-label="Loading dashboard">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-2">
          <div className="h-8 w-56 rounded-lg bg-[#EAE1D8]" />
          <div className="h-4 w-80 max-w-full rounded-lg bg-[#EFE8E1]" />
        </div>
        <div className="flex flex-wrap gap-2">
          <div className="h-9 w-24 rounded-lg bg-[#EFE8E1]" />
          <div className="h-9 w-28 rounded-lg bg-[#EAE1D8]" />
          <div className="h-9 w-32 rounded-lg bg-[#EFE8E1]" />
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        {Array.from({ length: 8 }).map((_, idx) => (
          <div key={idx} className="bg-white border border-[#EAE1D8] rounded-xl p-5 space-y-3">
            <div className="h-3 w-24 rounded bg-[#EFE8E1]" />
            <div className="h-8 w-14 rounded bg-[#EAE1D8]" />
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="h-64 bg-white border border-[#EAE1D8] rounded-xl p-5" />
        <div className="h-64 bg-white border border-[#EAE1D8] rounded-xl p-5" />
      </div>

      <div className="h-56 bg-white border border-[#EAE1D8] rounded-xl p-5" />
    </div>
  );
}

export function AdminDashboardView({
  articles,
  products,
  categories,
  mediaItems = [],
  affiliateLinks = [],
  subscribers,
  activityLogs,
  unreadMessagesCount,
  pendingCommentsCount,
  openQuestionsCount = 0,
  loading = false,
  lastUpdated,
  fromFirestore,
  role,
  onNavigate,
  onCreate,
  onEditArticle,
  onOpenAffiliateHealth,
  onRefresh,
}: AdminDashboardViewProps) {
  const [seeding, setSeeding] = useState(false);
  const [seedDone, setSeedDone] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [clearingLogs, setClearingLogs] = useState(false);
  const [confirmClearLogs, setConfirmClearLogs] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const canViewDiagnostics = role === 'super_admin' || role === 'editor';
  const [activeTab, setActiveTab] = useState<'overview' | 'health'>(() => {
    if (typeof window === 'undefined') return 'overview';
    try {
      const saved = window.sessionStorage.getItem(DASHBOARD_TAB_STORAGE_KEY);
      return saved === 'health' ? 'health' : 'overview';
    } catch {
      return 'overview';
    }
  });
  const [affiliateAlertSummary, setAffiliateAlertSummary] = useState(() => {
    const store = loadLinkHealthStore();
    let broken = 0;
    let warning = 0;
    Object.values(store.resultsById).forEach((res) => {
      if (res?.status === 'broken') broken += 1;
      else if (res?.status === 'warning') warning += 1;
    });
    return { broken, warning };
  });

  useEffect(() => {
    try {
      window.sessionStorage.setItem(DASHBOARD_TAB_STORAGE_KEY, activeTab);
    } catch {
      // ignore storage errors
    }
  }, [activeTab]);

  const effectiveTab: 'overview' | 'health' = canViewDiagnostics ? activeTab : 'overview';

  const reviewArticles = useMemo(() => articles.filter(isProductReviewArticle), [articles]);
  const blogArticles = useMemo(() => articles.filter((a) => !isProductReviewArticle(a)), [articles]);

  const publishedCount = articles.filter((a) => a.status === 'published').length;
  const draftOnlyCount = articles.filter((a) => a.status === 'draft').length;
  const scheduledArticles = articles.filter((a) => a.status === 'scheduled');
  const draftAndScheduledCount = draftOnlyCount + scheduledArticles.length;
  const featuredCount = articles.filter((a) => a.featured || a.pinned).length;
  const editorsPickCount = articles.filter((a) => a.bestPick).length;
  const missingMetaCount = articles.filter(
    (a) => a.status === 'published' && (!a.metaDescription || a.metaDescription.trim().length < 20)
  ).length;

  const nextScheduled = useMemo(() => {
    if (scheduledArticles.length === 0) return null;
    return [...scheduledArticles].sort((a, b) =>
      (a.scheduledAt || '').localeCompare(b.scheduledAt || '')
    )[0];
  }, [scheduledArticles]);

  const attentionItems = useMemo(() => {
    const items: Array<{
      id: string;
      icon: 'message' | 'comment' | 'schedule' | 'seo' | 'draft' | 'affiliate';
      title: string;
      detail: string;
      actionLabel: string;
      onClick: () => void;
    }> = [];

    if ((role === 'super_admin' || role === 'editor') && affiliateAlertSummary.broken > 0) {
      items.push({
        id: 'broken-affiliate',
        icon: 'affiliate',
        title: `${affiliateAlertSummary.broken} broken affiliate ${affiliateAlertSummary.broken === 1 ? 'link' : 'links'} detected`,
        detail: 'Broken outbound URLs lose reader trust and affiliate commissions.',
        actionLabel: 'Inspect Audit',
        onClick: () => {
          setActiveTab('health');
          window.setTimeout(() => {
            document.getElementById('affiliate-audit-widget')?.scrollIntoView({
              behavior: 'smooth',
              block: 'start',
            });
          }, 120);
        },
      });
    }

    if (role === 'super_admin' && unreadMessagesCount > 0) {
      items.push({
        id: 'unread-msgs',
        icon: 'message',
        title: `${unreadMessagesCount} unread contact ${unreadMessagesCount === 1 ? 'message' : 'messages'}`,
        detail: 'Reader questions or editorial inquiries waiting for a reply.',
        actionLabel: 'Open Inbox',
        onClick: () => onNavigate('messages', { messageFilter: 'unread' }),
      });
    }

    if ((role === 'super_admin' || role === 'editor') && openQuestionsCount > 0) {
      items.push({
        id: 'open-qa',
        icon: 'comment',
        title: `${openQuestionsCount} open shopper ${openQuestionsCount === 1 ? 'question' : 'questions'} waiting`,
        detail: 'Answering reader Q&As builds buyer confidence and lifts review conversions.',
        actionLabel: 'Answer Q&A',
        onClick: () => onNavigate('comments', { commentFilter: 'unanswered' }),
      });
    }

    if ((role === 'super_admin' || role === 'editor') && pendingCommentsCount > 0) {
      items.push({
        id: 'pending-cmts',
        icon: 'comment',
        title: `${pendingCommentsCount} pending reader ${pendingCommentsCount === 1 ? 'comment' : 'comments'}`,
        detail: 'Review and approve before they appear on live posts.',
        actionLabel: 'Moderate',
        onClick: () => onNavigate('comments', { commentFilter: 'pending' }),
      });
    }

    if (scheduledArticles.length > 0 && nextScheduled) {
      const targetSec = isProductReviewArticle(nextScheduled) ? 'reviews' : 'blog';
      items.push({
        id: 'scheduled',
        icon: 'schedule',
        title: `${scheduledArticles.length} scheduled ${scheduledArticles.length === 1 ? 'post' : 'posts'} queued`,
        detail: `Next: "${nextScheduled.title}"${nextScheduled.scheduledAt ? ` (${nextScheduled.scheduledAt.slice(0, 10)})` : ''}`,
        actionLabel: 'View Queue',
        onClick: () => onNavigate(targetSec, { statusFilter: 'scheduled' }),
      });
    }

    if ((role === 'super_admin' || role === 'editor') && missingMetaCount > 0) {
      items.push({
        id: 'missing-seo',
        icon: 'seo',
        title: `${missingMetaCount} published ${missingMetaCount === 1 ? 'article' : 'articles'} missing SEO description`,
        detail: 'Adding meta descriptions helps search snippets and click-through.',
        actionLabel: 'Fix SEO',
        onClick: () => onNavigate('seo'),
      });
    }

    if (draftOnlyCount > 0) {
      const hasReviewDraft = reviewArticles.some((a) => a.status === 'draft');
      items.push({
        id: 'drafts',
        icon: 'draft',
        title: `${draftOnlyCount} unpublished ${draftOnlyCount === 1 ? 'draft' : 'drafts'} in progress`,
        detail: 'Ready for editing or publishing when finished.',
        actionLabel: 'Open Drafts',
        onClick: () => onNavigate(hasReviewDraft ? 'reviews' : 'blog', { statusFilter: 'draft' }),
      });
    }

    return items;
  }, [
    role,
    affiliateAlertSummary.broken,
    unreadMessagesCount,
    pendingCommentsCount,
    openQuestionsCount,
    scheduledArticles.length,
    nextScheduled,
    missingMetaCount,
    draftOnlyCount,
    reviewArticles,
    onNavigate,
  ]);

  const handleInitializeCatalog = async () => {
    setSeeding(true);
    setError(null);
    try {
      await initializeStarterCatalogInFirestore();
      setSeedDone(true);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sync starter catalog.');
    } finally {
      setSeeding(false);
    }
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    setError(null);
    try {
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to refresh dashboard data.');
    } finally {
      setRefreshing(false);
    }
  };

  const handleDeleteLog = async (logId: string) => {
    setError(null);
    try {
      await deleteActivityLogById(logId);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete activity log.');
    }
  };

  const handleClearAllLogs = async () => {
    setClearingLogs(true);
    setError(null);
    try {
      await deleteActivityLogsBatch(activityLogs.map((l) => l.id));
      await onRefresh();
      setConfirmClearLogs(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to clear activity logs.');
      setConfirmClearLogs(false);
    } finally {
      setClearingLogs(false);
    }
  };

  if (loading) {
    return <DashboardSkeleton />;
  }

  const publishedTarget: AdminSection =
    reviewArticles.some((a) => a.status === 'published') || !blogArticles.some((a) => a.status === 'published')
      ? 'reviews'
      : 'blog';

  const draftTarget: AdminSection =
    reviewArticles.some((a) => a.status === 'draft' || a.status === 'scheduled') ||
    !blogArticles.some((a) => a.status === 'draft' || a.status === 'scheduled')
      ? 'reviews'
      : 'blog';

  const draftTargetFilter: ArticleStatus =
    draftOnlyCount === 0 && scheduledArticles.length > 0 ? 'scheduled' : 'draft';

  const kpis: Array<{
    label: string;
    value: number;
    accent?: boolean;
    onClick?: () => void;
  }> = [
    {
      label: 'Product Reviews',
      value: reviewArticles.length,
      onClick: () => onNavigate('reviews'),
    },
    {
      label: 'Blog Articles',
      value: blogArticles.length,
      onClick: () => onNavigate('blog'),
    },
    {
      label: 'Published',
      value: publishedCount,
      onClick: () => onNavigate(publishedTarget, { statusFilter: 'published' }),
    },
    {
      label: 'Drafts & Scheduled',
      value: draftAndScheduledCount,
      onClick: () => onNavigate(draftTarget, { statusFilter: draftTargetFilter }),
    },
    ...(role !== 'author'
      ? [
          {
            label: 'Products',
            value: products.length,
            onClick: () => onNavigate('products'),
          },
          {
            label: 'Categories',
            value: categories.length,
            onClick: () => onNavigate('categories'),
          },
        ]
      : []),
    ...(role === 'super_admin'
      ? [
          {
            label: 'Subscribers',
            value: subscribers.length,
            onClick: () => onNavigate('newsletter'),
          },
          {
            label: 'Unread Messages',
            value: unreadMessagesCount,
            accent: unreadMessagesCount > 0,
            onClick: () => onNavigate('messages', { messageFilter: 'unread' }),
          },
        ]
      : []),
  ];

  const kpiGridCols =
    kpis.length === 8
      ? 'grid-cols-2 sm:grid-cols-4'
      : kpis.length === 6
      ? 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-6'
      : 'grid-cols-2 sm:grid-cols-4';

  const renderAttentionIcon = (kind: (typeof attentionItems)[number]['icon']) => {
    switch (kind) {
      case 'message':
        return <MessageSquare className="w-4 h-4 text-[#A56572]" />;
      case 'comment':
        return <MessageCircle className="w-4 h-4 text-[#A56572]" />;
      case 'schedule':
        return <CalendarClock className="w-4 h-4 text-[#8C715B]" />;
      case 'seo':
        return <SearchCheck className="w-4 h-4 text-[#8C715B]" />;
      case 'affiliate':
        return <Link2 className="w-4 h-4 text-[#9E3535]" />;
      default:
        return <FileText className="w-4 h-4 text-[#8C715B]" />;
    }
  };

  return (
    <div className="space-y-7 max-w-6xl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-serif text-3xl font-semibold text-[#34312F]">
            Editorial Overview
          </h1>
          <p className="text-sm text-[#6B645E] mt-1">
            Manage product reviews, curated picks, affiliate links, and magazine layout.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleRefresh}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white border border-[#DFD5CA] text-[#5E5751] text-xs font-medium rounded-lg hover:bg-[#F8F4F0] whitespace-nowrap cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
            {lastUpdated && (
              <span className="hidden xl:inline text-[11px] text-[#8C715B] whitespace-nowrap">
                Updated {lastUpdated.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => onCreate('reviews')}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#34312F] text-white text-xs font-medium rounded-lg hover:bg-[#4B4643] whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Review</span>
          </button>
          <button
            type="button"
            onClick={() => onCreate('blog')}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-white border border-[#DFD5CA] text-[#34312F] text-xs font-medium rounded-lg hover:bg-[#F8F4F0] whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Blog Post</span>
          </button>
          {(role === 'super_admin' || role === 'editor') && (
            <>
              <button
                type="button"
                onClick={() => onCreate('products')}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-white border border-[#DFD5CA] text-[#34312F] text-xs font-medium rounded-lg hover:bg-[#F8F4F0] whitespace-nowrap cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Product</span>
              </button>
              <button
                type="button"
                onClick={() => onCreate('categories')}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-white border border-[#DFD5CA] text-[#34312F] text-xs font-medium rounded-lg hover:bg-[#F8F4F0] whitespace-nowrap cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Category</span>
              </button>
            </>
          )}
        </div>
      </div>

      {error && (
        <div className="p-3.5 bg-[#FDF2F2] border border-[#F1D5D5] rounded-xl text-xs text-[#9E3535]">
          {error}
        </div>
      )}

      {!fromFirestore && role === 'super_admin' && !seedDone && (
        <div className="bg-[#F4E8E5]/70 border border-[#E2C9C2] rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-[#34312F]">
              Sync Starter Magazine Catalog to Firestore
            </p>
            <p className="text-xs text-[#5E5751] mt-1">
              Populate Firestore with the default Beauty, Fashion, and Home Decor categories, products, and sample reviews so you can edit, publish, or delete directly.
            </p>
          </div>
          <button
            type="button"
            disabled={seeding}
            onClick={handleInitializeCatalog}
            className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#34312F] text-white text-xs font-medium rounded-lg hover:bg-[#4B4643] disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Database className="w-3.5 h-3.5" />
            <span>{seeding ? 'Syncing...' : 'Initialize Starter Catalog'}</span>
          </button>
        </div>
      )}

      {/* Balanced Role-Aware KPI Grid */}
      <div className={`grid ${kpiGridCols} gap-4`}>
        {kpis.map((kpi) => (
          <button
            key={kpi.label}
            type="button"
            disabled={!kpi.onClick}
            onClick={kpi.onClick}
            className={`bg-white border rounded-xl p-5 text-left transition-colors disabled:hover:border-[#EAE1D8] cursor-pointer disabled:cursor-default ${
              kpi.accent
                ? 'border-[#D9A7B2] hover:border-[#A56572]'
                : 'border-[#EAE1D8] hover:border-[#C9A98F]'
            }`}
          >
            <p className="text-xs text-[#7B736C] mb-2">{kpi.label}</p>
            <p
              className={`font-serif text-3xl font-semibold tabular-nums ${
                kpi.accent ? 'text-[#A56572]' : 'text-[#34312F]'
              }`}
            >
              {kpi.value}
            </p>
          </button>
        ))}
      </div>

      {/* Needs Attention Queue */}
      <section className="bg-white border border-[#EAE1D8] rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-[#EFE8E1] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            {attentionItems.length > 0 ? (
              <AlertCircle className="w-4 h-4 text-[#A56572]" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-[#5C8A6B]" />
            )}
            <h2 className="font-serif text-xl font-semibold text-[#34312F]">
              Needs Attention
            </h2>
          </div>
          <span className="text-xs text-[#8C715B] tabular-nums">
            {attentionItems.length === 0 ? 'All clear' : `${attentionItems.length} ${attentionItems.length === 1 ? 'item' : 'items'}`}
          </span>
        </div>

        {attentionItems.length === 0 ? (
          <div className="px-6 py-5 text-xs text-[#6B645E]">
            Everything looks caught up: no unread messages, pending comments, or missing SEO descriptions right now.
          </div>
        ) : (
          <div className="divide-y divide-[#F3ECE6]">
            {attentionItems.map((item) => (
              <div
                key={item.id}
                className="px-6 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-[#FAF7F4] border border-[#EFE8E1] flex items-center justify-center shrink-0 mt-0.5">
                    {renderAttentionIcon(item.icon)}
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[#34312F]">{item.title}</p>
                    <p className="text-xs text-[#7B736C] mt-0.5 truncate">{item.detail}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={item.onClick}
                  className="text-xs font-medium text-[#A56572] hover:underline self-start sm:self-center shrink-0 cursor-pointer"
                >
                  {item.actionLabel}
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {canViewDiagnostics && (
        <div
          role="tablist"
          aria-label="Dashboard sections"
          className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#F4EFEA] border border-[#E6DCD4]"
        >
          <button
            role="tab"
            aria-selected={effectiveTab === 'overview'}
            type="button"
            onClick={() => setActiveTab('overview')}
            className={`px-4 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
              effectiveTab === 'overview'
                ? 'bg-white text-[#34312F] shadow-xs'
                : 'text-[#6B645E] hover:text-[#34312F]'
            }`}
          >
            Overview
          </button>
          <button
            role="tab"
            aria-selected={effectiveTab === 'health'}
            type="button"
            onClick={() => setActiveTab('health')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
              effectiveTab === 'health'
                ? 'bg-white text-[#34312F] shadow-xs'
                : 'text-[#6B645E] hover:text-[#34312F]'
            }`}
          >
            <span>System Health</span>
            {affiliateAlertSummary.broken + missingMetaCount > 0 && (
              <span
                className={`inline-flex items-center justify-center min-w-[18px] h-[18px] px-1.5 rounded-full text-[10px] font-semibold tabular-nums ${
                  affiliateAlertSummary.broken > 0
                    ? 'bg-[#9E3535] text-white'
                    : 'bg-[#A56572] text-white'
                }`}
              >
                {affiliateAlertSummary.broken + missingMetaCount}
              </span>
            )}
          </button>
        </div>
      )}

      {effectiveTab === 'health' && canViewDiagnostics ? (
        <div className="space-y-6">
          {/* Dedicated Affiliate Link Health & Commission Audit Widget */}
          <Suspense fallback={<WidgetFallback heightClass="h-64" />}>
            <AffiliateAuditDashboardWidget
              articles={articles}
              products={products}
              categories={categories}
              affiliateLinks={affiliateLinks}
              onEditArticle={onEditArticle}
              onOpenFullHealth={onOpenAffiliateHealth}
              onRefresh={onRefresh}
              onHealthStoreUpdated={({ broken, warning }) =>
                setAffiliateAlertSummary((prev) =>
                  prev.broken === broken && prev.warning === warning ? prev : { broken, warning }
                )
              }
            />
          </Suspense>

          {/* Dedicated On-Page SEO Meta Tag Health Checker Widget */}
          <Suspense fallback={<WidgetFallback heightClass="h-60" />}>
            <SeoMetaHealthDashboardWidget
              articles={articles}
              onEditArticle={onEditArticle}
              onOpenSeoCenter={() => onNavigate('seo')}
              onRefresh={onRefresh}
            />
          </Suspense>

          {/* Real-Time Core Web Vitals & Image Loading Speed Widget */}
          <Suspense fallback={<WidgetFallback heightClass="h-64" />}>
            <PerformanceMonitorDashboardWidget
              mediaItems={mediaItems}
              onRefresh={onRefresh}
            />
          </Suspense>
        </div>
      ) : (
        <Suspense fallback={<WidgetFallback heightClass="h-72" />}>
          {/* Visual Overview Charts */}
          <DashboardOverviewCharts
            articles={articles}
            categories={categories}
            onNavigate={(target, statusFilter) => {
              if (statusFilter) {
                const hasReview = reviewArticles.some((a) => a.status === statusFilter);
                const hasBlog = blogArticles.some((a) => a.status === statusFilter);
                onNavigate(hasReview || !hasBlog ? 'reviews' : 'blog', { statusFilter });
              } else {
                onNavigate(target);
              }
            }}
          />
        </Suspense>
      )}

      {/* Content Overview */}
      <section className="bg-white border border-[#EAE1D8] rounded-xl overflow-hidden">
        <div className="px-6 py-5 border-b border-[#EFE8E1] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#F4E8E5] text-[#A56572] flex items-center justify-center shrink-0">
              <BookOpen className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-serif text-xl font-semibold text-[#34312F]">
                Content Overview
              </h2>
              <p className="text-xs text-[#6B645E] mt-0.5">
                {publishedCount} published · {draftAndScheduledCount} drafts/scheduled · {featuredCount} featured/pinned · {editorsPickCount} Editor&apos;s Picks
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onNavigate('reviews')}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#A56572] hover:bg-[#925562] text-white text-xs font-medium rounded-lg cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Product Reviews</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('blog')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white border border-[#DFD5CA] text-[#34312F] text-xs font-medium rounded-lg hover:bg-[#FAF7F4] cursor-pointer"
            >
              <BookOpen className="w-3.5 h-3.5 text-[#8C715B]" />
              <span>Blog Articles</span>
            </button>
            <Link
              to="/blog"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white border border-[#DFD5CA] text-[#34312F] text-xs font-medium rounded-lg hover:bg-[#FAF7F4]"
            >
              <span>Open Live Blog</span>
              <ExternalLink className="w-3.5 h-3.5 text-[#8C715B]" />
            </Link>
          </div>
        </div>

        {(role === 'super_admin' || role === 'editor') && (
          <div className="px-6 py-3 bg-[#FAF7F4]/70 border-b border-[#EFE8E1] flex flex-wrap items-center gap-2.5 text-xs">
            <span className="text-[#7B736C] font-medium mr-1">Quick Tools:</span>
            <button
              type="button"
              onClick={() => onNavigate('categories')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-[#E6DCD4] rounded-lg text-[#34312F] hover:border-[#A56572] cursor-pointer"
            >
              <FolderTree className="w-3.5 h-3.5 text-[#8C715B]" />
              <span>Categories &amp; Subcategories</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('blog-categories')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-[#E6DCD4] rounded-lg text-[#34312F] hover:border-[#A56572] cursor-pointer"
            >
              <FolderTree className="w-3.5 h-3.5 text-[#A56572]" />
              <span>Blog Categories</span>
            </button>
            <button
              type="button"
              onClick={() =>
                onNavigate('comments', pendingCommentsCount > 0 ? { commentFilter: 'pending' } : undefined)
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-[#E6DCD4] rounded-lg text-[#34312F] hover:border-[#A56572] cursor-pointer"
            >
              <MessageCircle className="w-3.5 h-3.5 text-[#8C715B]" />
              <span>Reader Comments</span>
              {pendingCommentsCount > 0 && (
                <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-[#A56572] text-white text-[10px] font-semibold tabular-nums">
                  {pendingCommentsCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('analytics')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-[#E6DCD4] rounded-lg text-[#34312F] hover:border-[#A56572] cursor-pointer"
            >
              <BarChart3 className="w-3.5 h-3.5 text-[#8C715B]" />
              <span>Readership &amp; Traffic</span>
            </button>
          </div>
        )}

        <div className="divide-y divide-[#F3ECE6]">
          {articles.slice(0, 5).map((art) => {
            const isReview = isProductReviewArticle(art);
            return (
              <div
                key={art.id}
                className="px-6 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-sm"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 min-w-0">
                    <p className="font-medium text-[#34312F] truncate">{art.title}</p>
                    <span
                      className={`text-[10px] font-medium px-2 py-0.5 rounded-full shrink-0 ${
                        isReview
                          ? 'bg-[#F4E8E5] text-[#8E4F5C]'
                          : 'bg-[#F3ECE3] text-[#735D4B]'
                      }`}
                    >
                      {isReview ? 'Review' : 'Blog'}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#7B736C] capitalize">
                    <span>
                      {art.categorySlug} · {art.status}
                      {art.publishedAt ? ` · ${art.publishedAt.slice(0, 10)}` : ''}
                    </span>
                    <ReadingTimeBadge article={art} size="xs" />
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    onEditArticle
                      ? onEditArticle(art.id)
                      : onNavigate(isReview ? 'reviews' : 'blog')
                  }
                  className="text-xs font-medium text-[#A56572] hover:underline self-start sm:self-center shrink-0 cursor-pointer"
                >
                  {isReview ? 'Edit Review' : 'Edit Post'}
                </button>
              </div>
            );
          })}
          {articles.length === 0 && (
            <div className="p-6 text-center text-xs text-[#7B736C]">
              No content yet. Click &ldquo;Add Review&rdquo; or &ldquo;Add Blog Post&rdquo; above to write your first piece.
            </div>
          )}
        </div>
      </section>

      {/* Recent Activity */}
      <div className="bg-white border border-[#EAE1D8] rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-[#EFE8E1] flex items-center justify-between gap-4">
          <h2 className="font-serif text-xl font-semibold text-[#34312F]">Recent Activity</h2>
          {role === 'super_admin' && activityLogs.length > 0 && (
            <button
              type="button"
              disabled={clearingLogs}
              onClick={() => setConfirmClearLogs(true)}
              className="text-xs text-[#8C715B] hover:text-red-700 transition-colors cursor-pointer"
            >
              {clearingLogs ? 'Clearing...' : 'Clear Log'}
            </button>
          )}
        </div>

        {activityLogs.length > 0 ? (
          <div className="divide-y divide-[#F3ECE6]">
            {activityLogs.map((log) => {
              const relTime = formatRelativeTime(log.createdAt);
              return (
                <div
                  key={log.id}
                  className="px-6 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-sm"
                >
                  <div className="min-w-0">
                    <span className="font-medium text-[#34312F]">{log.actorName}</span>{' '}
                    <span className="text-[#5E5751]">{log.action}:</span>{' '}
                    <span className="text-[#34312F]">{log.targetTitle}</span>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <span className="text-xs text-[#8C715B]">{log.targetType}</span>
                    {relTime && (
                      <span className="text-[11px] text-[#999088] tabular-nums">{relTime}</span>
                    )}
                    {role === 'super_admin' && (
                      <button
                        type="button"
                        onClick={() => handleDeleteLog(log.id)}
                        aria-label={`Remove log ${log.targetTitle}`}
                        className="p-1 text-[#999088] hover:text-red-700 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="p-8 text-center text-sm text-[#7B736C]">
            Editorial actions such as publishing reviews, updating products, or adding categories will appear here.
          </div>
        )}
      </div>

      <ConfirmDialog
        open={confirmClearLogs}
        title="Clear activity log?"
        description="Remove all recent editorial activity entries? This cannot be undone."
        confirmLabel="Clear Log"
        busy={clearingLogs}
        onConfirm={handleClearAllLogs}
        onCancel={() => setConfirmClearLogs(false)}
      />
    </div>
  );
}
