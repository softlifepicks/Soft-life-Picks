import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  CornerDownRight,
  Download,
  ExternalLink,
  FileJson,
  FileSpreadsheet,
  Link2Off,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Tag,
  Wand2,
  XCircle,
} from 'lucide-react';
import {
  checkAffiliateUrlsBatch,
  loadLinkHealthStore,
  saveLinkHealthStore,
  type LinkHealthResult,
  type LinkHealthStore,
} from '../../lib/affiliateHealth';
import {
  buildAffiliateRepairSuggestions,
  detectSiteAmazonTag,
  type AffiliateRepairSuggestion,
} from '../../lib/affiliateRepairSuggestions';
import {
  makeId,
  saveAffiliateLink,
  saveArticle,
  saveProduct,
  saveRedirectRule,
} from '../../lib/cmsService';
import { isProductReviewArticle } from '../../lib/articleKind';
import { resolveAffiliateNetwork } from '../../lib/monetizationMetrics';
import type { AffiliateLink, Article, Category, Product } from '../../types/cms';
import {
  AffiliateCategoryHealthChart,
  type CategoryHealthDatum,
  type ReadinessSliceDatum,
} from './AffiliateCategoryHealthChart';
import { AffiliateDailyMonitorStrip } from './AffiliateDailyMonitorStrip';
import {
  AffiliateHeadWorkerPanel,
  type HeadWorkerTarget,
} from './AffiliateHeadWorkerPanel';
import {
  appendDailyRunHistory,
  detectNewlyBrokenLinks,
  isDailyRunDue,
  loadDailyMonitorState,
  normalizeScheduleTime,
  saveDailyMonitorState,
  type DailyMonitorState,
} from '../../lib/affiliateDailyMonitor';
import {
  exportAffiliateAuditCsv,
  exportAffiliateAuditJson,
  type AffiliateAuditExportRow,
} from '../../lib/affiliateReportExport';

interface AffiliateAuditDashboardWidgetProps {
  articles: Article[];
  products: Product[];
  categories?: Category[];
  affiliateLinks: AffiliateLink[];
  onEditArticle?: (articleId: string) => void;
  onOpenFullHealth?: () => void;
  onRefresh?: () => Promise<void>;
  onHealthStoreUpdated?: (summary: { broken: number; warning: number; commissionGaps: number }) => void;
}

type CommissionStatus = 'ready' | 'missing-tag' | 'no-link' | 'invalid-url';
type WidgetFilter = 'all' | 'issues' | 'broken' | 'gaps' | 'healthy' | 'unchecked';

interface ReviewAuditRow {
  article: Article;
  linkedProduct?: Product;
  trackedLink?: AffiliateLink;
  healthKey: string;
  url: string;
  network: string;
  isTracked: boolean;
  commissionStatus: CommissionStatus;
  commissionDetail: string;
  health?: LinkHealthResult;
  suggestions: AffiliateRepairSuggestion[];
  autoFix: AffiliateRepairSuggestion | null;
}

const KNOWN_AFFILIATE_PARAM_RE =
  /(?:^|[?&])(tag|ref|ref_|ascsubtag|aff|affiliate|affid|aff_id|clickid|click_id|subid|sub_id|ranmid|raneaid|ransiteid|irgwc|irclickid|cjevent|partner|pbid|oid|awc)=/i;

const KNOWN_AMAZON_HOST_RE = /(^|\.)amazon\.(com|co\.uk|ca|de|fr|it|es|co\.jp|com\.au|in)$/i;
const AMAZON_SHORTENER_RE = /(^|\.)amzn\.to$/i;

function normalizeCompareUrl(url: string): string {
  return (url || '').trim().toLowerCase().replace(/\/+$/, '');
}

