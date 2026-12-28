import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  Globe2,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  Trash2,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAuth } from '../../context/AuthContext';
import { isProductReviewArticle } from '../../lib/articleKind';
import { getArticleUrl } from '../../lib/seo';
import {
  applyBacklinkVerificationOutcome,
  computeBacklinkSummary,
  createSeoBacklink,
  deleteSeoBacklink,
  exportBacklinksCsv,
  extractDomainFromUrl,
  fetchSeoBacklinks,
  getTodayDateKey,
  normalizeHttpUrl,
  parseBacklinksCsv,
  updateBacklinkManualStatus,
  verifyBacklinksOnServer,
  type BacklinkLinkRel,
  type BacklinkStatus,
  type SeoBacklink,
} from '../../lib/seoBacklinks';
import type { Article } from '../../types/cms';
import { ConfirmDialog } from './ConfirmDialog';

interface SeoBacklinkMonitorTabProps {
  articles: Article[];
  onEditArticle?: (articleId: string) => void;
  onLostCountChange?: (lostCount: number) => void;
}

type StatusFilter = 'all' | BacklinkStatus;

const AUTO_CHECK_STORAGE_KEY = 'slp_seo_backlinks_autocheck_v1';
const STALE_CHECK_MS = 24 * 60 * 60 * 1000;
const SITE_ORIGIN = 'https://softlifepicks.com';

