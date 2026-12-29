import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Copy,
  FileWarning,
  KeyRound,
  Search,
  SearchCheck,
  SlidersHorizontal,
  XCircle,
} from 'lucide-react';
import { isProductReviewArticle } from '../../lib/articleKind';
import {
  DESKTOP_DESC_MAX_PX,
  DESKTOP_TITLE_MAX_PX,
  estimatePixelWidth,
} from '../../lib/seoAdvancedTools';
import type { Article } from '../../types/cms';
import { SeoArticleQuickEditModal } from './SeoArticleQuickEditModal';

interface SeoMetaHealthDashboardWidgetProps {
  articles: Article[];
  onEditArticle?: (articleId: string) => void;
  onOpenSeoCenter?: () => void;
  onRefresh: () => Promise<void>;
}

type CheckState = 'ok' | 'warn' | 'fail';
type WidgetFilter = 'all' | 'issues' | 'keywords' | 'title' | 'meta' | 'missing-alt' | 'healthy';

interface MetaAuditRow {
  article: Article;
  score: number;
  overall: CheckState;
  effectiveTitle: string;
  titleLen: number;
  titlePx: number;
  titleState: CheckState;
  titleNote: string;
  titleDuplicate: boolean;
  metaDesc: string;
  metaLen: number;
  metaPx: number;
  metaState: CheckState;
  metaNote: string;
  metaDuplicate: boolean;
  keywords: string[];
  primaryKeyword: string;
  keywordInTitle: boolean;
  keywordInMeta: boolean;
  keywordState: CheckState;
  keywordNote: string;
  missingImageAlt: boolean;
}

const TITLE_MIN_CHARS = 30;
const TITLE_IDEAL_MAX = 60;
const TITLE_HARD_MAX = 65;

const META_MIN_OK = 120;
const META_MIN_WARN = 70;
const META_IDEAL_MAX = 160;
const META_HARD_MAX = 165;

function parseKeywords(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((k) => k.trim())
    .filter(Boolean);
}

function normalizeDupKey(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, ' ');
}

function badgeClasses(state: CheckState): string {
  if (state === 'ok') return 'bg-[#F4F8F4] border-[#D4E4D4] text-[#2D5F36]';
  if (state === 'warn') return 'bg-[#FFFBF2] border-[#EAD7B1] text-[#6B4F1D]';
  return 'bg-[#FDF2F2] border-[#F1D5D5] text-[#9E3535]';
}

function StateIcon({ state }: { state: CheckState }) {
  if (state === 'ok') return <CheckCircle2 className="w-3 h-3 shrink-0" />;
  if (state === 'warn') return <AlertTriangle className="w-3 h-3 shrink-0" />;
  return <XCircle className="w-3 h-3 shrink-0" />;
}

