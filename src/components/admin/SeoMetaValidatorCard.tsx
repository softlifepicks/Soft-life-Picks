import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Download,
  ExternalLink,
  FileSearch,
  Loader2,
  Search,
  XCircle,
} from 'lucide-react';
import { saveArticle } from '../../lib/cmsService';
import {
  DESKTOP_DESC_MAX_PX,
  estimatePixelWidth,
  parseFocusKeywords,
} from '../../lib/seoAdvancedTools';
import { getArticleUrl } from '../../lib/seo';
import type { Article, GlobalSettingsData } from '../../types/cms';

interface SeoMetaValidatorCardProps {
  articles: Article[];
  globalSettings: GlobalSettingsData;
  onRefresh: () => Promise<void>;
  onOpenFullEditor: (articleId: string) => void;
}

export type MetaLengthStatus = 'missing' | 'too-short' | 'optimal' | 'borderline' | 'too-long';
export type MetaKeywordStatus = 'present' | 'partial' | 'missing' | 'no-keyword' | 'stuffed';

export interface MetaValidationRow {
  article: Article;
  url: string;
  desc: string;
  charCount: number;
  pxWidth: number;
  lengthStatus: MetaLengthStatus;
  primaryKeyword: string;
  keywordStatus: MetaKeywordStatus;
  keywordCount: number;
  isDuplicate: boolean;
  isPassing: boolean;
  issues: string[];
}

type ValidatorFilter =
  | 'all'
  | 'needs-fix'
  | 'missing'
  | 'too-short'
  | 'too-long'
  | 'keyword-missing'
  | 'duplicates';

const IDEAL_MIN = 120;
const IDEAL_MAX = 160;
const WARN_MIN = 105;

function countExactPhrase(haystack: string, needle: string): number {
  if (!haystack || !needle) return 0;
  let count = 0;
  let idx = 0;
  const h = haystack.toLowerCase();
  const n = needle.toLowerCase();
  while ((idx = h.indexOf(n, idx)) !== -1) {
    count += 1;
    idx += n.length;
  }
  return count;
}

export function validateArticleMeta(
  article: Article,
  duplicateSet: Set<string>,
  overrideDesc?: string
): MetaValidationRow {
  const desc = (overrideDesc !== undefined ? overrideDesc : article.metaDescription || '').trim();
  const charCount = desc.length;
  const pxWidth = estimatePixelWidth(desc, 'description');
  const keywords = parseFocusKeywords(article.focusKeywords);
  const primaryKeyword = keywords[0] || '';
  const issues: string[] = [];

  let lengthStatus: MetaLengthStatus = 'optimal';
  if (charCount === 0) {
    lengthStatus = 'missing';
    issues.push('Missing meta description');
  } else if (charCount < WARN_MIN) {
    lengthStatus = 'too-short';
    issues.push(`Too short (${charCount} chars; aim for ${IDEAL_MIN}–${IDEAL_MAX})`);
  } else if (charCount < IDEAL_MIN) {
    lengthStatus = 'borderline';
    issues.push(`Slightly short (${charCount} chars; ideal ${IDEAL_MIN}–${IDEAL_MAX})`);
  } else if (charCount > IDEAL_MAX || pxWidth > DESKTOP_DESC_MAX_PX) {
    lengthStatus = 'too-long';
    issues.push(
      charCount > IDEAL_MAX
        ? `Too long (${charCount} chars; may truncate after ${IDEAL_MAX})`
        : `Pixel width ~${pxWidth}px exceeds ~${DESKTOP_DESC_MAX_PX}px desktop snippet`
    );
  }

  let keywordStatus: MetaKeywordStatus = 'no-keyword';
  let keywordCount = 0;
  if (!primaryKeyword) {
    keywordStatus = 'no-keyword';
    issues.push('No focus keyword set');
  } else if (charCount === 0) {
    keywordStatus = 'missing';
  } else {
    keywordCount = countExactPhrase(desc, primaryKeyword);
    if (keywordCount >= 3) {
      keywordStatus = 'stuffed';
      issues.push(`Primary keyword repeated ${keywordCount}× (keep to 1–2×)`);
    } else if (keywordCount >= 1) {
      keywordStatus = 'present';
    } else {
      const tokens = primaryKeyword.split(' ').filter((w) => w.length >= 3);
      const matched = tokens.filter((t) => desc.toLowerCase().includes(t));
      if (tokens.length > 1 && matched.length >= Math.ceil(tokens.length * 0.6)) {
        keywordStatus = 'partial';
        issues.push(`Partial match for "${primaryKeyword}" — consider exact phrase`);
      } else {
        keywordStatus = 'missing';
        issues.push(`Primary keyword "${primaryKeyword}" missing from description`);
      }
    }
  }

  const isDuplicate = charCount > 0 && duplicateSet.has(desc.toLowerCase());
  if (isDuplicate) {
    issues.push('Duplicate meta description shared with another post');
  }

  const isPassing =
    (lengthStatus === 'optimal' || lengthStatus === 'borderline') &&
    keywordStatus === 'present' &&
    !isDuplicate;

  return {
    article,
    url: getArticleUrl(article),
    desc,
    charCount,
    pxWidth,
    lengthStatus,
    primaryKeyword,
    keywordStatus,
    keywordCount,
    isDuplicate,
    isPassing,
    issues,
  };
}

