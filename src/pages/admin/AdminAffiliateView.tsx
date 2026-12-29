import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Calculator,
  ExternalLink,
  Link2,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  Zap,
} from 'lucide-react';
import { fetchAllAdAdminData } from '../../lib/adService';
import {
  checkAffiliateUrlsBatch,
  fetchAffiliateCronStatus,
  isHealthScanStale,
  loadLinkHealthStore,
  runQuickHeadScanBatch,
  saveLinkHealthStore,
  triggerAffiliateCronRunNow,
  updateAffiliateCronConfig,
  type AffiliateCronState,
  type HeadScanResult,
  type LinkHealthStore,
} from '../../lib/affiliateHealth';
import {
  analyzeAffiliateUrlFix,
  type UrlFixProposal,
} from '../../lib/affiliateUrlFixer';
import {
  deleteAffiliateLinkById,
  fetchAffiliateClicks,
  makeId,
  saveAffiliateLink,
  saveArticle,
  saveProduct,
  syncProductAffiliateLink,
} from '../../lib/cmsService';
import { resolveAffiliateNetwork } from '../../lib/monetizationMetrics';
import type { AdCampaign, AdPlacementStat, AdStat } from '../../types/ads';
import type { AffiliateClick, AffiliateLink, Article, ArticleStat, Product } from '../../types/cms';
import { ConfirmDialog } from '../../components/admin/ConfirmDialog';
import {
  AffiliateHealthPanel,
  type AffiliateHealthRowItem,
} from '../../components/admin/AffiliateHealthPanel';
import { MonetizationBreakdownPanel } from '../../components/admin/MonetizationBreakdownPanel';
import { AffiliateEarningsCalculator } from '../../components/admin/AffiliateEarningsCalculator';
import { QuickHeadScanPanel } from '../../components/admin/QuickHeadScanPanel';
import { WeeklyCronCard } from '../../components/admin/WeeklyCronCard';

interface AdminAffiliateViewProps {
  links: AffiliateLink[];
  products: Product[];
  articles?: Article[];
  articleStats?: ArticleStat[];
  initialViewMode?: 'breakdown' | 'calculator' | 'health' | 'headscan' | 'links';
  onClearInitialViewMode?: () => void;
  onRefresh: () => Promise<void>;
  onNavigateAds?: () => void;
}

const emptyLink = (): AffiliateLink => ({
  id: makeId('aff'),
  label: '',
  destinationUrl: 'https://www.amazon.com/dp/?tag=softlifepicks-20',
  productId: '',
  productName: '',
  clicks: 0,
  active: true,
});

function normalizeCompareUrl(url: string): string {
  return (url || '').trim().toLowerCase().replace(/\/+$/, '');
}

