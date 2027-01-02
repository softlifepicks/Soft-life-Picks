import React, { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Bell,
  Code2,
  Compass,
  ExternalLink,
  Eye,
  FileSearch,
  GitBranch,
  Globe2,
  Layers,
  Link2,
  Pencil,
  Plus,
  ScanSearch,
  Search,
  Settings2,
  ShieldAlert,
  Sparkles,
  Table2,
  Tag,
  Target,
  Trash2,
  Trophy,
  Wand2,
  X,
} from 'lucide-react';
import {
  deleteRedirectRuleById,
  fetchRedirects,
  makeId,
  saveRedirectRule,
  saveSiteSetting,
} from '../../lib/cmsService';
import {
  analyzeRedirectHealth,
  detectKeywordCannibalization,
  scoreArticleQuickSeo,
} from '../../lib/seoAdvancedTools';
import { analyzeInternalLinkOpportunities } from '../../lib/seoInternalLinker';
import type {
  Article,
  Category,
  GlobalSettingsData,
  Product,
  PublicAuthor,
  RedirectRule,
} from '../../types/cms';
import { ConfirmDialog } from '../../components/admin/ConfirmDialog';
import { collectFlaggedReviewTargets } from '../../lib/seoAutoFix';
import { loadAutoScanCache, runSeoAutoScan } from '../../lib/seoAutoScanner';
import { runContentAudit } from '../../lib/seoContentAudit';
import { loadLinkHealthStore } from '../../lib/affiliateHealth';
import type { SeoAlertConfig, SeoHealthSnapshot } from '../../lib/seoDropAlerts';

const SeoHealthAuditCard = lazy(() =>
  import('../../components/admin/SeoHealthAuditCard').then((m) => ({ default: m.SeoHealthAuditCard }))
);
const SitemapViewerCard = lazy(() =>
  import('../../components/admin/SitemapViewerCard').then((m) => ({ default: m.SitemapViewerCard }))
);
const SeoSerpSocialLab = lazy(() =>
  import('../../components/admin/SeoSerpSocialLab').then((m) => ({ default: m.SeoSerpSocialLab }))
);
const SeoCannibalizationCard = lazy(() =>
  import('../../components/admin/SeoCannibalizationCard').then((m) => ({ default: m.SeoCannibalizationCard }))
);
const SeoSchemaValidatorCard = lazy(() =>
  import('../../components/admin/SeoSchemaValidatorCard').then((m) => ({ default: m.SeoSchemaValidatorCard }))
);
const SeoReviewSchemaTester = lazy(() =>
  import('../../components/admin/SeoReviewSchemaTester').then((m) => ({ default: m.SeoReviewSchemaTester }))
);
const SeoArticleQuickEditModal = lazy(() =>
  import('../../components/admin/SeoArticleQuickEditModal').then((m) => ({ default: m.SeoArticleQuickEditModal }))
);
const SeoKeywordResearchTool = lazy(() =>
  import('../../components/admin/SeoKeywordResearchTool').then((m) => ({ default: m.SeoKeywordResearchTool }))
);
const SeoAiContentGraderCard = lazy(() =>
  import('../../components/admin/SeoAiContentGraderCard').then((m) => ({ default: m.SeoAiContentGraderCard }))
);
const SeoInternalLinkTool = lazy(() =>
  import('../../components/admin/SeoInternalLinkTool').then((m) => ({ default: m.SeoInternalLinkTool }))
);
const SeoMetaValidatorCard = lazy(() =>
  import('../../components/admin/SeoMetaValidatorCard').then((m) => ({ default: m.SeoMetaValidatorCard }))
);
const SitemapGeneratorSubmitterCard = lazy(() =>
  import('../../components/admin/SitemapGeneratorSubmitterCard').then((m) => ({ default: m.SitemapGeneratorSubmitterCard }))
);
const SeoKeywordDensityChartCard = lazy(() =>
  import('../../components/admin/SeoKeywordDensityChartCard').then((m) => ({ default: m.SeoKeywordDensityChartCard }))
);
const SeoHistoricalTrendsCard = lazy(() =>
  import('../../components/admin/SeoHistoricalTrendsCard').then((m) => ({ default: m.SeoHistoricalTrendsCard }))
);
const Seo30DayTrendCard = lazy(() =>
  import('../../components/admin/Seo30DayTrendCard').then((m) => ({ default: m.Seo30DayTrendCard }))
);
const SeoDropAlertsCard = lazy(() =>
  import('../../components/admin/SeoDropAlertsCard').then((m) => ({ default: m.SeoDropAlertsCard }))
);
const SeoOverallHealthGaugeCard = lazy(() =>
  import('../../components/admin/SeoOverallHealthGaugeCard').then((m) => ({ default: m.SeoOverallHealthGaugeCard }))
);
const SeoContentAuditTool = lazy(() =>
  import('../../components/admin/SeoContentAuditTool').then((m) => ({ default: m.SeoContentAuditTool }))
);
const SeoCompetitorComparisonTab = lazy(() =>
  import('../../components/admin/SeoCompetitorComparisonTab').then((m) => ({ default: m.SeoCompetitorComparisonTab }))
);
const SeoKeywordGapTool = lazy(() =>
  import('../../components/admin/SeoKeywordGapTool').then((m) => ({ default: m.SeoKeywordGapTool }))
);
const SeoBacklinkMonitorTab = lazy(() =>
  import('../../components/admin/SeoBacklinkMonitorTab').then((m) => ({ default: m.SeoBacklinkMonitorTab }))
);
const SeoBulkEditorTab = lazy(() =>
  import('../../components/admin/SeoBulkEditorTab').then((m) => ({ default: m.SeoBulkEditorTab }))
);
const SeoTagsManagerTab = lazy(() =>
  import('../../components/admin/SeoTagsManagerTab').then((m) => ({ default: m.SeoTagsManagerTab }))
);
const SeoAutoScannerTab = lazy(() =>
  import('../../components/admin/SeoAutoScannerTab').then((m) => ({ default: m.SeoAutoScannerTab }))
);

function SeoTabFallback() {
  return (
    <div
      className="min-h-[220px] flex items-center justify-center bg-white border border-[#EAE1D8] rounded-xl"
      role="status"
      aria-label="Loading SEO tool"
    >
      <div className="w-6 h-6 rounded-full border-2 border-[#E8DDD4] border-t-[#A56572] animate-spin" />
    </div>
  );
}

interface AdminSeoViewProps {
  globalSettings: GlobalSettingsData;
  articles: Article[];
  categories?: Category[];
  products?: Product[];
  authors?: PublicAuthor[];
  canEditGlobal: boolean;
  onEditArticle: (articleId?: string) => void;
  onNavigateAffiliateHealth?: () => void;
  onRefresh: () => Promise<void>;
}

type SeoTab = 'overview' | 'scanner' | 'tags' | 'bulk-editor' | 'content-audit' | 'competitors' | 'keyword-gaps' | 'backlinks' | 'ai-grader' | 'links' | 'meta-validator' | 'serp' | 'research' | 'keywords' | 'schema' | 'redirects' | 'matrix';
type MatrixFilter = 'all' | 'needs-work' | 'missing-meta' | 'missing-alt' | 'noindex' | 'conflicts';

