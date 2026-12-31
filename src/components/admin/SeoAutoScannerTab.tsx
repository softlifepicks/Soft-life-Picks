import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Download,
  ExternalLink,
  Link2Off,
  Loader2,
  Pencil,
  RefreshCw,
  ScanSearch,
  Search,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';
import { saveArticle } from '../../lib/cmsService';
import {
  exportAutoScanCsv,
  loadAutoScanCache,
  runExternalBrokenLinkProbe,
  runSeoAutoScan,
  saveAutoScanCache,
  type ArticleMetaScanResult,
  type ScannedLinkEntry,
  type ScannedLinkStatus,
  type ScanSeverity,
} from '../../lib/seoAutoScanner';
import type { ExternalLinkCheckResult } from '../../lib/seoContentAudit';
import type {
  Article,
  Category,
  GlobalSettingsData,
  Product,
  PublicAuthor,
  RedirectRule,
} from '../../types/cms';

interface SeoAutoScannerTabProps {
  articles: Article[];
  categories: Category[];
  products: Product[];
  authors: PublicAuthor[];
  redirects: RedirectRule[];
  globalSettings: GlobalSettingsData;
  onRefresh: () => Promise<void>;
  onOpenFullEditor: (articleId: string) => void;
}

type ScannerSubTab = 'issues' | 'meta' | 'links';
type LinkFilter = 'all' | 'broken' | 'internal' | 'external' | 'redirect' | 'bot-blocked' | 'ok';
type MetaFilter = 'all' | 'errors' | 'warnings' | 'passing';

function severityBadge(status: ScanSeverity): string {
  if (status === 'error') return 'bg-[#FDF2F2] text-[#9E3535] border-[#F1D5D5]';
  if (status === 'warning') return 'bg-[#FFFBF2] text-[#6B4F1D] border-[#EBDCBA]';
  return 'bg-[#F4F8F4] text-[#2D5F36] border-[#CFE1D2]';
}

function linkStatusBadge(status: ScannedLinkStatus): { cls: string; label: string } {
  switch (status) {
    case 'broken':
      return { cls: 'bg-[#FDF2F2] text-[#9E3535] border-[#F1D5D5]', label: 'Broken' };
    case 'draft-target':
      return { cls: 'bg-[#FDF2F2] text-[#9E3535] border-[#F1D5D5]', label: 'Draft Target' };
    case 'redirect':
      return { cls: 'bg-[#FFFBF2] text-[#6B4F1D] border-[#EBDCBA]', label: 'Redirect' };
    case 'bot-blocked':
      return { cls: 'bg-[#FFFBF2] text-[#6B4F1D] border-[#EBDCBA]', label: 'Bot-Blocked' };
    case 'blocked':
      return { cls: 'bg-[#FAF7F4] text-[#7B736C] border-[#DFD5CA]', label: 'Blocked' };
    case 'unchecked':
      return { cls: 'bg-[#FAF7F4] text-[#7B736C] border-[#DFD5CA]', label: 'Unchecked' };
    default:
      return { cls: 'bg-[#F4F8F4] text-[#2D5F36] border-[#CFE1D2]', label: 'Healthy' };
  }
}

