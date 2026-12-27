import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Link2,
  Loader2,
  Search,
} from 'lucide-react';
import { saveArticle } from '../../lib/cmsService';
import {
  analyzeInternalLinkOpportunities,
  insertInternalLinkIntoHtml,
  type InternalLinkSuggestion,
} from '../../lib/seoInternalLinker';
import type { Article } from '../../types/cms';

interface SeoInternalLinkToolProps {
  articles: Article[];
  onRefresh: () => Promise<void>;
  onOpenFullEditor: (articleId: string) => void;
}

type SuggestionFilter = 'all' | 'orphan' | 'inline' | 'related';

export function SeoInternalLinkTool({
  articles,
  onRefresh,
  onOpenFullEditor,
}: SeoInternalLinkToolProps) {
  const [searchText, setSearchText] = useState('');
  const [filterMode, setFilterMode] = useState<SuggestionFilter>('all');
  const [sourceFilterId, setSourceFilterId] = useState<string>('all');
  const [insertingId, setInsertingId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const analysis = useMemo(() => analyzeInternalLinkOpportunities(articles), [articles]);

  const sourceOptions = useMemo(() => {
    const map = new Map<string, Article>();
    for (const s of analysis.suggestions) {
      map.set(s.sourceArticle.id, s.sourceArticle);
    }
    return [...map.values()].sort((a, b) => a.title.localeCompare(b.title));
  }, [analysis.suggestions]);

  const filteredSuggestions = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return analysis.suggestions.filter((s) => {
      if (sourceFilterId !== 'all' && s.sourceArticle.id !== sourceFilterId) return false;
      if (filterMode === 'orphan' && !s.targetIsOrphan) return false;
      if (filterMode === 'inline' && s.mode !== 'inline') return false;
      if (filterMode === 'related' && s.mode !== 'related_block') return false;
      if (!q) return true;
      return (
        s.sourceArticle.title.toLowerCase().includes(q) ||
        s.targetArticle.title.toLowerCase().includes(q) ||
        s.anchorText.toLowerCase().includes(q) ||
        s.reasons.some((r) => r.toLowerCase().includes(q))
      );
    });
  }, [analysis.suggestions, searchText, filterMode, sourceFilterId]);

  const handleInsertLink = async (suggestion: InternalLinkSuggestion) => {
    setInsertingId(suggestion.id);
    setNotice(null);
    setError(null);
    try {
      const { nextHtml, appliedMode } = insertInternalLinkIntoHtml(
        suggestion.sourceArticle.content || '<p></p>',
        suggestion.targetUrl,
        suggestion.anchorText,
        suggestion.mode
      );

      await saveArticle(
        {
          ...suggestion.sourceArticle,
          content: nextHtml,
        },
        false,
        { skipRevision: false }
      );

      await onRefresh();
      setNotice(
        `Added ${appliedMode === 'inline' ? 'inline link' : 'related review link'} to "${
          suggestion.targetArticle.title
        }" inside "${suggestion.sourceArticle.title}".`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to insert internal link.');
    } finally {
      setInsertingId(null);
    }
  };

  const handleCopyHtml = async (suggestion: InternalLinkSuggestion) => {
    const snippet = `<a href="${suggestion.targetUrl}">${suggestion.anchorText}</a>`;
    try {
      await navigator.clipboard.writeText(snippet);
      setCopiedId(suggestion.id);
      setTimeout(() => setCopiedId(null), 1600);
    } catch {
      setCopiedId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-[#EAE1D8] rounded-xl p-4">
          <p className="text-[11px] uppercase tracking-wider text-[#7B736C]">Suggested Links</p>
          <p className="font-serif text-2xl font-semibold text-[#A56572] mt-1 tabular-nums">
            {analysis.totalOpportunities}
          </p>
        </div>
        <div className="bg-white border border-[#EAE1D8] rounded-xl p-4">
          <p className="text-[11px] uppercase tracking-wider text-[#7B736C]">Orphan Pages</p>
          <p
            className={`font-serif text-2xl font-semibold mt-1 tabular-nums ${
              analysis.orphanArticles.length > 0 ? 'text-[#9E3535]' : 'text-[#2D5F36]'
            }`}
          >
            {analysis.orphanArticles.length}
          </p>
        </div>
        <div className="bg-white border border-[#EAE1D8] rounded-xl p-4">
          <p className="text-[11px] uppercase tracking-wider text-[#7B736C]">Active Links</p>
          <p className="font-serif text-2xl font-semibold text-[#34312F] mt-1 tabular-nums">
            {analysis.totalExistingLinks}
          </p>
        </div>
        <div className="bg-white border border-[#EAE1D8] rounded-xl p-4">
          <p className="text-[11px] uppercase tracking-wider text-[#7B736C]">Avg Links / Post</p>
          <p className="font-serif text-2xl font-semibold text-[#34312F] mt-1 tabular-nums">
            {analysis.avgOutgoingLinks}
          </p>
        </div>
      </div>

      {/* Main Tool Card */}
      <section className="bg-white border border-[#EAE1D8] rounded-xl p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Link2 className="w-5 h-5 text-[#A56572]" />
              <h2 className="font-serif text-xl font-semibold text-[#34312F]">
                Automated Internal Link Suggestions
              </h2>
            </div>
            <p className="text-xs text-[#7B736C] mt-0.5">
              Smart recommendations linking your published posts to related product reviews based on category, shared tags, keyword overlap, and orphan rescue priority.
            </p>
          </div>
        </div>

        {/* Filters */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#8A8078] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="Search titles or anchors..."
              className="w-full pl-8 pr-3 py-2 bg-[#FAF7F4] border border-[#DFD5CA] rounded-lg text-xs"
            />
          </div>
          <select
            value={filterMode}
            onChange={(e) => setFilterMode(e.target.value as SuggestionFilter)}
            aria-label="Filter link suggestions"
            className="px-3 py-2 bg-white border border-[#DFD5CA] rounded-lg text-xs"
          >
            <option value="all">All Suggestions ({analysis.suggestions.length})</option>
            <option value="orphan">Orphan Rescue Priority</option>
            <option value="inline">Inline Anchor Matches</option>
            <option value="related">Related Review Blocks</option>
          </select>
          <select
            value={sourceFilterId}
            onChange={(e) => setSourceFilterId(e.target.value)}
            aria-label="Filter by source article"
            className="px-3 py-2 bg-white border border-[#DFD5CA] rounded-lg text-xs"
          >
            <option value="all">All Source Posts</option>
            {sourceOptions.map((art) => (
              <option key={art.id} value={art.id}>
                From: {art.title}
              </option>
            ))}
          </select>
        </div>

        {notice && (
          <div className="p-3 bg-[#F4F8F4] border border-[#D4E4D4] rounded-lg text-xs text-[#2D5F36] flex items-center gap-2">
            <Check className="w-4 h-4 shrink-0" />
            <span>{notice}</span>
          </div>
        )}
        {error && (
          <div className="p-3 bg-[#FDF2F2] border border-[#F1D5D5] rounded-lg text-xs text-[#9E3535]">
            {error}
          </div>
        )}

        {/* Suggestions List */}
        {filteredSuggestions.length === 0 ? (
          <div className="rounded-xl bg-[#F4F8F4] border border-[#D4E4D4] p-8 text-center space-y-1.5">
            <CheckCircle2 className="w-6 h-6 text-[#2D5F36] mx-auto" />
            <p className="text-sm font-medium text-[#2D5F36]">
              {analysis.suggestions.length === 0
                ? 'Your internal linking looks great'
                : 'No suggestions match your current filter'}
            </p>
            <p className="text-xs text-[#4C6B50]">
              {analysis.suggestions.length === 0
                ? 'All closely related published reviews are already cross-linked.'
                : 'Try switching filters or clearing the search box.'}
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {filteredSuggestions.slice(0, 30).map((s) => {
              const busy = insertingId === s.id;
              return (
                <article
                  key={s.id}
                  className="rounded-xl border border-[#EAE1D8] bg-[#FAF7F4]/55 p-4 space-y-3"
                >
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                    <div className="min-w-0 space-y-1 flex-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-semibold text-[#34312F] truncate max-w-[260px]">
                          {s.sourceArticle.title}
                        </span>
                        <ArrowRight className="w-3.5 h-3.5 text-[#A56572] shrink-0" />
                        <a
                          href={s.targetUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-semibold text-[#A56572] hover:underline truncate max-w-[260px] inline-flex items-center gap-1"
                        >
                          <span>{s.targetArticle.title}</span>
                          <ExternalLink className="w-3 h-3 shrink-0" />
                        </a>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span className="px-2 py-0.5 rounded bg-white border border-[#EAE1D8] font-semibold tabular-nums text-[#2D5F36]">
                          {s.relevanceScore}% match
                        </span>
                        <span className="px-2 py-0.5 rounded bg-white border border-[#EAE1D8] text-[#5E5751]">
                          {s.mode === 'inline' ? 'Inline anchor' : 'Related block'}
                        </span>
                        {s.targetIsOrphan && (
                          <span className="px-2 py-0.5 rounded bg-[#FDF2F2] border border-[#F1D5D5] text-[#9E3535] font-medium">
                            Orphan rescue
                          </span>
                        )}
                        <span className="text-[#7B736C]">{s.reasons.join(' · ')}</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleCopyHtml(s)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 bg-white border border-[#DFD5CA] hover:bg-[#F3ECE6] rounded-lg text-xs text-[#34312F] cursor-pointer"
                      >
                        {copiedId === s.id ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-[#2D5F36]" />
                            <span>Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            <span>Copy HTML</span>
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleInsertLink(s)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-[#34312F] hover:bg-[#4B4643] text-white rounded-lg text-xs font-medium disabled:opacity-60 cursor-pointer"
                      >
                        {busy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Link2 className="w-3.5 h-3.5" />
                        )}
                        <span>{busy ? 'Inserting...' : 'Insert Link'}</span>
                      </button>
                    </div>
                  </div>

                  <div className="rounded-lg bg-white border border-[#EFE8E1] px-3.5 py-2 text-[11px] text-[#5E5751] flex flex-wrap items-center justify-between gap-2">
                    <span className="truncate">
                      <strong className="text-[#34312F]">Anchor:</strong> “{s.anchorText}” ·{' '}
                      <span className="text-[#7B736C]">{s.contextSnippet}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => onOpenFullEditor(s.sourceArticle.id)}
                      className="text-[#8C6A50] hover:underline shrink-0 cursor-pointer"
                    >
                      Edit post
                    </button>
                  </div>
                </article>
              );
            })}
            {filteredSuggestions.length > 30 && (
              <p className="text-xs text-[#7B736C] text-center pt-1">
                Showing top 30 of {filteredSuggestions.length} suggestions. Use the filters above to narrow by post.
              </p>
            )}
          </div>
        )}
      </section>

      {/* Orphan Pages Watchlist */}
      {analysis.orphanArticles.length > 0 && (
        <section className="bg-white border border-[#EAE1D8] rounded-xl p-6 space-y-3">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-[#9E3535]" />
            <h3 className="font-serif text-lg font-semibold text-[#34312F]">
              Orphan Pages Watchlist ({analysis.orphanArticles.length})
            </h3>
          </div>
          <p className="text-xs text-[#7B736C]">
            These published pages currently receive zero internal links from other articles. Insert a link from a related post above to help Google discover and rank them.
          </p>
          <div className="divide-y divide-[#F3ECE6] border border-[#EAE1D8] rounded-xl overflow-hidden">
            {analysis.orphanArticles.map((p) => (
              <div
                key={p.article.id}
                className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs hover:bg-[#FAF7F4]/60"
              >
                <div className="min-w-0">
                  <p className="font-medium text-[#34312F] truncate">{p.article.title}</p>
                  <p className="text-[11px] font-mono text-[#7B736C] truncate">
                    {p.url} {p.isReview ? '· Review' : '· Guide'} · {p.outgoingCount} outgoing
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenFullEditor(p.article.id)}
                  className="text-[#8C6A50] hover:underline shrink-0 cursor-pointer"
                >
                  Open post
                </button>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
