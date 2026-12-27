import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ExternalLink,
  Lightbulb,
  Loader2,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { auth } from '../../lib/firebase';
import { saveArticle } from '../../lib/cmsService';
import { isProductReviewArticle } from '../../lib/articleKind';
import { countArticleWords, stripHtmlPlain } from '../../lib/seoAdvancedTools';
import type { Article } from '../../types/cms';

interface SeoAiCategoryGrade {
  name: string;
  score: number;
  status: 'strong' | 'good' | 'needs_work' | 'critical';
  finding: string;
}

interface SeoAiSuggestion {
  priority: 'high' | 'medium' | 'low';
  category: string;
  title: string;
  action: string;
  impact: 'high' | 'medium' | 'low';
}

interface SeoAiGradeReport {
  overallScore: number;
  letterGrade: string;
  executiveSummary: string;
  categories: SeoAiCategoryGrade[];
  strengths: string[];
  suggestions: SeoAiSuggestion[];
  missingTopics: string[];
  improvedTitle: string;
  improvedMetaDescription: string;
}

interface SeoAiContentGraderCardProps {
  articles: Article[];
  onRefresh: () => Promise<void>;
  onOpenFullEditor: (articleId: string) => void;
}

function getScoreTone(score: number): {
  text: string;
  bg: string;
  border: string;
  bar: string;
} {
  if (score >= 85) {
    return {
      text: 'text-[#2D5F36]',
      bg: 'bg-[#F4F8F4]',
      border: 'border-[#D4E4D4]',
      bar: 'bg-[#2D5F36]',
    };
  }
  if (score >= 70) {
    return {
      text: 'text-[#6B4F1D]',
      bg: 'bg-[#FFFBF2]',
      border: 'border-[#EAD7B1]',
      bar: 'bg-[#B38746]',
    };
  }
  return {
    text: 'text-[#9E3535]',
    bg: 'bg-[#FDF2F2]',
    border: 'border-[#F1D5D5]',
    bar: 'bg-[#9E3535]',
  };
}

function getPriorityTone(priority: 'high' | 'medium' | 'low'): string {
  if (priority === 'high') {
    return 'bg-[#FDF2F2] border-[#F1D5D5] text-[#9E3535]';
  }
  if (priority === 'medium') {
    return 'bg-[#FFFBF2] border-[#EAD7B1] text-[#6B4F1D]';
  }
  return 'bg-[#FAF7F4] border-[#DFD5CA] text-[#5E5751]';
}