function evaluateCommissionReadiness(
  url: string,
  isTracked: boolean,
  hasAmazonStoreIdHint: boolean
): { status: CommissionStatus; detail: string } {
  const trimmed = (url || '').trim();
  if (!trimmed) {
    return { status: 'no-link', detail: 'No outbound affiliate link set' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { status: 'invalid-url', detail: 'Malformed URL format' };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { status: 'invalid-url', detail: `Unsupported protocol (${parsed.protocol})` };
  }

  const host = parsed.hostname.toLowerCase();

  if (AMAZON_SHORTENER_RE.test(host)) {
    return { status: 'ready', detail: 'Amazon short link (tag applied at redirect)' };
  }

  if (KNOWN_AMAZON_HOST_RE.test(host)) {
    const tag = parsed.searchParams.get('tag')?.trim();
    if (tag) {
      return { status: 'ready', detail: `Amazon tag: ${tag}` };
    }
    return {
      status: 'missing-tag',
      detail: 'Missing Amazon ?tag= tracking parameter',
    };
  }

  if (KNOWN_AFFILIATE_PARAM_RE.test(parsed.search) || hasAmazonStoreIdHint) {
    return { status: 'ready', detail: 'Tracking parameter detected' };
  }

  if (isTracked) {
    return { status: 'ready', detail: 'Tracked via affiliate link registry' };
  }

  return {
    status: 'missing-tag',
    detail: 'Direct link — no tracking tag detected',
  };
}

function formatRelativeTime(iso: string | null): string {
  if (!iso) return 'Never';
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return 'Never';
  const diffMin = Math.floor((Date.now() - ts) / 60_000);
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  return `${diffDay}d ago`;
}

const REPAIR_KIND_LABEL: Record<AffiliateRepairSuggestion['kind'], string> = {
  structural: 'URL Cleanup',
  'missing-tag': 'Add Tracking Tag',
  'catalog-match': 'Catalog Match',
  'amazon-search': 'Search Redirect',
};

export function AffiliateAuditDashboardWidget({
  articles,
  products,
  categories = [],
  affiliateLinks,
  onEditArticle,
  onOpenFullHealth,
  onRefresh,
  onHealthStoreUpdated,
}: AffiliateAuditDashboardWidgetProps) {
  const [healthStore, setHealthStore] = useState<LinkHealthStore>(() => loadLinkHealthStore());
  const [dailyMonitor, setDailyMonitor] = useState<DailyMonitorState>(() => loadDailyMonitorState());
  const [scanning, setScanning] = useState(false);
  const [scanningKeys, setScanningKeys] = useState<Set<string>>(new Set());
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [repairing, setRepairing] = useState(false);
  const [repairingIds, setRepairingIds] = useState<Set<string>>(new Set());
  const [savingRedirectId, setSavingRedirectId] = useState<string | null>(null);
  const [expandedRowId, setExpandedRowId] = useState<string | null>(null);
  const [filter, setFilter] = useState<WidgetFilter>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [query, setQuery] = useState('');
  const [showAllRows, setShowAllRows] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [scanNotice, setScanNotice] = useState<string | null>(null);
  const [copiedReport, setCopiedReport] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const autoRunTriggeredRef = useRef(false);
  const exportMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!exportMenuOpen) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (!exportMenuRef.current?.contains(e.target as Node)) {
        setExportMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setExportMenuOpen(false);
    };
    window.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [exportMenuOpen]);

  const newlyBrokenKeys = useMemo(
    () => new Set(dailyMonitor.newlyBroken.map((item) => item.healthKey)),
    [dailyMonitor.newlyBroken]
  );

  const siteAmazonTag = useMemo(
    () => detectSiteAmazonTag(affiliateLinks, products, articles),
    [affiliateLinks, products, articles]
  );

  const reviewRows = useMemo<ReviewAuditRow[]>(() => {
    const productById = new Map<string, Product>();
    const productBySlug = new Map<string, Product>();
    products.forEach((p) => {
      productById.set(p.id, p);
      if (p.relatedArticleSlug) productBySlug.set(p.relatedArticleSlug, p);
    });

    const linkById = new Map<string, AffiliateLink>();
    const linkByProductId = new Map<string, AffiliateLink>();
    const linkByUrl = new Map<string, AffiliateLink>();
    affiliateLinks.forEach((l) => {
      linkById.set(l.id, l);
      if (l.productId) linkByProductId.set(l.productId, l);
      const norm = normalizeCompareUrl(l.destinationUrl);
      if (norm) linkByUrl.set(norm, l);
    });

    return articles.filter(isProductReviewArticle).map((article) => {
      const linkedProduct =
        (article.productId ? productById.get(article.productId) : undefined) ||
        productBySlug.get(article.slug);

      const trackedLink =
        (article.affiliateLinkId ? linkById.get(article.affiliateLinkId) : undefined) ||
        (linkedProduct?.affiliateLinkId ? linkById.get(linkedProduct.affiliateLinkId) : undefined) ||
        (linkedProduct ? linkByProductId.get(linkedProduct.id) : undefined) ||
        (article.amazonUrl ? linkByUrl.get(normalizeCompareUrl(article.amazonUrl)) : undefined) ||
        (linkedProduct?.amazonUrl
          ? linkByUrl.get(normalizeCompareUrl(linkedProduct.amazonUrl))
          : undefined);

      const url = (
        trackedLink?.destinationUrl ||
        article.amazonUrl ||
        linkedProduct?.amazonUrl ||
        ''
      ).trim();

      // Match keys used by AdminAffiliateView so scan results stay 100% synced
      const healthKey = trackedLink
        ? `link:${trackedLink.id}`
        : linkedProduct && (linkedProduct.amazonUrl || '').trim()
        ? `prod:${linkedProduct.id}`
        : `art:${article.id}`;

      const stored = healthStore.resultsById[healthKey];
      const validHealth = stored && url && stored.url === url ? stored : undefined;

      const readiness = evaluateCommissionReadiness(
        url,
        Boolean(trackedLink),
        Boolean(article.affiliateLinkId || linkedProduct?.affiliateLinkId)
      );

      const network = url
        ? resolveAffiliateNetwork(url, linkedProduct?.network || linkedProduct?.marketplace)
        : '—';

      const suggestions = buildAffiliateRepairSuggestions({
        article,
        currentUrl: url,
        health: validHealth,
        siteAmazonTag,
        affiliateLinks,
        products,
        articles,
        healthResultsById: healthStore.resultsById,
      });

      const autoFix = suggestions.find((s) => s.safeForBatch) || null;

      return {
        article,
        linkedProduct,
        trackedLink,
        healthKey,
        url,
        network,
        isTracked: Boolean(trackedLink),
        commissionStatus: readiness.status,
        commissionDetail: readiness.detail,
        health: validHealth,
        suggestions,
        autoFix,
      };
    });
  }, [articles, products, affiliateLinks, healthStore.resultsById, siteAmazonTag]);

  const stats = useMemo(() => {
    let healthy = 0;
    let warning = 0;
    let broken = 0;
    let unchecked = 0;
    let commissionReady = 0;
    let commissionGaps = 0;
    let noLink = 0;

    reviewRows.forEach((row) => {
      if (row.commissionStatus === 'ready') commissionReady += 1;
      else if (row.commissionStatus === 'no-link') noLink += 1;
      else commissionGaps += 1;

      if (!row.url) return;
      if (!row.health) unchecked += 1;
      else if (row.health.status === 'healthy') healthy += 1;
      else if (row.health.status === 'warning') warning += 1;
      else broken += 1;
    });

    const verifiableCount = reviewRows.filter((r) => /^https?:\/\//i.test(r.url)).length;
    const verifiedCount = healthy + warning + broken;
    const readinessPct =
      reviewRows.length > 0 ? Math.round((commissionReady / reviewRows.length) * 100) : 0;

    return {
      total: reviewRows.length,
      verifiableCount,
      verifiedCount,
      healthy,
      warning,
      broken,
      unchecked,
      commissionReady,
      commissionGaps,
      noLink,
      totalGaps: commissionGaps + noLink,
      readinessPct,
    };
  }, [reviewRows]);

  const autoFixableRows = useMemo(
    () => reviewRows.filter((r) => Boolean(r.autoFix)),
    [reviewRows]
  );

  const categoryChartData = useMemo<CategoryHealthDatum[]>(() => {
    const labelMap = new Map<string, string>();
    categories.forEach((c) => {
      if (!c.parentSlug) labelMap.set(c.slug, c.name);
    });

    const map = new Map<
      string,
      {
        slug: string;
        name: string;
        healthy: number;
        gapsOrWarning: number;
        broken: number;
        unchecked: number;
        readyCount: number;
        total: number;
      }
    >();

    reviewRows.forEach((row) => {
      const slug = row.article.categorySlug || 'uncategorized';
      if (!map.has(slug)) {
        const pretty =
          labelMap.get(slug) ||
          slug
            .split('-')
            .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
            .join(' ');
        map.set(slug, {
          slug,
          name: pretty.length > 15 ? `${pretty.slice(0, 13)}…` : pretty,
          healthy: 0,
          gapsOrWarning: 0,
          broken: 0,
          unchecked: 0,
          readyCount: 0,
          total: 0,
        });
      }

      const bucket = map.get(slug)!;
      bucket.total += 1;
      if (row.commissionStatus === 'ready') bucket.readyCount += 1;

      if (row.health?.status === 'broken') {
        bucket.broken += 1;
      } else if (row.health?.status === 'warning' || row.commissionStatus !== 'ready') {
        bucket.gapsOrWarning += 1;
      } else if (row.health?.status === 'healthy') {
        bucket.healthy += 1;
      } else {
        bucket.unchecked += 1;
      }
    });

    return Array.from(map.values())
      .map((item) => ({
        slug: item.slug,
        name: item.name,
        healthy: item.healthy,
        gapsOrWarning: item.gapsOrWarning,
        broken: item.broken,
        unchecked: item.unchecked,
        total: item.total,
        readinessPct: item.total > 0 ? Math.round((item.readyCount / item.total) * 100) : 0,
      }))
      .sort((a, b) => b.total - a.total)
      .slice(0, 7);
  }, [reviewRows, categories]);

  const readinessSlices = useMemo<ReadinessSliceDatum[]>(() => {
    let invalidCount = 0;
    reviewRows.forEach((r) => {
      if (r.commissionStatus === 'invalid-url') invalidCount += 1;
    });
    const missingTagCount = Math.max(0, stats.commissionGaps - invalidCount);
    return [
      { name: 'Ready', value: stats.commissionReady, color: '#4E7D5C' },
      { name: 'Missing Tag', value: missingTagCount, color: '#C99A49' },
      { name: 'No Link', value: stats.noLink, color: '#C9BEB4' },
      { name: 'Invalid URL', value: invalidCount, color: '#B84A4A' },
    ];
  }, [reviewRows, stats.commissionGaps, stats.commissionReady, stats.noLink]);

  const filteredRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return reviewRows
      .filter((row) => {
        if (categoryFilter !== 'all' && (row.article.categorySlug || 'uncategorized') !== categoryFilter) {
          return false;
        }
        const isBroken = row.health?.status === 'broken';
        const isWarning = row.health?.status === 'warning';
        const isGap = row.commissionStatus !== 'ready';
        if (filter === 'broken' && !isBroken) return false;
        if (filter === 'gaps' && !isGap && !isWarning) return false;
        if (filter === 'issues' && !isBroken && !isWarning && !isGap) return false;
        if (filter === 'healthy' && row.health?.status !== 'healthy') return false;
        if (filter === 'unchecked' && (!row.url || Boolean(row.health))) return false;
        if (!q) return true;
        return (
          row.article.title.toLowerCase().includes(q) ||
          row.url.toLowerCase().includes(q) ||
          row.network.toLowerCase().includes(q) ||
          row.article.categorySlug.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const scoreRow = (r: ReviewAuditRow) => {
          if (r.health?.status === 'broken') return 0;
          if (r.commissionStatus === 'invalid-url' || r.commissionStatus === 'missing-tag') return 1;
          if (r.health?.status === 'warning') return 2;
          if (r.commissionStatus === 'no-link') return 3;
          if (!r.health) return 4;
          return 5;
        };
        return scoreRow(a) - scoreRow(b) || a.article.title.localeCompare(b.article.title);
      });
  }, [reviewRows, categoryFilter, filter, query]);

  const handleVerifyRows = useCallback(
    async (
      targets: ReviewAuditRow[],
      opts?: { source?: 'scheduled' | 'simulated' | 'manual'; silent?: boolean }
    ) => {
      const checkable = targets.filter((r) => /^https?:\/\//i.test(r.url));
      if (checkable.length === 0 || scanning) return;

      const uniqueMap = new Map<string, { id: string; url: string }>();
      const labelByKey = new Map<string, string>();
      checkable.forEach((r) => {
        if (!uniqueMap.has(r.healthKey)) {
          uniqueMap.set(r.healthKey, { id: r.healthKey, url: r.url });
          labelByKey.set(r.healthKey, r.article.title);
        }
      });
      const batchInput = Array.from(uniqueMap.values());
      const prevResultsSnapshot = { ...healthStore.resultsById };
      const startedAt = Date.now();
      const isDailyRun = opts?.source === 'scheduled' || opts?.source === 'simulated';

      setScanning(true);
      setScanningKeys(new Set(batchInput.map((x) => x.id)));
      setProgress({ done: 0, total: batchInput.length });
      if (!opts?.silent) {
        setScanError(null);
        setScanNotice(null);
      }

      try {
        const results = await checkAffiliateUrlsBatch(batchInput, (batchResults, done, total) => {
          setProgress({ done, total });
          setScanningKeys((prev) => {
            const next = new Set(prev);
            batchResults.forEach((res) => next.delete(res.id));
            return next;
          });
          setHealthStore((prev) => {
            const nextMap = { ...prev.resultsById };
            batchResults.forEach((res) => {
              nextMap[res.id] = res;
            });
            const nextStore: LinkHealthStore = {
              ...prev,
              resultsById: nextMap,
              lastScanAt:
                done === total && (isDailyRun || targets.length === reviewRows.length)
                  ? new Date().toISOString()
                  : prev.lastScanAt,
            };
            saveLinkHealthStore(nextStore);
            return nextStore;
          });
        });

        const healthyFound = results.filter((r) => r.status === 'healthy').length;
        const brokenFound = results.filter((r) => r.status === 'broken').length;
        const warningFound = results.filter((r) => r.status === 'warning').length;
        const newlyBroken = detectNewlyBrokenLinks(prevResultsSnapshot, results, labelByKey);

        if (isDailyRun || newlyBroken.length > 0) {
          const ranAt = new Date().toISOString();
          const sourceLabel: 'scheduled' | 'simulated' =
            opts?.source === 'scheduled' ? 'scheduled' : 'simulated';
          setDailyMonitor((prev) => {
            const mergedFlags = [...newlyBroken];
            prev.newlyBroken.forEach((existing) => {
              const latest = results.find((r) => r.id === existing.healthKey);
              // Keep unresolved previous flags if still broken or not part of this batch
              if (!latest || latest.status === 'broken') {
                if (!mergedFlags.some((m) => m.healthKey === existing.healthKey)) {
                  mergedFlags.push(existing);
                }
              }
            });
            const nextState: DailyMonitorState = {
              ...prev,
              lastRunAt: isDailyRun ? ranAt : prev.lastRunAt,
              lastRunSource: isDailyRun ? sourceLabel : prev.lastRunSource,
              newlyBroken: mergedFlags,
              history: isDailyRun
                ? appendDailyRunHistory(prev.history, {
                    id: `run_${Date.now()}`,
                    ranAt,
                    source: sourceLabel,
                    checked: results.length,
                    healthy: healthyFound,
                    warning: warningFound,
                    broken: brokenFound,
                    newlyBrokenCount: newlyBroken.length,
                    durationMs: Date.now() - startedAt,
                  })
                : prev.history,
            };
            saveDailyMonitorState(nextState);
            return nextState;
          });
        }

        onHealthStoreUpdated?.({
          broken: brokenFound,
          warning: warningFound,
          commissionGaps: stats.totalGaps,
        });

        if (!opts?.silent) {
          if (newlyBroken.length > 0) {
            setScanNotice(
              `${isDailyRun ? 'Daily background check' : 'Audit'} flagged ${newlyBroken.length} newly broken affiliate ${newlyBroken.length === 1 ? 'link' : 'links'} (${brokenFound} broken total).`
            );
            setFilter('broken');
          } else if (brokenFound > 0) {
            setScanNotice(
              `${isDailyRun ? 'Daily background check' : 'Audit'} complete: ${brokenFound} broken, ${warningFound} warning across ${results.length} checked link${results.length === 1 ? '' : 's'}.`
            );
            setFilter('issues');
          } else {
            setScanNotice(
              `${isDailyRun ? 'Daily background check' : 'Verified'} ${results.length} review link${results.length === 1 ? '' : 's'} — ${warningFound > 0 ? `${warningFound} warning(s)` : 'all returning clean HTTP responses'}.`
            );
          }
        }
      } catch (err) {
        if (!opts?.silent) {
          setScanError(
            err instanceof Error ? err.message : 'Unable to verify affiliate links right now.'
          );
        }
      } finally {
        setScanning(false);
        setScanningKeys(new Set());
        setProgress(null);
      }
    },
    [healthStore.resultsById, onHealthStoreUpdated, reviewRows.length, scanning, stats.totalGaps]
  );

  // Trigger scheduled daily background check automatically once when due on dashboard open
  useEffect(() => {
    if (autoRunTriggeredRef.current) return;
    if (!dailyMonitor.enabled) return;
    if (stats.verifiableCount === 0) return;
    if (!isDailyRunDue(dailyMonitor)) return;
    autoRunTriggeredRef.current = true;
    void handleVerifyRows(reviewRows, { source: 'scheduled', silent: true });
  }, [dailyMonitor, handleVerifyRows, reviewRows, stats.verifiableCount]);

  const handleToggleDailyMonitor = useCallback((enabled: boolean) => {
    setDailyMonitor((prev) => {
      const next: DailyMonitorState = { ...prev, enabled };
      saveDailyMonitorState(next);
      return next;
    });
  }, []);

  const handleChangeDailyTime = useCallback((rawTime: string) => {
    const clean = normalizeScheduleTime(rawTime);
    setDailyMonitor((prev) => {
      const next: DailyMonitorState = { ...prev, scheduledTime: clean };
      saveDailyMonitorState(next);
      return next;
    });
  }, []);

  const handleClearNewlyBrokenFlags = useCallback(() => {
    setDailyMonitor((prev) => {
      const next: DailyMonitorState = { ...prev, newlyBroken: [] };
      saveDailyMonitorState(next);
      return next;
    });
  }, []);

  const headWorkerTargets = useMemo<HeadWorkerTarget[]>(
    () =>
      reviewRows
        .filter((r) => /^https?:\/\//i.test(r.url))
        .map((r) => ({
          id: r.healthKey,
          label: r.article.title,
          network: r.network,
          url: r.url,
        })),
    [reviewRows]
  );

  const handleHeadWorkerSynced = useCallback(
    (results: LinkHealthResult[]) => {
      if (results.length === 0) return;

      const labelByKey = new Map<string, string>();
      reviewRows.forEach((r) => labelByKey.set(r.healthKey, r.article.title));
      const newlyBroken = detectNewlyBrokenLinks(
        healthStore.resultsById,
        results,
        labelByKey
      );

      setHealthStore((prev) => {
        const nextMap = { ...prev.resultsById };
        results.forEach((res) => {
          nextMap[res.id] = res;
        });
        const nextStore: LinkHealthStore = {
          ...prev,
          resultsById: nextMap,
          lastScanAt: new Date().toISOString(),
        };
        saveLinkHealthStore(nextStore);
        return nextStore;
      });

      if (newlyBroken.length > 0) {
        setDailyMonitor((prev) => {
          const merged = [...newlyBroken];
          prev.newlyBroken.forEach((existing) => {
            const latest = results.find((r) => r.id === existing.healthKey);
            if (!latest || latest.status === 'broken') {
              if (!merged.some((m) => m.healthKey === existing.healthKey)) {
                merged.push(existing);
              }
            }
          });
          const nextState: DailyMonitorState = { ...prev, newlyBroken: merged };
          saveDailyMonitorState(nextState);
          return nextState;
        });
      }

      const brokenCount = results.filter((r) => r.status === 'broken').length;
      const warnCount = results.filter((r) => r.status === 'warning').length;
      onHealthStoreUpdated?.({
        broken: brokenCount,
        warning: warnCount,
        commissionGaps: stats.totalGaps,
      });

      setScanError(null);
      setScanNotice(
        brokenCount > 0
          ? `Live HEAD worker synced ${results.length} traces — ${brokenCount} broken, ${warnCount} warning.`
          : `Live HEAD worker synced ${results.length} partner redirect traces (${warnCount > 0 ? `${warnCount} warning(s)` : 'all reachable'}).`
      );
    },
    [healthStore.resultsById, onHealthStoreUpdated, reviewRows, stats.totalGaps]
  );

  const persistRepairedUrl = useCallback(
    async (row: ReviewAuditRow, nextUrl: string): Promise<void> => {
      const updates: Promise<void>[] = [];
      if (row.trackedLink) {
        updates.push(saveAffiliateLink({ ...row.trackedLink, destinationUrl: nextUrl }, false));
      }
      if (row.linkedProduct) {
        if (
          !row.trackedLink ||
          normalizeCompareUrl(row.linkedProduct.amazonUrl) === normalizeCompareUrl(row.url) ||
          !row.linkedProduct.amazonUrl
        ) {
          updates.push(saveProduct({ ...row.linkedProduct, amazonUrl: nextUrl }, false));
        }
      }
      if (
        !row.trackedLink &&
        !row.linkedProduct
      ) {
        updates.push(saveArticle({ ...row.article, amazonUrl: nextUrl }, false));
      } else if (
        row.article.amazonUrl &&
        normalizeCompareUrl(row.article.amazonUrl) === normalizeCompareUrl(row.url)
      ) {
        updates.push(saveArticle({ ...row.article, amazonUrl: nextUrl }, false));
      }
      await Promise.all(updates);
    },
    []
  );

  const handleApplyRepairs = useCallback(
    async (targets: Array<{ row: ReviewAuditRow; suggestion: AffiliateRepairSuggestion }>) => {
      if (targets.length === 0 || repairing) return;
      setRepairing(true);
      setRepairingIds(new Set(targets.map((t) => t.row.article.id)));
      setScanError(null);
      setScanNotice(null);

      const repairedKeys: string[] = [];
      const rescanItems: Array<{ id: string; url: string }> = [];
      const failedTitles: string[] = [];

      try {
        for (const { row, suggestion } of targets) {
          const cleanUrl = suggestion.suggestedUrl.trim();
          if (!/^https?:\/\//i.test(cleanUrl)) {
            failedTitles.push(row.article.title);
            continue;
          }
          try {
            await persistRepairedUrl(row, cleanUrl);
            repairedKeys.push(row.healthKey);
            rescanItems.push({ id: row.healthKey, url: cleanUrl });
          } catch {
            failedTitles.push(row.article.title);
          }
        }

        if (repairedKeys.length > 0) {
          setHealthStore((prev) => {
            const nextResults = { ...prev.resultsById };
            repairedKeys.forEach((key) => delete nextResults[key]);
            const nextStore: LinkHealthStore = { ...prev, resultsById: nextResults };
            saveLinkHealthStore(nextStore);
            return nextStore;
          });

          if (onRefresh) {
            await onRefresh();
          }

          // Re-verify newly repaired URLs immediately in the background
          try {
            const verified = await checkAffiliateUrlsBatch(rescanItems);
            setHealthStore((prev) => {
              const nextMap = { ...prev.resultsById };
              verified.forEach((res) => {
                nextMap[res.id] = res;
              });
              const nextStore: LinkHealthStore = { ...prev, resultsById: nextMap };
              saveLinkHealthStore(nextStore);
              const nextBroken = Object.values(nextMap).filter((r) => r?.status === 'broken').length;
              const nextWarn = Object.values(nextMap).filter((r) => r?.status === 'warning').length;
              onHealthStoreUpdated?.({
                broken: nextBroken,
                warning: nextWarn,
                commissionGaps: stats.totalGaps,
              });
              return nextStore;
            });
          } catch {
            // Non-fatal: the repaired URL is already saved
          }

          setDailyMonitor((prev) => {
            const remaining = prev.newlyBroken.filter(
              (flag) => !repairedKeys.includes(flag.healthKey)
            );
            if (remaining.length === prev.newlyBroken.length) return prev;
            const next: DailyMonitorState = { ...prev, newlyBroken: remaining };
            saveDailyMonitorState(next);
            return next;
          });

          setExpandedRowId(null);
        }

        if (failedTitles.length > 0) {
          setScanError(
            `Repaired ${repairedKeys.length} link(s), but could not update: ${failedTitles.slice(0, 2).join(', ')}.`
          );
        } else if (repairedKeys.length > 0) {
          setScanNotice(
            `Repaired ${repairedKeys.length} affiliate ${repairedKeys.length === 1 ? 'link' : 'links'} and re-verified HTTP status.`
          );
        }
      } finally {
        setRepairing(false);
        setRepairingIds(new Set());
      }
    },
    [onHealthStoreUpdated, onRefresh, persistRepairedUrl, repairing, stats.totalGaps]
  );

  const handleCreateRedirectRule = useCallback(
    async (row: ReviewAuditRow, suggestion: AffiliateRepairSuggestion) => {
      if (savingRedirectId) return;
      setSavingRedirectId(suggestion.id);
      setScanError(null);
      setScanNotice(null);
      try {
        await saveRedirectRule(
          {
            id: makeId('redir'),
            fromPath: suggestion.redirectFromPath,
            toPath: suggestion.suggestedUrl,
            statusCode: 301,
            active: true,
          },
          true
        );
        if (onRefresh) await onRefresh();
        setScanNotice(
          `Saved 301 redirect: ${suggestion.redirectFromPath} → ${suggestion.suggestedUrl.slice(0, 60)}${suggestion.suggestedUrl.length > 60 ? '…' : ''} (for "${row.article.title}").`
        );
      } catch (err) {
        setScanError(err instanceof Error ? err.message : 'Unable to save 301 redirect rule.');
      } finally {
        setSavingRedirectId(null);
      }
    },
    [onRefresh, savingRedirectId]
  );

  const handleCopyAudit = async () => {
    const issueRows = reviewRows.filter(
      (r) =>
        r.health?.status === 'broken' ||
        r.health?.status === 'warning' ||
        r.commissionStatus !== 'ready'
    );
    if (issueRows.length === 0) return;

    const lines = [
      `SoftLifePicks Product Review Affiliate Audit (${new Date().toLocaleDateString()})`,
      `Commission Ready: ${stats.commissionReady}/${stats.total} (${stats.readinessPct}%) | Broken: ${stats.broken} | Warnings: ${stats.warning} | Gaps: ${stats.totalGaps}`,
      '',
      ...issueRows.map((row) => {
        const http = row.health
          ? `HTTP ${row.health.statusCode ?? 'ERR'} (${row.health.status.toUpperCase()})`
          : 'UNCHECKED';
        const fixHint = row.suggestions[0]
          ? `\n  Suggested fix: ${row.suggestions[0].label} → ${row.suggestions[0].suggestedUrl}`
          : '';
        return `- ${row.article.title} [${row.article.status}]\n  Commission: ${row.commissionDetail}\n  Status: ${http}${row.health?.reason ? ` — ${row.health.reason}` : ''}\n  URL: ${row.url || '(missing)'}${fixHint}`;
      }),
    ];

    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedReport(true);
      window.setTimeout(() => setCopiedReport(false), 2400);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  const handleExportReport = useCallback(
    (format: 'csv' | 'json', scope: 'filtered' | 'all') => {
      const targetRows = scope === 'filtered' ? filteredRows : reviewRows;
      if (targetRows.length === 0) return;

      const catLabelBySlug = new Map<string, string>();
      categories.forEach((c) => {
        if (!c.parentSlug) catLabelBySlug.set(c.slug, c.name);
      });

      const exportRows: AffiliateAuditExportRow[] = targetRows.map((row) => ({
        articleTitle: row.article.title,
        articleSlug: row.article.slug,
        articleStatus: row.article.status,
        category: catLabelBySlug.get(row.article.categorySlug) || row.article.categorySlug || 'uncategorized',
        network: row.network,
        destinationUrl: row.url,
        commissionStatus: row.commissionStatus,
        commissionDetail: row.commissionDetail,
        healthStatus: row.health?.status || 'unchecked',
        statusCode: row.health?.statusCode ?? null,
        latencyMs: row.health?.latencyMs ?? null,
        redirectCount: row.health?.redirectCount ?? null,
        finalUrl: row.health?.finalUrl || '',
        newlyBroken: newlyBrokenKeys.has(row.healthKey) && row.health?.status === 'broken',
        reason: row.health?.reason || '',
        suggestedFixLabel: row.suggestions[0]?.label || '',
        suggestedFixUrl: row.suggestions[0]?.suggestedUrl || '',
        checkedAt: row.health?.checkedAt || '',
      }));

      const scopeSlug = scope === 'filtered' && (filter !== 'all' || categoryFilter !== 'all' || query.trim())
        ? 'filtered'
        : 'all';

      const filename =
        format === 'csv'
          ? exportAffiliateAuditCsv(exportRows, scopeSlug)
          : exportAffiliateAuditJson(
              exportRows,
              {
                scopeLabel: scopeSlug === 'filtered' ? 'Filtered view' : 'All product reviews',
                totalReviews: exportRows.length,
                commissionReady: exportRows.filter((r) => r.commissionStatus === 'ready').length,
                readinessPct:
                  exportRows.length > 0
                    ? Math.round(
                        (exportRows.filter((r) => r.commissionStatus === 'ready').length /
                          exportRows.length) *
                          100
                      )
                    : 0,
                healthy: exportRows.filter((r) => r.healthStatus === 'healthy').length,
                warning: exportRows.filter((r) => r.healthStatus === 'warning').length,
                broken: exportRows.filter((r) => r.healthStatus === 'broken').length,
                unchecked: exportRows.filter((r) => r.healthStatus === 'unchecked').length,
                commissionGaps: exportRows.filter(
                  (r) => r.commissionStatus === 'missing-tag' || r.commissionStatus === 'invalid-url'
                ).length,
                noLink: exportRows.filter((r) => r.commissionStatus === 'no-link').length,
                lastScanAt: healthStore.lastScanAt,
              },
              scopeSlug
            );

      setExportMenuOpen(false);
      setScanError(null);
      setScanNotice(`Exported ${exportRows.length} review${exportRows.length === 1 ? '' : 's'} to ${filename}.`);
    },
    [categories, categoryFilter, filter, filteredRows, healthStore.lastScanAt, newlyBrokenKeys, query, reviewRows]
  );

  if (reviewRows.length === 0) {
    return null;
  }

  const displayedRows = showAllRows ? filteredRows : filteredRows.slice(0, 8);
  const issueCount = reviewRows.filter(
    (r) =>
      r.health?.status === 'broken' ||
      r.health?.status === 'warning' ||
      r.commissionStatus !== 'ready'
  ).length;

  return (
    <section
      id="affiliate-audit-widget"
      className="bg-white border border-[#EAE1D8] rounded-xl overflow-hidden"
    >
      {/* Header */}
      <div className="px-6 py-5 border-b border-[#EFE8E1] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div
            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
              stats.broken > 0
                ? 'bg-[#FDF2F2] text-[#9E3535]'
                : stats.totalGaps > 0 || stats.warning > 0
                ? 'bg-[#FFFBF2] text-[#6B4F1D]'
                : 'bg-[#F4F8F4] text-[#2D5F36]'
            }`}
          >
            {stats.broken > 0 ? (
              <ShieldAlert className="w-5 h-5" />
            ) : (
              <ShieldCheck className="w-5 h-5" />
            )}
          </div>
          <div>
            <h2 className="font-serif text-xl font-semibold text-[#34312F]">
              Affiliate Link Health &amp; Commission Readiness
            </h2>
            <p className="text-xs text-[#6B645E] mt-0.5">
              Live HTTP status auditing, tag verification &amp; one-click auto-repair across all {stats.total} product reviews · Last scan: {formatRelativeTime(healthStore.lastScanAt)}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {autoFixableRows.length > 0 && (
            <button
              type="button"
              disabled={repairing || scanning}
              onClick={() =>
                void handleApplyRepairs(
                  autoFixableRows
                    .filter((r) => Boolean(r.autoFix))
                    .map((r) => ({ row: r, suggestion: r.autoFix! }))
                )
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#A56572] hover:bg-[#925562] text-white text-xs font-medium rounded-lg disabled:opacity-60 cursor-pointer"
            >
              <Wand2 className={`w-3.5 h-3.5 ${repairing ? 'animate-pulse' : ''}`} />
              <span>
                {repairing
                  ? 'Repairing…'
                  : `Auto-Repair All (${autoFixableRows.length})`}
              </span>
            </button>
          )}
          {issueCount > 0 && (
            <button
              type="button"
              onClick={() => void handleCopyAudit()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white border border-[#DFD5CA] hover:border-[#A56572] text-[#34312F] text-xs font-medium rounded-lg cursor-pointer"
            >
              {copiedReport ? (
                <Check className="w-3.5 h-3.5 text-[#2D5F36]" />
              ) : (
                <Copy className="w-3.5 h-3.5 text-[#8C715B]" />
              )}
              <span>{copiedReport ? 'Copied' : 'Copy Audit'}</span>
            </button>
          )}
          <div ref={exportMenuRef} className="relative">
            <button
              type="button"
              aria-expanded={exportMenuOpen}
              onClick={() => setExportMenuOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white border border-[#DFD5CA] hover:border-[#A56572] text-[#34312F] text-xs font-medium rounded-lg cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-[#8C715B]" />
              <span>Export</span>
              <ChevronDown className="w-3 h-3 text-[#8C715B]" />
            </button>

            {exportMenuOpen && (
              <div className="absolute right-0 mt-1.5 w-56 bg-white border border-[#EAE1D8] rounded-xl shadow-lg py-1.5 z-30 text-xs">
                <p className="px-3 py-1 text-[10px] uppercase tracking-wider font-semibold text-[#8A8078]">
                  Partner Status Reports
                </p>
                <button
                  type="button"
                  disabled={filteredRows.length === 0}
                  onClick={() => handleExportReport('csv', 'filtered')}
                  className="w-full px-3 py-2 text-left flex items-center justify-between gap-2 text-[#34312F] hover:bg-[#FAF7F4] disabled:opacity-45 cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2">
                    <FileSpreadsheet className="w-3.5 h-3.5 text-[#2D5F36]" />
                    <span>CSV — Current View</span>
                  </span>
                  <span className="text-[10px] text-[#8C715B] tabular-nums">{filteredRows.length}</span>
                </button>
                <button
                  type="button"
                  disabled={filteredRows.length === 0}
                  onClick={() => handleExportReport('json', 'filtered')}
                  className="w-full px-3 py-2 text-left flex items-center justify-between gap-2 text-[#34312F] hover:bg-[#FAF7F4] disabled:opacity-45 cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2">
                    <FileJson className="w-3.5 h-3.5 text-[#A56572]" />
                    <span>JSON — Current View</span>
                  </span>
                  <span className="text-[10px] text-[#8C715B] tabular-nums">{filteredRows.length}</span>
                </button>
                {filteredRows.length !== reviewRows.length && (
                  <>
                    <div className="my-1 border-t border-[#EFE8E1]" />
                    <button
                      type="button"
                      onClick={() => handleExportReport('csv', 'all')}
                      className="w-full px-3 py-2 text-left flex items-center justify-between gap-2 text-[#34312F] hover:bg-[#FAF7F4] cursor-pointer"
                    >
                      <span className="inline-flex items-center gap-2">
                        <FileSpreadsheet className="w-3.5 h-3.5 text-[#2D5F36]" />
                        <span>CSV — All Reviews</span>
                      </span>
                      <span className="text-[10px] text-[#8C715B] tabular-nums">{reviewRows.length}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleExportReport('json', 'all')}
                      className="w-full px-3 py-2 text-left flex items-center justify-between gap-2 text-[#34312F] hover:bg-[#FAF7F4] cursor-pointer"
                    >
                      <span className="inline-flex items-center gap-2">
                        <FileJson className="w-3.5 h-3.5 text-[#A56572]" />
                        <span>JSON — All Reviews</span>
                      </span>
                      <span className="text-[10px] text-[#8C715B] tabular-nums">{reviewRows.length}</span>
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
          {onOpenFullHealth && (
            <button
              type="button"
              onClick={onOpenFullHealth}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white border border-[#DFD5CA] hover:border-[#A56572] text-[#34312F] text-xs font-medium rounded-lg cursor-pointer"
            >
              <span>Full Link Health</span>
              <ArrowUpRight className="w-3.5 h-3.5 text-[#8C715B]" />
            </button>
          )}
          <button
            type="button"
            disabled={scanning || stats.verifiableCount === 0}
            onClick={() => void handleVerifyRows(reviewRows)}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#34312F] hover:bg-[#4B4643] text-white text-xs font-medium rounded-lg disabled:opacity-60 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${scanning ? 'animate-spin' : ''}`} />
            <span>
              {scanning && progress
                ? `Verifying ${progress.done}/${progress.total}…`
                : `Verify All Reviews (${stats.verifiableCount})`}
            </span>
          </button>
        </div>
      </div>

      {/* Scheduled Daily Background Check Simulation Strip */}
      <AffiliateDailyMonitorStrip
        state={dailyMonitor}
        running={scanning}
        progress={progress}
        verifiableCount={stats.verifiableCount}
        onToggleEnabled={handleToggleDailyMonitor}
        onChangeTime={handleChangeDailyTime}
        onSimulateRun={() => void handleVerifyRows(reviewRows, { source: 'simulated' })}
        onClearFlags={handleClearNewlyBrokenFlags}
        onFocusBroken={() => {
          setCategoryFilter('all');
          setFilter('broken');
        }}
      />

      {/* Real-Time Streaming HTTP HEAD Redirect-Chain Worker */}
      <AffiliateHeadWorkerPanel
        targets={headWorkerTargets}
        onResultsSynced={handleHeadWorkerSynced}
      />

      {/* Progress Bar */}
      {scanning && progress && progress.total > 0 && (
        <div className="h-1 w-full bg-[#EFE8E1] overflow-hidden">
          <div
            className="h-full bg-[#A56572] transition-all duration-200"
            style={{ width: `${Math.min(100, Math.round((progress.done / progress.total) * 100))}%` }}
          />
        </div>
      )}

      {/* Alerts */}
      {scanError && (
        <div className="mx-6 mt-4 p-3 rounded-lg bg-[#FDF2F2] border border-[#F1D5D5] text-xs text-[#9E3535]">
          {scanError}
        </div>
      )}
      {scanNotice && (
        <div
          className={`mx-6 mt-4 p-3 rounded-lg border text-xs ${
            scanNotice.includes('broken')
              ? 'bg-[#FDF2F2] border-[#F1D5D5] text-[#9E3535]'
              : 'bg-[#F4F8F4] border-[#D4E4D4] text-[#2D5F36]'
          }`}
        >
          {scanNotice}
        </div>
      )}

      {/* Clickable Summary KPI Strip */}
      <div className="p-6 pb-4 grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <button
          type="button"
          onClick={() => setFilter((prev) => (prev === 'healthy' ? 'all' : 'healthy'))}
          className={`text-left p-4 rounded-xl border transition-colors cursor-pointer ${
            filter === 'healthy'
              ? 'bg-[#F4F8F4] border-[#2D5F36]'
              : 'bg-[#FAF7F4] border-[#E8DDD4] hover:border-[#2D5F36]/50'
          }`}
        >
          <div className="flex items-center justify-between text-[11px] uppercase tracking-wider font-medium text-[#7B736C]">
            <span>Commission Ready</span>
            <CheckCircle2 className="w-3.5 h-3.5 text-[#2D5F36]" />
          </div>
          <p className="font-serif text-2xl font-semibold text-[#34312F] mt-1.5 tabular-nums">
            {stats.readinessPct}%
          </p>
          <p className="text-[11px] text-[#6B645E] mt-0.5 tabular-nums">
            {stats.commissionReady} of {stats.total} reviews tagged
          </p>
        </button>

        <button
          type="button"
          onClick={() => setFilter((prev) => (prev === 'broken' ? 'all' : 'broken'))}
          className={`text-left p-4 rounded-xl border transition-colors cursor-pointer ${
            filter === 'broken'
              ? 'bg-[#FDF2F2] border-[#9E3535]'
              : 'bg-[#FAF7F4] border-[#E8DDD4] hover:border-[#9E3535]/50'
          }`}
        >
          <div className="flex items-center justify-between text-[11px] uppercase tracking-wider font-medium text-[#7B736C]">
            <span>Broken / Dead</span>
            <XCircle className="w-3.5 h-3.5 text-[#9E3535]" />
          </div>
          <p className="font-serif text-2xl font-semibold text-[#9E3535] mt-1.5 tabular-nums">
            {stats.broken}
          </p>
          <p className="text-[11px] text-[#6B645E] mt-0.5">404, 410, timeout, or DNS error</p>
        </button>

        <button
          type="button"
          onClick={() => setFilter((prev) => (prev === 'gaps' ? 'all' : 'gaps'))}
          className={`text-left p-4 rounded-xl border transition-colors cursor-pointer ${
            filter === 'gaps'
              ? 'bg-[#FFFBF2] border-[#C9A35B]'
              : 'bg-[#FAF7F4] border-[#E8DDD4] hover:border-[#C9A35B]/60'
          }`}
        >
          <div className="flex items-center justify-between text-[11px] uppercase tracking-wider font-medium text-[#7B736C]">
            <span>Tag &amp; Link Gaps</span>
            <Tag className="w-3.5 h-3.5 text-[#6B4F1D]" />
          </div>
          <p className="font-serif text-2xl font-semibold text-[#6B4F1D] mt-1.5 tabular-nums">
            {stats.totalGaps + stats.warning}
          </p>
          <p className="text-[11px] text-[#6B645E] mt-0.5 tabular-nums">
            {stats.commissionGaps} untagged · {stats.noLink} unlinked · {stats.warning} warn
          </p>
        </button>

        <button
          type="button"
          onClick={() => setFilter((prev) => (prev === 'unchecked' ? 'all' : 'unchecked'))}
          className={`text-left p-4 rounded-xl border transition-colors cursor-pointer ${
            filter === 'unchecked'
              ? 'bg-white border-[#A56572]'
              : 'bg-[#FAF7F4] border-[#E8DDD4] hover:border-[#A56572]/60'
          }`}
        >
          <div className="flex items-center justify-between text-[11px] uppercase tracking-wider font-medium text-[#7B736C]">
            <span>HTTP Verified</span>
            <Clock className="w-3.5 h-3.5 text-[#8C715B]" />
          </div>
          <p className="font-serif text-2xl font-semibold text-[#34312F] mt-1.5 tabular-nums">
            {stats.verifiedCount}/{stats.verifiableCount}
          </p>
          <p className="text-[11px] text-[#6B645E] mt-0.5 tabular-nums">
            {stats.unchecked} pending check
          </p>
        </button>
      </div>

      {/* Category Health & Commission Readiness Recharts Breakdown */}
      <AffiliateCategoryHealthChart
        categoryData={categoryChartData}
        readinessSlices={readinessSlices}
        readinessPct={stats.readinessPct}
        activeCategoryFilter={categoryFilter}
        onSelectCategory={setCategoryFilter}
      />

      {/* Filter Pills + Search */}
      <div className="px-6 pb-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          {(
            [
              { id: 'all', label: `All (${stats.total})` },
              { id: 'issues', label: `Issues (${issueCount})` },
              { id: 'broken', label: `Broken (${stats.broken})` },
              { id: 'gaps', label: `Gaps (${stats.totalGaps + stats.warning})` },
              { id: 'healthy', label: `Healthy (${stats.healthy})` },
              { id: 'unchecked', label: `Unchecked (${stats.unchecked})` },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setFilter(opt.id)}
              className={`px-3 py-1.5 rounded-full border font-medium transition-colors cursor-pointer ${
                filter === opt.id
                  ? 'bg-[#34312F] text-white border-[#34312F]'
                  : 'bg-white text-[#5E5751] border-[#E5DBD1] hover:border-[#A56572]'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="relative w-full md:w-60 shrink-0">
          <Search className="w-3.5 h-3.5 text-[#8C715B] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter reviews or networks..."
            className="w-full pl-8 pr-3 py-1.5 bg-[#FAF7F4] border border-[#E5DBD1] rounded-lg text-xs text-[#34312F] focus:outline-none focus:border-[#A56572]"
          />
        </div>
      </div>

      {/* Audit Table */}
      <div className="overflow-x-auto border-t border-[#EFE8E1]">
        <table className="w-full text-xs text-left min-w-[760px]">
          <thead className="bg-[#FAF7F4]/70">
            <tr className="border-b border-[#EFE8E1] text-[10px] uppercase tracking-wider text-[#7B736C]">
              <th className="py-2.5 pl-6 pr-4">Product Review</th>
              <th className="py-2.5 pr-4">Commission Readiness</th>
              <th className="py-2.5 pr-4">HTTP Status</th>
              <th className="py-2.5 pl-2 pr-6 text-right">Repair &amp; Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#F3ECE6]">
            {displayedRows.map((row) => {
              const isChecking = scanningKeys.has(row.healthKey);
              const isRepairingRow = repairingIds.has(row.article.id);
              const isExpanded = expandedRowId === row.article.id;
              const safeExternal = /^https?:\/\//i.test(row.url);
              const hasSuggestions = row.suggestions.length > 0;

              return (
                <Fragment key={row.article.id}>
                  <tr className="hover:bg-[#FAF7F4]/60">
                    <td className="py-3 pl-6 pr-4 max-w-[270px]">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-medium text-[#34312F] truncate">
                          {row.article.title}
                        </span>
                        <span className="px-2 py-0.5 rounded-full bg-[#FAF7F4] border border-[#EAE1D8] text-[10px] text-[#6B645E] capitalize shrink-0">
                          {row.article.status}
                        </span>
                        {newlyBrokenKeys.has(row.healthKey) && row.health?.status === 'broken' && (
                          <span className="px-1.5 py-0.5 rounded-full bg-[#FDF2F2] border border-[#F1D5D5] text-[#9E3535] text-[10px] font-semibold uppercase tracking-wide shrink-0">
                            New
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2 mt-0.5 text-[11px] text-[#7B736C]">
                        <span>{row.network}</span>
                        {safeExternal && (
                          <a
                            href={row.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[#8C715B] hover:underline truncate max-w-[190px]"
                            title={row.url}
                          >
                            <span className="truncate">{row.url.replace(/^https?:\/\//i, '')}</span>
                            <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                          </a>
                        )}
                      </div>
                    </td>

                    <td className="py-3 pr-4">
                      {row.commissionStatus === 'ready' ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#F4F8F4] border border-[#D4E4D4] text-[#2D5F36] text-[11px] font-medium">
                          <CheckCircle2 className="w-3 h-3 shrink-0" />
                          <span>Ready</span>
                        </span>
                      ) : row.commissionStatus === 'missing-tag' ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#FFFBF2] border border-[#EAD7B1] text-[#6B4F1D] text-[11px] font-medium">
                          <AlertTriangle className="w-3 h-3 shrink-0" />
                          <span>Missing Tag</span>
                        </span>
                      ) : row.commissionStatus === 'no-link' ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#FAF7F4] border border-[#DFD5CA] text-[#6B645E] text-[11px] font-medium">
                          <Link2Off className="w-3 h-3 shrink-0" />
                          <span>No Link</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#FDF2F2] border border-[#F1D5D5] text-[#9E3535] text-[11px] font-medium">
                          <XCircle className="w-3 h-3 shrink-0" />
                          <span>Invalid URL</span>
                        </span>
                      )}
                      <p
                        className="text-[10px] text-[#7B736C] mt-0.5 truncate max-w-[190px]"
                        title={row.commissionDetail}
                      >
                        {row.commissionDetail}
                      </p>
                    </td>

                    <td className="py-3 pr-4 tabular-nums">
                      {isChecking ? (
                        <span className="inline-flex items-center gap-1.5 text-[11px] text-[#6B645E]">
                          <RefreshCw className="w-3 h-3 animate-spin" />
                          <span>Checking…</span>
                        </span>
                      ) : row.health ? (
                        <div>
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[11px] font-medium ${
                              row.health.status === 'healthy'
                                ? 'bg-[#F4F8F4] border-[#D4E4D4] text-[#2D5F36]'
                                : row.health.status === 'warning'
                                ? 'bg-[#FFFBF2] border-[#EAD7B1] text-[#6B4F1D]'
                                : 'bg-[#FDF2F2] border-[#F1D5D5] text-[#9E3535]'
                            }`}
                          >
                            <span>{row.health.statusCode ?? 'ERR'}</span>
                            <span className="opacity-75">· {row.health.latencyMs}ms</span>
                          </span>
                          <p
                            className="text-[10px] text-[#7B736C] mt-0.5 truncate max-w-[170px]"
                            title={row.health.reason}
                          >
                            {row.health.reason}
                          </p>
                        </div>
                      ) : row.url ? (
                        <span className="inline-flex items-center gap-1 text-[11px] text-[#7B736C]">
                          <Clock className="w-3 h-3" />
                          <span>Unchecked</span>
                        </span>
                      ) : (
                        <span className="text-[11px] text-[#B6ACA2]">—</span>
                      )}
                    </td>

                    <td className="py-3 pl-2 pr-6 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2.5">
                        {row.autoFix && (
                          <button
                            type="button"
                            disabled={repairing || isRepairingRow || scanning}
                            onClick={() =>
                              void handleApplyRepairs([{ row, suggestion: row.autoFix! }])
                            }
                            title={`${row.autoFix.reason} → ${row.autoFix.suggestedUrl}`}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#F8F1F2] border border-[#E6CFD4] text-[11px] font-medium text-[#7D4652] hover:bg-[#A56572] hover:text-white hover:border-[#A56572] transition-colors disabled:opacity-50 cursor-pointer"
                          >
                            <Wand2 className="w-3 h-3" />
                            <span>{isRepairingRow ? 'Fixing…' : 'Auto-Fix'}</span>
                          </button>
                        )}
                        {hasSuggestions && (
                          <button
                            type="button"
                            aria-expanded={isExpanded}
                            onClick={() =>
                              setExpandedRowId((prev) =>
                                prev === row.article.id ? null : row.article.id
                              )
                            }
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-[#34312F] hover:text-[#A56572] cursor-pointer"
                          >
                            <span>{isExpanded ? 'Hide' : `Fixes (${row.suggestions.length})`}</span>
                            {isExpanded ? (
                              <ChevronUp className="w-3 h-3" />
                            ) : (
                              <ChevronDown className="w-3 h-3" />
                            )}
                          </button>
                        )}
                        {safeExternal && (
                          <button
                            type="button"
                            disabled={scanning || isChecking}
                            onClick={() => void handleVerifyRows([row])}
                            className="text-[11px] font-medium text-[#8C715B] hover:text-[#34312F] hover:underline disabled:opacity-50 cursor-pointer"
                          >
                            Re-check
                          </button>
                        )}
                        {onEditArticle && (
                          <button
                            type="button"
                            onClick={() => onEditArticle(row.article.id)}
                            className="text-[11px] font-medium text-[#A56572] hover:underline cursor-pointer"
                          >
                            Edit
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>

                  {/* Expandable One-Click Repair & Redirect Suggestions Drawer */}
                  {isExpanded && hasSuggestions && (
                    <tr className="bg-[#FAF7F4]/90">
                      <td colSpan={4} className="px-6 py-4">
                        <div className="space-y-2.5">
                          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#6B645E]">
                            <CornerDownRight className="w-3.5 h-3.5 text-[#A56572]" />
                            <span>Suggested Repairs &amp; Redirects for &ldquo;{row.article.title}&rdquo;</span>
                          </div>
                          <div className="grid grid-cols-1 gap-2">
                            {row.suggestions.map((suggestion) => {
                              const savingThisRedir = savingRedirectId === suggestion.id;
                              return (
                                <div
                                  key={suggestion.id}
                                  className="bg-white border border-[#E5DBD1] rounded-xl p-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                                >
                                  <div className="min-w-0 space-y-1">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <span className="px-2 py-0.5 rounded-full bg-[#F8F1F2] border border-[#E6CFD4] text-[#7D4652] text-[10px] font-medium">
                                        {REPAIR_KIND_LABEL[suggestion.kind]}
                                      </span>
                                      <span
                                        className={`px-2 py-0.5 rounded-full text-[10px] font-medium ${
                                          suggestion.confidence === 'high'
                                            ? 'bg-[#F4F8F4] text-[#2D5F36] border border-[#D4E4D4]'
                                            : 'bg-[#FFFBF2] text-[#6B4F1D] border border-[#EAD7B1]'
                                        }`}
                                      >
                                        {suggestion.confidence === 'high' ? 'High confidence' : 'Backup option'}
                                      </span>
                                      <span className="text-xs font-medium text-[#34312F]">
                                        {suggestion.label}
                                      </span>
                                    </div>
                                    <p className="text-[11px] text-[#6B645E]">{suggestion.reason}</p>
                                    <a
                                      href={suggestion.suggestedUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center gap-1 text-[11px] text-[#8C715B] hover:underline truncate max-w-full"
                                    >
                                      <span className="truncate">{suggestion.suggestedUrl}</span>
                                      <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                                    </a>
                                  </div>

                                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                                    <button
                                      type="button"
                                      disabled={repairing || isRepairingRow || scanning}
                                      onClick={() =>
                                        void handleApplyRepairs([{ row, suggestion }])
                                      }
                                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#34312F] hover:bg-[#4B4643] text-white text-[11px] font-medium disabled:opacity-50 cursor-pointer"
                                    >
                                      <Wand2 className="w-3 h-3" />
                                      <span>{isRepairingRow ? 'Applying…' : 'Apply URL'}</span>
                                    </button>
                                    <button
                                      type="button"
                                      disabled={savingThisRedir}
                                      onClick={() => void handleCreateRedirectRule(row, suggestion)}
                                      title={`Creates active 301 redirect from ${suggestion.redirectFromPath}`}
                                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-[#DFD5CA] hover:border-[#A56572] text-[#34312F] text-[11px] font-medium disabled:opacity-50 cursor-pointer"
                                    >
                                      <ArrowUpRight className="w-3 h-3 text-[#8C715B]" />
                                      <span>
                                        {savingThisRedir ? 'Saving…' : 'Save 301 Redirect'}
                                      </span>
                                    </button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}

            {displayedRows.length === 0 && (
              <tr>
                <td colSpan={4} className="py-8 text-center text-[#7B736C]">
                  No product reviews match the current affiliate filter.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {filteredRows.length > 8 && (
        <div className="px-6 py-3 bg-[#FAF7F4]/60 border-t border-[#EFE8E1] flex items-center justify-between text-xs">
          <span className="text-[#7B736C] tabular-nums">
            Showing {displayedRows.length} of {filteredRows.length} reviews
          </span>
          <button
            type="button"
            onClick={() => setShowAllRows((v) => !v)}
            className="font-medium text-[#A56572] hover:underline cursor-pointer"
          >
            {showAllRows ? 'Show fewer' : `Show all ${filteredRows.length} reviews`}
          </button>
        </div>
      )}
    </section>
  );
}
