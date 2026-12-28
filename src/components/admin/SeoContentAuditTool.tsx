import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpDown,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  ExternalLink,
  ImageOff,
  Link2Off,
  Loader2,
  Pencil,
  RefreshCw,
  Search,
  ShieldAlert,
  X,
} from 'lucide-react';
import { saveArticle } from '../../lib/cmsService';
import {
  checkExternalLinksOnServer,
  exportContentAuditCsv,
  runContentAudit,
  type ArticleContentAuditRow,
  type ExternalLinkCheckResult,
} from '../../lib/seoContentAudit';
import type { Article } from '../../types/cms';

interface SeoContentAuditToolProps {
  articles: Article[];
  onRefresh: () => Promise<void>;
  onOpenFullEditor: (articleId: string) => void;
}

type AuditFilter = 'all' | 'issues' | 'thin' | 'alt' | 'broken' | 'bot-blocked';
type AuditSort = 'issues-desc' | 'broken-desc' | 'alt-desc' | 'thin-asc' | 'words-desc' | 'title-asc';

export function SeoContentAuditTool({
  articles,
  onRefresh,
  onOpenFullEditor,
}: SeoContentAuditToolProps) {
  const [reviewsOnly, setReviewsOnly] = useState(true);
  const [filter, setFilter] = useState<AuditFilter>('all');
  const [sortBy, setSortBy] = useState<AuditSort>('issues-desc');
  const [search, setSearch] = useState('');
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());

  const [linkResults, setLinkResults] = useState<Map<string, ExternalLinkCheckResult>>(
    () => new Map()
  );
  const [checkingLinks, setCheckingLinks] = useState(false);
  const [linkProgress, setLinkProgress] = useState<{ done: number; total: number } | null>(null);
  const [lastScannedAt, setLastScannedAt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Inline featured alt-text quick fix
  const [altDrafts, setAltDrafts] = useState<Record<string, string>>({});
  const [savingAltId, setSavingAltId] = useState<string | null>(null);

  const audit = useMemo(
    () => runContentAudit(articles, linkResults, { reviewsOnly }),
    [articles, linkResults, reviewsOnly]
  );

  const visibleRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = audit.rows.filter((row) => {
      if (filter === 'issues' && row.issueCount === 0) return false;
      if (filter === 'thin' && row.thinStatus === 'ok') return false;
      if (filter === 'alt' && row.missingAltIssues.length === 0) return false;
      if (filter === 'broken' && row.brokenUrls.length === 0) return false;
      if (filter === 'bot-blocked' && row.botBlockedUrls.length === 0) return false;
      if (!q) return true;
      return (
        row.article.title.toLowerCase().includes(q) ||
        row.categoryLabel.toLowerCase().includes(q) ||
        row.externalUrls.some((u) => u.toLowerCase().includes(q))
      );
    });

    return [...filtered].sort((a, b) => {
      if (sortBy === 'broken-desc') {
        return (
          b.brokenUrls.length - a.brokenUrls.length ||
          b.issueCount - a.issueCount ||
          a.wordCount - b.wordCount
        );
      }
      if (sortBy === 'alt-desc') {
        return (
          b.missingAltIssues.length - a.missingAltIssues.length ||
          b.issueCount - a.issueCount ||
          a.wordCount - b.wordCount
        );
      }
      if (sortBy === 'thin-asc') {
        return a.wordCount - b.wordCount || b.issueCount - a.issueCount;
      }
      if (sortBy === 'words-desc') {
        return b.wordCount - a.wordCount || a.article.title.localeCompare(b.article.title);
      }
      if (sortBy === 'title-asc') {
        return a.article.title.localeCompare(b.article.title);
      }
      // Default: 'issues-desc'
      return (
        b.issueCount - a.issueCount ||
        b.brokenUrls.length - a.brokenUrls.length ||
        b.missingAltIssues.length - a.missingAltIssues.length ||
        a.wordCount - b.wordCount
      );
    });
  }, [audit.rows, filter, sortBy, search]);

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleScanExternalLinks = async () => {
    if (audit.uniqueExternalUrls.length === 0) {
      setNotice('No external HTTP/HTTPS links found in the selected articles.');
      return;
    }
    setCheckingLinks(true);
    setError(null);
    setNotice(null);
    setLinkProgress({ done: 0, total: audit.uniqueExternalUrls.length });
    try {
      const results = await checkExternalLinksOnServer(
        audit.uniqueExternalUrls,
        (done, total) => setLinkProgress({ done, total })
      );
      setLinkResults((prev) => {
        const next = new Map(prev);
        for (const r of results) next.set(r.url, r);
        return next;
      });
      setLastScannedAt(new Date().toISOString());
      const broken = results.filter((r) => r.status === 'broken').length;
      const blocked = results.filter((r) => r.status === 'bot-blocked').length;
      setNotice(
        `Scanned ${results.length} unique external URL${results.length === 1 ? '' : 's'}: ${broken} broken${
          blocked > 0 ? `, ${blocked} bot-blocked (verify manually)` : ''
        }.`
      );
      if (broken > 0) {
        setFilter('broken');
        setSortBy('broken-desc');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to verify external links.');
    } finally {
      setCheckingLinks(false);
      setLinkProgress(null);
    }
  };

  const handleSaveFeaturedAlt = async (row: ArticleContentAuditRow) => {
    const draft = (altDrafts[row.article.id] || '').trim();
    if (!draft) {
      setError('Enter descriptive alt text before saving.');
      return;
    }
    setSavingAltId(row.article.id);
    setError(null);
    setNotice(null);
    try {
      await saveArticle({ ...row.article, featuredImageAlt: draft }, false, {
        skipRevision: true,
      });
      await onRefresh();
      setAltDrafts((prev) => {
        const next = { ...prev };
        delete next[row.article.id];
        return next;
      });
      setNotice(`Updated featured image alt text for "${row.article.title}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save alt text.');
    } finally {
      setSavingAltId(null);
    }
  };

  const handleExportCsv = () => {
    const csv = exportContentAuditCsv(visibleRows, linkResults);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `softlifepicks-content-audit-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section className="bg-white border border-[#EAE1D8] rounded-xl p-6 space-y-5">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-[#A56572]" />
            <h2 className="font-serif text-xl font-semibold text-[#34312F]">
              Automated Content &amp; External Link Audit
            </h2>
          </div>
          <p className="text-xs text-[#7B736C]">
            Scans published {reviewsOnly ? 'review articles' : 'articles & guides'} for thin content
            (&lt;600 words), missing featured or inline image alt text, and broken external links.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="inline-flex rounded-lg border border-[#DFD5CA] bg-[#FAF7F4] p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setReviewsOnly(true)}
              className={`px-3 py-1.5 rounded-md font-medium transition-colors cursor-pointer ${
                reviewsOnly ? 'bg-white text-[#34312F] shadow-sm' : 'text-[#6B645E]'
              }`}
            >
              Published Reviews
            </button>
            <button
              type="button"
              onClick={() => setReviewsOnly(false)}
              className={`px-3 py-1.5 rounded-md font-medium transition-colors cursor-pointer ${
                !reviewsOnly ? 'bg-white text-[#34312F] shadow-sm' : 'text-[#6B645E]'
              }`}
            >
              All Published
            </button>
          </div>

          <button
            type="button"
            onClick={handleScanExternalLinks}
            disabled={checkingLinks || audit.uniqueExternalUrls.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-[#34312F] hover:bg-[#4B4643] text-white rounded-lg text-xs font-medium disabled:opacity-60 cursor-pointer"
          >
            {checkingLinks ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5" />
            )}
            <span>
              {checkingLinks && linkProgress
                ? `Checking ${linkProgress.done}/${linkProgress.total}...`
                : `Check External Links (${audit.uniqueExternalUrls.length})`}
            </span>
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={visibleRows.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-[#DFD5CA] hover:bg-[#FAF7F4] rounded-lg text-xs font-medium text-[#34312F] disabled:opacity-50 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 bg-[#FDF2F2] border border-[#F1D5D5] rounded-lg text-xs text-[#9E3535]">
          {error}
        </div>
      )}
      {notice && (
        <div className="p-3 bg-[#F4F8F4] border border-[#D4E4D4] rounded-lg text-xs text-[#2D5F36]">
          {notice}
        </div>
      )}

      {/* KPI Strip (click cards to filter & sort directly) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => {
            setFilter('all');
            setSortBy('issues-desc');
          }}
          className={`text-left border rounded-xl px-4 py-3 transition-colors cursor-pointer ${
            filter === 'all'
              ? 'bg-[#FAF7F4] border-[#C9A98F]'
              : 'bg-[#FAF7F4] border-[#EAE1D8] hover:border-[#C9A98F]'
          }`}
        >
          <p className="text-[11px] uppercase tracking-wider text-[#7B736C]">
            {reviewsOnly ? 'Reviews Scanned' : 'Posts Scanned'}
          </p>
          <p className="font-serif text-2xl font-semibold text-[#34312F] mt-0.5 tabular-nums">
            {audit.rows.length}
          </p>
          <p className="text-[10px] text-[#8A8078] mt-0.5 tabular-nums">
            {audit.uniqueExternalUrls.length} unique external link
            {audit.uniqueExternalUrls.length === 1 ? '' : 's'}
          </p>
        </button>

        <button
          type="button"
          onClick={() => {
            setFilter('thin');
            setSortBy('thin-asc');
          }}
          className={`text-left border rounded-xl px-4 py-3 transition-colors cursor-pointer ${
            filter === 'thin'
              ? 'bg-[#FFFBF2] border-[#D9B978]'
              : 'bg-[#FAF7F4] border-[#EAE1D8] hover:border-[#D9B978]'
          }`}
        >
          <p className="text-[11px] uppercase tracking-wider text-[#7B736C]">Thin Content</p>
          <p
            className={`font-serif text-2xl font-semibold mt-0.5 tabular-nums ${
              audit.thinCount > 0 ? 'text-[#6B4F1D]' : 'text-[#2D5F36]'
            }`}
          >
            {audit.thinCount}
          </p>
          <p className="text-[10px] text-[#8A8078] mt-0.5 tabular-nums">
            {audit.criticalThinCount} under 300 words
          </p>
        </button>

        <button
          type="button"
          onClick={() => {
            setFilter('alt');
            setSortBy('alt-desc');
          }}
          className={`text-left border rounded-xl px-4 py-3 transition-colors cursor-pointer ${
            filter === 'alt'
              ? 'bg-[#FDF2F2] border-[#E5B8B8]'
              : 'bg-[#FAF7F4] border-[#EAE1D8] hover:border-[#E5B8B8]'
          }`}
        >
          <p className="text-[11px] uppercase tracking-wider text-[#7B736C]">Missing Alt Text</p>
          <p
            className={`font-serif text-2xl font-semibold mt-0.5 tabular-nums ${
              audit.totalMissingAlts > 0 ? 'text-[#9E3535]' : 'text-[#2D5F36]'
            }`}
          >
            {audit.totalMissingAlts}
          </p>
          <p className="text-[10px] text-[#8A8078] mt-0.5 tabular-nums">
            Across {audit.missingAltArticleCount} article
            {audit.missingAltArticleCount === 1 ? '' : 's'}
          </p>
        </button>

        <button
          type="button"
          onClick={() => {
            setFilter('broken');
            setSortBy('broken-desc');
          }}
          className={`text-left border rounded-xl px-4 py-3 transition-colors cursor-pointer ${
            filter === 'broken'
              ? 'bg-[#FDF2F2] border-[#E5B8B8]'
              : 'bg-[#FAF7F4] border-[#EAE1D8] hover:border-[#E5B8B8]'
          }`}
        >
          <p className="text-[11px] uppercase tracking-wider text-[#7B736C]">Broken External Links</p>
          <p
            className={`font-serif text-2xl font-semibold mt-0.5 tabular-nums ${
              !lastScannedAt
                ? 'text-[#7B736C]'
                : audit.brokenLinkCount > 0
                ? 'text-[#9E3535]'
                : 'text-[#2D5F36]'
            }`}
          >
            {lastScannedAt ? audit.brokenLinkCount : '—'}
          </p>
          <p className="text-[10px] text-[#8A8078] mt-0.5">
            {lastScannedAt
              ? audit.botBlockedLinkCount > 0
                ? `${audit.botBlockedLinkCount} bot-blocked to verify`
                : `Checked ${new Date(lastScannedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
              : 'Click “Check External Links”'}
          </p>
        </button>
      </div>

      {/* Filters, Sort & Search */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'all', label: `All (${audit.rows.length})` },
              {
                id: 'issues',
                label: `Has Issues (${audit.rows.filter((r) => r.issueCount > 0).length})`,
              },
              { id: 'broken', label: `Broken Links (${audit.articlesWithBrokenLinks})` },
              { id: 'alt', label: `Missing Alt (${audit.missingAltArticleCount})` },
              { id: 'thin', label: `Thin Content (${audit.thinCount})` },
              {
                id: 'bot-blocked',
                label: `Bot-Blocked (${audit.rows.filter((r) => r.botBlockedUrls.length > 0).length})`,
              },
            ] as Array<{ id: AuditFilter; label: string }>
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => {
                setFilter(f.id);
                if (f.id === 'broken') setSortBy('broken-desc');
                else if (f.id === 'alt') setSortBy('alt-desc');
                else if (f.id === 'thin') setSortBy('thin-asc');
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                filter === f.id
                  ? 'bg-[#34312F] border-[#34312F] text-white'
                  : 'bg-white border-[#DFD5CA] text-[#5E5751] hover:bg-[#FAF7F4]'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <label className="inline-flex items-center gap-1.5 bg-[#FAF7F4] border border-[#DFD5CA] rounded-lg px-2.5 py-1 text-xs text-[#5E5751]">
            <ArrowUpDown className="w-3.5 h-3.5 text-[#8A8078] shrink-0" />
            <span className="sr-only">Sort audit results</span>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as AuditSort)}
              aria-label="Sort audit results"
              className="bg-transparent text-xs font-medium text-[#34312F] focus:outline-none cursor-pointer pr-1 py-0.5"
            >
              <option value="issues-desc">Most Issues</option>
              <option value="broken-desc">Broken Links (High → Low)</option>
              <option value="alt-desc">Missing Alt Text (High → Low)</option>
              <option value="thin-asc">Thin Content (Fewest Words)</option>
              <option value="words-desc">Word Count (High → Low)</option>
              <option value="title-asc">Title (A → Z)</option>
            </select>
          </label>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#8A8078] absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search article or URL..."
              className="pl-8 pr-7 py-1.5 bg-[#FAF7F4] border border-[#DFD5CA] rounded-lg text-xs w-52 focus:outline-none focus:border-[#A56572]"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Clear search"
                className="p-0.5 text-[#8A8078] hover:text-[#34312F] absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Audit Results List */}
      <div className="border border-[#EAE1D8] rounded-xl overflow-hidden divide-y divide-[#F3ECE6]">
        {visibleRows.length === 0 ? (
          <div className="py-10 px-6 text-center text-xs text-[#7B736C] space-y-1">
            <CheckCircle2 className="w-5 h-5 text-[#2D5F36] mx-auto" />
            <p className="font-medium text-[#34312F]">No matching articles in this audit filter.</p>
          </div>
        ) : (
          visibleRows.map((row) => {
            const expanded = expandedIds.has(row.article.id);
            const hasFeaturedAltIssue = row.missingAltIssues.some((i) => i.source === 'featured');
            const wordPct = Math.min(100, Math.round((row.wordCount / 800) * 100));

            return (
              <div key={row.article.id} className="bg-white">
                <div
                  onClick={() => toggleExpand(row.article.id)}
                  className="px-4 py-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3 hover:bg-[#FAF7F4]/60 cursor-pointer"
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    {expanded ? (
                      <ChevronDown className="w-4 h-4 text-[#8A8078] mt-0.5 shrink-0" />
                    ) : (
                      <ChevronRight className="w-4 h-4 text-[#8A8078] mt-0.5 shrink-0" />
                    )}
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[#34312F] truncate">
                        {row.article.title}
                      </p>
                      <p className="text-[11px] text-[#8A8078] mt-0.5 tabular-nums">
                        {row.categoryLabel} · {row.wordCount} words · {row.externalUrls.length}{' '}
                        external link{row.externalUrls.length === 1 ? '' : 's'}
                      </p>
                    </div>
                  </div>

                  <div
                    className="flex flex-wrap items-center gap-2 shrink-0 pl-6 lg:pl-0"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {/* Thin content badge */}
                    <span
                      className={`px-2 py-0.5 rounded border text-[10px] font-medium tabular-nums ${
                        row.thinStatus === 'critical'
                          ? 'bg-[#FDF2F2] border-[#F1D5D5] text-[#9E3535]'
                          : row.thinStatus === 'warning'
                          ? 'bg-[#FFFBF2] border-[#EAD7B1] text-[#6B4F1D]'
                          : 'bg-[#F4F8F4] border-[#D4E4D4] text-[#2D5F36]'
                      }`}
                    >
                      {row.thinStatus === 'critical'
                        ? `Very thin (${row.wordCount}w)`
                        : row.thinStatus === 'warning'
                        ? `Short (${row.wordCount}w)`
                        : `Solid (${row.wordCount}w)`}
                    </span>

                    {/* Alt text badge */}
                    {row.missingAltIssues.length > 0 && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded border bg-[#FDF2F2] border-[#F1D5D5] text-[#9E3535] text-[10px] font-medium">
                        <ImageOff className="w-3 h-3" />
                        <span>{row.missingAltIssues.length} missing alt</span>
                      </span>
                    )}

                    {/* Broken links badge */}
                    {row.brokenUrls.length > 0 && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded border bg-[#FDF2F2] border-[#F1D5D5] text-[#9E3535] text-[10px] font-medium">
                        <Link2Off className="w-3 h-3" />
                        <span>{row.brokenUrls.length} broken</span>
                      </span>
                    )}

                    {row.botBlockedUrls.length > 0 && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded border bg-[#FFFBF2] border-[#EAD7B1] text-[#6B4F1D] text-[10px] font-medium">
                        <AlertTriangle className="w-3 h-3" />
                        <span>{row.botBlockedUrls.length} verify</span>
                      </span>
                    )}

                    <button
                      type="button"
                      onClick={() => onOpenFullEditor(row.article.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 bg-white border border-[#DFD5CA] hover:bg-[#FAF7F4] rounded-lg text-[11px] font-medium text-[#34312F] cursor-pointer"
                    >
                      <Pencil className="w-3 h-3" />
                      <span>Edit</span>
                    </button>
                  </div>
                </div>

                {/* Expanded Diagnostic Drawer */}
                {expanded && (
                  <div className="px-6 py-4 bg-[#FAF7F4]/70 border-t border-[#F3ECE6] space-y-4 text-xs">
                    {/* Word count depth bar */}
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-[#34312F]">Content Depth</span>
                        <span className="tabular-nums text-[#6B645E]">
                          {row.wordCount} words (recommended 600+ for reviews)
                        </span>
                      </div>
                      <div className="h-2 w-full max-w-md rounded-full bg-[#EAE1D8] overflow-hidden">
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${wordPct}%`,
                            backgroundColor:
                              row.thinStatus === 'critical'
                                ? '#9E3535'
                                : row.thinStatus === 'warning'
                                ? '#B38746'
                                : '#2D5F36',
                          }}
                        />
                      </div>
                    </div>

                    {/* Missing alt text section + inline quick fix for featured image */}
                    <div className="space-y-2">
                      <p className="font-semibold text-[#34312F]">
                        Image Alt Text ({row.missingAltIssues.length} missing)
                      </p>
                      {row.missingAltIssues.length === 0 ? (
                        <p className="text-[#2D5F36] inline-flex items-center gap-1">
                          <Check className="w-3.5 h-3.5" />
                          <span>All checked images include alt text.</span>
                        </p>
                      ) : (
                        <ul className="space-y-2">
                          {row.missingAltIssues.map((img, idx) => (
                            <li
                              key={`${img.source}-${idx}`}
                              className="bg-white border border-[#EAE1D8] rounded-lg px-3 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                            >
                              <div className="min-w-0">
                                <p className="font-medium text-[#34312F]">{img.fieldLabel}</p>
                                <p className="text-[11px] text-[#8A8078] truncate font-mono">
                                  {img.imageUrl}
                                </p>
                              </div>
                              {img.source === 'featured' && hasFeaturedAltIssue && (
                                <div className="flex items-center gap-1.5 shrink-0">
                                  <input
                                    type="text"
                                    value={altDrafts[row.article.id] || ''}
                                    onChange={(e) =>
                                      setAltDrafts((prev) => ({
                                        ...prev,
                                        [row.article.id]: e.target.value,
                                      }))
                                    }
                                    placeholder="Describe featured image..."
                                    className="px-2.5 py-1 border border-[#DFD5CA] rounded text-xs w-52"
                                  />
                                  <button
                                    type="button"
                                    disabled={savingAltId === row.article.id}
                                    onClick={() => handleSaveFeaturedAlt(row)}
                                    className="px-2.5 py-1 bg-[#34312F] text-white rounded text-[11px] font-medium hover:bg-[#4B4643] disabled:opacity-60 cursor-pointer"
                                  >
                                    {savingAltId === row.article.id ? 'Saving...' : 'Save Alt'}
                                  </button>
                                </div>
                              )}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>

                    {/* External Links Section */}
                    <div className="space-y-2">
                      <p className="font-semibold text-[#34312F]">
                        External Links ({row.externalUrls.length})
                      </p>
                      {row.externalUrls.length === 0 ? (
                        <p className="text-[#7B736C]">No external links found in this article.</p>
                      ) : (
                        <ul className="space-y-1.5">
                          {row.externalUrls.map((url) => {
                            const res = linkResults.get(url);
                            const badgeCls = !res
                              ? 'bg-[#FAF7F4] border-[#DFD5CA] text-[#7B736C]'
                              : res.status === 'ok'
                              ? 'bg-[#F4F8F4] border-[#D4E4D4] text-[#2D5F36]'
                              : res.status === 'bot-blocked'
                              ? 'bg-[#FFFBF2] border-[#EAD7B1] text-[#6B4F1D]'
                              : 'bg-[#FDF2F2] border-[#F1D5D5] text-[#9E3535]';

                            return (
                              <li
                                key={url}
                                className="bg-white border border-[#EAE1D8] rounded-lg px-3 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                              >
                                <a
                                  href={url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-[#34312F] hover:text-[#A56572] inline-flex items-center gap-1 min-w-0"
                                >
                                  <span className="truncate font-mono text-[11px]">{url}</span>
                                  <ExternalLink className="w-3 h-3 shrink-0" />
                                </a>
                                <span
                                  className={`px-2 py-0.5 rounded border text-[10px] font-medium shrink-0 ${badgeCls}`}
                                >
                                  {res ? res.detail : 'Unchecked'}
                                </span>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </section>
  );
}