export function AdminSeoView({
  globalSettings,
  articles,
  categories = [],
  products = [],
  authors = [],
  canEditGlobal,
  onEditArticle,
  onNavigateAffiliateHealth,
  onRefresh,
}: AdminSeoViewProps) {
  const [activeTab, setActiveTab] = useState<SeoTab>('overview');
  const [navQuery, setNavQuery] = useState('');
  const [form, setForm] = useState<GlobalSettingsData>(globalSettings);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Redirect Manager state
  const [redirects, setRedirects] = useState<RedirectRule[]>([]);
  const [redirectSearch, setRedirectSearch] = useState('');
  const [editingRule, setEditingRule] = useState<RedirectRule | null>(null);
  const [isNewRule, setIsNewRule] = useState(false);
  const [savingRule, setSavingRule] = useState(false);
  const [ruleError, setRuleError] = useState<string | null>(null);
  const [ruleNotice, setRuleNotice] = useState<string | null>(null);
  const [pendingDeleteRule, setPendingDeleteRule] = useState<RedirectRule | null>(null);
  const [deletingRule, setDeletingRule] = useState(false);

  // Article SEO Matrix state
  const [matrixSearch, setMatrixSearch] = useState('');
  const [matrixFilter, setMatrixFilter] = useState<MatrixFilter>('all');
  const [quickEditArticle, setQuickEditArticle] = useState<Article | null>(null);
  const [dropAlertCounts, setDropAlertCounts] = useState({ active: 0, critical: 0 });
  const [lostBacklinksCount, setLostBacklinksCount] = useState(0);
  const [activeTagsCount, setActiveTagsCount] = useState<number | null>(null);
  const [healthSnapshot, setHealthSnapshot] = useState<SeoHealthSnapshot | null>(null);
  const [healthAlertThreshold, setHealthAlertThreshold] = useState(85);
  const [healthAlertEnabled, setHealthAlertEnabled] = useState(true);

  const handleActiveTagsCountChange = useCallback((count: number) => {
    setActiveTagsCount((prev) => (prev === count ? prev : count));
  }, []);

  const handleAlertCountsChange = useCallback((activeCount: number, criticalCount: number) => {
    setDropAlertCounts((prev) =>
      prev.active === activeCount && prev.critical === criticalCount
        ? prev
        : { active: activeCount, critical: criticalCount }
    );
  }, []);

  const handleAlertConfigChange = useCallback((cfg: SeoAlertConfig) => {
    setHealthAlertThreshold((prev) =>
      prev === cfg.healthScoreThreshold ? prev : cfg.healthScoreThreshold
    );
    setHealthAlertEnabled((prev) =>
      prev === cfg.healthScoreEmailEnabled ? prev : cfg.healthScoreEmailEnabled
    );
  }, []);

  const handleHealthSnapshotChange = useCallback((snap: SeoHealthSnapshot) => {
    setHealthSnapshot((prev) => {
      if (prev && JSON.stringify(prev) === JSON.stringify(snap)) return prev;
      return snap;
    });
  }, []);

  const handleJumpToAlerts = useCallback(() => {
    document
      .getElementById('seo-drop-alerts')
      ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, []);

  const handleJumpToDensity = useCallback(() => {
    document
      .getElementById('seo-keyword-density-chart')
      ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, []);

  const handleGaugeNavigateTab = useCallback((tab: SeoTab) => {
    setActiveTab(tab);
  }, []);

  const loadRedirects = useCallback(async () => {
    const list = await fetchRedirects();
    setRedirects(list);
  }, []);

  useEffect(() => {
    setForm(globalSettings);
  }, [globalSettings]);

  useEffect(() => {
    loadRedirects();
  }, [loadRedirects]);

  const cannibalization = useMemo(
    () => detectKeywordCannibalization(articles),
    [articles]
  );

  const redirectIssues = useMemo(
    () => analyzeRedirectHealth(redirects),
    [redirects]
  );

  const internalLinkAnalysis = useMemo(
    () => analyzeInternalLinkOpportunities(articles),
    [articles]
  );

  const metaIssueCount = useMemo(() => {
    const published = articles.filter((a) => a.status === 'published');
    const counts = new Map<string, number>();
    for (const art of published) {
      const d = (art.metaDescription || '').trim().toLowerCase();
      if (d) counts.set(d, (counts.get(d) || 0) + 1);
    }
    const dups = new Set([...counts.entries()].filter(([, c]) => c > 1).map(([k]) => k));
    return published.filter((art) => {
      const desc = (art.metaDescription || '').trim();
      const kw = (art.focusKeywords || '').trim();
      if (desc.length < 120 || desc.length > 160) return true;
      if (dups.has(desc.toLowerCase())) return true;
      if (!kw) return true;
      return false;
    }).length;
  }, [articles]);

  const contentAuditIssueCount = useMemo(() => {
    const res = runContentAudit(articles, new Map(), { reviewsOnly: true });
    return res.thinCount + res.missingAltArticleCount;
  }, [articles]);

  const bulkEditorFlaggedCount = useMemo(() => {
    return collectFlaggedReviewTargets(articles, {
      reviewsOnly: true,
      includeLengthWarnings: true,
      includeDrafts: false,
    }).counts.articles;
  }, [articles]);

  const scannerIssueSummary = useMemo(() => {
    const cache = loadAutoScanCache();
    const res = runSeoAutoScan({
      articles,
      categories,
      products,
      authors,
      redirects,
      globalSettings: form,
      externalResults: cache.externalResults,
      externalCheckedAt: cache.externalCheckedAt,
      scope: 'published',
    });
    const critical =
      res.stats.metaErrors +
      res.stats.brokenInternalCount +
      res.stats.draftTargetCount +
      res.stats.brokenExternalCount;
    return { critical, warnings: res.stats.metaWarnings, score: res.stats.avgMetaScore };
  }, [articles, categories, products, authors, redirects, form]);

  const redirectIssueByRuleId = useMemo(() => {
    const map = new Map<string, { severity: 'error' | 'warning'; message: string }>();
    for (const issue of redirectIssues) {
      if (!map.has(issue.ruleId) || issue.severity === 'error') {
        map.set(issue.ruleId, issue);
      }
    }
    return map;
  }, [redirectIssues]);

  const articleScores = useMemo(
    () =>
      articles.map((art) => ({
        article: art,
        metrics: scoreArticleQuickSeo(art),
        isConflicting: cannibalization.conflictingArticleIds.has(art.id),
      })),
    [articles, cannibalization.conflictingArticleIds]
  );

  const needsWorkCount = useMemo(
    () => articleScores.filter((x) => x.metrics.score < 75).length,
    [articleScores]
  );

  const filteredMatrixRows = useMemo(() => {
    const q = matrixSearch.trim().toLowerCase();
    return articleScores
      .filter(({ article, metrics, isConflicting }) => {
        if (matrixFilter === 'needs-work' && metrics.score >= 75) return false;
        if (matrixFilter === 'missing-meta' && metrics.hasMetaDesc) return false;
        if (matrixFilter === 'missing-alt' && metrics.hasAltText) return false;
        if (matrixFilter === 'noindex' && !article.noIndex) return false;
        if (matrixFilter === 'conflicts' && !isConflicting) return false;
        if (!q) return true;
        return (
          article.title.toLowerCase().includes(q) ||
          (article.seoTitle || '').toLowerCase().includes(q) ||
          (article.focusKeywords || '').toLowerCase().includes(q) ||
          article.slug.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => a.metrics.score - b.metrics.score);
  }, [articleScores, matrixSearch, matrixFilter]);

  const filteredRedirects = useMemo(() => {
    const q = redirectSearch.trim().toLowerCase();
    if (!q) return redirects;
    return redirects.filter(
      (r) => r.fromPath.toLowerCase().includes(q) || r.toPath.toLowerCase().includes(q)
    );
  }, [redirects, redirectSearch]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSaved(false);
    setError(null);
    try {
      await saveSiteSetting('global', form);
      await onRefresh();
      setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save SEO defaults.');
    } finally {
      setSaving(false);
    }
  };

  const startCreateRule = () => {
    setEditingRule({
      id: makeId('redir'),
      fromPath: '/',
      toPath: '/',
      statusCode: 301,
      active: true,
    });
    setIsNewRule(true);
    setRuleError(null);
    setRuleNotice(null);
  };

  const handleSaveRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRule) return;
    if (!editingRule.fromPath.trim() || !editingRule.toPath.trim()) {
      setRuleError('Both source path and target destination are required.');
      return;
    }
    setSavingRule(true);
    setRuleError(null);
    setRuleNotice(null);
    try {
      await saveRedirectRule(editingRule, isNewRule);
      await Promise.all([loadRedirects(), onRefresh()]);
      setRuleNotice(
        `${editingRule.statusCode} redirect "${editingRule.fromPath}" → "${editingRule.toPath}" saved.`
      );
      setEditingRule(null);
    } catch (err) {
      setRuleError(err instanceof Error ? err.message : 'Unable to save redirect rule.');
    } finally {
      setSavingRule(false);
    }
  };

  const handleToggleRule = async (rule: RedirectRule) => {
    setRuleError(null);
    try {
      await saveRedirectRule({ ...rule, active: !rule.active }, false);
      await Promise.all([loadRedirects(), onRefresh()]);
    } catch (err) {
      setRuleError(err instanceof Error ? err.message : 'Unable to toggle redirect.');
    }
  };

  const executeDeleteRule = async () => {
    if (!pendingDeleteRule) return;
    setDeletingRule(true);
    setRuleError(null);
    try {
      await deleteRedirectRuleById(pendingDeleteRule);
      await Promise.all([loadRedirects(), onRefresh()]);
      setRuleNotice(`Deleted redirect "${pendingDeleteRule.fromPath}".`);
      setPendingDeleteRule(null);
    } catch (err) {
      setRuleError(err instanceof Error ? err.message : 'Unable to delete redirect.');
      setPendingDeleteRule(null);
    } finally {
      setDeletingRule(false);
    }
  };

  const tabs: Array<{
    id: SeoTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
    badgeTone?: 'warn' | 'danger' | 'neutral';
  }> = [
    {
      id: 'overview',
      label: 'Overview & Audit',
      icon: Activity,
      badge: dropAlertCounts.active || undefined,
      badgeTone: dropAlertCounts.critical > 0 ? 'danger' : 'warn',
    },
    {
      id: 'scanner',
      label: 'Meta & Link Scanner',
      icon: ScanSearch,
      badge: scannerIssueSummary.critical || scannerIssueSummary.warnings || undefined,
      badgeTone: scannerIssueSummary.critical > 0 ? 'danger' : 'warn',
    },
    {
      id: 'content-audit',
      label: 'Content Audit',
      icon: ShieldAlert,
      badge: contentAuditIssueCount || undefined,
      badgeTone: contentAuditIssueCount > 0 ? 'warn' : 'neutral',
    },
    { id: 'competitors', label: 'Competitors', icon: Trophy },
    { id: 'keyword-gaps', label: 'Keyword Gaps', icon: Compass },
    {
      id: 'backlinks',
      label: 'Backlinks',
      icon: Globe2,
      badge: lostBacklinksCount || undefined,
      badgeTone: lostBacklinksCount > 0 ? 'danger' : 'neutral',
    },
    {
      id: 'bulk-editor',
      label: 'Bulk AI Editor',
      icon: Wand2,
      badge: bulkEditorFlaggedCount || undefined,
      badgeTone: bulkEditorFlaggedCount > 0 ? 'warn' : 'neutral',
    },
    { id: 'ai-grader', label: 'AI Content Grader', icon: Sparkles },
    {
      id: 'links',
      label: 'Internal Links',
      icon: Link2,
      badge: internalLinkAnalysis.orphanArticles.length || internalLinkAnalysis.totalOpportunities || undefined,
      badgeTone: internalLinkAnalysis.orphanArticles.length > 0 ? 'danger' : 'neutral',
    },
    {
      id: 'meta-validator',
      label: 'Meta Validator',
      icon: FileSearch,
      badge: metaIssueCount || undefined,
      badgeTone: metaIssueCount > 0 ? 'warn' : 'neutral',
    },
    { id: 'serp', label: 'SERP & Social Lab', icon: Eye },
    { id: 'research', label: 'Keyword Research', icon: Target },
    {
      id: 'keywords',
      label: 'Keywords & Conflicts',
      icon: Layers,
      badge: cannibalization.conflicts.length || undefined,
      badgeTone: cannibalization.conflicts.some((c) => c.severity === 'high') ? 'danger' : 'warn',
    },
    { id: 'schema', label: 'Schema & Sitemap', icon: Code2 },
    {
      id: 'tags',
      label: 'Site Tags & GA4',
      icon: Tag,
      badge: activeTagsCount && activeTagsCount > 0 ? activeTagsCount : undefined,
      badgeTone: 'neutral',
    },
    {
      id: 'redirects',
      label: 'Redirects & Settings',
      icon: Settings2,
      badge: redirectIssues.length || undefined,
      badgeTone: redirectIssues.some((i) => i.severity === 'error') ? 'danger' : 'warn',
    },
    {
      id: 'matrix',
      label: 'All Posts Matrix',
      icon: Table2,
      badge: needsWorkCount || undefined,
      badgeTone: 'neutral',
    },
  ];

  const affiliateHealthSummary = useMemo(() => {
    const store = loadLinkHealthStore();
    let broken = 0;
    let warning = 0;
    Object.values(store.resultsById).forEach((res) => {
      if (res?.status === 'broken') broken += 1;
      else if (res?.status === 'warning') warning += 1;
    });
    return { broken, warning, lastScanAt: store.lastScanAt };
  }, []);

  const tabGroups: Array<{ id: string; label: string; tabIds: SeoTab[] }> = [
    { id: 'setup', label: 'Health & Setup', tabIds: ['overview', 'scanner', 'tags', 'redirects'] },
    {
      id: 'content',
      label: 'Content & Speed',
      tabIds: ['bulk-editor', 'ai-grader', 'content-audit', 'meta-validator', 'links'],
    },
    {
      id: 'growth',
      label: 'Rankings & Growth',
      tabIds: ['competitors', 'keyword-gaps', 'research', 'keywords', 'backlinks'],
    },
    { id: 'schema', label: 'Schema & Catalog', tabIds: ['schema', 'serp', 'matrix'] },
  ];

  const tabsById = new Map(tabs.map((t) => [t.id, t]));
  const normalizedNavQuery = navQuery.trim().toLowerCase();
  const visibleGroups = tabGroups
    .map((group) => {
      const items = group.tabIds
        .map((id) => tabsById.get(id))
        .filter((item): item is (typeof tabs)[number] => Boolean(item))
        .filter((item) =>
          !normalizedNavQuery
            ? true
            : item.label.toLowerCase().includes(normalizedNavQuery) ||
              group.label.toLowerCase().includes(normalizedNavQuery)
        );
      const alertTotal = items.reduce((sum, item) => sum + (item.badge || 0), 0);
      const hasDanger = items.some((item) => item.badgeTone === 'danger' && (item.badge || 0) > 0);
      return { ...group, items, alertTotal, hasDanger };
    })
    .filter((group) => group.items.length > 0);

  return (
    <div className="max-w-7xl space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-serif text-3xl font-semibold text-[#34312F]">SEO Command Center</h1>
          <p className="text-sm text-[#6B645E] mt-1">
            Audit site health, preview Google &amp; social snippets, resolve keyword overlaps, validate schema, and manage redirects.
          </p>
        </div>

        <div className="flex items-center gap-2.5 text-xs shrink-0">
          {onNavigateAffiliateHealth && (
            <button
              type="button"
              onClick={onNavigateAffiliateHealth}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white border border-[#DFD5CA] rounded-lg text-[#34312F] hover:border-[#A56572] cursor-pointer"
            >
              <Link2 className="w-3.5 h-3.5 text-[#A56572]" />
              <span>Link Health</span>
              {affiliateHealthSummary.broken > 0 && (
                <span className="px-1.5 py-0.5 rounded bg-[#FDF2F2] text-[#9E3535] text-[10px] font-semibold tabular-nums leading-none">
                  {affiliateHealthSummary.broken}
                </span>
              )}
            </button>
          )}
          <a
            href="/sitemap.xml"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white border border-[#DFD5CA] rounded-lg text-[#34312F] hover:bg-[#F8F4F0]"
          >
            <span>sitemap.xml</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
          <a
            href="/robots.txt"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white border border-[#DFD5CA] rounded-lg text-[#34312F] hover:bg-[#F8F4F0]"
          >
            <span>robots.txt</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      </div>

      {/* Active In-Dashboard Drop Alert Banner */}
      {dropAlertCounts.active > 0 && (
        <div
          className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 rounded-xl border text-xs ${
            dropAlertCounts.critical > 0
              ? 'bg-[#FDF2F2] border-[#F1D5D5] text-[#9E3535]'
              : 'bg-[#FFFBF2] border-[#EAD7B1] text-[#6B4F1D]'
          }`}
        >
          <div className="flex items-center gap-2 font-medium">
            <Bell className="w-4 h-4 shrink-0" />
            <span>
              {dropAlertCounts.active} active ranking or traffic drop alert
              {dropAlertCounts.active === 1 ? '' : 's'} detected
              {dropAlertCounts.critical > 0
                ? ` (${dropAlertCounts.critical} critical).`
                : '.'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              setActiveTab('overview');
              window.setTimeout(() => {
                document.getElementById('seo-drop-alerts')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              }, 80);
            }}
            className="px-3 py-1.5 bg-white border border-current/25 rounded-lg font-medium hover:opacity-90 cursor-pointer shrink-0"
          >
            Review Alerts
          </button>
        </div>
      )}

      {/* Affiliate Dead-Link Alert Banner */}
      {onNavigateAffiliateHealth &&
        (affiliateHealthSummary.broken > 0 || affiliateHealthSummary.warning > 0) && (
          <div
            className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 rounded-xl border text-xs ${
              affiliateHealthSummary.broken > 0
                ? 'bg-[#FDF2F2] border-[#F1D5D5] text-[#9E3535]'
                : 'bg-[#FFFBF2] border-[#EAD7B1] text-[#6B4F1D]'
            }`}
          >
            <div className="flex items-center gap-2 font-medium">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>
                Last affiliate scan flagged{' '}
                {affiliateHealthSummary.broken > 0
                  ? `${affiliateHealthSummary.broken} broken`
                  : ''}
                {affiliateHealthSummary.broken > 0 && affiliateHealthSummary.warning > 0
                  ? ' and '
                  : ''}
                {affiliateHealthSummary.warning > 0
                  ? `${affiliateHealthSummary.warning} warning`
                  : ''}{' '}
                outbound link{affiliateHealthSummary.broken + affiliateHealthSummary.warning === 1 ? '' : 's'}.
              </span>
            </div>
            <button
              type="button"
              onClick={onNavigateAffiliateHealth}
              className="px-3 py-1.5 bg-white border border-current/25 rounded-lg font-medium hover:opacity-90 cursor-pointer shrink-0"
            >
              Inspect Dead Links
            </button>
          </div>
        )}

      {/* Mobile Grouped Tool Selector */}
      <div className="lg:hidden bg-white border border-[#EAE1D8] rounded-xl p-3 flex items-center gap-3">
        <label htmlFor="seo-tool-select" className="text-xs font-medium text-[#6B645E] shrink-0">
          SEO Tool
        </label>
        <select
          id="seo-tool-select"
          value={activeTab}
          onChange={(e) => setActiveTab(e.target.value as SeoTab)}
          className="flex-1 min-w-0 px-3 py-2 bg-[#FAF7F4] border border-[#DFD5CA] rounded-lg text-xs font-medium text-[#34312F] focus:outline-none focus:border-[#A56572]"
        >
          {tabGroups.map((group) => (
            <optgroup key={group.id} label={group.label}>
              {group.tabIds.map((id) => {
                const tab = tabsById.get(id);
                if (!tab) return null;
                return (
                  <option key={tab.id} value={tab.id}>
                    {tab.label}
                    {typeof tab.badge === 'number' && tab.badge > 0 ? ` (${tab.badge})` : ''}
                  </option>
                );
              })}
            </optgroup>
          ))}
        </select>
      </div>

      {/* Desktop Grouped Sidebar + Active Panel */}
      <div className="flex flex-col lg:flex-row gap-6 items-start">
        <aside
          aria-label="SEO tools navigation"
          className="hidden lg:block w-64 shrink-0 sticky top-6 bg-white border border-[#EAE1D8] rounded-2xl p-3 space-y-4"
        >
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#8A8078] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={navQuery}
              onChange={(e) => setNavQuery(e.target.value)}
              placeholder="Filter SEO tools..."
              aria-label="Filter SEO tools"
              className="w-full pl-8 pr-7 py-2 bg-[#FAF7F4] border border-[#E5DBD1] rounded-lg text-xs text-[#34312F] placeholder:text-[#8A8078] focus:outline-none focus:border-[#A56572]"
            />
            {navQuery && (
              <button
                type="button"
                onClick={() => setNavQuery('')}
                aria-label="Clear SEO tool filter"
                className="absolute right-2 top-1/2 -translate-y-1/2 text-[#8A8078] hover:text-[#34312F] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <nav className="space-y-4">
            {visibleGroups.map((group) => (
              <div key={group.id} className="space-y-1">
                <div className="px-2.5 flex items-center justify-between text-[10px] uppercase tracking-widest font-semibold text-[#8A8078]">
                  <span>{group.label}</span>
                  {group.alertTotal > 0 && (
                    <span
                      className={`tabular-nums ${
                        group.hasDanger ? 'text-[#9E3535]' : 'text-[#8C715B]'
                      }`}
                    >
                      {group.alertTotal}
                    </span>
                  )}
                </div>
                <div className="space-y-0.5">
                  {group.items.map((tab) => {
                    const Icon = tab.icon;
                    const active = activeTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setActiveTab(tab.id)}
                        className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer text-left border-l-2 ${
                          active
                            ? 'bg-[#F8F1F2] border-[#A56572] text-[#34312F]'
                            : 'border-transparent text-[#5E5751] hover:bg-[#FAF7F4] hover:text-[#34312F]'
                        }`}
                      >
                        <span className="inline-flex items-center gap-2 min-w-0">
                          <Icon
                            className={`w-3.5 h-3.5 shrink-0 ${
                              active ? 'text-[#A56572]' : 'text-[#8A8078]'
                            }`}
                          />
                          <span className="truncate">{tab.label}</span>
                        </span>
                        {typeof tab.badge === 'number' && tab.badge > 0 && (
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-semibold tabular-nums shrink-0 ${
                              tab.badgeTone === 'danger'
                                ? 'bg-[#FDF2F2] text-[#9E3535] border border-[#F1D5D5]'
                                : tab.badgeTone === 'warn'
                                ? 'bg-[#FFFBF2] text-[#6B4F1D] border border-[#EAD7B1]'
                                : 'bg-[#F3ECE6] text-[#5E5751]'
                            }`}
                          >
                            {tab.badge}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
            {visibleGroups.length === 0 && (
              <p className="px-2.5 py-4 text-xs text-center text-[#8A8078]">
                No SEO tools match &ldquo;{navQuery}&rdquo;.
              </p>
            )}
          </nav>
        </aside>

        <div className="flex-1 min-w-0 w-full space-y-6">
        <Suspense fallback={<SeoTabFallback />}>

      {/* TAB: Overview & Audit */}
      {activeTab === 'overview' && (
        <div className="space-y-6">
          <SeoOverallHealthGaugeCard
            globalSettings={form}
            articles={articles}
            categories={categories}
            products={products}
            authors={authors}
            healthAlertThreshold={healthAlertThreshold}
            healthAlertEnabled={healthAlertEnabled}
            onHealthSnapshotChange={handleHealthSnapshotChange}
            onJumpToAlerts={handleJumpToAlerts}
            onNavigateTab={handleGaugeNavigateTab}
            onJumpToDensity={handleJumpToDensity}
          />

          <Seo30DayTrendCard
            healthSnapshot={healthSnapshot}
            targetScore={healthAlertThreshold}
          />

          {/* Quick Tool Jump Row */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <button
              type="button"
              onClick={() => setActiveTab('scanner')}
              className="text-left bg-white border border-[#EAE1D8] hover:border-[#A56572] rounded-xl p-4 transition-colors cursor-pointer space-y-1"
            >
              <div className="flex items-center justify-between text-[#A56572]">
                <ScanSearch className="w-4 h-4" />
                <span
                  className={`text-[11px] font-semibold tabular-nums ${
                    scannerIssueSummary.critical > 0 ? 'text-[#9E3535]' : 'text-[#2D5F36]'
                  }`}
                >
                  {scannerIssueSummary.critical > 0
                    ? `${scannerIssueSummary.critical} critical`
                    : `${scannerIssueSummary.score}/100`}
                </span>
              </div>
              <p className="font-serif text-base font-semibold text-[#34312F]">Meta &amp; Link Scanner</p>
              <p className="text-xs text-[#6B645E]">
                Automated checker for titles, meta tags, canonicals, OG tags &amp; broken links.
              </p>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('links')}
              className="text-left bg-white border border-[#EAE1D8] hover:border-[#C9A98F] rounded-xl p-4 transition-colors cursor-pointer space-y-1"
            >
              <div className="flex items-center justify-between text-[#A56572]">
                <Link2 className="w-4 h-4" />
                <span className="text-[11px] font-semibold tabular-nums text-[#6B4F1D]">
                  {internalLinkAnalysis.totalOpportunities} suggestion{internalLinkAnalysis.totalOpportunities === 1 ? '' : 's'}
                </span>
              </div>
              <p className="font-serif text-base font-semibold text-[#34312F]">Internal Links</p>
              <p className="text-xs text-[#6B645E]">
                One-click links to related reviews and orphan page rescue.
              </p>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('ai-grader')}
              className="text-left bg-white border border-[#EAE1D8] hover:border-[#C9A98F] rounded-xl p-4 transition-colors cursor-pointer space-y-1"
            >
              <div className="flex items-center justify-between text-[#A56572]">
                <Sparkles className="w-4 h-4" />
                <ArrowRight className="w-3.5 h-3.5 text-[#8A8078]" />
              </div>
              <p className="font-serif text-base font-semibold text-[#34312F]">AI Content Grader</p>
              <p className="text-xs text-[#6B645E]">
                6-category AI SEO scorecard with actionable fixes and rewrites.
              </p>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('research')}
              className="text-left bg-white border border-[#EAE1D8] hover:border-[#C9A98F] rounded-xl p-4 transition-colors cursor-pointer space-y-1"
            >
              <div className="flex items-center justify-between text-[#A56572]">
                <Target className="w-4 h-4" />
                <ArrowRight className="w-3.5 h-3.5 text-[#8A8078]" />
              </div>
              <p className="font-serif text-base font-semibold text-[#34312F]">Keyword Research</p>
              <p className="text-xs text-[#6B645E]">
                Estimate keyword difficulty, search volume, and quick-win gaps.
              </p>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('serp')}
              className="text-left bg-white border border-[#EAE1D8] hover:border-[#C9A98F] rounded-xl p-4 transition-colors cursor-pointer space-y-1"
            >
              <div className="flex items-center justify-between text-[#A56572]">
                <Eye className="w-4 h-4" />
                <ArrowRight className="w-3.5 h-3.5 text-[#8A8078]" />
              </div>
              <p className="font-serif text-base font-semibold text-[#34312F]">SERP &amp; Social Lab</p>
              <p className="text-xs text-[#6B645E]">
                Preview Google desktop/mobile results and pixel-width limits live.
              </p>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('keywords')}
              className="text-left bg-white border border-[#EAE1D8] hover:border-[#C9A98F] rounded-xl p-4 transition-colors cursor-pointer space-y-1"
            >
              <div className="flex items-center justify-between text-[#A56572]">
                <Layers className="w-4 h-4" />
                <span className="text-[11px] font-semibold tabular-nums text-[#6B4F1D]">
                  {cannibalization.conflicts.length} conflict{cannibalization.conflicts.length === 1 ? '' : 's'}
                </span>
              </div>
              <p className="font-serif text-base font-semibold text-[#34312F]">Keyword Conflicts</p>
              <p className="text-xs text-[#6B645E]">
                Spot competing posts and fill missing focus keywords fast.
              </p>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('schema')}
              className="text-left bg-white border border-[#EAE1D8] hover:border-[#C9A98F] rounded-xl p-4 transition-colors cursor-pointer space-y-1"
            >
              <div className="flex items-center justify-between text-[#A56572]">
                <Code2 className="w-4 h-4" />
                <ArrowRight className="w-3.5 h-3.5 text-[#8A8078]" />
              </div>
              <p className="font-serif text-base font-semibold text-[#34312F]">Schema Tester</p>
              <p className="text-xs text-[#6B645E]">
                Interactively edit, preview &amp; verify review JSON-LD, stars, pros/cons &amp; sitemaps.
              </p>
            </button>
          </div>

          <SeoDropAlertsCard
            articles={articles}
            healthSnapshot={healthSnapshot}
            onConfigChange={handleAlertConfigChange}
            onOpenArticleEditor={(id) => onEditArticle(id)}
            onActiveCountChange={handleAlertCountsChange}
          />

          <div id="seo-keyword-density-chart">
            <SeoKeywordDensityChartCard
              articles={articles}
              onQuickEdit={(art) => setQuickEditArticle(art)}
              onOpenFullEditor={(id) => onEditArticle(id)}
            />
          </div>

          <SeoHistoricalTrendsCard />

          <SeoHealthAuditCard
            globalSettings={form}
            articles={articles}
            categories={categories}
            products={products}
            authors={authors}
            redirects={redirects}
            canEditGlobal={canEditGlobal}
            onEditArticle={onEditArticle}
            onRefresh={onRefresh}
          />
        </div>
      )}

      {/* TAB: Automated Meta-Tag Checker & Broken Link Scanner */}
      {activeTab === 'scanner' && (
        <SeoAutoScannerTab
          articles={articles}
          categories={categories}
          products={products}
          authors={authors}
          redirects={redirects}
          globalSettings={form}
          onRefresh={onRefresh}
          onOpenFullEditor={(id) => onEditArticle(id)}
        />
      )}

      {/* TAB: Content Audit */}
      {activeTab === 'content-audit' && (
        <SeoContentAuditTool
          articles={articles}
          onRefresh={onRefresh}
          onOpenFullEditor={(id) => onEditArticle(id)}
        />
      )}

      {/* TAB: Competitor Keyword Comparison */}
      {activeTab === 'competitors' && (
        <SeoCompetitorComparisonTab articles={articles} />
      )}

      {/* TAB: Automated Keyword Gap Analysis */}
      {activeTab === 'keyword-gaps' && (
        <SeoKeywordGapTool
          articles={articles}
          categories={categories}
          onRefresh={onRefresh}
          onOpenCompetitorsTab={() => setActiveTab('competitors')}
        />
      )}

      {/* TAB: Backlink Monitor */}
      {activeTab === 'backlinks' && (
        <SeoBacklinkMonitorTab
          articles={articles}
          onEditArticle={(id) => onEditArticle(id)}
          onLostCountChange={setLostBacklinksCount}
        />
      )}

      {/* TAB: Bulk AI Meta & Alt-Text Editor */}
      {activeTab === 'bulk-editor' && (
        <SeoBulkEditorTab
          articles={articles}
          globalSettings={form}
          products={products}
          categories={categories}
          canEditGlobal={canEditGlobal}
          onRefresh={onRefresh}
          onEditArticle={(id) => onEditArticle(id)}
        />
      )}

      {/* TAB: AI Content Grader */}
      {activeTab === 'ai-grader' && (
        <SeoAiContentGraderCard
          articles={articles}
          onRefresh={onRefresh}
          onOpenFullEditor={(id) => onEditArticle(id)}
        />
      )}

      {/* TAB: Internal Links */}
      {activeTab === 'links' && (
        <SeoInternalLinkTool
          articles={articles}
          onRefresh={onRefresh}
          onOpenFullEditor={(id) => onEditArticle(id)}
        />
      )}

      {/* TAB: Meta Validator */}
      {activeTab === 'meta-validator' && (
        <SeoMetaValidatorCard
          articles={articles}
          globalSettings={form}
          onRefresh={onRefresh}
          onOpenFullEditor={(id) => onEditArticle(id)}
        />
      )}

      {/* TAB: SERP & Social Lab */}
      {activeTab === 'serp' && (
        <SeoSerpSocialLab
          articles={articles}
          globalSettings={form}
          onRefresh={onRefresh}
          onOpenFullEditor={(id) => onEditArticle(id)}
        />
      )}

      {/* TAB: Keyword Research */}
      {activeTab === 'research' && (
        <SeoKeywordResearchTool articles={articles} onRefresh={onRefresh} />
      )}

      {/* TAB: Keywords & Conflicts */}
      {activeTab === 'keywords' && (
        <SeoCannibalizationCard
          articles={articles}
          onQuickEdit={(art) => setQuickEditArticle(art)}
          onOpenFullEditor={(id) => onEditArticle(id)}
        />
      )}

      {/* TAB: Schema & Sitemap */}
      {activeTab === 'schema' && (
        <div className="space-y-6">
          <SeoReviewSchemaTester
            articles={articles}
            products={products}
            globalSettings={form}
            onEditArticle={(id) => onEditArticle(id)}
          />
          <SeoSchemaValidatorCard
            articles={articles}
            products={products}
            globalSettings={form}
          />
          <SitemapGeneratorSubmitterCard
            articles={articles}
            categories={categories}
            products={products}
            authors={authors}
          />
          <SitemapViewerCard articles={articles} />
        </div>
      )}

      {/* TAB: Site Tags & GA4 */}
      {activeTab === 'tags' && (
        <SeoTagsManagerTab
          canEditGlobal={canEditGlobal}
          onActiveTagsCountChange={handleActiveTagsCountChange}
        />
      )}

      {/* TAB: Redirects & Settings */}
      {activeTab === 'redirects' && (
        <div className="space-y-6">
          {canEditGlobal && (
            <form
              onSubmit={handleSave}
              className="bg-white border border-[#EAE1D8] rounded-xl p-6 space-y-4"
            >
              <div className="flex items-center justify-between gap-3">
                <h2 className="font-serif text-xl font-semibold text-[#34312F]">
                  Global Search, Verification &amp; Indexing
                </h2>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 bg-[#34312F] text-white text-sm font-medium rounded-lg hover:bg-[#4B4643] disabled:opacity-60 cursor-pointer"
                >
                  {saving ? 'Saving...' : 'Save SEO Defaults'}
                </button>
              </div>

              {error && (
                <div className="p-3 bg-[#FDF2F2] border border-[#F1D5D5] rounded-lg text-xs text-[#9E3535]">
                  {error}
                </div>
              )}
              {saved && (
                <div className="p-3 bg-[#F4F8F4] border border-[#D4E4D4] rounded-lg text-xs text-[#2D5F36]">
                  Global SEO defaults updated.
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-[#5E5751] mb-1">
                  Default SEO Title
                </label>
                <input
                  type="text"
                  value={form.seoDefaultTitle}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, seoDefaultTitle: e.target.value }))
                  }
                  className="w-full px-3.5 py-2 border border-[#DFD5CA] rounded-lg text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#5E5751] mb-1">
                  Default Meta Description
                </label>
                <textarea
                  rows={2}
                  value={form.seoDefaultDescription}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, seoDefaultDescription: e.target.value }))
                  }
                  className="w-full px-3.5 py-2 border border-[#DFD5CA] rounded-lg text-sm"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-[#5E5751] mb-1">
                    Default Open Graph Image URL
                  </label>
                  <input
                    type="text"
                    value={form.seoOgImage}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, seoOgImage: e.target.value }))
                    }
                    className="w-full px-3.5 py-2 border border-[#DFD5CA] rounded-lg text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#5E5751] mb-1">
                    Google Search Console Verification Token
                  </label>
                  <input
                    type="text"
                    value={form.googleSiteVerification || ''}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, googleSiteVerification: e.target.value }))
                    }
                    placeholder="Paste meta content verification code..."
                    className="w-full px-3.5 py-2 border border-[#DFD5CA] rounded-lg text-xs font-mono"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 text-sm text-[#34312F] pt-1">
                <input
                  type="checkbox"
                  checked={form.robotsAllowIndexing}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, robotsAllowIndexing: e.target.checked }))
                  }
                />
                <span>Allow search engines to index public pages (robots.txt)</span>
              </label>
            </form>
          )}

          {/* Enhanced Redirect Manager */}
          <section className="bg-white border border-[#EAE1D8] rounded-xl p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <GitBranch className="w-4 h-4 text-[#A56572]" />
                  <h2 className="font-serif text-xl font-semibold text-[#34312F]">
                    Redirect Manager
                  </h2>
                </div>
                <p className="text-xs text-[#7B736C] mt-0.5">
                  Manage permanent (301) and temporary (302) redirects with automatic loop and chain detection.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-[#8A8078] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={redirectSearch}
                    onChange={(e) => setRedirectSearch(e.target.value)}
                    placeholder="Search paths..."
                    className="pl-8 pr-3 py-2 bg-[#FAF7F4] border border-[#DFD5CA] rounded-lg text-xs"
                  />
                </div>
                <button
                  type="button"
                  onClick={startCreateRule}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#34312F] text-white text-xs font-medium rounded-lg hover:bg-[#4B4643] cursor-pointer shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Redirect</span>
                </button>
              </div>
            </div>

            {redirectIssues.length > 0 && (
              <div className="p-3.5 bg-[#FFFBF2] border border-[#EAD7B1] rounded-xl text-xs text-[#6B4F1D] space-y-1">
                <p className="font-semibold flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 text-[#9E3535]" />
                  <span>{redirectIssues.length} redirect health issue(s) detected</span>
                </p>
                <ul className="list-disc pl-5 space-y-0.5">
                  {redirectIssues.slice(0, 4).map((iss, idx) => (
                    <li key={`${iss.ruleId}-${idx}`}>{iss.message}</li>
                  ))}
                </ul>
              </div>
            )}

            {ruleError && (
              <div className="p-3 bg-[#FDF2F2] border border-[#F1D5D5] rounded-lg text-xs text-[#9E3535]">
                {ruleError}
              </div>
            )}
            {ruleNotice && (
              <div className="p-3 bg-[#F4F8F4] border border-[#D4E4D4] rounded-lg text-xs text-[#2D5F36]">
                {ruleNotice}
              </div>
            )}

            {editingRule && (
              <form
                onSubmit={handleSaveRule}
                className="bg-[#FAF7F4] border border-[#EAE1D8] rounded-xl p-4 space-y-3"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#34312F]">
                    {isNewRule ? 'New Redirect Rule' : 'Edit Redirect Rule'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setEditingRule(null)}
                    className="p-1 text-[#7B736C] hover:text-[#34312F] cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
                  <input
                    type="text"
                    required
                    value={editingRule.fromPath}
                    onChange={(e) =>
                      setEditingRule((prev) =>
                        prev ? { ...prev, fromPath: e.target.value } : prev
                      )
                    }
                    placeholder="/old-path"
                    className="sm:col-span-4 px-3 py-2 bg-white border border-[#DFD5CA] rounded-lg text-xs font-mono"
                  />
                  <input
                    type="text"
                    required
                    value={editingRule.toPath}
                    onChange={(e) =>
                      setEditingRule((prev) =>
                        prev ? { ...prev, toPath: e.target.value } : prev
                      )
                    }
                    placeholder="/new-destination or https://..."
                    className="sm:col-span-5 px-3 py-2 bg-white border border-[#DFD5CA] rounded-lg text-xs font-mono"
                  />
                  <select
                    value={editingRule.statusCode}
                    onChange={(e) =>
                      setEditingRule((prev) =>
                        prev
                          ? { ...prev, statusCode: Number(e.target.value) === 302 ? 302 : 301 }
                          : prev
                      )
                    }
                    className="sm:col-span-3 px-3 py-2 bg-white border border-[#DFD5CA] rounded-lg text-xs"
                  >
                    <option value={301}>301 Permanent</option>
                    <option value={302}>302 Temporary</option>
                  </select>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <label className="flex items-center gap-2 text-xs text-[#34312F]">
                    <input
                      type="checkbox"
                      checked={editingRule.active}
                      onChange={(e) =>
                        setEditingRule((prev) =>
                          prev ? { ...prev, active: e.target.checked } : prev
                        )
                      }
                    />
                    <span>Active rule</span>
                  </label>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingRule(null)}
                      className="px-3.5 py-1.5 border border-[#DFD5CA] bg-white rounded-lg text-xs cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={savingRule}
                      className="px-4 py-1.5 bg-[#34312F] text-white rounded-lg text-xs font-medium hover:bg-[#4B4643] disabled:opacity-60 cursor-pointer"
                    >
                      {savingRule ? 'Saving...' : 'Save Redirect'}
                    </button>
                  </div>
                </div>
              </form>
            )}

            <div className="border border-[#EAE1D8] rounded-xl overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-[#FAF7F4] border-b border-[#EAE1D8] uppercase tracking-wider text-[#7B736C]">
                  <tr>
                    <th className="text-left px-4 py-2.5 font-medium">From</th>
                    <th className="text-left px-4 py-2.5 font-medium">To</th>
                    <th className="text-left px-4 py-2.5 font-medium">Type</th>
                    <th className="text-left px-4 py-2.5 font-medium">Status</th>
                    <th className="text-right px-4 py-2.5 font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F3ECE6]">
                  {filteredRedirects.map((rule) => {
                    const issue = redirectIssueByRuleId.get(rule.id);
                    return (
                      <tr key={rule.id} className="hover:bg-[#FAF7F4]/60">
                        <td className="px-4 py-2.5 font-mono text-[#34312F]">
                          <div className="flex items-center gap-1.5">
                            {issue && (
                              <span title={issue.message}>
                                <AlertTriangle
                                  className={`w-3.5 h-3.5 shrink-0 ${
                                    issue.severity === 'error'
                                      ? 'text-[#9E3535]'
                                      : 'text-[#C9A98F]'
                                  }`}
                                />
                              </span>
                            )}
                            <span>{rule.fromPath}</span>
                          </div>
                        </td>
                        <td className="px-4 py-2.5 font-mono text-[#5E5751]">
                          <span className="inline-flex items-center gap-1.5">
                            <ArrowRight className="w-3 h-3 text-[#A56572]" />
                            {rule.toPath}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 tabular-nums font-medium">{rule.statusCode}</td>
                        <td className="px-4 py-2.5">
                          <button
                            type="button"
                            onClick={() => handleToggleRule(rule)}
                            className={`font-medium cursor-pointer ${
                              rule.active ? 'text-emerald-800' : 'text-[#8A8078]'
                            }`}
                          >
                            {rule.active ? 'Active' : 'Paused'}
                          </button>
                        </td>
                        <td className="px-4 py-2.5 text-right space-x-3 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingRule({ ...rule });
                              setIsNewRule(false);
                              setRuleError(null);
                            }}
                            className="text-[#34312F] hover:underline cursor-pointer"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => setPendingDeleteRule(rule)}
                            aria-label={`Delete redirect ${rule.fromPath}`}
                            className="text-red-700 hover:underline inline-flex items-center cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                  {filteredRedirects.length === 0 && (
                    <tr>
                      <td colSpan={5} className="px-4 py-6 text-center text-[#7B736C]">
                        {redirects.length === 0
                          ? 'No redirect rules configured yet.'
                          : 'No redirects match your search.'}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* TAB: All Posts SEO Matrix */}
      {activeTab === 'matrix' && (
        <section className="bg-white border border-[#EAE1D8] rounded-xl overflow-hidden">
          <div className="p-5 border-b border-[#EFE8E1] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div>
              <h2 className="font-serif text-xl font-semibold text-[#34312F]">
                Article SEO Matrix ({filteredMatrixRows.length}/{articles.length})
              </h2>
              <p className="text-xs text-[#7B736C] mt-0.5">
                Sorted lowest score first so your highest-impact optimizations sit at the top.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#8A8078] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={matrixSearch}
                  onChange={(e) => setMatrixSearch(e.target.value)}
                  placeholder="Search posts or keywords..."
                  className="pl-8 pr-3 py-1.5 bg-[#FAF7F4] border border-[#DFD5CA] rounded-lg text-xs"
                />
              </div>
              <select
                value={matrixFilter}
                onChange={(e) => setMatrixFilter(e.target.value as MatrixFilter)}
                aria-label="Filter SEO matrix"
                className="px-3 py-1.5 bg-white border border-[#DFD5CA] rounded-lg text-xs"
              >
                <option value="all">All Posts</option>
                <option value="needs-work">Needs Work (&lt;75)</option>
                <option value="missing-meta">Missing Meta Description</option>
                <option value="missing-alt">Missing Featured Alt</option>
                <option value="conflicts">Keyword Conflicts</option>
                <option value="noindex">Noindex</option>
              </select>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-[#FAF7F4] border-b border-[#EAE1D8] uppercase tracking-wider text-[#7B736C]">
                <tr>
                  <th className="text-left px-5 py-3 font-medium">Article</th>
                  <th className="text-left px-3 py-3 font-medium">Score</th>
                  <th className="text-left px-3 py-3 font-medium">Focus Keyword</th>
                  <th className="text-left px-3 py-3 font-medium">Words</th>
                  <th className="text-left px-3 py-3 font-medium">Top Issue</th>
                  <th className="text-right px-5 py-3 font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F3ECE6]">
                {filteredMatrixRows.map(({ article, metrics, isConflicting }) => {
                  const scoreCls =
                    metrics.score >= 85
                      ? 'text-[#2D5F36] bg-[#F4F8F4] border-[#D4E4D4]'
                      : metrics.score >= 65
                      ? 'text-[#6B4F1D] bg-[#FFFBF2] border-[#EAD7B1]'
                      : 'text-[#9E3535] bg-[#FDF2F2] border-[#F1D5D5]';
                  return (
                    <tr key={article.id} className="hover:bg-[#FAF7F4]/60">
                      <td className="px-5 py-3 max-w-[260px]">
                        <p className="font-medium text-[#34312F] truncate">{article.title}</p>
                        <p className="text-[11px] text-[#7B736C] mt-0.5 flex items-center gap-1.5">
                          <span className="capitalize">{article.status}</span>
                          {article.noIndex && (
                            <span className="text-[#9E3535] font-medium">· noindex</span>
                          )}
                          {isConflicting && (
                            <span className="text-[#9E3535] font-medium">· conflict</span>
                          )}
                        </p>
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        <span
                          className={`inline-block px-2 py-0.5 rounded-md border font-semibold tabular-nums ${scoreCls}`}
                        >
                          {metrics.score}
                        </span>
                      </td>
                      <td className="px-3 py-3 max-w-[180px] truncate text-[#5E5751]">
                        {article.focusKeywords || '—'}
                      </td>
                      <td className="px-3 py-3 tabular-nums text-[#5E5751]">
                        {metrics.wordCount}
                      </td>
                      <td className="px-3 py-3 max-w-[210px] truncate text-[#6B645E]">
                        {metrics.issues[0] || 'Looking great'}
                      </td>
                      <td className="px-5 py-3 text-right whitespace-nowrap space-x-3">
                        <button
                          type="button"
                          onClick={() => setQuickEditArticle(article)}
                          className="inline-flex items-center gap-1 font-medium text-[#A56572] hover:underline cursor-pointer"
                        >
                          <Pencil className="w-3 h-3" />
                          <span>Quick Edit</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onEditArticle(article.id)}
                          className="text-[#6B645E] hover:underline cursor-pointer"
                        >
                          Full
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {filteredMatrixRows.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-5 py-8 text-center text-[#7B736C]">
                      No articles match the selected filter.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}
        </Suspense>
        </div>
      </div>

      {quickEditArticle && (
        <Suspense fallback={null}>
          <SeoArticleQuickEditModal
            article={quickEditArticle}
            onClose={() => setQuickEditArticle(null)}
            onSaved={onRefresh}
            onOpenFullEditor={(id) => onEditArticle(id)}
          />
        </Suspense>
      )}

      <ConfirmDialog
        open={Boolean(pendingDeleteRule)}
        title="Delete redirect rule?"
        description={`Remove redirect from "${pendingDeleteRule?.fromPath || ''}"?`}
        confirmLabel="Delete"
        busy={deletingRule}
        onConfirm={executeDeleteRule}
        onCancel={() => setPendingDeleteRule(null)}
      />
    </div>
  );
}