export function AdminAffiliateView({
  links,
  products,
  articles = [],
  articleStats = [],
  initialViewMode,
  onClearInitialViewMode,
  onRefresh,
  onNavigateAds,
}: AdminAffiliateViewProps) {
  const [viewMode, setViewMode] = useState<
    'breakdown' | 'calculator' | 'health' | 'headscan' | 'links'
  >(initialViewMode ?? 'breakdown');

  useEffect(() => {
    if (!initialViewMode) return;
    setViewMode(initialViewMode);
    onClearInitialViewMode?.();
  }, [initialViewMode, onClearInitialViewMode]);
  const [search, setSearch] = useState('');
  const [sourceFilter, setSourceFilter] = useState<'all' | 'tracked' | 'products'>('all');
  const [clicks, setClicks] = useState<AffiliateClick[]>([]);
  const [clicksLoading, setClicksLoading] = useState(true);
  const [adCampaigns, setAdCampaigns] = useState<AdCampaign[]>([]);
  const [adStats, setAdStats] = useState<AdStat[]>([]);
  const [adPlacementStats, setAdPlacementStats] = useState<AdPlacementStat[]>([]);
  const [adDataUnavailable, setAdDataUnavailable] = useState(false);
  const [healthStore, setHealthStore] = useState<LinkHealthStore>(() => loadLinkHealthStore());
  const [healthScanning, setHealthScanning] = useState(false);
  const [healthScanningIds, setHealthScanningIds] = useState<Set<string>>(new Set());
  const [healthProgress, setHealthProgress] = useState<{ done: number; total: number } | null>(null);
  const [headResultsById, setHeadResultsById] = useState<Record<string, HeadScanResult>>({});
  const [headScanning, setHeadScanning] = useState(false);
  const [headScanningIds, setHeadScanningIds] = useState<Set<string>>(new Set());
  const [headProgress, setHeadProgress] = useState<{ done: number; total: number } | null>(null);
  const [headElapsedMs, setHeadElapsedMs] = useState<number | null>(null);
  const [fixingUrls, setFixingUrls] = useState(false);
  const [fixingUrlIds, setFixingUrlIds] = useState<Set<string>>(new Set());
  const [cronState, setCronState] = useState<AffiliateCronState | null>(null);
  const [cronLoading, setCronLoading] = useState(true);
  const [cronRunning, setCronRunning] = useState(false);
  const [cronSaving, setCronSaving] = useState(false);
  const autoScanTriggeredRef = useRef(false);
  const [editing, setEditing] = useState<AffiliateLink | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncingProductId, setSyncingProductId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<AffiliateLink | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    let active = true;
    setClicksLoading(true);
    fetchAffiliateClicks()
      .then((rows) => {
        if (active) setClicks(rows);
      })
      .catch(() => {
        // Non-fatal; tracked link clicks still display
      })
      .finally(() => {
        if (active) setClicksLoading(false);
      });
    return () => {
      active = false;
    };
  }, [links]);

  useEffect(() => {
    let active = true;
    fetchAllAdAdminData()
      .then((bundle) => {
        if (!active) return;
        setAdCampaigns(bundle.campaigns);
        setAdStats(bundle.stats);
        setAdPlacementStats(bundle.placementStats);
        setAdDataUnavailable(false);
      })
      .catch(() => {
        if (active) setAdDataUnavailable(true);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    setCronLoading(true);
    fetchAffiliateCronStatus()
      .then((res) => {
        if (!active) return;
        setCronState(res.state);
        setCronRunning(res.running);
      })
      .catch(() => {
        // Non-fatal if background cron endpoint is unavailable
      })
      .finally(() => {
        if (active) setCronLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleToggleWeeklyCron = useCallback(async (enabled: boolean) => {
    setCronSaving(true);
    setError(null);
    setNotice(null);
    try {
      const res = await updateAffiliateCronConfig(enabled);
      setCronState(res.state);
      setCronRunning(res.running);
      setNotice(
        enabled
          ? 'Weekly automated background URL scan enabled (runs every 7 days).'
          : 'Weekly automated background URL scan paused.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update weekly scan schedule.');
    } finally {
      setCronSaving(false);
    }
  }, []);

  const handleLoadCronResults = useCallback(
    (sourceState?: AffiliateCronState | null) => {
      const target = sourceState ?? cronState;
      if (!target?.results?.length) return;
      setHeadResultsById((prev) => {
        const next = { ...prev };
        target.results.forEach((r) => {
          next[r.id] = r;
        });
        return next;
      });
      setHeadElapsedMs(target.lastRunDurationMs ?? null);
      setViewMode('headscan');
      setNotice(`Loaded ${target.results.length} status results from the last background scan.`);
    },
    [cronState]
  );

  const handleRunWeeklyCronNow = useCallback(async () => {
    setCronRunning(true);
    setError(null);
    setNotice(null);
    try {
      const res = await triggerAffiliateCronRunNow();
      setCronState(res.state);
      setCronRunning(res.running);
      if (res.state.results.length > 0) {
        setHeadResultsById((prev) => {
          const next = { ...prev };
          res.state.results.forEach((r) => {
            next[r.id] = r;
          });
          return next;
        });
        setHeadElapsedMs(res.state.lastRunDurationMs ?? null);
      }
      setNotice(
        `Background batch URL scan finished (${res.state.lastRunSummary?.total ?? 0} links checked).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to run scheduled background scan.');
      setCronRunning(false);
    }
  }, []);

  const clicksByProductId = useMemo(() => {
    const map = new Map<string, number>();
    clicks.forEach((c) => {
      if (c.productId) {
        map.set(c.productId, (map.get(c.productId) || 0) + 1);
      }
    });
    return map;
  }, [clicks]);

  const clicksByLinkId = useMemo(() => {
    const map = new Map<string, number>();
    clicks.forEach((c) => {
      if (c.affiliateLinkId) {
        map.set(c.affiliateLinkId, (map.get(c.affiliateLinkId) || 0) + 1);
      }
    });
    return map;
  }, [clicks]);

  const unsyncedProducts = useMemo(() => {
    const linkedProductIds = new Set(links.map((l) => l.productId).filter(Boolean));
    const linkedIds = new Set(links.map((l) => l.id).filter(Boolean));
    const linkedUrls = new Set(links.map((l) => normalizeCompareUrl(l.destinationUrl)).filter(Boolean));

    return products.filter((p) => {
      const dest = (p.amazonUrl || '').trim();
      if (!dest) return false;
      if (linkedProductIds.has(p.id)) return false;
      if (p.affiliateLinkId && linkedIds.has(p.affiliateLinkId)) return false;
      if (linkedUrls.has(normalizeCompareUrl(dest))) return false;
      return true;
    });
  }, [links, products]);

  const productById = useMemo(() => {
    const map = new Map<string, Product>();
    products.forEach((p) => map.set(p.id, p));
    return map;
  }, [products]);

  const allHealthItems = useMemo<AffiliateHealthRowItem[]>(() => {
    const tracked: AffiliateHealthRowItem[] = links.map((link) => {
      const linkedProduct = link.productId ? productById.get(link.productId) : undefined;
      return {
        key: `link:${link.id}`,
        source: 'tracked',
        label: link.label,
        network: resolveAffiliateNetwork(
          link.destinationUrl,
          linkedProduct?.network || linkedProduct?.marketplace
        ),
        destinationUrl: link.destinationUrl,
        active: link.active,
        link,
        product: linkedProduct,
      };
    });
    const fromProducts: AffiliateHealthRowItem[] = unsyncedProducts.map((product) => ({
      key: `prod:${product.id}`,
      source: 'product',
      label: product.name,
      network: resolveAffiliateNetwork(product.amazonUrl, product.network || product.marketplace),
      destinationUrl: product.amazonUrl,
      active: true,
      product,
    }));
    const seenUrls = new Set<string>([
      ...tracked.map((t) => normalizeCompareUrl(t.destinationUrl)),
      ...fromProducts.map((p) => normalizeCompareUrl(p.destinationUrl)),
    ].filter(Boolean));
    const fromArticles: AffiliateHealthRowItem[] = [];
    articles.forEach((article) => {
      const dest = (article.amazonUrl || '').trim();
      if (!dest) return;
      const norm = normalizeCompareUrl(dest);
      if (seenUrls.has(norm)) return;
      seenUrls.add(norm);
      fromArticles.push({
        key: `art:${article.id}`,
        source: 'article',
        label: article.title,
        network: resolveAffiliateNetwork(dest),
        destinationUrl: dest,
        active: article.status === 'published',
        article,
      });
    });
    return [...tracked, ...fromProducts, ...fromArticles];
  }, [links, unsyncedProducts, productById, articles]);

  const healthCounts = useMemo(() => {
    let broken = 0;
    let warning = 0;
    allHealthItems.forEach((item) => {
      const res = healthStore.resultsById[item.key];
      if (!res || res.url !== item.destinationUrl.trim()) return;
      if (res.status === 'broken') broken += 1;
      else if (res.status === 'warning') warning += 1;
    });
    return { broken, warning };
  }, [allHealthItems, healthStore.resultsById]);

  const handleToggleAutoCheck = useCallback((enabled: boolean) => {
    setHealthStore((prev) => {
      const next: LinkHealthStore = { ...prev, autoCheckEnabled: enabled };
      saveLinkHealthStore(next);
      return next;
    });
  }, []);

  const handleRunHealthScan = useCallback(
    async (targetItems?: AffiliateHealthRowItem[], opts?: { silent?: boolean }) => {
      const list = targetItems && targetItems.length > 0 ? targetItems : allHealthItems;
      if (list.length === 0 || healthScanning) return;

      const isFullScan = list.length === allHealthItems.length;
      setHealthScanning(true);
      setHealthScanningIds(new Set(list.map((i) => i.key)));
      setHealthProgress({ done: 0, total: list.length });
      if (!opts?.silent) {
        setError(null);
        setNotice(null);
      }

      try {
        await checkAffiliateUrlsBatch(
          list.map((i) => ({ id: i.key, url: i.destinationUrl })),
          (batchResults, done, total) => {
            setHealthProgress({ done, total });
            setHealthScanningIds((prev) => {
              const next = new Set(prev);
              batchResults.forEach((r) => next.delete(r.id));
              return next;
            });
            setHealthStore((prev) => {
              const nextMap = { ...prev.resultsById };
              batchResults.forEach((r) => {
                nextMap[r.id] = r;
              });
              const nextStore: LinkHealthStore = {
                ...prev,
                resultsById: nextMap,
                lastScanAt:
                  isFullScan && done === total ? new Date().toISOString() : prev.lastScanAt,
              };
              saveLinkHealthStore(nextStore);
              return nextStore;
            });
          }
        );

        if (!opts?.silent) {
          setNotice(
            `Health check completed for ${list.length} ${list.length === 1 ? 'link' : 'links'}.`
          );
        }
      } catch (err) {
        if (!opts?.silent) {
          setError(err instanceof Error ? err.message : 'Unable to run link health check.');
        }
      } finally {
        setHealthScanning(false);
        setHealthScanningIds(new Set());
        setHealthProgress(null);
      }
    },
    [allHealthItems, healthScanning]
  );

  const handleRunHeadScan = useCallback(
    async (targetItems?: AffiliateHealthRowItem[]) => {
      const list = targetItems && targetItems.length > 0 ? targetItems : allHealthItems;
      if (list.length === 0 || headScanning) return;

      const isFullScan = list.length === allHealthItems.length;
      setHeadScanning(true);
      setHeadScanningIds(new Set(list.map((i) => i.key)));
      setHeadProgress({ done: 0, total: list.length });
      setError(null);
      setNotice(null);

      try {
        const { elapsedMs } = await runQuickHeadScanBatch(
          list.map((i) => ({ id: i.key, url: i.destinationUrl })),
          (batchResults, done, total) => {
            setHeadProgress({ done, total });
            setHeadScanningIds((prev) => {
              const next = new Set(prev);
              batchResults.forEach((r) => next.delete(r.id));
              return next;
            });
            setHeadResultsById((prev) => {
              const next = { ...prev };
              batchResults.forEach((r) => {
                next[r.id] = r;
              });
              return next;
            });
          }
        );

        if (isFullScan) {
          setHeadElapsedMs(elapsedMs);
        }
        setNotice(
          `Quick HEAD scan completed for ${list.length} ${list.length === 1 ? 'link' : 'links'} in ${(elapsedMs / 1000).toFixed(2)}s.`
        );
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to run quick HEAD scan.');
      } finally {
        setHeadScanning(false);
        setHeadScanningIds(new Set());
        setHeadProgress(null);
      }
    },
    [allHealthItems, headScanning]
  );

  const fixProposalsById = useMemo<Record<string, UrlFixProposal>>(() => {
    const map: Record<string, UrlFixProposal> = {};
    allHealthItems.forEach((item) => {
      const proposal = analyzeAffiliateUrlFix(item.destinationUrl, {
        headResult: headResultsById[item.key],
        healthResult: healthStore.resultsById[item.key],
      });
      if (proposal) {
        map[item.key] = proposal;
      }
    });
    return map;
  }, [allHealthItems, headResultsById, healthStore.resultsById]);

  const handleAutoFixUrls = useCallback(
    async (targets: Array<{ item: AffiliateHealthRowItem; proposal: UrlFixProposal }>) => {
      if (targets.length === 0 || fixingUrls) return;
      setFixingUrls(true);
      setFixingUrlIds(new Set(targets.map((t) => t.item.key)));
      setError(null);
      setNotice(null);

      const fixedKeys: string[] = [];
      const fixedForRescan: Array<{ id: string; url: string }> = [];
      const failedLabels: string[] = [];

      try {
        for (const { item, proposal } of targets) {
          const nextUrl = proposal.fixedUrl.trim();
          if (!/^https?:\/\//i.test(nextUrl)) {
            failedLabels.push(item.label);
            continue;
          }
          try {
            if (item.source === 'tracked' && item.link) {
              if (item.product && item.product.amazonUrl.trim() === item.destinationUrl.trim()) {
                await saveProduct({ ...item.product, amazonUrl: nextUrl }, false);
              }
              await saveAffiliateLink({ ...item.link, destinationUrl: nextUrl }, false);
            } else if (item.source === 'product' && item.product) {
              await saveProduct({ ...item.product, amazonUrl: nextUrl }, false);
            } else if (item.source === 'article' && item.article) {
              await saveArticle({ ...item.article, amazonUrl: nextUrl }, false);
            } else {
              continue;
            }
            fixedKeys.push(item.key);
            fixedForRescan.push({ id: item.key, url: nextUrl });
          } catch {
            failedLabels.push(item.label);
          }
        }

        if (fixedKeys.length > 0) {
          // Clear stale results for fixed keys so UI reflects fresh URLs immediately
          setHealthStore((prev) => {
            const nextResults = { ...prev.resultsById };
            fixedKeys.forEach((k) => delete nextResults[k]);
            const nextStore: LinkHealthStore = { ...prev, resultsById: nextResults };
            saveLinkHealthStore(nextStore);
            return nextStore;
          });
          setHeadResultsById((prev) => {
            const next = { ...prev };
            fixedKeys.forEach((k) => delete next[k]);
            return next;
          });

          await onRefresh();

          // Re-check newly fixed URLs in the background for live verification
          if (viewMode === 'headscan') {
            try {
              const { results } = await runQuickHeadScanBatch(fixedForRescan);
              setHeadResultsById((prev) => {
                const next = { ...prev };
                results.forEach((r) => {
                  next[r.id] = r;
                });
                return next;
              });
            } catch {
              // Non-fatal; URLs were already saved
            }
          } else {
            try {
              const results = await checkAffiliateUrlsBatch(fixedForRescan);
              setHealthStore((prev) => {
                const nextMap = { ...prev.resultsById };
                results.forEach((r) => {
                  nextMap[r.id] = r;
                });
                const nextStore: LinkHealthStore = { ...prev, resultsById: nextMap };
                saveLinkHealthStore(nextStore);
                return nextStore;
              });
            } catch {
              // Non-fatal; URLs were already saved
            }
          }
        }

        if (failedLabels.length > 0) {
          setError(
            `Updated ${fixedKeys.length} URLs, but failed to update: ${failedLabels.slice(0, 3).join(', ')}.`
          );
        } else if (fixedKeys.length > 0) {
          setNotice(
            `Auto-fixed ${fixedKeys.length} affiliate ${fixedKeys.length === 1 ? 'URL' : 'URLs'} and re-verified status.`
          );
        }
      } finally {
        setFixingUrls(false);
        setFixingUrlIds(new Set());
      }
    },
    [fixingUrls, onRefresh, viewMode]
  );

  useEffect(() => {
    if (autoScanTriggeredRef.current) return;
    if (!healthStore.autoCheckEnabled) return;
    if (allHealthItems.length === 0) return;
    if (!isHealthScanStale(healthStore.lastScanAt)) return;
    autoScanTriggeredRef.current = true;
    void handleRunHealthScan(allHealthItems, { silent: true });
  }, [allHealthItems, healthStore.autoCheckEnabled, healthStore.lastScanAt, handleRunHealthScan]);

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const trackedRows = links.map((link) => {
      const linkedProduct = link.productId ? productById.get(link.productId) : undefined;
      return {
        key: `link:${link.id}`,
        source: 'tracked' as const,
        label: link.label,
        destinationUrl: link.destinationUrl,
        productName: link.productName || '',
        network: resolveAffiliateNetwork(
          link.destinationUrl,
          linkedProduct?.network || linkedProduct?.marketplace
        ),
        clicks: Math.max(link.clicks || 0, clicksByLinkId.get(link.id) || 0),
        active: link.active,
        link,
        product: linkedProduct,
      };
    });

    const productRows = unsyncedProducts.map((product) => ({
      key: `prod:${product.id}`,
      source: 'product' as const,
      label: product.name,
      destinationUrl: product.amazonUrl,
      productName: product.name,
      network: resolveAffiliateNetwork(product.amazonUrl, product.network || product.marketplace),
      clicks: clicksByProductId.get(product.id) || 0,
      active: true,
      link: undefined as AffiliateLink | undefined,
      product,
    }));

    return [...trackedRows, ...productRows].filter((row) => {
      if (sourceFilter === 'tracked' && row.source !== 'tracked') return false;
      if (sourceFilter === 'products' && row.source !== 'product') return false;
      if (!q) return true;
      return (
        row.label.toLowerCase().includes(q) ||
        row.destinationUrl.toLowerCase().includes(q) ||
        row.productName.toLowerCase().includes(q) ||
        row.network.toLowerCase().includes(q)
      );
    });
  }, [links, unsyncedProducts, productById, clicksByLinkId, clicksByProductId, search, sourceFilter]);

  const handleSyncSingleProduct = async (product: Product) => {
    setSyncingProductId(product.id);
    setError(null);
    setNotice(null);
    try {
      await syncProductAffiliateLink(product, clicksByProductId.get(product.id) || 0);
      await onRefresh();
      setNotice(`Added "${product.name}" to tracked affiliate links.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sync product affiliate link.');
    } finally {
      setSyncingProductId(null);
    }
  };

  const handleSyncAllProducts = async () => {
    if (unsyncedProducts.length === 0) return;
    setSyncing(true);
    setError(null);
    setNotice(null);
    try {
      for (const product of unsyncedProducts) {
        await syncProductAffiliateLink(product, clicksByProductId.get(product.id) || 0);
      }
      await onRefresh();
      setNotice(
        `Synced ${unsyncedProducts.length} product affiliate ${
          unsyncedProducts.length === 1 ? 'link' : 'links'
        }.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sync product affiliate links.');
    } finally {
      setSyncing(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setError(null);
    setNotice(null);
    setSaving(true);
    try {
      await saveAffiliateLink(editing, isNew);
      await onRefresh();
      setNotice(isNew ? `Created affiliate link "${editing.label}".` : `Updated "${editing.label}".`);
      setEditing(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save affiliate link.');
    } finally {
      setSaving(false);
    }
  };

  const handleQuickToggle = async (link: AffiliateLink) => {
    setError(null);
    setNotice(null);
    try {
      await saveAffiliateLink({ ...link, active: !link.active }, false);
      await onRefresh();
      setNotice(`"${link.label}" is now ${!link.active ? 'active' : 'paused'}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update affiliate link status.');
    }
  };

  const executeDelete = async () => {
    if (!pendingDelete) return;
    const link = pendingDelete;
    setDeleting(true);
    setError(null);
    setNotice(null);
    try {
      await deleteAffiliateLinkById(link);
      if (editing?.id === link.id) {
        setEditing(null);
      }
      await onRefresh();
      setPendingDelete(null);
      setNotice(`Deleted affiliate link "${link.label}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete affiliate link.');
      setPendingDelete(null);
    } finally {
      setDeleting(false);
    }
  };

  const totalClicks =
    links.reduce((sum, l) => sum + Math.max(l.clicks || 0, clicksByLinkId.get(l.id) || 0), 0) +
    unsyncedProducts.reduce((sum, p) => sum + (clicksByProductId.get(p.id) || 0), 0);

  const adTotalClicks = useMemo(
    () => adStats.reduce((sum, s) => sum + (s.clicks || 0), 0),
    [adStats]
  );

  return (
    <div className="space-y-6 max-w-6xl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-serif text-3xl font-semibold text-[#34312F]">Affiliate &amp; Monetization</h1>
          <p className="text-sm text-[#6B645E] mt-1">
            Monitor unified affiliate &amp; direct ad clicks across articles and networks ({links.length + unsyncedProducts.length} links · {(totalClicks + adTotalClicks).toLocaleString()} total outbound clicks).
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {unsyncedProducts.length > 0 && (
            <button
              type="button"
              disabled={syncing}
              onClick={handleSyncAllProducts}
              className="inline-flex items-center gap-2 px-4 py-2.5 bg-white border border-[#DFD5CA] text-[#34312F] text-sm font-medium rounded-lg hover:bg-[#FAF7F4] disabled:opacity-60 cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} />
              <span>{syncing ? 'Syncing...' : `Sync Product Links (${unsyncedProducts.length})`}</span>
            </button>
          )}
          {allHealthItems.length > 0 && (
            <button
              type="button"
              disabled={headScanning}
              onClick={() => {
                setViewMode('headscan');
                void handleRunHeadScan(allHealthItems);
              }}
              className="inline-flex items-center gap-2 px-4 py-2.5 bg-white border border-[#DFD5CA] text-[#34312F] text-sm font-medium rounded-lg hover:bg-[#FAF7F4] hover:border-[#A56572] disabled:opacity-60 cursor-pointer"
            >
              <Zap className={`w-4 h-4 text-[#A56572] ${headScanning ? 'animate-pulse' : ''}`} />
              <span>{headScanning ? 'Scanning…' : 'Quick HEAD Scan'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setViewMode('links');
              setEditing(emptyLink());
              setIsNew(true);
              setError(null);
              setNotice(null);
            }}
            className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#34312F] text-white text-sm font-medium rounded-lg hover:bg-[#4B4643] cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Add Affiliate Link</span>
          </button>
        </div>
      </div>

      {/* View Mode Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-[#EAE1D8] pb-3">
        <button
          type="button"
          onClick={() => setViewMode('breakdown')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs font-medium border transition-colors cursor-pointer ${
            viewMode === 'breakdown'
              ? 'bg-[#34312F] text-white border-[#34312F]'
              : 'bg-white text-[#5E5751] border-[#DFD5CA] hover:border-[#A56572]'
          }`}
        >
          <BarChart3 className="w-3.5 h-3.5" />
          <span>Click Breakdown (Article &amp; Network)</span>
        </button>
        <button
          type="button"
          onClick={() => setViewMode('calculator')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs font-medium border transition-colors cursor-pointer ${
            viewMode === 'calculator'
              ? 'bg-[#34312F] text-white border-[#34312F]'
              : 'bg-white text-[#5E5751] border-[#DFD5CA] hover:border-[#A56572]'
          }`}
        >
          <Calculator className="w-3.5 h-3.5" />
          <span>Earnings Calculator</span>
        </button>
        <button
          type="button"
          onClick={() => setViewMode('health')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs font-medium border transition-colors cursor-pointer ${
            viewMode === 'health'
              ? 'bg-[#34312F] text-white border-[#34312F]'
              : 'bg-white text-[#5E5751] border-[#DFD5CA] hover:border-[#A56572]'
          }`}
        >
          <ShieldCheck className="w-3.5 h-3.5" />
          <span>Link Health</span>
          {healthCounts.broken > 0 ? (
            <span className="px-1.5 py-0.5 rounded-full bg-[#FDF2F2] text-[#9E3535] text-[10px] font-semibold tabular-nums leading-none">
              {healthCounts.broken}
            </span>
          ) : healthCounts.warning > 0 ? (
            <span className="px-1.5 py-0.5 rounded-full bg-[#FFFBF2] text-[#6B4F1D] text-[10px] font-semibold tabular-nums leading-none">
              {healthCounts.warning}
            </span>
          ) : null}
        </button>
        <button
          type="button"
          onClick={() => setViewMode('headscan')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs font-medium border transition-colors cursor-pointer ${
            viewMode === 'headscan'
              ? 'bg-[#34312F] text-white border-[#34312F]'
              : 'bg-white text-[#5E5751] border-[#DFD5CA] hover:border-[#A56572]'
          }`}
        >
          <Zap className="w-3.5 h-3.5" />
          <span>Quick HEAD Scan</span>
        </button>
        <button
          type="button"
          onClick={() => setViewMode('links')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs font-medium border transition-colors cursor-pointer ${
            viewMode === 'links'
              ? 'bg-[#34312F] text-white border-[#34312F]'
              : 'bg-white text-[#5E5751] border-[#DFD5CA] hover:border-[#A56572]'
          }`}
        >
          <Link2 className="w-3.5 h-3.5" />
          <span>Manage Links ({links.length + unsyncedProducts.length})</span>
        </button>
      </div>

      {error && (
        <div className="p-3.5 bg-[#FDF2F2] border border-[#F1D5D5] rounded-lg text-xs text-[#9E3535]">
          {error}
        </div>
      )}
      {notice && (
        <div className="p-3.5 bg-[#F4F8F4] border border-[#D4E4D4] rounded-lg text-xs text-[#2D5F36]">
          {notice}
        </div>
      )}

      {viewMode === 'breakdown' && (
        <div className="space-y-6">
          <MonetizationBreakdownPanel
            links={links}
            products={products}
            articles={articles}
            articleStats={articleStats}
            clicks={clicks}
            adCampaigns={adCampaigns}
            adStats={adStats}
            adPlacementStats={adPlacementStats}
            adDataUnavailable={adDataUnavailable}
            loading={clicksLoading}
            onNavigateAds={onNavigateAds}
          />
          <AffiliateEarningsCalculator
            links={links}
            products={products}
            articleStats={articleStats}
            clicks={clicks}
          />
        </div>
      )}

      {viewMode === 'calculator' && (
        <AffiliateEarningsCalculator
          links={links}
          products={products}
          articleStats={articleStats}
          clicks={clicks}
        />
      )}

      {viewMode === 'health' && (
        <div className="space-y-6">
          <WeeklyCronCard
            state={cronState}
            loading={cronLoading}
            running={cronRunning}
            saving={cronSaving}
            onToggle={handleToggleWeeklyCron}
            onRunNow={handleRunWeeklyCronNow}
            onLoadResults={() => handleLoadCronResults()}
          />
          <AffiliateHealthPanel
            items={allHealthItems}
            resultsById={healthStore.resultsById}
            fixProposalsById={fixProposalsById}
            lastScanAt={healthStore.lastScanAt}
            autoCheckEnabled={healthStore.autoCheckEnabled}
            scanning={healthScanning}
            scanningIds={healthScanningIds}
            fixing={fixingUrls}
            fixingIds={fixingUrlIds}
            progress={healthProgress}
            onToggleAutoCheck={handleToggleAutoCheck}
            onRunScan={(target) => handleRunHealthScan(target)}
            onAutoFixOne={(item, proposal) => handleAutoFixUrls([{ item, proposal }])}
            onAutoFixAll={handleAutoFixUrls}
            onEditLink={(link) => {
              setViewMode('links');
              setEditing({ ...link });
              setIsNew(false);
              setError(null);
              setNotice(null);
            }}
            onPauseLink={handleQuickToggle}
          />
        </div>
      )}

      {viewMode === 'headscan' && (
        <div className="space-y-6">
          <WeeklyCronCard
            state={cronState}
            loading={cronLoading}
            running={cronRunning}
            saving={cronSaving}
            onToggle={handleToggleWeeklyCron}
            onRunNow={handleRunWeeklyCronNow}
            onLoadResults={() => handleLoadCronResults()}
          />
          <QuickHeadScanPanel
            items={allHealthItems}
            resultsById={headResultsById}
            getHealthById={healthStore.resultsById}
            fixProposalsById={fixProposalsById}
            scanning={headScanning}
            scanningIds={headScanningIds}
            getCheckingIds={healthScanningIds}
            fixing={fixingUrls}
            fixingIds={fixingUrlIds}
            progress={headProgress}
            elapsedMs={headElapsedMs}
            onRunHeadScan={handleRunHeadScan}
            onVerifyViaGet={(item) => handleRunHealthScan([item])}
            onAutoFixOne={(item, proposal) => handleAutoFixUrls([{ item, proposal }])}
            onAutoFixAll={handleAutoFixUrls}
          />
        </div>
      )}

      {viewMode === 'links' && (
        <div className="space-y-6">
          {(healthCounts.broken > 0 || healthCounts.warning > 0) && (
            <div
              className={`p-3.5 rounded-xl border flex flex-wrap items-center justify-between gap-3 text-xs ${
                healthCounts.broken > 0
                  ? 'bg-[#FDF2F2] border-[#F1D5D5] text-[#9E3535]'
                  : 'bg-[#FFFBF2] border-[#EAD7B1] text-[#6B4F1D]'
              }`}
            >
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>
                  Link health check found{' '}
                  {healthCounts.broken > 0 ? `${healthCounts.broken} broken` : ''}
                  {healthCounts.broken > 0 && healthCounts.warning > 0 ? ' and ' : ''}
                  {healthCounts.warning > 0
                    ? `${healthCounts.warning} warning${healthCounts.warning === 1 ? '' : 's'}`
                    : ''}{' '}
                  among your affiliate destinations.
                </span>
              </div>
              <button
                type="button"
                onClick={() => setViewMode('health')}
                className="px-3 py-1.5 rounded-full bg-white border border-[#DFD5CA] text-[#34312F] font-medium hover:border-[#A56572] cursor-pointer shrink-0"
              >
                Inspect Link Health
              </button>
            </div>
          )}

          {editing && (
        <form onSubmit={handleSave} className="bg-white border border-[#EAE1D8] rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-serif text-xl font-semibold text-[#34312F]">
              {isNew ? 'New Affiliate Link' : 'Edit Affiliate Link'}
            </h2>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="px-4 py-2 border border-[#DFD5CA] rounded-lg text-sm cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2 bg-[#34312F] text-white text-sm font-medium rounded-lg hover:bg-[#4B4643] disabled:opacity-60 cursor-pointer"
              >
                {saving ? 'Saving...' : 'Save Link'}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#5E5751] mb-1">Label *</label>
              <input
                type="text"
                required
                value={editing.label}
                onChange={(e) =>
                  setEditing((prev) => (prev ? { ...prev, label: e.target.value } : prev))
                }
                className="w-full px-3.5 py-2 border border-[#DFD5CA] rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#5E5751] mb-1">Associated Product</label>
              <select
                value={editing.productId || ''}
                onChange={(e) => {
                  const p = products.find((item) => item.id === e.target.value);
                  setEditing((prev) =>
                    prev
                      ? {
                          ...prev,
                          productId: p?.id || '',
                          productName: p?.name || '',
                        }
                      : prev
                  );
                }}
                className="w-full px-3 py-2 border border-[#DFD5CA] rounded-lg text-sm"
              >
                <option value="">None</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#5E5751] mb-1">Click Count</label>
              <input
                type="number"
                min="0"
                value={editing.clicks}
                onChange={(e) =>
                  setEditing((prev) =>
                    prev ? { ...prev, clicks: Math.max(0, Number(e.target.value) || 0) } : prev
                  )
                }
                className="w-full px-3.5 py-2 border border-[#DFD5CA] rounded-lg text-sm tabular-nums"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#5E5751] mb-1">Destination URL *</label>
            <input
              type="url"
              required
              value={editing.destinationUrl}
              onChange={(e) =>
                setEditing((prev) =>
                  prev ? { ...prev, destinationUrl: e.target.value } : prev
                )
              }
              className="w-full px-3.5 py-2 border border-[#DFD5CA] rounded-lg text-xs"
            />
          </div>

          <label className="flex items-center gap-2 text-xs text-[#34312F]">
            <input
              type="checkbox"
              checked={editing.active}
              onChange={(e) =>
                setEditing((prev) => (prev ? { ...prev, active: e.target.checked } : prev))
              }
            />
            <span>Active Link</span>
          </label>
        </form>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-[#8C715B] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search links by label, product, or URL..."
            className="w-full pl-10 pr-4 py-2 bg-white border border-[#DFD5CA] rounded-lg text-sm"
          />
        </div>

        <div className="flex items-center gap-1.5 text-xs">
          {(
            [
              { id: 'all', label: `All (${links.length + unsyncedProducts.length})` },
              { id: 'tracked', label: `Tracked (${links.length})` },
              { id: 'products', label: `From Products (${unsyncedProducts.length})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSourceFilter(tab.id)}
              className={`px-3 py-1.5 rounded-lg border font-medium cursor-pointer transition-colors ${
                sourceFilter === tab.id
                  ? 'bg-[#34312F] text-white border-[#34312F]'
                  : 'bg-white text-[#5E5751] border-[#DFD5CA] hover:bg-[#FAF7F4]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <div className="bg-white border border-[#EAE1D8] rounded-xl overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-[#FAF7F4] border-b border-[#EAE1D8] text-xs uppercase tracking-wider text-[#7B736C]">
            <tr>
              <th className="text-left px-5 py-3.5 font-medium">Label</th>
              <th className="text-left px-4 py-3.5 font-medium">Product</th>
              <th className="text-right px-4 py-3.5 font-medium">Clicks</th>
              <th className="text-left px-4 py-3.5 font-medium">Status</th>
              <th className="text-right px-5 py-3.5 font-medium">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#F3ECE6]">
            {rows.map((row) => (
              <tr key={row.key} className="hover:bg-[#FAF7F4]/60">
                <td className="px-5 py-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-medium text-[#34312F]">{row.label}</p>
                    {row.source === 'product' && (
                      <span className="px-2 py-0.5 rounded-full bg-[#FBF2E4] border border-[#F0DDBA] text-[#8C5B1A] text-[10px] font-medium">
                        From Product
                      </span>
                    )}
                    {row.network && (
                      <span className="px-2 py-0.5 rounded-full bg-[#FAF7F4] border border-[#EAE1D8] text-[#6B645E] text-[10px] font-medium">
                        {row.network}
                      </span>
                    )}
                    {(() => {
                      const h = healthStore.resultsById[row.key];
                      if (!h || h.url !== row.destinationUrl.trim()) return null;
                      if (h.status === 'broken') {
                        return (
                          <span
                            title={h.reason}
                            className="px-2 py-0.5 rounded-full bg-[#FDF2F2] border border-[#F1D5D5] text-[#9E3535] text-[10px] font-medium"
                          >
                            Broken{h.statusCode ? ` (${h.statusCode})` : ''}
                          </span>
                        );
                      }
                      if (h.status === 'warning') {
                        return (
                          <span
                            title={h.reason}
                            className="px-2 py-0.5 rounded-full bg-[#FFFBF2] border border-[#EAD7B1] text-[#6B4F1D] text-[10px] font-medium"
                          >
                            Warning
                          </span>
                        );
                      }
                      return (
                        <span
                          title={h.reason}
                          className="px-2 py-0.5 rounded-full bg-[#F4F8F4] border border-[#D4E4D4] text-[#2D5F36] text-[10px] font-medium"
                        >
                          Healthy
                        </span>
                      );
                    })()}
                  </div>
                  <a
                    href={row.destinationUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-xs text-[#8C715B] hover:underline truncate max-w-xs"
                  >
                    <span className="truncate">{row.destinationUrl}</span>
                    <ExternalLink className="w-3 h-3 shrink-0" />
                  </a>
                </td>
                <td className="px-4 py-3 text-xs text-[#5E5751]">{row.productName || '—'}</td>
                <td className="px-4 py-3 text-right text-sm font-medium tabular-nums text-[#34312F]">
                  {row.clicks}
                </td>
                <td className="px-4 py-3 text-xs">
                  {row.source === 'tracked' ? (
                    <span className={row.active ? 'text-emerald-800 font-medium' : 'text-[#7B736C]'}>
                      {row.active ? 'Active' : 'Paused'}
                    </span>
                  ) : (
                    <span className="text-[#8C5B1A] font-medium">Ready to track</span>
                  )}
                </td>
                <td className="px-5 py-3 text-right space-x-3 whitespace-nowrap">
                  {row.source === 'tracked' && row.link ? (
                    <>
                      <button
                        type="button"
                        onClick={() => handleQuickToggle(row.link!)}
                        className="text-xs font-medium text-[#8C6A50] hover:underline cursor-pointer"
                      >
                        {row.link.active ? 'Pause' : 'Activate'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditing({ ...row.link! });
                          setIsNew(false);
                          setError(null);
                          setNotice(null);
                        }}
                        className="text-xs font-medium text-[#34312F] hover:underline cursor-pointer"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => setPendingDelete(row.link!)}
                        aria-label={`Delete ${row.label}`}
                        className="text-xs text-red-700 hover:underline inline-flex items-center cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </>
                  ) : row.product ? (
                    <button
                      type="button"
                      disabled={syncingProductId === row.product.id}
                      onClick={() => handleSyncSingleProduct(row.product!)}
                      className="text-xs font-medium text-[#A56572] hover:underline disabled:opacity-50 cursor-pointer"
                    >
                      {syncingProductId === row.product.id ? 'Tracking...' : 'Track Link'}
                    </button>
                  ) : null}
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={5} className="px-5 py-10 text-center text-sm text-[#7B736C]">
                  {search.trim()
                    ? 'No affiliate links match your search.'
                    : 'No affiliate links yet. Add a link here or add an affiliate URL on a product.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        title="Delete affiliate link?"
        description={`Remove "${pendingDelete?.label || ''}"? This cannot be undone.`}
        confirmLabel="Delete link"
        busy={deleting}
        onConfirm={executeDelete}
        onCancel={() => setPendingDelete(null)}
      />
    </div>
  );
}