function getLengthBadge(status: MetaLengthStatus): { cls: string; label: string } {
  if (status === 'optimal') return { cls: 'bg-[#F4F8F4] border-[#D4E4D4] text-[#2D5F36]', label: 'Optimal' };
  if (status === 'borderline') return { cls: 'bg-[#FFFBF2] border-[#EAD7B1] text-[#6B4F1D]', label: 'Slightly Short' };
  if (status === 'too-short') return { cls: 'bg-[#FFFBF2] border-[#EAD7B1] text-[#6B4F1D]', label: 'Too Short' };
  if (status === 'too-long') return { cls: 'bg-[#FDF2F2] border-[#F1D5D5] text-[#9E3535]', label: 'Too Long' };
  return { cls: 'bg-[#FDF2F2] border-[#F1D5D5] text-[#9E3535]', label: 'Missing' };
}

function getKeywordBadge(status: MetaKeywordStatus): { cls: string; label: string } {
  if (status === 'present') return { cls: 'bg-[#F4F8F4] border-[#D4E4D4] text-[#2D5F36]', label: 'Keyword Found' };
  if (status === 'partial') return { cls: 'bg-[#FFFBF2] border-[#EAD7B1] text-[#6B4F1D]', label: 'Partial Match' };
  if (status === 'stuffed') return { cls: 'bg-[#FDF2F2] border-[#F1D5D5] text-[#9E3535]', label: 'Overused' };
  if (status === 'no-keyword') return { cls: 'bg-[#FAF7F4] border-[#DFD5CA] text-[#6B645E]', label: 'No Keyword' };
  return { cls: 'bg-[#FDF2F2] border-[#F1D5D5] text-[#9E3535]', label: 'Missing Keyword' };
}