export function SeoMetaHealthDashboardWidget({
  articles,
  onEditArticle,
  onOpenSeoCenter,
  onRefresh,
}: SeoMetaHealthDashboardWidgetProps) {
  const [filter, setFilter] = useState<WidgetFilter>('all');
  const [query, setQuery] = useState('');
  const [showAllRows, setShowAllRows] = useState(false);
  const [copiedReport, setCopiedReport] = useState(false);
  const [quickEditArticle, setQuickEditArticle] = useState<Article | null>(null);

  const auditRows = useMemo<MetaAuditRow[]>(() => {
    const reviews = articles.filter(isProductReviewArticle);

    const titleCounts = new Map<string, number>();
    const metaCounts = new Map<string, number>();
    reviews.forEach((art) => {
      const t = normalizeDupKey(art.seoTitle || art.title || '');
      if (t) titleCounts.set(t, (titleCounts.get(t) || 0) + 1);
      const m = normalizeDupKey(art.metaDescription || '');
      if (m) metaCounts.set(m, (metaCounts.get(m) || 0) + 1);
    });

    return reviews.map((article) => {
      const effectiveTitle = (article.seoTitle || article.title || '').trim();
      const titleLen = effectiveTitle.length;
      const titlePx = estimatePixelWidth(effectiveTitle, 'title');
      const titleDuplicate = Boolean(
        effectiveTitle && (titleCounts.get(normalizeDupKey(effectiveTitle)) || 0) > 1
      );

      let titleState: CheckState = 'ok';
      let titleNote = 'Optimal length';
      if (titleLen === 0) {
        titleState = 'fail';
        titleNote = 'Missing title';
      } else if (titleLen > TITLE_HARD_MAX || titlePx > DESKTOP_TITLE_MAX_PX) {
        titleState = 'fail';
        titleNote = `Too long (~${titlePx}px)`;
      } else if (titleLen < TITLE_MIN_CHARS) {
        titleState = 'warn';
        titleNote = `Too short (<${TITLE_MIN_CHARS} chars)`;
      } else if (titleLen > TITLE_IDEAL_MAX) {
        titleState = 'warn';
        titleNote = `Slightly long (>${TITLE_IDEAL_MAX} chars)`;
      }
      if (titleDuplicate && titleState === 'ok') {
        titleState = 'warn';
        titleNote = 'Duplicate title';
      } else if (titleDuplicate) {
        titleNote = `${titleNote} · Duplicate`;
      }

      const metaDesc = (article.metaDescription || '').trim();
      const metaLen = metaDesc.length;
      const metaPx = estimatePixelWidth(metaDesc, 'description');
      const metaDuplicate = Boolean(
        metaDesc && (metaCounts.get(normalizeDupKey(metaDesc)) || 0) > 1
      );

      let metaState: CheckState = 'ok';
      let metaNote = 'Optimal length';
      if (metaLen === 0) {
        metaState = 'fail';
        metaNote = 'Missing meta description';
      } else if (metaLen < META_MIN_WARN) {
        metaState = 'fail';
        metaNote = `Too short (<${META_MIN_WARN} chars)`;
      } else if (metaLen > META_HARD_MAX || metaPx > DESKTOP_DESC_MAX_PX) {
        metaState = 'warn';
        metaNote = `May truncate (~${metaPx}px)`;
      } else if (metaLen < META_MIN_OK) {
        metaState = 'warn';
        metaNote = `Short (${META_MIN_OK}–${META_IDEAL_MAX} ideal)`;
      } else if (metaLen > META_IDEAL_MAX) {
        metaState = 'warn';
        metaNote = `Slightly long (>${META_IDEAL_MAX} chars)`;
      }
      if (metaDuplicate && metaState === 'ok') {
        metaState = 'warn';
        metaNote = 'Duplicate description';
      } else if (metaDuplicate) {
        metaNote = `${metaNote} · Duplicate`;
      }

      const keywords = parseKeywords(article.focusKeywords);
      const primaryKeyword = keywords[0] || '';
      const kwLower = primaryKeyword.toLowerCase();
      const keywordInTitle = Boolean(kwLower && effectiveTitle.toLowerCase().includes(kwLower));
      const keywordInMeta = Boolean(kwLower && metaDesc.toLowerCase().includes(kwLower));

      let keywordState: CheckState = 'ok';
      let keywordNote = `${keywords.length} keyword${keywords.length === 1 ? '' : 's'} · in title & meta`;
      if (keywords.length === 0) {
        keywordState = 'fail';
        keywordNote = 'Missing focus keyword';
      } else if (!keywordInTitle && !keywordInMeta) {
        keywordState = 'warn';
        keywordNote = 'Missing from title & meta';
      } else if (!keywordInTitle) {
        keywordState = 'warn';
        keywordNote = 'Missing from title';
      } else if (!keywordInMeta) {
        keywordState = 'warn';
        keywordNote = 'Missing from meta desc';
      }

      const missingImageAlt =
        Boolean((article.featuredImage || '').trim()) && !(article.featuredImageAlt || '').trim();

      const pts = (s: CheckState) => (s === 'ok' ? 30 : s === 'warn' ? 16 : 0);
      const altPts = missingImageAlt ? 0 : 10;
      const score = pts(titleState) + pts(metaState) + pts(keywordState) + altPts;

      const overall: CheckState =
        titleState === 'fail' || metaState === 'fail' || keywordState === 'fail'
          ? 'fail'
          : titleState === 'warn' || metaState === 'warn' || keywordState === 'warn' || missingImageAlt
          ? 'warn'
          : 'ok';

      return {
        article,
        score,
        overall,
        effectiveTitle,
        titleLen,
        titlePx,
        titleState,
        titleNote,
        titleDuplicate,
        metaDesc,
        metaLen,
        metaPx,
        metaState,
        metaNote,
        metaDuplicate,
        keywords,
        primaryKeyword,
        keywordInTitle,
        keywordInMeta,
        keywordState,
        keywordNote,
        missingImageAlt,
      };
    });
  }, [articles]);

  const stats = useMemo(() => {
    let healthy = 0;
    let titleIssues = 0;
    let metaIssues = 0;
    let keywordIssues = 0;
    let missingKeywords = 0;
    let missingMeta = 0;
    let missingAltText = 0;
    let scoreSum = 0;

    auditRows.forEach((row) => {
      scoreSum += row.score;
      if (row.overall === 'ok') healthy += 1;
      if (row.titleState !== 'ok') titleIssues += 1;
      if (row.metaState !== 'ok') metaIssues += 1;
      if (row.metaLen === 0) missingMeta += 1;
      if (row.keywordState !== 'ok') keywordIssues += 1;
      if (row.keywords.length === 0) missingKeywords += 1;
      if (row.missingImageAlt) missingAltText += 1;
    });

    return {
      total: auditRows.length,
      healthy,
      issues: auditRows.length - healthy,
      titleIssues,
      metaIssues,
      missingMeta,
      keywordIssues,
      missingKeywords,
      missingAltText,
      avgScore: auditRows.length > 0 ? Math.round(scoreSum / auditRows.length) : 0,
    };
  }, [auditRows]);

  const filteredRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return auditRows
      .filter((row) => {
        if (filter === 'healthy' && row.overall !== 'ok') return false;
        if (filter === 'issues' && row.overall === 'ok') return false;
        if (filter === 'title' && row.titleState === 'ok') return false;
        if (filter === 'meta' && row.metaState === 'ok') return false;
        if (filter === 'keywords' && row.keywordState === 'ok') return false;
        if (filter === 'missing-alt' && !row.missingImageAlt) return false;
        if (!q) return true;
        return (
          row.article.title.toLowerCase().includes(q) ||
          row.effectiveTitle.toLowerCase().includes(q) ||
          row.article.categorySlug.toLowerCase().includes(q) ||
          (row.article.focusKeywords || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => a.score - b.score || a.article.title.localeCompare(b.article.title));
  }, [auditRows, filter, query]);

  const handleCopyReport = async () => {
    const issues = auditRows.filter((r) => r.overall !== 'ok');
    if (issues.length === 0) return;

    const lines = [
      `SoftLifePicks Product Review On-Page SEO Audit (${new Date().toLocaleDateString()})`,
      `Avg Score: ${stats.avgScore}% | Healthy: ${stats.healthy}/${stats.total} | Title Issues: ${stats.titleIssues} | Meta Desc Issues: ${stats.metaIssues} | Keyword Gaps: ${stats.keywordIssues}`,
      '',
      ...issues.map(
        (r) =>
          `- ${r.article.title} [${r.score}%]\n  Title (${r.titleLen} chars): ${r.titleNote}\n  Meta (${r.metaLen} chars): ${r.metaNote}\n  Keywords: ${r.keywords.length > 0 ? `${r.keywords.join(', ')} (${r.keywordNote})` : 'MISSING'}${r.missingImageAlt ? '\n  Image: Missing featured image alt text' : ''}`
      ),
    ];

    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedReport(true);
      window.setTimeout(() => setCopiedReport(false), 2200);
    } catch {
      // Ignore clipboard errors
    }
  };

  if (auditRows.length === 0) {
    return null;
  }

  const displayedRows = showAllRows ? filteredRows : filteredRows.slice(0, 8);

  return (
    <section
      id="seo-meta-health-widget"
      className="bg-white border border-[#EAE1D8] rounded-xl overflow-hidden"
    >
      {/* Header */}
      <div className="px-6 py-5 border-b border-[#EFE8E1] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div
            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
              stats.missingMeta > 0 || stats.missingKeywords > 0
                ? 'bg-[#FDF2F2] text-[#9E3535]'
                : stats.issues > 0
                ? 'bg-[#FFFBF2] text-[#6B4F1D]'
                : 'bg-[#F4F8F4] text-[#2D5F36]'
            }`}
          >
            <SearchCheck className="w-5 h-5" />
          </div>
          <div>
            <h2 className="font-serif text-xl font-semibold text-[#34312F]">
              On-Page SEO Meta Tag Health
            </h2>
            <p className="text-xs text-[#6B645E] mt-0.5 tabular-nums">
              Instant audit of title length, meta descriptions &amp; focus keywords across all{' '}
              {stats.total} product reviews · Avg score: {stats.avgScore}%
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {stats.issues > 0 && (
            <button
              type="button"
              onClick={() => void handleCopyReport()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white border border-[#DFD5CA] hover:border-[#A56572] text-[#34312F] text-xs font-medium rounded-lg cursor-pointer"
            >
              {copiedReport ? (
                <Check className="w-3.5 h-3.5 text-[#2D5F36]" />
              ) : (
                <Copy className="w-3.5 h-3.5 text-[#8C715B]" />
              )}
              <span>{copiedReport ? 'Copied' : 'Copy SEO Audit'}</span>
            </button>
          )}
          {onOpenSeoCenter && (
            <button
              type="button"
              onClick={onOpenSeoCenter}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#34312F] hover:bg-[#4B4643] text-white text-xs font-medium rounded-lg cursor-pointer"
            >
              <span>Open SEO Center</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Clickable Summary KPI Cards */}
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
            <span>Healthy Reviews</span>
            <CheckCircle2 className="w-3.5 h-3.5 text-[#2D5F36]" />
          </div>
          <p className="font-serif text-2xl font-semibold text-[#34312F] mt-1.5 tabular-nums">
            {stats.avgScore}%
          </p>
          <p className="text-[11px] text-[#6B645E] mt-0.5 tabular-nums">
            {stats.healthy} of {stats.total} pass all checks
          </p>
        </button>

        <button
          type="button"
          onClick={() => setFilter((prev) => (prev === 'title' ? 'all' : 'title'))}
          className={`text-left p-4 rounded-xl border transition-colors cursor-pointer ${
            filter === 'title'
              ? 'bg-[#FFFBF2] border-[#C9A35B]'
              : 'bg-[#FAF7F4] border-[#E8DDD4] hover:border-[#C9A35B]/60'
          }`}
        >
          <div className="flex items-center justify-between text-[11px] uppercase tracking-wider font-medium text-[#7B736C]">
            <span>Title Issues</span>
            <SlidersHorizontal className="w-3.5 h-3.5 text-[#6B4F1D]" />
          </div>
          <p className="font-serif text-2xl font-semibold text-[#6B4F1D] mt-1.5 tabular-nums">
            {stats.titleIssues}
          </p>
          <p className="text-[11px] text-[#6B645E] mt-0.5">Ideal: 30–60 chars (≤600px)</p>
        </button>

        <button
          type="button"
          onClick={() => setFilter((prev) => (prev === 'meta' ? 'all' : 'meta'))}
          className={`text-left p-4 rounded-xl border transition-colors cursor-pointer ${
            filter === 'meta'
              ? 'bg-[#FDF2F2] border-[#9E3535]'
              : 'bg-[#FAF7F4] border-[#E8DDD4] hover:border-[#9E3535]/50'
          }`}
        >
          <div className="flex items-center justify-between text-[11px] uppercase tracking-wider font-medium text-[#7B736C]">
            <span>Meta Desc Issues</span>
            <FileWarning className="w-3.5 h-3.5 text-[#9E3535]" />
          </div>
          <p className="font-serif text-2xl font-semibold text-[#9E3535] mt-1.5 tabular-nums">
            {stats.metaIssues}
          </p>
          <p className="text-[11px] text-[#6B645E] mt-0.5 tabular-nums">
            {stats.missingMeta} missing · 120–160 ideal
          </p>
        </button>

        <button
          type="button"
          onClick={() => setFilter((prev) => (prev === 'keywords' ? 'all' : 'keywords'))}
          className={`text-left p-4 rounded-xl border transition-colors cursor-pointer ${
            filter === 'keywords'
              ? 'bg-[#FDF2F2] border-[#A56572]'
              : 'bg-[#FAF7F4] border-[#E8DDD4] hover:border-[#A56572]/60'
          }`}
        >
          <div className="flex items-center justify-between text-[11px] uppercase tracking-wider font-medium text-[#7B736C]">
            <span>Keyword Gaps</span>
            <KeyRound className="w-3.5 h-3.5 text-[#A56572]" />
          </div>
          <p className="font-serif text-2xl font-semibold text-[#A56572] mt-1.5 tabular-nums">
            {stats.keywordIssues}
          </p>
          <p className="text-[11px] text-[#6B645E] mt-0.5 tabular-nums">
            {stats.missingKeywords} missing keywords
          </p>
        </button>
      </div>

      {/* Interactive Filter Tabs + Search */}
      <div className="px-6 pb-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5 text-xs" role="tablist" aria-label="SEO meta health filter tabs">
          {(
            [
              { id: 'all', label: 'All', count: stats.total },
              { id: 'title', label: 'Needs Title Polish', count: stats.titleIssues },
              { id: 'missing-alt', label: 'Missing Alt Text', count: stats.missingAltText },
              { id: 'healthy', label: 'Healthy', count: stats.healthy },
            ] as const
          ).map((tab) => {
            const active = filter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setFilter(tab.id);
                  setShowAllRows(false);
                }}
                className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#34312F] text-white border-[#34312F]'
                    : 'bg-white text-[#5E5751] border-[#E5DBD1] hover:border-[#A56572]'
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`text-[10px] px-1.5 py-0.5 rounded-full tabular-nums leading-none ${
                    active
                      ? 'bg-white/20 text-white'
                      : 'bg-[#FAF7F4] text-[#7B736C] border border-[#EAE1D8]'
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}

          {(filter === 'meta' || filter === 'keywords' || filter === 'issues') && (
            <button
              type="button"
              onClick={() => setFilter('all')}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-[#F8F1F2] border border-[#E6CFD4] text-[#7D4652] font-medium hover:bg-[#F3E5E8] cursor-pointer"
            >
              <span>
                {filter === 'meta'
                  ? `Meta Desc Issues (${stats.metaIssues})`
                  : filter === 'keywords'
                  ? `Keyword Gaps (${stats.keywordIssues})`
                  : `Needs Work (${stats.issues})`}
              </span>
              <span aria-hidden="true">×</span>
            </button>
          )}
        </div>

        <div className="relative w-full md:w-60 shrink-0">
          <Search className="w-3.5 h-3.5 text-[#8C715B] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter reviews or keywords..."
            className="w-full pl-8 pr-3 py-1.5 bg-[#FAF7F4] border border-[#E5DBD1] rounded-lg text-xs text-[#34312F] focus:outline-none focus:border-[#A56572]"
          />
        </div>
      </div>

      {/* Audit Table */}
      <div className="overflow-x-auto border-t border-[#EFE8E1]">
        <table className="w-full text-xs text-left min-w-[780px]">
          <thead className="bg-[#FAF7F4]/70">
            <tr className="border-b border-[#EFE8E1] text-[10px] uppercase tracking-wider text-[#7B736C]">
              <th className="py-2.5 pl-6 pr-4">Product Review</th>
              <th className="py-2.5 pr-4">Title Length</th>
              <th className="py-2.5 pr-4">Meta Description</th>
              <th className="py-2.5 pr-4">Focus Keywords</th>
              <th className="py-2.5 pl-2 pr-6 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#F3ECE6]">
            {displayedRows.map((row) => (
              <tr key={row.article.id} className="hover:bg-[#FAF7F4]/60">
                <td className="py-3 pl-6 pr-4 max-w-[250px]">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-medium text-[#34312F] truncate">
                      {row.article.title}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full border text-[10px] font-semibold tabular-nums shrink-0 ${badgeClasses(
                        row.overall
                      )}`}
                    >
                      {row.score}%
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 mt-0.5 text-[10px] text-[#7B736C] capitalize">
                    <span>
                      {row.article.categorySlug} · {row.article.status}
                    </span>
                    {row.missingImageAlt && (
                      <span className="text-[#8C5B1A] normal-case">· Missing image alt</span>
                    )}
                  </div>
                </td>

                <td className="py-3 pr-4 tabular-nums">
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[11px] font-medium ${badgeClasses(
                      row.titleState
                    )}`}
                  >
                    <StateIcon state={row.titleState} />
                    <span>{row.titleLen} chars</span>
                  </span>
                  <p className="text-[10px] text-[#7B736C] mt-0.5">
                    {row.titleNote} · ~{row.titlePx}px
                  </p>
                </td>

                <td className="py-3 pr-4 tabular-nums">
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[11px] font-medium ${badgeClasses(
                      row.metaState
                    )}`}
                  >
                    <StateIcon state={row.metaState} />
                    <span>{row.metaLen > 0 ? `${row.metaLen} chars` : 'Missing'}</span>
                  </span>
                  <p className="text-[10px] text-[#7B736C] mt-0.5 truncate max-w-[175px]" title={row.metaNote}>
                    {row.metaNote}
                  </p>
                </td>

                <td className="py-3 pr-4 max-w-[200px]">
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[11px] font-medium max-w-full ${badgeClasses(
                      row.keywordState
                    )}`}
                  >
                    <StateIcon state={row.keywordState} />
                    <span className="truncate">
                      {row.primaryKeyword || 'Missing'}
                    </span>
                  </span>
                  <p className="text-[10px] text-[#7B736C] mt-0.5 truncate" title={row.keywordNote}>
                    {row.keywordNote}
                  </p>
                </td>

                <td className="py-3 pl-2 pr-6 text-right whitespace-nowrap">
                  <div className="inline-flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => setQuickEditArticle(row.article)}
                      className="px-2.5 py-1 rounded-full bg-[#F8F1F2] border border-[#E6CFD4] text-[11px] font-medium text-[#7D4652] hover:bg-[#A56572] hover:text-white hover:border-[#A56572] transition-colors cursor-pointer"
                    >
                      Quick Fix
                    </button>
                    {onEditArticle && (
                      <button
                        type="button"
                        onClick={() => onEditArticle(row.article.id)}
                        className="text-[11px] font-medium text-[#8C715B] hover:text-[#34312F] hover:underline cursor-pointer"
                      >
                        Edit
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}

            {displayedRows.length === 0 && (
              <tr>
                <td colSpan={5} className="py-8 text-center text-[#7B736C]">
                  No product reviews match the current SEO filter.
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

      <SeoArticleQuickEditModal
        article={quickEditArticle}
        onClose={() => setQuickEditArticle(null)}
        onSaved={onRefresh}
        onOpenFullEditor={(articleId) => {
          setQuickEditArticle(null);
          onEditArticle?.(articleId);
        }}
      />
    </section>
  );
}