function isSafeHttpHref(raw: string): boolean {
  try {
    const u = new URL(raw);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

function formatShortDateTime(iso: string): string {
  if (!iso) return 'Never';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso.slice(0, 10);
  return dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function statusBadgeStyle(status: BacklinkStatus): string {
  switch (status) {
    case 'new':
      return 'bg-[#EEF6F0] text-[#2D5F36] border-[#BFD8C4]';
    case 'active':
      return 'bg-[#F4F8F4] text-[#2D5F36] border-[#D4E4D4]';
    case 'lost':
      return 'bg-[#FDF2F2] text-[#9E3535] border-[#F1D5D5]';
    case 'bot-blocked':
      return 'bg-[#FFFBF2] text-[#6B4F1D] border-[#EAD7B1]';
    default:
      return 'bg-[#FAF7F4] text-[#6B645E] border-[#DFD5CA]';
  }
}

function relBadgeStyle(rel: BacklinkLinkRel): string {
  switch (rel) {
    case 'dofollow':
      return 'bg-[#EEF6F0] text-[#2D5F36] border-[#BFD8C4]';
    case 'nofollow':
      return 'bg-[#FAF7F4] text-[#5E5751] border-[#DFD5CA]';
    case 'sponsored':
      return 'bg-[#FFFBF2] text-[#6B4F1D] border-[#EAD7B1]';
    case 'ugc':
      return 'bg-[#F4EEF2] text-[#7A3F4D] border-[#DEC9D2]';
    default:
      return 'bg-[#FAF7F4] text-[#8A8078] border-[#EAE1D8]';
  }
}

export function SeoBacklinkMonitorTab({
  articles,
  onEditArticle,
  onLostCountChange,
}: SeoBacklinkMonitorTabProps) {
  const { authReady, isAuthorizedTeamMember, role } = useAuth();
  const canRead = authReady && isAuthorizedTeamMember;
  const canWrite = role === 'super_admin' || role === 'editor';

  const [backlinks, setBacklinks] = useState<SeoBacklink[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [articleFilter, setArticleFilter] = useState<string>('all');
  const [showAddForm, setShowAddForm] = useState(false);

  const [autoCheckEnabled, setAutoCheckEnabled] = useState<boolean>(() => {
    try {
      const raw = window.localStorage.getItem(AUTO_CHECK_STORAGE_KEY);
      return raw === null ? true : raw === 'true';
    } catch {
      return true;
    }
  });

  const [verifyingAll, setVerifyingAll] = useState(false);
  const [verifyProgress, setVerifyProgress] = useState<{ done: number; total: number } | null>(null);
  const [verifyingId, setVerifyingId] = useState<string | null>(null);
  const [importingCsv, setImportingCsv] = useState(false);
  const [savingAdd, setSavingAdd] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<SeoBacklink | null>(null);
  const [deleting, setDeleting] = useState(false);

  const csvInputRef = useRef<HTMLInputElement | null>(null);
  const autoCheckedRef = useRef(false);

  const reviewArticles = useMemo(
    () => articles.filter((a) => isProductReviewArticle(a)),
    [articles]
  );

  const articleChoices = useMemo(
    () => (reviewArticles.length > 0 ? reviewArticles : articles),
    [reviewArticles, articles]
  );

  const [newForm, setNewForm] = useState({
    sourceUrl: '',
    articleId: articleChoices[0]?.id || '',
    targetUrl: articleChoices[0]
      ? `${SITE_ORIGIN}${getArticleUrl(articleChoices[0])}`
      : SITE_ORIGIN,
    anchorText: '',
    linkRel: 'unknown' as BacklinkLinkRel,
    firstSeenDate: getTodayDateKey(),
    notes: '',
  });

  const loadBacklinks = useCallback(async () => {
    if (!canRead) return;
    setLoading(true);
    setError(null);
    try {
      const items = await fetchSeoBacklinks(200);
      setBacklinks(items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load tracked backlinks.');
    } finally {
      setLoading(false);
    }
  }, [canRead]);

  useEffect(() => {
    if (canRead) {
      void loadBacklinks();
    } else if (authReady) {
      setLoading(false);
    }
  }, [authReady, canRead, loadBacklinks]);

  const summary = useMemo(() => computeBacklinkSummary(backlinks), [backlinks]);

  useEffect(() => {
    onLostCountChange?.(summary.lostLinks);
  }, [summary.lostLinks, onLostCountChange]);

  const matchArticleByTargetUrl = useCallback(
    (targetUrl: string): Article | undefined => {
      try {
        const parsed = new URL(targetUrl);
        const path = parsed.pathname.replace(/\/+$/, '').toLowerCase() || '/';
        return articles.find((a) => {
          const artPath = getArticleUrl(a).replace(/\/+$/, '').toLowerCase() || '/';
          return artPath === path;
        });
      } catch {
        return undefined;
      }
    },
    [articles]
  );

  const runVerificationBatch = useCallback(
    async (targets: SeoBacklink[], silent = false) => {
      if (!canWrite || targets.length === 0) return;
      if (!silent) {
        setVerifyingAll(true);
        setVerifyProgress({ done: 0, total: targets.length });
        setError(null);
        setNotice(null);
      }

      try {
        const { checkedAt, results } = await verifyBacklinksOnServer(
          targets.map((t) => ({ id: t.id, sourceUrl: t.sourceUrl, targetUrl: t.targetUrl })),
          (done, total) => {
            if (!silent) setVerifyProgress({ done, total });
          }
        );

        const byId = new Map(results.map((r) => [r.id, r]));
        const updatedMap = new Map<string, SeoBacklink>();
        let liveFound = 0;
        let newlyLost = 0;

        for (const item of targets) {
          const outcome = byId.get(item.id);
          if (!outcome) continue;
          const prevStatus = item.status;
          const updated = await applyBacklinkVerificationOutcome(item, outcome, checkedAt);
          updatedMap.set(updated.id, updated);
          if (outcome.status === 'found') liveFound += 1;
          if (outcome.status === 'lost' && prevStatus !== 'lost') newlyLost += 1;
        }

        setBacklinks((prev) =>
          prev.map((row) => updatedMap.get(row.id) || row)
        );

        if (!silent) {
          setNotice(
            `Verified ${targets.length} backlink${targets.length === 1 ? '' : 's'}: ${liveFound} live${
              newlyLost > 0 ? `, ${newlyLost} newly lost` : ''
            }.`
          );
        }
      } catch (err) {
        if (!silent) {
          setError(err instanceof Error ? err.message : 'Backlink verification failed.');
        }
      } finally {
        if (!silent) {
          setVerifyingAll(false);
          setVerifyProgress(null);
        }
      }
    },
    [canWrite]
  );

  // Automatic stale backlink verification (>24h since last check) once per tab load
  useEffect(() => {
    if (
      autoCheckedRef.current ||
      !autoCheckEnabled ||
      !canRead ||
      !canWrite ||
      loading ||
      backlinks.length === 0
    ) {
      return;
    }
    const stale = backlinks
      .filter((b) => {
        if (!b.lastCheckedAt) return true;
        const ts = new Date(b.lastCheckedAt).getTime();
        return Number.isNaN(ts) || Date.now() - ts >= STALE_CHECK_MS;
      })
      .slice(0, 20);
    autoCheckedRef.current = true;
    if (stale.length > 0) {
      void runVerificationBatch(stale, true);
    }
  }, [autoCheckEnabled, canRead, canWrite, loading, backlinks, runVerificationBatch]);

  const toggleAutoCheck = () => {
    setAutoCheckEnabled((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(AUTO_CHECK_STORAGE_KEY, String(next));
      } catch {
        // Ignore storage restrictions
      }
      return next;
    });
  };

  const handleVerifySingle = async (item: SeoBacklink) => {
    if (!canWrite) return;
    setVerifyingId(item.id);
    setError(null);
    setNotice(null);
    try {
      const { checkedAt, results } = await verifyBacklinksOnServer([
        { id: item.id, sourceUrl: item.sourceUrl, targetUrl: item.targetUrl },
      ]);
      const outcome = results[0];
      if (!outcome) return;
      const updated = await applyBacklinkVerificationOutcome(item, outcome, checkedAt);
      setBacklinks((prev) => prev.map((row) => (row.id === updated.id ? updated : row)));
      setNotice(`${updated.referringDomain}: ${outcome.detail}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to verify this backlink.');
    } finally {
      setVerifyingId(null);
    }
  };

  const handleAddSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setSavingAdd(true);
    try {
      const chosenArticle = articles.find((a) => a.id === newForm.articleId);
      const created = await createSeoBacklink({
        sourceUrl: newForm.sourceUrl,
        targetUrl: newForm.targetUrl,
        articleId: chosenArticle?.id || '',
        articleTitle: chosenArticle?.title || '',
        anchorText: newForm.anchorText,
        linkRel: newForm.linkRel,
        firstSeenDate: newForm.firstSeenDate,
        source: 'manual',
        notes: newForm.notes,
      });
      setBacklinks((prev) => [created, ...prev]);
      setShowAddForm(false);
      setNewForm((f) => ({
        ...f,
        sourceUrl: '',
        anchorText: '',
        notes: '',
        firstSeenDate: getTodayDateKey(),
      }));
      setNotice(`Added ${created.referringDomain} — click Verify to confirm it is live.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add backlink.');
    } finally {
      setSavingAdd(false);
    }
  };

  const handleCsvFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !canWrite) return;

    setImportingCsv(true);
    setError(null);
    setNotice(null);

    try {
      const text = await file.text();
      const parsed = parseBacklinksCsv(text, SITE_ORIGIN);
      if (parsed.length === 0) {
        setError('No valid backlink URLs found in CSV. Include Source URL and Target URL columns.');
        return;
      }

      const existingKeys = new Set(
        backlinks.map((b) => `${b.sourceUrl.toLowerCase()}|${b.targetUrl.toLowerCase()}`)
      );
      const existingDomains = new Set(backlinks.map((b) => b.referringDomain));

      let addedCount = 0;
      let newDomainCount = 0;
      let skippedDupes = 0;
      const createdItems: SeoBacklink[] = [];

      for (const row of parsed) {
        const normSource = normalizeHttpUrl(row.sourceUrl);
        const normTarget = normalizeHttpUrl(row.targetUrl);
        if (!normSource || !normTarget) continue;
        const key = `${normSource.toLowerCase()}|${normTarget.toLowerCase()}`;
        if (existingKeys.has(key)) {
          skippedDupes += 1;
          continue;
        }
        existingKeys.add(key);

        const domain = extractDomainFromUrl(normSource);
        if (domain && !existingDomains.has(domain)) {
          existingDomains.add(domain);
          newDomainCount += 1;
        }

        const matchedArt = matchArticleByTargetUrl(normTarget);
        const created = await createSeoBacklink({
          ...row,
          sourceUrl: normSource,
          targetUrl: normTarget,
          articleId: matchedArt?.id || '',
          articleTitle: matchedArt?.title || '',
          source: 'csv',
        });
        createdItems.push(created);
        addedCount += 1;
      }

      if (createdItems.length > 0) {
        setBacklinks((prev) => [...createdItems, ...prev]);
      }

      setNotice(
        `Imported ${addedCount} backlink${addedCount === 1 ? '' : 's'} (${newDomainCount} new referring domain${
          newDomainCount === 1 ? '' : 's'
        }${skippedDupes > 0 ? `, ${skippedDupes} duplicate${skippedDupes === 1 ? '' : 's'} skipped` : ''}).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to import backlinks CSV.');
    } finally {
      setImportingCsv(false);
    }
  };

  const handleToggleManualStatus = async (item: SeoBacklink) => {
    const nextStatus: BacklinkStatus = item.status === 'lost' ? 'active' : 'lost';
    try {
      const updated = await updateBacklinkManualStatus(item, nextStatus);
      setBacklinks((prev) => prev.map((row) => (row.id === updated.id ? updated : row)));
      setNotice(`Marked ${updated.referringDomain} as ${nextStatus}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update backlink status.');
    }
  };

  const handleConfirmDelete = async () => {
    if (!pendingDelete) return;
    setDeleting(true);
    try {
      await deleteSeoBacklink(pendingDelete.id);
      setBacklinks((prev) => prev.filter((item) => item.id !== pendingDelete.id));
      setNotice(`Removed ${pendingDelete.referringDomain} from tracking.`);
      setPendingDelete(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete backlink.');
    } finally {
      setDeleting(false);
    }
  };

  const filteredBacklinks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return backlinks.filter((item) => {
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (articleFilter !== 'all' && (item.articleId || item.targetUrl) !== articleFilter) {
        return false;
      }
      if (!q) return true;
      return (
        item.referringDomain.toLowerCase().includes(q) ||
        item.sourceUrl.toLowerCase().includes(q) ||
        item.targetUrl.toLowerCase().includes(q) ||
        item.articleTitle.toLowerCase().includes(q) ||
        item.anchorText.toLowerCase().includes(q)
      );
    });
  }, [backlinks, search, statusFilter, articleFilter]);

  return (
    <div className="space-y-6">
      {/* Main Header & KPIs */}
      <section className="bg-white border border-[#EAE1D8] rounded-2xl overflow-hidden">
        <div className="px-6 py-5 border-b border-[#F2EBE4] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Globe2 className="w-5 h-5 text-[#A56572]" />
              <h2 className="font-serif text-xl font-semibold text-[#34312F]">
                Backlink &amp; Referring Domain Monitor
              </h2>
            </div>
            <p className="text-xs text-[#6B645E]">
              Track new and lost referring domains pointing to SoftLifePicks review articles and run live verification checks to catch removed links, anchor text changes, and rel attributes.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canWrite && (
              <>
                <button
                  type="button"
                  onClick={toggleAutoCheck}
                  className={`px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${
                    autoCheckEnabled
                      ? 'bg-[#EEF6F0] border-[#BFD8C4] text-[#2D5F36]'
                      : 'bg-white border-[#DFD5CA] text-[#6B645E]'
                  }`}
                  title="Automatically re-verify backlinks older than 24 hours when opening this tab"
                >
                  Auto-Check: {autoCheckEnabled ? 'On' : 'Off'}
                </button>

                <button
                  type="button"
                  onClick={() => void runVerificationBatch(backlinks, false)}
                  disabled={verifyingAll || backlinks.length === 0}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#34312F] text-white text-xs font-medium hover:bg-[#4A4643] disabled:opacity-50 cursor-pointer"
                >
                  {verifyingAll ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {verifyingAll && verifyProgress
                      ? `Checking ${verifyProgress.done}/${verifyProgress.total}…`
                      : 'Verify All Links'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => csvInputRef.current?.click()}
                  disabled={importingCsv}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#DFD5CA] bg-[#FAF7F4] text-xs font-medium text-[#34312F] hover:border-[#C9A98F] disabled:opacity-50 cursor-pointer"
                >
                  {importingCsv ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Upload className="w-3.5 h-3.5" />
                  )}
                  <span>Import CSV</span>
                </button>
                <input
                  ref={csvInputRef}
                  type="file"
                  accept=".csv,text/csv"
                  onChange={handleCsvFileChange}
                  className="hidden"
                />

                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setNotice(null);
                    setShowAddForm((prev) => !prev);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#A56572]/40 bg-[#A56572]/10 text-xs font-medium text-[#7A3F4D] hover:bg-[#A56572]/15 cursor-pointer"
                >
                  {showAddForm ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                  <span>{showAddForm ? 'Close' : 'Add Backlink'}</span>
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => exportBacklinksCsv(filteredBacklinks)}
              disabled={filteredBacklinks.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#EAE1D8] bg-white text-xs font-medium text-[#5E5751] hover:border-[#C9A98F] disabled:opacity-40 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>CSV</span>
            </button>
          </div>
        </div>

        {/* Notices */}
        {(error || notice) && (
          <div className="px-6 pt-4 space-y-2">
            {error && (
              <div className="rounded-lg border border-[#E5B8B8] bg-[#FDF2F2] px-3.5 py-2 text-xs text-[#9E3535]">
                {error}
              </div>
            )}
            {notice && (
              <div className="rounded-lg border border-[#BFD8C4] bg-[#F2F8F3] px-3.5 py-2 text-xs text-[#2D5F36]">
                {notice}
              </div>
            )}
          </div>
        )}

        {/* Inline Add Backlink Form */}
        {showAddForm && canWrite && (
          <form
            onSubmit={handleAddSubmit}
            className="mx-6 mt-5 p-4 rounded-xl bg-[#FAF7F4] border border-[#EAE1D8] space-y-3"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#34312F]">Track New Referring Link</h3>
              <span className="text-[11px] text-[#6B645E]">
                Live verification checks the referring HTML for your review URL
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              <label className="text-[11px] font-medium text-[#5E5751] space-y-1">
                <span>Referring Page URL *</span>
                <input
                  type="url"
                  required
                  value={newForm.sourceUrl}
                  onChange={(e) => setNewForm((f) => ({ ...f, sourceUrl: e.target.value }))}
                  placeholder="https://exampleblog.com/best-silk-pillowcases"
                  className="w-full px-3 py-1.5 rounded-lg border border-[#DFD5CA] bg-white text-xs text-[#34312F]"
                />
              </label>

              <label className="text-[11px] font-medium text-[#5E5751] space-y-1">
                <span>Target Review Article</span>
                <select
                  value={newForm.articleId}
                  onChange={(e) => {
                    const artId = e.target.value;
                    const chosen = articles.find((a) => a.id === artId);
                    setNewForm((f) => ({
                      ...f,
                      articleId: artId,
                      targetUrl: chosen
                        ? `${SITE_ORIGIN}${getArticleUrl(chosen)}`
                        : f.targetUrl,
                    }));
                  }}
                  className="w-full px-3 py-1.5 rounded-lg border border-[#DFD5CA] bg-white text-xs text-[#34312F]"
                >
                  <option value="">Custom SoftLifePicks URL</option>
                  {articleChoices.map((art) => (
                    <option key={art.id} value={art.id}>
                      {art.title}
                    </option>
                  ))}
                </select>
              </label>

              <label className="text-[11px] font-medium text-[#5E5751] space-y-1">
                <span>Target URL *</span>
                <input
                  type="url"
                  required
                  value={newForm.targetUrl}
                  onChange={(e) => setNewForm((f) => ({ ...f, targetUrl: e.target.value }))}
                  placeholder="https://softlifepicks.com/..."
                  className="w-full px-3 py-1.5 rounded-lg border border-[#DFD5CA] bg-white text-xs text-[#34312F]"
                />
              </label>

              <label className="text-[11px] font-medium text-[#5E5751] space-y-1">
                <span>Anchor Text (optional)</span>
                <input
                  type="text"
                  maxLength={200}
                  value={newForm.anchorText}
                  onChange={(e) => setNewForm((f) => ({ ...f, anchorText: e.target.value }))}
                  placeholder="SoftLifePicks review"
                  className="w-full px-3 py-1.5 rounded-lg border border-[#DFD5CA] bg-white text-xs text-[#34312F]"
                />
              </label>

              <label className="text-[11px] font-medium text-[#5E5751] space-y-1">
                <span>Link Attribute</span>
                <select
                  value={newForm.linkRel}
                  onChange={(e) =>
                    setNewForm((f) => ({ ...f, linkRel: e.target.value as BacklinkLinkRel }))
                  }
                  className="w-full px-3 py-1.5 rounded-lg border border-[#DFD5CA] bg-white text-xs text-[#34312F]"
                >
                  <option value="unknown">Auto-detect on verify</option>
                  <option value="dofollow">dofollow</option>
                  <option value="nofollow">nofollow</option>
                  <option value="sponsored">sponsored</option>
                  <option value="ugc">ugc</option>
                </select>
              </label>

              <label className="text-[11px] font-medium text-[#5E5751] space-y-1">
                <span>First Seen Date</span>
                <input
                  type="date"
                  max={getTodayDateKey()}
                  value={newForm.firstSeenDate}
                  onChange={(e) => setNewForm((f) => ({ ...f, firstSeenDate: e.target.value }))}
                  className="w-full px-3 py-1.5 rounded-lg border border-[#DFD5CA] bg-white text-xs text-[#34312F]"
                />
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowAddForm(false)}
                className="px-3 py-1.5 text-xs text-[#6B645E] hover:text-[#34312F] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingAdd}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-[#34312F] text-white text-xs font-medium hover:bg-[#4A4643] disabled:opacity-50 cursor-pointer"
              >
                {savingAdd && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Save Backlink</span>
              </button>
            </div>
          </form>
        )}

        {/* KPI Strip */}
        <div className="p-6 space-y-6">
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
            <div className="rounded-xl bg-[#FAF7F4] border border-[#EAE1D8] px-4 py-3">
              <p className="text-[11px] font-medium uppercase tracking-wide text-[#8A8078]">
                Referring Domains
              </p>
              <p className="font-serif text-2xl font-semibold text-[#34312F] tabular-nums mt-0.5">
                {summary.uniqueDomains}
              </p>
              <p className="text-[10.5px] text-[#6B645E]">
                {summary.activeDomains} currently live
              </p>
            </div>

            <div className="rounded-xl bg-[#F4F8F4] border border-[#D4E4D4] px-4 py-3">
              <p className="text-[11px] font-medium uppercase tracking-wide text-[#4C6B50]">
                Live Backlinks
              </p>
              <p className="font-serif text-2xl font-semibold text-[#2D5F36] tabular-nums mt-0.5">
                {backlinks.filter((b) => b.status === 'active' || b.status === 'new').length}
              </p>
              <p className="text-[10.5px] text-[#4C6B50]">
                of {summary.totalLinks} tracked
              </p>
            </div>

            <div className="rounded-xl bg-[#EEF6F0] border border-[#BFD8C4] px-4 py-3">
              <p className="text-[11px] font-medium uppercase tracking-wide text-[#4C6B50]">
                New (30d)
              </p>
              <p className="font-serif text-2xl font-semibold text-[#2D5F36] tabular-nums mt-0.5">
                {summary.newLinks30d}
              </p>
              <p className="text-[10.5px] text-[#4C6B50]">Recently acquired</p>
            </div>

            <div
              className={`rounded-xl border px-4 py-3 ${
                summary.lostLinks > 0
                  ? 'bg-[#FDF2F2] border-[#F1D5D5]'
                  : 'bg-[#FAF7F4] border-[#EAE1D8]'
              }`}
            >
              <p
                className={`text-[11px] font-medium uppercase tracking-wide ${
                  summary.lostLinks > 0 ? 'text-[#9E3535]' : 'text-[#8A8078]'
                }`}
              >
                Lost Links
              </p>
              <p
                className={`font-serif text-2xl font-semibold tabular-nums mt-0.5 ${
                  summary.lostLinks > 0 ? 'text-[#9E3535]' : 'text-[#34312F]'
                }`}
              >
                {summary.lostLinks}
              </p>
              <p className="text-[10.5px] text-[#7B736C]">
                {summary.lostLinks30d} in past 30d
              </p>
            </div>

            <div className="rounded-xl bg-[#FAF7F4] border border-[#EAE1D8] px-4 py-3">
              <p className="text-[11px] font-medium uppercase tracking-wide text-[#8A8078]">
                Dofollow Share
              </p>
              <p className="font-serif text-2xl font-semibold text-[#34312F] tabular-nums mt-0.5">
                {summary.dofollowPct}%
              </p>
              <p className="text-[10.5px] text-[#6B645E]">
                {summary.dofollowCount} dofollow links
              </p>
            </div>
          </div>

          {/* Analytics Chart + Top Linked Reviews */}
          {backlinks.length > 0 && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              <div className="lg:col-span-7 rounded-xl border border-[#EAE1D8] bg-[#FAF7F4]/60 p-4 space-y-2">
                <p className="text-xs font-semibold text-[#34312F]">
                  New vs Lost Backlinks by Month
                </p>
                <div className="h-[220px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={summary.monthlyMovement} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E8DFD5" vertical={false} />
                      <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#6B645E' }} axisLine={false} tickLine={false} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#6B645E' }} axisLine={false} tickLine={false} />
                      <Tooltip
                        contentStyle={{
                          borderRadius: '10px',
                          borderColor: '#DFD5CA',
                          fontSize: '12px',
                        }}
                      />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Bar dataKey="gained" name="New / Acquired" fill="#2D5F36" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="lost" name="Lost" fill="#9E3535" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="lg:col-span-5 rounded-xl border border-[#EAE1D8] bg-white p-4 space-y-3">
                <p className="text-xs font-semibold text-[#34312F]">
                  Top Review Articles by Referring Domains
                </p>
                <div className="space-y-2">
                  {summary.topArticles.map((art) => (
                    <button
                      key={art.key}
                      type="button"
                      onClick={() =>
                        setArticleFilter((prev) => (prev === art.key ? 'all' : art.key))
                      }
                      className={`w-full text-left rounded-lg border px-3 py-2 transition-colors cursor-pointer ${
                        articleFilter === art.key
                          ? 'bg-[#A56572]/10 border-[#A56572]/40'
                          : 'bg-[#FAF7F4] border-[#EAE1D8] hover:border-[#C9A98F]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-[#34312F] truncate">
                          {art.title}
                        </span>
                        <span className="text-[11px] font-semibold text-[#2D5F36] tabular-nums shrink-0">
                          {art.domainsCount} domain{art.domainsCount === 1 ? '' : 's'}
                        </span>
                      </div>
                      <p className="text-[10.5px] text-[#6B645E] mt-0.5 tabular-nums">
                        {art.liveCount} live{art.lostCount > 0 ? ` · ${art.lostCount} lost` : ''}
                      </p>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Filter Bar */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-3.5 h-3.5 text-[#8A8078] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search referring domain, anchor, or review..."
                className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-[#DFD5CA] bg-[#FAF7F4] text-xs text-[#34312F] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#A56572]/30"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'all', label: `All (${backlinks.length})` },
                  { id: 'new', label: 'New' },
                  { id: 'active', label: 'Active' },
                  { id: 'lost', label: `Lost (${summary.lostLinks})` },
                  { id: 'bot-blocked', label: 'Bot-Blocked' },
                  { id: 'unreachable', label: 'Unreachable' },
                ] as Array<{ id: StatusFilter; label: string }>
              ).map((pill) => (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setStatusFilter(pill.id)}
                  className={`px-2.5 py-1 rounded-md border text-[11px] font-medium cursor-pointer transition-colors ${
                    statusFilter === pill.id
                      ? 'bg-[#34312F] text-white border-[#34312F]'
                      : 'bg-white text-[#5E5751] border-[#DFD5CA] hover:border-[#C9A98F]'
                  }`}
                >
                  {pill.label}
                </button>
              ))}
              {articleFilter !== 'all' && (
                <button
                  type="button"
                  onClick={() => setArticleFilter('all')}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#A56572]/10 text-[#7A3F4D] text-[11px] font-medium cursor-pointer"
                >
                  <X className="w-3 h-3" />
                  <span>Clear article</span>
                </button>
              )}
            </div>
          </div>

          {/* Backlinks Table */}
          {loading ? (
            <div className="h-44 flex items-center justify-center rounded-xl border border-dashed border-[#DFD5CA] bg-[#FAF7F4] text-xs text-[#6B645E] gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-[#A56572]" />
              <span>Loading tracked referring domains…</span>
            </div>
          ) : backlinks.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#DFD5CA] bg-[#FAF7F4] px-6 py-12 text-center space-y-3">
              <Globe2 className="w-7 h-7 text-[#A56572] mx-auto opacity-80" />
              <div className="space-y-1">
                <p className="font-serif text-lg font-semibold text-[#34312F]">
                  No referring domains tracked yet
                </p>
                <p className="text-xs text-[#6B645E] max-w-lg mx-auto">
                  Import your real backlink export CSV from Google Search Console, Ahrefs, or Semrush—or add a referring URL manually. SoftLifePicks will verify each page live and alert you whenever links go missing.
                </p>
              </div>
              {canWrite && (
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => csvInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#34312F] text-white text-xs font-medium hover:bg-[#4A4643] cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Import CSV</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowAddForm(true)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-[#DFD5CA] bg-white text-xs font-medium text-[#34312F] hover:border-[#C9A98F] cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add First Backlink</span>
                  </button>
                </div>
              )}
            </div>
          ) : filteredBacklinks.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#DFD5CA] bg-[#FAF7F4] px-6 py-8 text-center text-xs text-[#6B645E]">
              No backlinks match your current search or filter.
            </div>
          ) : (
            <div className="border border-[#EAE1D8] rounded-xl overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-[#FAF7F4] text-[#6B645E] border-b border-[#EAE1D8] uppercase tracking-wider text-[10.5px]">
                  <tr>
                    <th className="py-2.5 px-4 font-medium">Referring Domain</th>
                    <th className="py-2.5 px-3 font-medium">Target Review</th>
                    <th className="py-2.5 px-3 font-medium">Anchor &amp; Rel</th>
                    <th className="py-2.5 px-3 font-medium">Status</th>
                    <th className="py-2.5 px-3 font-medium">Checked</th>
                    {canWrite && <th className="py-2.5 px-4 text-right font-medium">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F2EBE4]">
                  {filteredBacklinks.map((row) => (
                    <tr key={row.id} className="hover:bg-[#FCF9F6] align-top">
                      <td className="py-3 px-4 max-w-[240px]">
                        <div className="flex items-start gap-2">
                          <div className="w-6 h-6 rounded-md bg-[#F4E8E5] text-[#7A3F4D] font-serif text-xs font-semibold flex items-center justify-center shrink-0 mt-0.5 uppercase">
                            {row.referringDomain.slice(0, 1) || '?'}
                          </div>
                          <div className="min-w-0">
                            <p className="font-semibold text-[#34312F] truncate">
                              {row.referringDomain}
                            </p>
                            {isSafeHttpHref(row.sourceUrl) && (
                              <a
                                href={row.sourceUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-[11px] text-[#8C6A50] hover:underline truncate max-w-[200px]"
                              >
                                <span className="truncate">
                                  {row.sourceUrl.replace(/^https?:\/\/(www\.)?/i, '')}
                                </span>
                                <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                              </a>
                            )}
                          </div>
                        </div>
                      </td>

                      <td className="py-3 px-3 max-w-[210px]">
                        <div className="space-y-0.5">
                          <p className="text-[#34312F] font-medium truncate">
                            {row.articleTitle ||
                              row.targetUrl.replace(/^https?:\/\/(www\.)?softlifepicks\.com/i, '') ||
                              '/'}
                          </p>
                          {row.articleId && onEditArticle && (
                            <button
                              type="button"
                              onClick={() => onEditArticle(row.articleId)}
                              className="inline-flex items-center gap-1 text-[10.5px] text-[#A56572] hover:underline cursor-pointer"
                            >
                              <Pencil className="w-2.5 h-2.5" />
                              <span>Edit review</span>
                            </button>
                          )}
                        </div>
                      </td>

                      <td className="py-3 px-3 max-w-[190px]">
                        <p className="text-[#34312F] truncate">
                          {row.anchorText || <span className="text-[#9A9189] italic">Not detected</span>}
                        </p>
                        <span
                          className={`inline-block mt-1 px-1.5 py-0.5 rounded border text-[10px] font-medium ${relBadgeStyle(
                            row.linkRel
                          )}`}
                        >
                          {row.linkRel}
                        </span>
                      </td>

                      <td className="py-3 px-3 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-semibold capitalize ${statusBadgeStyle(
                            row.status
                          )}`}
                        >
                          {row.status === 'active' || row.status === 'new' ? (
                            <CheckCircle2 className="w-3 h-3" />
                          ) : row.status === 'lost' ? (
                            <XCircle className="w-3 h-3" />
                          ) : (
                            <AlertTriangle className="w-3 h-3" />
                          )}
                          <span>{row.status}</span>
                        </span>
                        {row.lastCheckDetail && (
                          <p
                            className="text-[10px] text-[#7B736C] mt-1 max-w-[180px] truncate"
                            title={row.lastCheckDetail}
                          >
                            {row.lastCheckDetail}
                          </p>
                        )}
                      </td>

                      <td className="py-3 px-3 whitespace-nowrap tabular-nums text-[11px] text-[#5E5751]">
                        <p>{formatShortDateTime(row.lastCheckedAt)}</p>
                        <p className="text-[10px] text-[#8A8078]">
                          {row.httpStatus > 0 ? `HTTP ${row.httpStatus}` : `Seen ${row.firstSeenDate}`}
                        </p>
                      </td>

                      {canWrite && (
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => void handleVerifySingle(row)}
                              disabled={verifyingId === row.id || verifyingAll}
                              className="px-2 py-1 rounded border border-[#DFD5CA] bg-white text-[11px] text-[#34312F] hover:border-[#C9A98F] disabled:opacity-40 cursor-pointer"
                              title="Verify this referring page now"
                            >
                              {verifyingId === row.id ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                'Verify'
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleToggleManualStatus(row)}
                              className="px-2 py-1 rounded border border-[#DFD5CA] bg-white text-[11px] text-[#5E5751] hover:border-[#C9A98F] cursor-pointer"
                              title={row.status === 'lost' ? 'Restore as active' : 'Mark as lost'}
                            >
                              {row.status === 'lost' ? 'Restore' : 'Mark Lost'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setPendingDelete(row)}
                              className="p-1 text-[#8A8078] hover:text-[#9E3535] cursor-pointer"
                              title="Delete backlink"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Helpful note on bot-blocked links */}
          {(summary.botBlockedCount > 0 || summary.unreachableCount > 0) && (
            <div className="rounded-lg bg-[#FFFBF2] border border-[#EAD7B1] px-3.5 py-2 text-[11px] text-[#6B4F1D] flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 shrink-0" />
              <span>
                {summary.botBlockedCount > 0
                  ? `${summary.botBlockedCount} domain${summary.botBlockedCount === 1 ? '' : 's'} blocked automated checks (e.g., Cloudflare/rate-limit) — these are never falsely flagged as lost. `
                  : ''}
                {summary.unreachableCount > 0
                  ? `${summary.unreachableCount} link${summary.unreachableCount === 1 ? '' : 's'} timed out or could not be reached.`
                  : ''}
              </span>
            </div>
          )}
        </div>
      </section>

      <ConfirmDialog
        open={pendingDelete !== null}
        title="Remove Tracked Backlink?"
        description={
          pendingDelete
            ? `Stop monitoring the link from ${pendingDelete.referringDomain}? This deletes its stored verification history.`
            : ''
        }
        confirmLabel={deleting ? 'Removing…' : 'Remove'}
        destructive
        busy={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setPendingDelete(null)}
      />
    </div>
  );
}