function exportCsv(rows: MetaValidationRow[]): void {
  const esc = (v: string | number | boolean) => `"${String(v).replace(/"/g, '""')}"`;
  const header = [
    'Article Title',
    'URL',
    'Status',
    'Meta Length (chars)',
    'Est. Width (px)',
    'Length Status',
    'Primary Keyword',
    'Keyword Status',
    'Duplicate',
    'Issues',
  ];
  const lines = [
    header.map(esc).join(','),
    ...rows.map((r) =>
      [
        r.article.title,
        r.url,
        r.article.status,
        r.charCount,
        r.pxWidth,
        r.lengthStatus,
        r.primaryKeyword,
        r.keywordStatus,
        r.isDuplicate ? 'Yes' : 'No',
        r.issues.join(' | '),
      ]
        .map(esc)
        .join(',')
    ),
  ];
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `softlifepicks-meta-validation-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function SeoMetaValidatorCard({
  articles,
  globalSettings,
  onRefresh,
  onOpenFullEditor,
}: SeoMetaValidatorCardProps) {
  const [searchText, setSearchText] = useState('');
  const [filter, setFilter] = useState<ValidatorFilter>('all');
  const [publishedOnly, setPublishedOnly] = useState(true);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [savedId, setSavedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const scopedArticles = useMemo(
    () => (publishedOnly ? articles.filter((a) => a.status === 'published') : articles),
    [articles, publishedOnly]
  );

  const duplicateSet = useMemo(() => {
    const counts = new Map<string, number>();
    for (const art of scopedArticles) {
      const desc = (drafts[art.id] !== undefined ? drafts[art.id] : art.metaDescription || '')
        .trim()
        .toLowerCase();
      if (!desc) continue;
      counts.set(desc, (counts.get(desc) || 0) + 1);
    }
    const dups = new Set<string>();
    for (const [key, cnt] of counts.entries()) {
      if (cnt > 1) dups.add(key);
    }
    return dups;
  }, [scopedArticles, drafts]);

  const allRows = useMemo(
    () =>
      scopedArticles.map((art) =>
        validateArticleMeta(art, duplicateSet, drafts[art.id])
      ),
    [scopedArticles, duplicateSet, drafts]
  );

  const stats = useMemo(() => {
    return {
      total: allRows.length,
      passing: allRows.filter((r) => r.isPassing).length,
      missing: allRows.filter((r) => r.lengthStatus === 'missing').length,
      tooShort: allRows.filter((r) => r.lengthStatus === 'too-short').length,
      tooLong: allRows.filter((r) => r.lengthStatus === 'too-long').length,
      kwMissing: allRows.filter(
        (r) => r.keywordStatus === 'missing' || r.keywordStatus === 'partial' || r.keywordStatus === 'no-keyword'
      ).length,
      duplicates: allRows.filter((r) => r.isDuplicate).length,
    };
  }, [allRows]);

  const visibleRows = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return allRows
      .filter((r) => {
        if (filter === 'needs-fix' && r.isPassing) return false;
        if (filter === 'missing' && r.lengthStatus !== 'missing') return false;
        if (filter === 'too-short' && r.lengthStatus !== 'too-short' && r.lengthStatus !== 'borderline') return false;
        if (filter === 'too-long' && r.lengthStatus !== 'too-long') return false;
        if (
          filter === 'keyword-missing' &&
          r.keywordStatus !== 'missing' &&
          r.keywordStatus !== 'partial' &&
          r.keywordStatus !== 'no-keyword'
        ) {
          return false;
        }
        if (filter === 'duplicates' && !r.isDuplicate) return false;
        if (!q) return true;
        return (
          r.article.title.toLowerCase().includes(q) ||
          r.primaryKeyword.toLowerCase().includes(q) ||
          r.desc.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => Number(a.isPassing) - Number(b.isPassing) || b.issues.length - a.issues.length);
  }, [allRows, searchText, filter]);

  const handleSaveMeta = async (row: MetaValidationRow) => {
    setSavingId(row.article.id);
    setError(null);
    setSavedId(null);
    try {
      const nextVal = (drafts[row.article.id] !== undefined ? drafts[row.article.id] : row.desc).trim();
      await saveArticle(
        { ...row.article, metaDescription: nextVal },
        false,
        { skipRevision: true }
      );
      setDrafts((prev) => {
        const copy = { ...prev };
        delete copy[row.article.id];
        return copy;
      });
      await onRefresh();
      setSavedId(row.article.id);
      setTimeout(() => setSavedId((curr) => (curr === row.article.id ? null : curr)), 1800);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save meta description.');
    } finally {
      setSavingId(null);
    }
  };

  const handlePrefillFromSummary = (row: MetaValidationRow) => {
    const base = (row.article.shortDescription || row.article.title || '').trim();
    const trimmed = base.length > 158 ? `${base.slice(0, 155).replace(/\s+\S*$/, '')}...` : base;
    setDrafts((prev) => ({ ...prev, [row.article.id]: trimmed }));
  };

  const globalDesc = (globalSettings.seoDefaultDescription || '').trim();
  const globalLen = globalDesc.length;
  const globalOk = globalLen >= IDEAL_MIN && globalLen <= IDEAL_MAX;

  return (
    <div className="space-y-6">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="bg-white border border-[#EAE1D8] rounded-xl p-4">
          <p className="text-[10px] uppercase tracking-wider text-[#7B736C]">Passing</p>
          <p className="font-serif text-2xl font-semibold text-[#2D5F36] mt-1 tabular-nums">
            {stats.passing}/{stats.total}
          </p>
        </div>
        <div className="bg-white border border-[#EAE1D8] rounded-xl p-4">
          <p className="text-[10px] uppercase tracking-wider text-[#7B736C]">Missing</p>
          <p className={`font-serif text-2xl font-semibold mt-1 tabular-nums ${stats.missing > 0 ? 'text-[#9E3535]' : 'text-[#2D5F36]'}`}>
            {stats.missing}
          </p>
        </div>
        <div className="bg-white border border-[#EAE1D8] rounded-xl p-4">
          <p className="text-[10px] uppercase tracking-wider text-[#7B736C]">Too Short</p>
          <p className={`font-serif text-2xl font-semibold mt-1 tabular-nums ${stats.tooShort > 0 ? 'text-[#6B4F1D]' : 'text-[#2D5F36]'}`}>
            {stats.tooShort}
          </p>
        </div>
        <div className="bg-white border border-[#EAE1D8] rounded-xl p-4">
          <p className="text-[10px] uppercase tracking-wider text-[#7B736C]">Too Long</p>
          <p className={`font-serif text-2xl font-semibold mt-1 tabular-nums ${stats.tooLong > 0 ? 'text-[#9E3535]' : 'text-[#2D5F36]'}`}>
            {stats.tooLong}
          </p>
        </div>
        <div className="bg-white border border-[#EAE1D8] rounded-xl p-4">
          <p className="text-[10px] uppercase tracking-wider text-[#7B736C]">Keyword Gap</p>
          <p className={`font-serif text-2xl font-semibold mt-1 tabular-nums ${stats.kwMissing > 0 ? 'text-[#6B4F1D]' : 'text-[#2D5F36]'}`}>
            {stats.kwMissing}
          </p>
        </div>
        <div className="bg-white border border-[#EAE1D8] rounded-xl p-4">
          <p className="text-[10px] uppercase tracking-wider text-[#7B736C]">Duplicates</p>
          <p className={`font-serif text-2xl font-semibold mt-1 tabular-nums ${stats.duplicates > 0 ? 'text-[#9E3535]' : 'text-[#2D5F36]'}`}>
            {stats.duplicates}
          </p>
        </div>
      </div>

      {/* Global Default Status Strip */}
      <div
        className={`rounded-xl border px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs ${
          globalOk
            ? 'bg-[#F4F8F4] border-[#D4E4D4] text-[#2D5F36]'
            : 'bg-[#FFFBF2] border-[#EAD7B1] text-[#6B4F1D]'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          {globalOk ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0" />
          )}
          <span className="truncate">
            <strong>Global default description:</strong> {globalLen} chars
            {globalOk
              ? ' — optimal length for homepage & fallback snippets.'
              : ` — recommended ${IDEAL_MIN}–${IDEAL_MAX} chars (update in Redirects & Settings).`}
          </span>
        </div>
      </div>

      {/* Main Validator Card */}
      <section className="bg-white border border-[#EAE1D8] rounded-xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <FileSearch className="w-5 h-5 text-[#A56572]" />
              <h2 className="font-serif text-xl font-semibold text-[#34312F]">
                Meta Description Length &amp; Keyword Validator
              </h2>
            </div>
            <p className="text-xs text-[#7B736C] mt-0.5">
              Validates character length ({IDEAL_MIN}–{IDEAL_MAX} chars), desktop pixel width (≤{DESKTOP_DESC_MAX_PX}px), duplicates, and primary focus keyword presence with live inline editing.
            </p>
          </div>
          <button
            type="button"
            onClick={() => exportCsv(visibleRows)}
            disabled={visibleRows.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-[#DFD5CA] bg-white hover:bg-[#FAF7F4] rounded-lg text-xs font-medium text-[#34312F] disabled:opacity-50 shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>
        </div>

        {/* Filters */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-3.5 h-3.5 text-[#8A8078] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="Search title, keyword, or description..."
              className="w-full pl-8 pr-3 py-2 bg-[#FAF7F4] border border-[#DFD5CA] rounded-lg text-xs"
            />
          </div>
          <select
            value={filter}
            onChange={(e) => setFilter(e.target.value as ValidatorFilter)}
            aria-label="Filter validation rows"
            className="px-3 py-2 bg-white border border-[#DFD5CA] rounded-lg text-xs"
          >
            <option value="all">All ({stats.total})</option>
            <option value="needs-fix">Needs Fix ({stats.total - stats.passing})</option>
            <option value="missing">Missing ({stats.missing})</option>
            <option value="too-short">Too / Slightly Short</option>
            <option value="too-long">Too Long ({stats.tooLong})</option>
            <option value="keyword-missing">Keyword Missing / Partial ({stats.kwMissing})</option>
            <option value="duplicates">Duplicates ({stats.duplicates})</option>
          </select>
          <label className="inline-flex items-center gap-1.5 text-xs text-[#34312F] ml-auto cursor-pointer">
            <input
              type="checkbox"
              checked={publishedOnly}
              onChange={(e) => setPublishedOnly(e.target.checked)}
            />
            <span>Published only</span>
          </label>
        </div>

        {error && (
          <div className="p-3 bg-[#FDF2F2] border border-[#F1D5D5] rounded-lg text-xs text-[#9E3535]">
            {error}
          </div>
        )}

        {/* Validation Rows */}
        <div className="space-y-3">
          {visibleRows.map((row) => {
            const lenBadge = getLengthBadge(row.lengthStatus);
            const kwBadge = getKeywordBadge(row.keywordStatus);
            const isDirty =
              drafts[row.article.id] !== undefined &&
              drafts[row.article.id] !== (row.article.metaDescription || '');
            const isSaving = savingId === row.article.id;
            const isSaved = savedId === row.article.id;
            const pct = Math.min(100, Math.round((row.charCount / IDEAL_MAX) * 100));

            return (
              <article
                key={row.article.id}
                className={`rounded-xl border p-4 space-y-3 ${
                  row.isPassing
                    ? 'bg-white border-[#EAE1D8]'
                    : 'bg-[#FAF7F4]/70 border-[#E2D6C9]'
                }`}
              >
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      {row.isPassing ? (
                        <CheckCircle2 className="w-4 h-4 text-[#2D5F36] shrink-0" />
                      ) : row.lengthStatus === 'missing' || row.lengthStatus === 'too-long' ? (
                        <XCircle className="w-4 h-4 text-[#9E3535] shrink-0" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 text-[#B38746] shrink-0" />
                      )}
                      <h3 className="text-sm font-semibold text-[#34312F] truncate">
                        {row.article.title}
                      </h3>
                    </div>
                    <p className="text-[11px] font-mono text-[#7B736C] mt-0.5 truncate pl-6">
                      {row.url}
                      {row.primaryKeyword ? ` · Focus: "${row.primaryKeyword}"` : ' · No focus keyword'}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 pl-6 lg:pl-0 shrink-0">
                    <span className={`px-2 py-0.5 rounded border text-[10px] font-semibold ${lenBadge.cls}`}>
                      {lenBadge.label}
                    </span>
                    <span className={`px-2 py-0.5 rounded border text-[10px] font-semibold ${kwBadge.cls}`}>
                      {kwBadge.label}
                    </span>
                    {row.isDuplicate && (
                      <span className="px-2 py-0.5 rounded border text-[10px] font-semibold bg-[#FDF2F2] border-[#F1D5D5] text-[#9E3535]">
                        Duplicate
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => onOpenFullEditor(row.article.id)}
                      className="inline-flex items-center gap-1 text-[11px] text-[#8C6A50] hover:underline ml-1 cursor-pointer"
                    >
                      <span>Editor</span>
                      <ExternalLink className="w-3 h-3" />
                    </button>
                  </div>
                </div>

                {/* Live Inline Editor */}
                <div className="space-y-1.5 pl-6">
                  <textarea
                    rows={2}
                    value={drafts[row.article.id] !== undefined ? drafts[row.article.id] : row.article.metaDescription || ''}
                    onChange={(e) =>
                      setDrafts((prev) => ({ ...prev, [row.article.id]: e.target.value }))
                    }
                    placeholder="Write a clear 120–160 character meta description containing your primary focus keyword..."
                    className="w-full px-3 py-2 bg-white border border-[#DFD5CA] rounded-lg text-xs text-[#34312F] focus:outline-none focus:border-[#A56572]"
                  />

                  <div className="h-1.5 rounded-full bg-[#EFE8E1] overflow-hidden">
                    <div
                      className={`h-full transition-all ${
                        row.lengthStatus === 'optimal'
                          ? 'bg-[#2D5F36]'
                          : row.lengthStatus === 'borderline' || row.lengthStatus === 'too-short'
                          ? 'bg-[#B38746]'
                          : 'bg-[#9E3535]'
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                    <span className="text-[11px] text-[#6B645E] tabular-nums">
                      <strong>{row.charCount}</strong>/{IDEAL_MAX} chars · ~{row.pxWidth}/{DESKTOP_DESC_MAX_PX}px
                      {row.issues.length > 0 && !row.isPassing ? ` · ${row.issues[0]}` : ''}
                    </span>

                    <div className="flex items-center gap-2">
                      {row.charCount === 0 && row.article.shortDescription && (
                        <button
                          type="button"
                          onClick={() => handlePrefillFromSummary(row)}
                          className="text-[11px] font-medium text-[#8C6A50] hover:underline cursor-pointer"
                        >
                          Fill from summary
                        </button>
                      )}
                      {isSaved && (
                        <span className="inline-flex items-center gap-1 text-[11px] text-[#2D5F36] font-medium">
                          <Check className="w-3.5 h-3.5" />
                          Saved
                        </span>
                      )}
                      <button
                        type="button"
                        disabled={!isDirty || isSaving}
                        onClick={() => handleSaveMeta(row)}
                        className="inline-flex items-center gap-1 px-3 py-1 bg-[#34312F] hover:bg-[#4B4643] text-white rounded-md text-[11px] font-medium disabled:opacity-40 cursor-pointer"
                      >
                        {isSaving && <Loader2 className="w-3 h-3 animate-spin" />}
                        <span>{isSaving ? 'Saving...' : 'Save'}</span>
                      </button>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}

          {visibleRows.length === 0 && (
            <div className="rounded-xl bg-[#F4F8F4] border border-[#D4E4D4] p-8 text-center space-y-1">
              <CheckCircle2 className="w-6 h-6 text-[#2D5F36] mx-auto" />
              <p className="text-sm font-medium text-[#2D5F36]">
                All matching meta descriptions look healthy
              </p>
              <p className="text-xs text-[#4C6B50]">
                Try switching filters to inspect other articles.
              </p>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