export function SeoAiContentGraderCard({
  articles,
  onRefresh,
  onOpenFullEditor,
}: SeoAiContentGraderCardProps) {
  const sortedArticles = useMemo(
    () =>
      [...articles].sort((a, b) => {
        if (a.status === 'published' && b.status !== 'published') return -1;
        if (a.status !== 'published' && b.status === 'published') return 1;
        return a.title.localeCompare(b.title);
      }),
    [articles]
  );

  const [selectedId, setSelectedId] = useState<string>(sortedArticles[0]?.id || '');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reportsByArticle, setReportsByArticle] = useState<Record<string, SeoAiGradeReport>>({});
  const [priorityFilter, setPriorityFilter] = useState<'all' | 'high' | 'medium' | 'low'>('all');
  const [applyingMeta, setApplyingMeta] = useState(false);
  const [appliedNotice, setAppliedNotice] = useState<string | null>(null);

  const selectedArticle = useMemo(
    () => sortedArticles.find((a) => a.id === selectedId) || sortedArticles[0] || null,
    [sortedArticles, selectedId]
  );

  const activeReport = selectedArticle ? reportsByArticle[selectedArticle.id] || null : null;

  const filteredSuggestions = useMemo(() => {
    if (!activeReport) return [];
    return activeReport.suggestions.filter(
      (s) => priorityFilter === 'all' || s.priority === priorityFilter
    );
  }, [activeReport, priorityFilter]);

  const handleGrade = async () => {
    if (!selectedArticle) return;
    setLoading(true);
    setError(null);
    setAppliedNotice(null);

    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) {
        throw new Error('Please sign in with an authorized admin or editor account.');
      }

      const contentExcerpt = [
        selectedArticle.shortDescription,
        selectedArticle.summary,
        selectedArticle.productOverview,
        selectedArticle.designQuality,
        selectedArticle.performanceExperience,
        selectedArticle.whoShouldBuy,
        selectedArticle.whoMightSkip,
        selectedArticle.finalVerdict,
        selectedArticle.content,
      ]
        .map(stripHtmlPlain)
        .filter(Boolean)
        .join('\n\n')
        .slice(0, 6000);

      const resp = await fetch('/api/seo/grade-content', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          title: selectedArticle.title,
          seoTitle: selectedArticle.seoTitle || '',
          metaDescription: selectedArticle.metaDescription || '',
          focusKeywords: selectedArticle.focusKeywords || '',
          categorySlug: selectedArticle.categorySlug || '',
          isReview: isProductReviewArticle(selectedArticle),
          featuredImageAlt: selectedArticle.featuredImageAlt || '',
          wordCount: countArticleWords(selectedArticle),
          faqCount: (selectedArticle.faqs || []).length,
          prosCount: (selectedArticle.pros || []).length,
          consCount: (selectedArticle.cons || []).length,
          hasProductRating: Number(selectedArticle.productRating || 0) > 0,
          contentExcerpt,
        }),
      });

      const contentType = resp.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        throw new Error(
          'The AI grading server route is not reachable on this host. Run this tool from the full-stack server environment with GEMINI_API_KEY configured.'
        );
      }

      const data = (await resp.json()) as {
        grade?: SeoAiGradeReport;
        error?: string;
      };

      if (!resp.ok || !data.grade) {
        throw new Error(data.error || `AI grading failed (HTTP ${resp.status}).`);
      }

      setReportsByArticle((prev) => ({
        ...prev,
        [selectedArticle.id]: data.grade as SeoAiGradeReport,
      }));
      setPriorityFilter('all');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to grade this article.');
    } finally {
      setLoading(false);
    }
  };

  const handleApplySuggestedMeta = async () => {
    if (!selectedArticle || !activeReport) return;
    setApplyingMeta(true);
    setAppliedNotice(null);
    setError(null);
    try {
      await saveArticle(
        {
          ...selectedArticle,
          seoTitle: activeReport.improvedTitle || selectedArticle.seoTitle,
          metaDescription:
            activeReport.improvedMetaDescription || selectedArticle.metaDescription,
        },
        false,
        { skipRevision: true }
      );
      await onRefresh();
      setAppliedNotice('Applied AI-suggested SEO title and meta description to this post.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to apply metadata suggestions.');
    } finally {
      setApplyingMeta(false);
    }
  };

  const overallTone = activeReport ? getScoreTone(activeReport.overallScore) : null;

  return (
    <div className="space-y-6">
      {/* Control Header */}
      <section className="bg-white border border-[#EAE1D8] rounded-xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-[#A56572]" />
              <h2 className="font-serif text-xl font-semibold text-[#34312F]">
                AI SEO Content Grader
              </h2>
            </div>
            <p className="text-xs text-[#7B736C] mt-0.5">
              Grades any post across search intent, metadata CTR, E-E-A-T depth, readability, on-page signals, and snippet readiness with specific rewrite suggestions.
            </p>
          </div>
          {selectedArticle && (
            <button
              type="button"
              onClick={() => onOpenFullEditor(selectedArticle.id)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#8C6A50] hover:underline shrink-0 cursor-pointer"
            >
              <span>Open Full Editor</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="flex flex-col sm:flex-row gap-3">
          <select
            value={selectedArticle?.id || ''}
            onChange={(e) => {
              setSelectedId(e.target.value);
              setError(null);
              setAppliedNotice(null);
            }}
            aria-label="Choose article for AI SEO grading"
            className="flex-1 px-3.5 py-2.5 bg-[#FAF7F4] border border-[#DFD5CA] rounded-lg text-xs text-[#34312F]"
          >
            {sortedArticles.map((art) => (
              <option key={art.id} value={art.id}>
                [{art.status}] {art.title}
                {reportsByArticle[art.id] ? ` (Graded: ${reportsByArticle[art.id].letterGrade})` : ''}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={handleGrade}
            disabled={loading || !selectedArticle}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-[#34312F] hover:bg-[#4B4643] text-white text-xs font-medium rounded-lg disabled:opacity-60 shrink-0 cursor-pointer"
          >
            {loading ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Grading...</span>
              </>
            ) : (
              <>
                <Sparkles className="w-3.5 h-3.5" />
                <span>{activeReport ? 'Re-grade Post' : 'Grade with AI'}</span>
              </>
            )}
          </button>
        </div>

        {error && (
          <div className="p-3.5 bg-[#FDF2F2] border border-[#F1D5D5] rounded-lg text-xs text-[#9E3535] flex items-start gap-2">
            <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {appliedNotice && (
          <div className="p-3 bg-[#F4F8F4] border border-[#D4E4D4] rounded-lg text-xs text-[#2D5F36] flex items-center gap-2">
            <Check className="w-4 h-4 shrink-0" />
            <span>{appliedNotice}</span>
          </div>
        )}
      </section>

      {/* Report Body */}
      {!activeReport && !loading && (
        <div className="bg-white border border-dashed border-[#DFD5CA] rounded-xl p-10 text-center space-y-2">
          <Sparkles className="w-6 h-6 text-[#A56572] mx-auto" />
          <p className="font-serif text-lg font-semibold text-[#34312F]">
            Ready to grade your content
          </p>
          <p className="text-xs text-[#7B736C] max-w-md mx-auto">
            Select a post above and click <strong>Grade with AI</strong> to generate a 6-category SEO scorecard, missing subtopic checklist, and one-click title &amp; meta rewrites.
          </p>
        </div>
      )}

      {loading && (
        <div className="bg-white border border-[#EAE1D8] rounded-xl p-10 text-center space-y-3">
          <Loader2 className="w-6 h-6 text-[#A56572] animate-spin mx-auto" />
          <p className="text-sm font-medium text-[#34312F]">
            Analyzing content structure, intent, and SEO signals...
          </p>
          <p className="text-xs text-[#7B736C]">This usually takes a few seconds.</p>
        </div>
      )}

      {activeReport && !loading && overallTone && selectedArticle && (
        <div className="space-y-6">
          {/* Overall Grade Card */}
          <section className={`rounded-xl border p-6 ${overallTone.bg} ${overallTone.border}`}>
            <div className="flex flex-col md:flex-row md:items-center gap-5">
              <div className="flex items-center gap-4 shrink-0">
                <div className="w-20 h-20 rounded-2xl bg-white border border-[#EAE1D8] flex flex-col items-center justify-center shadow-xs">
                  <span className={`font-serif text-3xl font-bold leading-none ${overallTone.text}`}>
                    {activeReport.letterGrade}
                  </span>
                  <span className="text-[11px] text-[#7B736C] tabular-nums mt-1">
                    {activeReport.overallScore}/100
                  </span>
                </div>
              </div>
              <div className="space-y-1.5 min-w-0 flex-1">
                <p className="text-[11px] uppercase tracking-wider font-semibold text-[#7B736C]">
                  AI Grade Summary · {countArticleWords(selectedArticle)} words
                </p>
                <h3 className="font-serif text-xl font-semibold text-[#34312F]">
                  {selectedArticle.title}
                </h3>
                <p className="text-xs sm:text-sm text-[#4A4643] leading-relaxed">
                  {activeReport.executiveSummary}
                </p>
              </div>
            </div>
          </section>

          {/* 6-Category Breakdown Grid */}
          <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {activeReport.categories.map((cat) => {
              const tone = getScoreTone(cat.score);
              return (
                <div
                  key={cat.name}
                  className="bg-white border border-[#EAE1D8] rounded-xl p-5 flex flex-col gap-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <h4 className="text-xs font-semibold text-[#34312F] leading-snug">
                      {cat.name}
                    </h4>
                    <span className={`text-sm font-bold tabular-nums shrink-0 ${tone.text}`}>
                      {cat.score}
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-[#EFE8E1] overflow-hidden">
                    <div
                      className={`h-full transition-all ${tone.bar}`}
                      style={{ width: `${cat.score}%` }}
                    />
                  </div>
                  <p className="text-xs text-[#5E5751] leading-relaxed flex-1">{cat.finding}</p>
                </div>
              );
            })}
          </section>

          {/* Suggested Rewrite Card */}
          {(activeReport.improvedTitle || activeReport.improvedMetaDescription) && (
            <section className="bg-white border border-[#EAE1D8] rounded-xl p-6 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h3 className="font-serif text-lg font-semibold text-[#34312F]">
                    Recommended Title &amp; Meta Rewrite
                  </h3>
                  <p className="text-xs text-[#7B736C] mt-0.5">
                    Review the AI-polished snippet below and apply it straight to this post.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleApplySuggestedMeta}
                  disabled={applyingMeta}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#A56572] hover:bg-[#925562] text-white text-xs font-medium rounded-lg disabled:opacity-60 shrink-0 cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>{applyingMeta ? 'Applying...' : 'Apply to Post'}</span>
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                <div className="rounded-xl bg-[#FAF7F4] border border-[#EAE1D8] p-4 space-y-1.5">
                  <p className="text-[10px] uppercase tracking-wider font-semibold text-[#7B736C]">
                    Suggested SEO Title ({activeReport.improvedTitle.length} chars)
                  </p>
                  <p className="text-sm font-medium text-[#34312F]">
                    {activeReport.improvedTitle}
                  </p>
                  <p className="text-[11px] text-[#7B736C] pt-1">
                    Current: {selectedArticle.seoTitle || selectedArticle.title}
                  </p>
                </div>

                <div className="rounded-xl bg-[#FAF7F4] border border-[#EAE1D8] p-4 space-y-1.5">
                  <p className="text-[10px] uppercase tracking-wider font-semibold text-[#7B736C]">
                    Suggested Meta Description ({activeReport.improvedMetaDescription.length} chars)
                  </p>
                  <p className="text-xs leading-relaxed text-[#34312F]">
                    {activeReport.improvedMetaDescription}
                  </p>
                  <p className="text-[11px] text-[#7B736C] pt-1 line-clamp-2">
                    Current: {selectedArticle.metaDescription || 'None set'}
                  </p>
                </div>
              </div>
            </section>
          )}

          {/* Actionable Suggestions */}
          <section className="bg-white border border-[#EAE1D8] rounded-xl p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <h3 className="font-serif text-lg font-semibold text-[#34312F]">
                Actionable Improvement Plan ({filteredSuggestions.length})
              </h3>
              <select
                value={priorityFilter}
                onChange={(e) =>
                  setPriorityFilter(e.target.value as 'all' | 'high' | 'medium' | 'low')
                }
                aria-label="Filter suggestions by priority"
                className="px-3 py-1.5 bg-white border border-[#DFD5CA] rounded-lg text-xs"
              >
                <option value="all">All Priorities</option>
                <option value="high">High Priority</option>
                <option value="medium">Medium Priority</option>
                <option value="low">Low Priority</option>
              </select>
            </div>

            <div className="space-y-3">
              {filteredSuggestions.map((sug, idx) => (
                <div
                  key={`${sug.title}-${idx}`}
                  className="rounded-xl border border-[#EAE1D8] bg-[#FAF7F4]/60 p-4 space-y-1.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span
                        className={`px-2 py-0.5 rounded border text-[10px] uppercase font-semibold tracking-wider ${getPriorityTone(
                          sug.priority
                        )}`}
                      >
                        {sug.priority}
                      </span>
                      <h4 className="text-xs sm:text-sm font-semibold text-[#34312F]">
                        {sug.title}
                      </h4>
                    </div>
                    <span className="text-[11px] text-[#7B736C]">
                      {sug.category} · {sug.impact} impact
                    </span>
                  </div>
                  <p className="text-xs text-[#5E5751] leading-relaxed">{sug.action}</p>
                </div>
              ))}
              {filteredSuggestions.length === 0 && (
                <p className="text-xs text-[#7B736C] py-4 text-center">
                  No suggestions match the selected priority filter.
                </p>
              )}
            </div>
          </section>

          {/* Strengths + Missing Topics */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <section className="bg-white border border-[#EAE1D8] rounded-xl p-5 space-y-3">
              <div className="flex items-center gap-2 text-[#2D5F36]">
                <CheckCircle2 className="w-4 h-4" />
                <h3 className="font-serif text-base font-semibold text-[#34312F]">
                  What&apos;s Working Well
                </h3>
              </div>
              <ul className="space-y-2 text-xs text-[#4A4643]">
                {activeReport.strengths.map((s, i) => (
                  <li key={i} className="flex items-start gap-2">
                    <Check className="w-3.5 h-3.5 text-[#2D5F36] shrink-0 mt-0.5" />
                    <span>{s}</span>
                  </li>
                ))}
              </ul>
            </section>

            <section className="bg-white border border-[#EAE1D8] rounded-xl p-5 space-y-3">
              <div className="flex items-center gap-2 text-[#A56572]">
                <Lightbulb className="w-4 h-4" />
                <h3 className="font-serif text-base font-semibold text-[#34312F]">
                  Missing Subtopics &amp; Questions
                </h3>
              </div>
              {activeReport.missingTopics.length > 0 ? (
                <ul className="space-y-2 text-xs text-[#4A4643]">
                  {activeReport.missingTopics.map((topic, i) => (
                    <li key={i} className="flex items-start gap-2">
                      <AlertTriangle className="w-3.5 h-3.5 text-[#B38746] shrink-0 mt-0.5" />
                      <span>{topic}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-[#7B736C]">No major subtopic gaps flagged.</p>
              )}
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