export function SeoAutoScannerTab({
  articles,
  categories,
  products,
  authors,
  redirects,
  globalSettings,
  onRefresh,
  onOpenFullEditor,
}: SeoAutoScannerTabProps) {
  const initialCache = useMemo(() => loadAutoScanCache(), []);
  const [subTab, setSubTab] = useState<ScannerSubTab>('issues');
  const [scope, setScope] = useState<'published' | 'all'>('published');
  const [searchQuery, setSearchQuery] = useState('');
  const [metaFilter, setMetaFilter] = useState<MetaFilter>('all');
  const [linkFilter, setLinkFilter] = useState<LinkFilter>('all');
  const [autoScanOnOpen, setAutoScanOnOpen] = useState(initialCache.autoScanOnOpen);
  const [externalResults, setExternalResults] = useState<Record<string, ExternalLinkCheckResult>>(
    initialCache.externalResults
  );
  const [externalCheckedAt, setExternalCheckedAt] = useState<string | null>(
    initialCache.externalCheckedAt
  );
  const [scanningExternal, setScanningExternal] = useState(false);
  const [scanProgress, setScanProgress] = useState<{ done: number; total: number } | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [scanNotice, setScanNotice] = useState<string | null>(null);
  const [manualScanTick, setManualScanTick] = useState(0);

  // Quick Meta Edit state
  const [editingMeta, setEditingMeta] = useState<ArticleMetaScanResult | null>(null);
  const [editSeoTitle, setEditSeoTitle] = useState('');
  const [editMetaDesc, setEditMetaDesc] = useState('');
  const [editCanonical, setEditCanonical] = useState('');
  const [editKeyword, setEditKeyword] = useState('');
  const [savingMeta, setSavingMeta] = useState(false);

  const report = useMemo(
    () =>
      runSeoAutoScan({
        articles,
        categories,
        products,
        authors,
        redirects,
        globalSettings,
        externalResults,
        externalCheckedAt,
        scope,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      articles,
      categories,
      products,
      authors,
      redirects,
      globalSettings,
      externalResults,
      externalCheckedAt,
      scope,
      manualScanTick,
    ]
  );

  const handleToggleAutoScan = (checked: boolean) => {
    setAutoScanOnOpen(checked);
    saveAutoScanCache({
      externalResults,
      externalCheckedAt,
      autoScanOnOpen: checked,
    });
  };

  const handleRunQuickScan = () => {
    setScanError(null);
    setManualScanTick((t) => t + 1);
    setScanNotice(
      `Meta & internal link scan refreshed (${report.stats.pagesChecked} pages, ${report.stats.internalLinksTotal} internal links).`
    );
  };

  const handleRunFullScan = useCallback(async () => {
    setScanningExternal(true);
    setScanError(null);
    setScanNotice(null);
    setManualScanTick((t) => t + 1);

    const urls = report.uniqueExternalUrls;
    if (urls.length === 0) {
      setScanningExternal(false);
      setScanNotice('Meta tags and internal links checked. No external HTTP links found to verify.');
      return;
    }

    setScanProgress({ done: 0, total: urls.length });
    try {
      const checked = await runExternalBrokenLinkProbe(urls, (done, total) => {
        setScanProgress({ done, total });
      });
      const merged = { ...externalResults, ...checked };
      const nowIso = new Date().toISOString();
      setExternalResults(merged);
      setExternalCheckedAt(nowIso);
      saveAutoScanCache({
        externalResults: merged,
        externalCheckedAt: nowIso,
        autoScanOnOpen,
      });

      const brokenNow = Object.values(checked).filter((r) => r.status === 'broken').length;
      const blockedNow = Object.values(checked).filter((r) => r.status === 'bot-blocked').length;
      setScanNotice(
        `Full scan complete: verified ${urls.length} external URL${urls.length === 1 ? '' : 's'} (${brokenNow} broken, ${blockedNow} bot-blocked).`
      );
    } catch (err) {
      setScanError(
        err instanceof Error ? err.message : 'Unable to scan external links right now.'
      );
    } finally {
      setScanningExternal(false);
      setScanProgress(null);
    }
  }, [report.uniqueExternalUrls, externalResults, autoScanOnOpen]);

  // Run automated external link check once on open if enabled & never scanned before
  useEffect(() => {
    if (!autoScanOnOpen || externalCheckedAt || scanningExternal) return;
    if (report.uniqueExternalUrls.length === 0) return;
    const timer = window.setTimeout(() => {
      void handleRunFullScan();
    }, 300);
    return () => window.clearTimeout(timer);
    // Run only once on initial mount preference check
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const openQuickEdit = (row: ArticleMetaScanResult) => {
    setEditingMeta(row);
    setEditSeoTitle(row.article.seoTitle || row.article.title || '');
    setEditMetaDesc(row.article.metaDescription || '');
    setEditCanonical(row.article.canonicalUrl || '');
    setEditKeyword(row.article.focusKeywords || '');
  };

  const handleSaveQuickMeta = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingMeta) return;
    setSavingMeta(true);
    setScanError(null);
    try {
      await saveArticle(
        {
          ...editingMeta.article,
          seoTitle: editSeoTitle.trim(),
          metaDescription: editMetaDesc.trim(),
          canonicalUrl: editCanonical.trim(),
          focusKeywords: editKeyword.trim(),
        },
        false
      );
      setEditingMeta(null);
      await onRefresh();
      setScanNotice(`Updated SEO meta tags for "${editingMeta.article.title}".`);
    } catch (err) {
      setScanError(err instanceof Error ? err.message : 'Failed to save meta tags.');
    } finally {
      setSavingMeta(false);
    }
  };

  const q = searchQuery.trim().toLowerCase();

  const filteredMetaRows = useMemo(() => {
    return report.metaResults.filter((row) => {
      if (metaFilter === 'errors' && row.errorCount === 0) return false;
      if (metaFilter === 'warnings' && row.warningCount === 0) return false;
      if (metaFilter === 'passing' && (row.errorCount > 0 || row.warningCount > 0)) return false;
      if (!q) return true;
      return (
        row.article.title.toLowerCase().includes(q) ||
        row.url.toLowerCase().includes(q) ||
        row.primaryKeyword.toLowerCase().includes(q)
      );
    });
  }, [report.metaResults, metaFilter, q]);

  const filteredLinkEntries = useMemo(() => {
    return report.linkEntries.filter((entry) => {
      if (linkFilter === 'broken' && entry.status !== 'broken' && entry.status !== 'draft-target')
        return false;
      if (linkFilter === 'internal' && entry.kind !== 'internal') return false;
      if (linkFilter === 'external' && entry.kind !== 'external') return false;
      if (linkFilter === 'redirect' && entry.status !== 'redirect') return false;
      if (linkFilter === 'bot-blocked' && entry.status !== 'bot-blocked') return false;
      if (linkFilter === 'ok' && entry.status !== 'ok') return false;
      if (!q) return true;
      return (
        entry.sourceTitle.toLowerCase().includes(q) ||
        entry.href.toLowerCase().includes(q) ||
        entry.detail.toLowerCase().includes(q)
      );
    });
  }, [report.linkEntries, linkFilter, q]);

  const unifiedIssues = useMemo(() => {
    const items: Array<{
      id: string;
      severity: 'error' | 'warning';
      type: 'Meta Tag' | 'Internal Link' | 'External Link' | 'Global Meta';
      title: string;
      detail: string;
      target?: string;
      articleId?: string;
      metaRow?: ArticleMetaScanResult;
      linkEntry?: ScannedLinkEntry;
    }> = [];

    for (const g of report.globalIssues) {
      items.push({
        id: `global-${g.label}`,
        severity: g.status === 'error' ? 'error' : 'warning',
        type: 'Global Meta',
        title: g.label,
        detail: `${g.detail} ${g.suggestion}`,
      });
    }

    for (const row of report.metaResults) {
      for (const c of row.checks) {
        if (c.status === 'ok') continue;
        items.push({
          id: `meta-${row.article.id}-${c.key}`,
          severity: c.status,
          type: 'Meta Tag',
          title: `${row.article.title} — ${c.label}`,
          detail: c.detail,
          target: row.url,
          articleId: row.article.id,
          metaRow: row,
        });
      }
    }

    for (const l of report.linkEntries) {
      if (l.status === 'ok' || l.status === 'unchecked') continue;
      items.push({
        id: `link-${l.id}`,
        severity: l.status === 'broken' || l.status === 'draft-target' ? 'error' : 'warning',
        type: l.kind === 'internal' ? 'Internal Link' : 'External Link',
        title: `${l.sourceTitle} (${l.fieldLabel})`,
        detail: l.httpStatus ? `HTTP ${l.httpStatus}: ${l.detail}` : l.detail,
        target: l.href,
        articleId: l.sourceArticleId,
        linkEntry: l,
      });
    }

    const filtered = !q
      ? items
      : items.filter(
          (item) =>
            item.title.toLowerCase().includes(q) ||
            item.detail.toLowerCase().includes(q) ||
            (item.target || '').toLowerCase().includes(q)
        );

    return filtered.sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'error' ? -1 : 1));
  }, [report, q]);

  const totalCriticalErrors =
    report.stats.metaErrors +
    report.stats.brokenInternalCount +
    report.stats.draftTargetCount +
    report.stats.brokenExternalCount;

  const progressPct =
    scanProgress && scanProgress.total > 0
      ? Math.round((scanProgress.done / scanProgress.total) * 100)
      : 0;

  return (
    <div className="space-y-6">
      {/* Header Card */}
      <section className="bg-white border border-[#EAE1D8] rounded-xl overflow-hidden">
        <div className="px-6 py-5 border-b border-[#EFE8E1] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#F4E8E5] text-[#A56572] flex items-center justify-center shrink-0">
              <ScanSearch className="w-5 h-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="font-serif text-xl font-semibold text-[#34312F]">
                  Automated Meta-Tag Checker &amp; Broken Link Scanner
                </h2>
                <span
                  className={`inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full border ${
                    totalCriticalErrors > 0
                      ? 'bg-[#FDF2F2] text-[#9E3535] border-[#F1D5D5]'
                      : report.stats.metaWarnings > 0
                      ? 'bg-[#FFFBF2] text-[#6B4F1D] border-[#EBDCBA]'
                      : 'bg-[#F4F8F4] text-[#2D5F36] border-[#CFE1D2]'
                  }`}
                >
                  {totalCriticalErrors > 0 ? (
                    <>
                      <XCircle className="w-3 h-3" />
                      {totalCriticalErrors} critical issue{totalCriticalErrors === 1 ? '' : 's'}
                    </>
                  ) : (
                    <>
                      <ShieldCheck className="w-3 h-3" />
                      {report.stats.metaWarnings > 0 ? 'Warnings only' : 'All checks passing'}
                    </>
                  )}
                </span>
              </div>
              <p className="text-xs text-[#6B645E] mt-0.5">
                Audits titles, meta descriptions, canonicals, Open Graph tags, internal routes, redirects, and live external HTTP links.
                {externalCheckedAt && (
                  <span className="ml-1.5 text-[#8C715B]">
                    External links verified{' '}
                    {new Date(externalCheckedAt).toLocaleTimeString([], {
                      hour: 'numeric',
                      minute: '2-digit',
                    })}
                  </span>
                )}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={scope}
              onChange={(e) => setScope(e.target.value as 'published' | 'all')}
              aria-label="Scan scope"
              className="px-3 py-2 bg-[#FAF7F4] border border-[#DFD5CA] rounded-lg text-xs text-[#34312F] focus:outline-none focus:border-[#A56572]"
            >
              <option value="published">Published only</option>
              <option value="all">All articles (incl. drafts)</option>
            </select>
            <button
              type="button"
              onClick={handleRunQuickScan}
              className="inline-flex items-center gap-1.5 px-3 py-2 bg-white border border-[#DFD5CA] text-[#5E5751] text-xs font-medium rounded-lg hover:bg-[#FAF7F4] cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Quick Scan</span>
            </button>
            <button
              type="button"
              onClick={handleRunFullScan}
              disabled={scanningExternal}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#34312F] text-white text-xs font-medium rounded-lg hover:bg-[#4B4643] disabled:opacity-60 cursor-pointer"
            >
              {scanningExternal ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <ScanSearch className="w-3.5 h-3.5" />
              )}
              <span>{scanningExternal ? 'Scanning Links...' : 'Run Full Scan'}</span>
            </button>
            <button
              type="button"
              onClick={() => exportAutoScanCsv(report)}
              className="inline-flex items-center gap-1.5 px-3 py-2 bg-white border border-[#DFD5CA] text-[#5E5751] text-xs font-medium rounded-lg hover:bg-[#FAF7F4] cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>CSV</span>
            </button>
          </div>
        </div>

        {/* Auto-scan preference & live progress */}
        <div className="px-6 py-3 bg-[#FAF7F4]/70 border-b border-[#EFE8E1] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
          <label className="inline-flex items-center gap-2 text-[#5E5751] cursor-pointer">
            <input
              type="checkbox"
              checked={autoScanOnOpen}
              onChange={(e) => handleToggleAutoScan(e.target.checked)}
              className="accent-[#A56572]"
            />
            <span>Automatically check external links on first open</span>
          </label>
          {scanningExternal && scanProgress && (
            <div className="flex items-center gap-2.5 min-w-[200px]">
              <div className="flex-1 h-1.5 rounded-full bg-[#EAE1D8] overflow-hidden">
                <div
                  className="h-full bg-[#A56572] transition-all duration-300"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <span className="text-[11px] font-medium text-[#5E5751] tabular-nums">
                {scanProgress.done}/{scanProgress.total}
              </span>
            </div>
          )}
        </div>

        {(scanError || scanNotice) && (
          <div className="px-6 pt-4">
            {scanError && (
              <div className="p-3 bg-[#FDF2F2] border border-[#F1D5D5] rounded-lg text-xs text-[#9E3535]">
                {scanError}
              </div>
            )}
            {scanNotice && !scanError && (
              <div className="p-3 bg-[#F4F8F4] border border-[#CFE1D2] rounded-lg text-xs text-[#2D5F36] flex items-center justify-between gap-2">
                <span>{scanNotice}</span>
                <button
                  type="button"
                  onClick={() => setScanNotice(null)}
                  className="text-[#2D5F36] hover:opacity-75 cursor-pointer"
                  aria-label="Dismiss notice"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        )}

        {/* 4 Summary KPI Cards */}
        <div className="p-6 grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-[#FAF7F4] border border-[#EFE8E1] rounded-xl p-4">
            <p className="text-[11px] text-[#7B736C]">Meta-Tag Health</p>
            <p className="font-serif text-3xl font-semibold text-[#34312F] tabular-nums mt-1">
              {report.stats.avgMetaScore}/100
            </p>
            <p className="text-[11px] text-[#8C715B] mt-1 tabular-nums">
              {report.stats.pagesPassing}/{report.stats.pagesChecked} pages passing all checks
            </p>
          </div>

          <div className="bg-[#FAF7F4] border border-[#EFE8E1] rounded-xl p-4">
            <p className="text-[11px] text-[#7B736C]">Meta-Tag Issues</p>
            <p
              className={`font-serif text-3xl font-semibold tabular-nums mt-1 ${
                report.stats.metaErrors > 0 ? 'text-[#9E3535]' : 'text-[#2D5F36]'
              }`}
            >
              {report.stats.metaErrors}
            </p>
            <p className="text-[11px] text-[#8C715B] mt-1 tabular-nums">
              {report.stats.metaErrors} errors · {report.stats.metaWarnings} warnings
            </p>
          </div>

          <div className="bg-[#FAF7F4] border border-[#EFE8E1] rounded-xl p-4">
            <p className="text-[11px] text-[#7B736C]">Broken Internal Links</p>
            <p
              className={`font-serif text-3xl font-semibold tabular-nums mt-1 ${
                report.stats.brokenInternalCount + report.stats.draftTargetCount > 0
                  ? 'text-[#9E3535]'
                  : 'text-[#2D5F36]'
              }`}
            >
              {report.stats.brokenInternalCount + report.stats.draftTargetCount}
            </p>
            <p className="text-[11px] text-[#8C715B] mt-1 tabular-nums">
              {report.stats.internalLinksTotal} checked · {report.stats.redirectInternalCount} redirects
            </p>
          </div>

          <div className="bg-[#FAF7F4] border border-[#EFE8E1] rounded-xl p-4">
            <p className="text-[11px] text-[#7B736C]">Broken External Links</p>
            <p
              className={`font-serif text-3xl font-semibold tabular-nums mt-1 ${
                report.stats.brokenExternalCount > 0 ? 'text-[#9E3535]' : 'text-[#2D5F36]'
              }`}
            >
              {report.stats.brokenExternalCount}
            </p>
            <p className="text-[11px] text-[#8C715B] mt-1 tabular-nums">
              {report.stats.externalCheckedCount}/{report.uniqueExternalUrls.length} unique URLs checked
              {report.stats.botBlockedExternalCount > 0
                ? ` · ${report.stats.botBlockedExternalCount} bot-blocked`
                : ''}
            </p>
          </div>
        </div>
      </section>

      {/* Main Results Card */}
      <section className="bg-white border border-[#EAE1D8] rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-[#EFE8E1] flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="inline-flex rounded-lg border border-[#DFD5CA] bg-[#FAF7F4] p-0.5 text-xs self-start">
            {(
              [
                { id: 'issues', label: `Actionable Issues (${unifiedIssues.length})` },
                { id: 'meta', label: `Meta-Tag Checker (${report.metaResults.length})` },
                { id: 'links', label: `Link Scanner (${report.linkEntries.length})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSubTab(tab.id)}
                className={`px-3 py-1.5 rounded-md font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  subTab === tab.id
                    ? 'bg-white text-[#34312F] shadow-xs'
                    : 'text-[#6B645E] hover:text-[#34312F]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="relative w-full md:w-64">
            <Search className="w-3.5 h-3.5 text-[#8A8078] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search page, URL, or issue..."
              className="w-full pl-8 pr-3 py-1.5 bg-[#FAF7F4] border border-[#DFD5CA] rounded-lg text-xs text-[#34312F] focus:outline-none focus:border-[#A56572]"
            />
          </div>
        </div>

        {/* Sub-tab: Unified Actionable Issues */}
        {subTab === 'issues' && (
          <div>
            {unifiedIssues.length === 0 ? (
              <div className="px-6 py-10 text-center">
                <CheckCircle2 className="w-7 h-7 text-[#5C8A6B] mx-auto mb-2" />
                <p className="font-serif text-lg font-semibold text-[#34312F]">
                  No SEO meta-tag or broken link issues found
                </p>
                <p className="text-xs text-[#7B736C] mt-1">
                  Run a Full Scan whenever you add new outbound links or publish new reviews.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-[#F3ECE6] max-h-[540px] overflow-y-auto">
                {unifiedIssues.slice(0, 100).map((item) => (
                  <div
                    key={item.id}
                    className="px-6 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[#FAF7F4]/50"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`text-[10px] font-medium px-1.5 py-0.5 rounded border ${severityBadge(
                            item.severity
                          )}`}
                        >
                          {item.severity === 'error' ? 'Error' : 'Warning'}
                        </span>
                        <span className="text-[10px] font-medium text-[#8C715B] uppercase tracking-wider">
                          {item.type}
                        </span>
                        <p className="text-xs font-medium text-[#34312F] truncate">
                          {item.title}
                        </p>
                      </div>
                      <p className="text-xs text-[#6B645E]">{item.detail}</p>
                      {item.target && (
                        <p className="text-[11px] font-mono text-[#8C715B] truncate" title={item.target}>
                          {item.target}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {item.metaRow && (
                        <button
                          type="button"
                          onClick={() => openQuickEdit(item.metaRow!)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-[#FAF7F4] border border-[#DFD5CA] rounded-lg text-[11px] font-medium text-[#34312F] hover:border-[#A56572] cursor-pointer"
                        >
                          <Pencil className="w-3 h-3 text-[#A56572]" />
                          <span>Quick Fix</span>
                        </button>
                      )}
                      {item.articleId && (
                        <button
                          type="button"
                          onClick={() => onOpenFullEditor(item.articleId!)}
                          className="text-[11px] font-medium text-[#A56572] hover:underline cursor-pointer"
                        >
                          Edit Post
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Sub-tab: Meta-Tag Checker */}
        {subTab === 'meta' && (
          <div>
            <div className="px-6 py-3 bg-[#FAF7F4]/60 border-b border-[#EFE8E1] flex flex-wrap gap-1.5">
              {(
                [
                  { id: 'all', label: `All (${report.metaResults.length})` },
                  { id: 'errors', label: 'Errors' },
                  { id: 'warnings', label: 'Warnings' },
                  { id: 'passing', label: `Passing (${report.stats.pagesPassing})` },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setMetaFilter(f.id)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium border cursor-pointer ${
                    metaFilter === f.id
                      ? 'bg-[#34312F] text-white border-[#34312F]'
                      : 'bg-white text-[#5E5751] border-[#DFD5CA] hover:bg-[#FAF7F4]'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#FAF7F4] border-b border-[#EFE8E1] text-[10px] uppercase tracking-wider text-[#7B736C]">
                  <tr>
                    <th className="px-5 py-2.5 font-medium">Page / Article</th>
                    <th className="px-3 py-2.5 font-medium">Score</th>
                    <th className="px-3 py-2.5 font-medium">Meta Checklist</th>
                    <th className="px-5 py-2.5 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F3ECE6]">
                  {filteredMetaRows.map((row) => (
                    <tr key={row.article.id} className="hover:bg-[#FAF7F4]/50">
                      <td className="px-5 py-3 max-w-[260px]">
                        <p className="font-medium text-[#34312F] truncate">{row.article.title}</p>
                        <p className="text-[11px] text-[#8C715B] font-mono truncate mt-0.5">
                          {row.url}
                        </p>
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        <span
                          className={`inline-block text-xs font-semibold tabular-nums px-2 py-0.5 rounded border ${
                            row.score >= 85
                              ? severityBadge('ok')
                              : row.score >= 60
                              ? severityBadge('warning')
                              : severityBadge('error')
                          }`}
                        >
                          {row.score}
                        </span>
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex flex-wrap gap-1.5">
                          {row.checks.map((c) => (
                            <span
                              key={c.key}
                              title={c.detail}
                              className={`inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded border ${severityBadge(
                                c.status
                              )}`}
                            >
                              {c.status === 'ok' ? (
                                <Check className="w-2.5 h-2.5" />
                              ) : (
                                <AlertTriangle className="w-2.5 h-2.5" />
                              )}
                              {c.label}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="px-5 py-3 text-right whitespace-nowrap space-x-2">
                        <button
                          type="button"
                          onClick={() => openQuickEdit(row)}
                          className="text-[11px] font-medium text-[#34312F] hover:text-[#A56572] cursor-pointer"
                        >
                          Quick Fix
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenFullEditor(row.article.id)}
                          className="text-[11px] font-medium text-[#A56572] hover:underline cursor-pointer"
                        >
                          Edit
                        </button>
                      </td>
                    </tr>
                  ))}
                  {filteredMetaRows.length === 0 && (
                    <tr>
                      <td colSpan={4} className="px-5 py-8 text-center text-xs text-[#7B736C]">
                        No articles match the selected filter.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Sub-tab: Broken Link Scanner */}
        {subTab === 'links' && (
          <div>
            <div className="px-6 py-3 bg-[#FAF7F4]/60 border-b border-[#EFE8E1] flex flex-wrap gap-1.5">
              {(
                [
                  { id: 'all', label: `All (${report.linkEntries.length})` },
                  {
                    id: 'broken',
                    label: `Broken (${
                      report.stats.brokenInternalCount +
                      report.stats.draftTargetCount +
                      report.stats.brokenExternalCount
                    })`,
                  },
                  { id: 'internal', label: `Internal (${report.stats.internalLinksTotal})` },
                  { id: 'external', label: `External (${report.stats.externalLinksTotal})` },
                  { id: 'redirect', label: `Redirects (${report.stats.redirectInternalCount})` },
                  { id: 'bot-blocked', label: `Bot-Blocked (${report.stats.botBlockedExternalCount})` },
                  { id: 'ok', label: 'Healthy' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setLinkFilter(f.id)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium border cursor-pointer ${
                    linkFilter === f.id
                      ? 'bg-[#34312F] text-white border-[#34312F]'
                      : 'bg-white text-[#5E5751] border-[#DFD5CA] hover:bg-[#FAF7F4]'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            {filteredLinkEntries.length === 0 ? (
              <div className="px-6 py-10 text-center">
                <Link2Off className="w-6 h-6 text-[#8C715B] mx-auto mb-2" />
                <p className="text-sm font-medium text-[#34312F]">No links match this filter</p>
              </div>
            ) : (
              <div className="overflow-x-auto max-h-[540px] overflow-y-auto">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 bg-[#FAF7F4] border-b border-[#EFE8E1] text-[10px] uppercase tracking-wider text-[#7B736C]">
                    <tr>
                      <th className="px-5 py-2.5 font-medium">Status</th>
                      <th className="px-3 py-2.5 font-medium">Type</th>
                      <th className="px-3 py-2.5 font-medium">Target URL</th>
                      <th className="px-3 py-2.5 font-medium">Source Post</th>
                      <th className="px-5 py-2.5 font-medium text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F3ECE6]">
                    {filteredLinkEntries.slice(0, 120).map((entry) => {
                      const badge = linkStatusBadge(entry.status);
                      return (
                        <tr key={entry.id} className="hover:bg-[#FAF7F4]/50">
                          <td className="px-5 py-2.5 whitespace-nowrap">
                            <span
                              className={`inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded border ${badge.cls}`}
                            >
                              {badge.label}
                              {entry.httpStatus ? ` · ${entry.httpStatus}` : ''}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 text-[#7B736C] capitalize whitespace-nowrap">
                            {entry.kind}
                          </td>
                          <td className="px-3 py-2.5 max-w-[290px]">
                            <a
                              href={entry.href}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 font-mono text-[11px] text-[#34312F] hover:text-[#A56572] truncate max-w-full"
                              title={entry.href}
                            >
                              <span className="truncate">{entry.href}</span>
                              <ExternalLink className="w-3 h-3 shrink-0" />
                            </a>
                            <p className="text-[10px] text-[#8C715B] truncate mt-0.5">
                              {entry.detail}
                            </p>
                          </td>
                          <td className="px-3 py-2.5 max-w-[200px]">
                            <p className="font-medium text-[#34312F] truncate">
                              {entry.sourceTitle}
                            </p>
                            <p className="text-[10px] text-[#8C715B]">{entry.fieldLabel}</p>
                          </td>
                          <td className="px-5 py-2.5 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => onOpenFullEditor(entry.sourceArticleId)}
                              className="text-[11px] font-medium text-[#A56572] hover:underline cursor-pointer"
                            >
                              Edit Post
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Quick Fix Meta Modal */}
      {editingMeta && (
        <div
          className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Quick fix SEO meta tags"
        >
          <form
            onSubmit={handleSaveQuickMeta}
            className="bg-white border border-[#EAE1D8] rounded-2xl w-full max-w-lg p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-serif text-xl font-semibold text-[#34312F]">
                  Quick Fix SEO Meta Tags
                </h3>
                <p className="text-xs text-[#6B645E] mt-0.5 truncate max-w-sm">
                  {editingMeta.article.title}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingMeta(null)}
                className="text-[#8A8078] hover:text-[#34312F] cursor-pointer"
                aria-label="Close quick fix"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <div className="flex justify-between text-xs mb-1">
                <label className="font-medium text-[#5E5751]">SEO Title</label>
                <span className="text-[11px] text-[#8C715B] tabular-nums">
                  {editSeoTitle.trim().length}/60 chars
                </span>
              </div>
              <input
                type="text"
                value={editSeoTitle}
                onChange={(e) => setEditSeoTitle(e.target.value)}
                className="w-full px-3 py-2 border border-[#DFD5CA] rounded-lg text-sm focus:outline-none focus:border-[#A56572]"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs mb-1">
                <label className="font-medium text-[#5E5751]">Meta Description</label>
                <span className="text-[11px] text-[#8C715B] tabular-nums">
                  {editMetaDesc.trim().length}/160 chars
                </span>
              </div>
              <textarea
                rows={3}
                value={editMetaDesc}
                onChange={(e) => setEditMetaDesc(e.target.value)}
                className="w-full px-3 py-2 border border-[#DFD5CA] rounded-lg text-sm focus:outline-none focus:border-[#A56572]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#5E5751] mb-1">
                  Focus Keyword
                </label>
                <input
                  type="text"
                  value={editKeyword}
                  onChange={(e) => setEditKeyword(e.target.value)}
                  className="w-full px-3 py-2 border border-[#DFD5CA] rounded-lg text-xs focus:outline-none focus:border-[#A56572]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#5E5751] mb-1">
                  Canonical URL (optional)
                </label>
                <input
                  type="text"
                  value={editCanonical}
                  onChange={(e) => setEditCanonical(e.target.value)}
                  placeholder="https://softlifepicks.com/..."
                  className="w-full px-3 py-2 border border-[#DFD5CA] rounded-lg text-xs font-mono focus:outline-none focus:border-[#A56572]"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingMeta(null)}
                className="px-4 py-2 border border-[#DFD5CA] rounded-lg text-xs font-medium text-[#5E5751] hover:bg-[#FAF7F4] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingMeta}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#34312F] text-white rounded-lg text-xs font-medium hover:bg-[#4B4643] disabled:opacity-60 cursor-pointer"
              >
                {savingMeta && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{savingMeta ? 'Saving...' : 'Save Meta Tags'}</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
