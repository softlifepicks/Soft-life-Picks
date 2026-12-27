import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Pencil,
  Search,
  Sparkles,
} from 'lucide-react';
import { detectKeywordCannibalization } from '../../lib/seoAdvancedTools';
import { getArticleUrl } from '../../lib/seo';
import type { Article } from '../../types/cms';

interface SeoCannibalizationCardProps {
  articles: Article[];
  onQuickEdit: (article: Article) => void;
  onOpenFullEditor: (articleId: string) => void;
}

export function SeoCannibalizationCard({
  articles,
  onQuickEdit,
  onOpenFullEditor,
}: SeoCannibalizationCardProps) {
  const [severityFilter, setSeverityFilter] = useState<'all' | 'high' | 'medium'>('all');
  const [query, setQuery] = useState('');

  const report = useMemo(() => detectKeywordCannibalization(articles), [articles]);

  const filteredConflicts = useMemo(() => {
    const q = query.trim().toLowerCase();
    return report.conflicts.filter((c) => {
      if (severityFilter !== 'all' && c.severity !== severityFilter) return false;
      if (!q) return true;
      return (
        c.keyword.toLowerCase().includes(q) ||
        c.articles.some((a) => a.title.toLowerCase().includes(q))
      );
    });
  }, [report.conflicts, severityFilter, query]);

  const highCount = report.conflicts.filter((c) => c.severity === 'high').length;

  return (
    <div className="space-y-6">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-[#EAE1D8] rounded-xl p-4">
          <p className="text-[11px] uppercase tracking-wider text-[#7B736C]">Tracked Keywords</p>
          <p className="font-serif text-2xl font-semibold text-[#34312F] mt-1 tabular-nums">
            {report.uniqueKeywordCount}
          </p>
        </div>
        <div className="bg-white border border-[#EAE1D8] rounded-xl p-4">
          <p className="text-[11px] uppercase tracking-wider text-[#7B736C]">Overlaps Found</p>
          <p
            className={`font-serif text-2xl font-semibold mt-1 tabular-nums ${
              report.conflicts.length > 0 ? 'text-[#6B4F1D]' : 'text-[#2D5F36]'
            }`}
          >
            {report.conflicts.length}
          </p>
        </div>
        <div className="bg-white border border-[#EAE1D8] rounded-xl p-4">
          <p className="text-[11px] uppercase tracking-wider text-[#7B736C]">High-Risk Conflicts</p>
          <p
            className={`font-serif text-2xl font-semibold mt-1 tabular-nums ${
              highCount > 0 ? 'text-[#9E3535]' : 'text-[#2D5F36]'
            }`}
          >
            {highCount}
          </p>
        </div>
        <div className="bg-white border border-[#EAE1D8] rounded-xl p-4">
          <p className="text-[11px] uppercase tracking-wider text-[#7B736C]">Missing Keyword</p>
          <p
            className={`font-serif text-2xl font-semibold mt-1 tabular-nums ${
              report.missingKeywordArticles.length > 0 ? 'text-[#6B4F1D]' : 'text-[#2D5F36]'
            }`}
          >
            {report.missingKeywordArticles.length}
          </p>
        </div>
      </div>

      {/* Conflicts List */}
      <section className="bg-white border border-[#EAE1D8] rounded-xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-serif text-xl font-semibold text-[#34312F]">
              Keyword Cannibalization Detector
            </h2>
            <p className="text-xs text-[#7B736C] mt-0.5">
              Flags published articles targeting the same focus keyword or very similar search intent.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#8A8078] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search conflicts..."
                className="pl-8 pr-3 py-1.5 bg-[#FAF7F4] border border-[#DFD5CA] rounded-lg text-xs"
              />
            </div>
            <select
              value={severityFilter}
              onChange={(e) => setSeverityFilter(e.target.value as 'all' | 'high' | 'medium')}
              className="px-2.5 py-1.5 bg-white border border-[#DFD5CA] rounded-lg text-xs"
            >
              <option value="all">All Severities</option>
              <option value="high">High Risk</option>
              <option value="medium">Medium Risk</option>
            </select>
          </div>
        </div>

        {filteredConflicts.length === 0 ? (
          <div className="rounded-xl bg-[#F4F8F4] border border-[#D4E4D4] p-6 text-center space-y-1.5">
            <CheckCircle2 className="w-6 h-6 text-[#2D5F36] mx-auto" />
            <p className="text-sm font-medium text-[#2D5F36]">
              No keyword conflicts detected
            </p>
            <p className="text-xs text-[#4C6B50]">
              Your published posts are targeting distinct keywords and titles.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {filteredConflicts.map((conflict) => (
              <div
                key={conflict.id}
                className={`rounded-xl border p-4 space-y-3 ${
                  conflict.severity === 'high'
                    ? 'bg-[#FDF2F2]/60 border-[#F1D5D5]'
                    : 'bg-[#FFFBF2]/70 border-[#EAD7B1]'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <AlertTriangle
                      className={`w-4 h-4 shrink-0 ${
                        conflict.severity === 'high' ? 'text-[#9E3535]' : 'text-[#6B4F1D]'
                      }`}
                    />
                    <span className="text-sm font-semibold text-[#34312F]">
                      “{conflict.keyword}”
                    </span>
                    <span
                      className={`text-[10px] uppercase tracking-wider font-semibold px-2 py-0.5 rounded-md border ${
                        conflict.severity === 'high'
                          ? 'bg-[#FDF2F2] border-[#F1D5D5] text-[#9E3535]'
                          : 'bg-[#FFFBF2] border-[#EAD7B1] text-[#6B4F1D]'
                      }`}
                    >
                      {conflict.severity === 'high' ? 'High Risk' : 'Medium'}
                    </span>
                  </div>
                  <span className="text-[11px] text-[#6B645E]">
                    {conflict.articles.length} competing pages
                  </span>
                </div>

                <p className="text-xs text-[#5E5751]">{conflict.reason}</p>

                <div className="divide-y divide-[#EAE1D8] rounded-lg border border-[#EAE1D8] bg-white overflow-hidden">
                  {conflict.articles.map((art) => (
                    <div
                      key={art.id}
                      className="px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-[#34312F] truncate">{art.title}</p>
                        <p className="text-[11px] font-mono text-[#7B736C] truncate">
                          {getArticleUrl(art)}
                          {art.focusKeywords ? ` · Focus: ${art.focusKeywords}` : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        <button
                          type="button"
                          onClick={() => onQuickEdit(art)}
                          className="inline-flex items-center gap-1 text-xs font-medium text-[#A56572] hover:underline cursor-pointer"
                        >
                          <Pencil className="w-3 h-3" />
                          <span>Quick Edit</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenFullEditor(art.id)}
                          className="text-xs text-[#6B645E] hover:underline cursor-pointer"
                        >
                          Full Editor
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                <p className="text-[11px] text-[#6B645E] flex items-start gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-[#A56572] shrink-0 mt-0.5" />
                  <span>{conflict.suggestion}</span>
                </p>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Missing Focus Keywords */}
      {report.missingKeywordArticles.length > 0 && (
        <section className="bg-white border border-[#EAE1D8] rounded-xl p-6 space-y-3">
          <div>
            <h3 className="font-serif text-lg font-semibold text-[#34312F]">
              Posts Missing Focus Keywords ({report.missingKeywordArticles.length})
            </h3>
            <p className="text-xs text-[#7B736C] mt-0.5">
              Assigning a target keyword lets the analyzer track title alignment and prevent overlaps.
            </p>
          </div>
          <div className="divide-y divide-[#F3ECE6] border border-[#EAE1D8] rounded-xl overflow-hidden">
            {report.missingKeywordArticles.map((art) => (
              <div
                key={art.id}
                className="px-4 py-2.5 flex items-center justify-between gap-3 hover:bg-[#FAF7F4]/60"
              >
                <div className="min-w-0">
                  <p className="text-xs font-medium text-[#34312F] truncate">{art.title}</p>
                  <p className="text-[11px] font-mono text-[#7B736C] truncate">
                    {getArticleUrl(art)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onQuickEdit(art)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#DFD5CA] bg-white hover:bg-[#FAF7F4] text-xs font-medium text-[#34312F] shrink-0 cursor-pointer"
                >
                  <Pencil className="w-3 h-3" />
                  <span>Add Keyword</span>
                </button>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
