import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Image as ImageIcon,
  Loader2,
  Pencil,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Wand2,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import {
  applySeoAutoFixProposals,
  collectFlaggedReviewTargets,
  requestSeoAutoFixProposals,
  type FlaggedReviewIssueReason,
  type FlaggedReviewTarget,
  type SeoAutoFixProposal,
} from '../../lib/seoAutoFix';
import { buildResponsiveImageAttrs } from '../../lib/responsiveImages';
import type { Article, Category, GlobalSettingsData, Product } from '../../types/cms';

interface SeoBulkEditorTabProps {
  articles: Article[];
  globalSettings: GlobalSettingsData;
  products: Product[];
  categories: Category[];
  canEditGlobal: boolean;
  onRefresh: () => Promise<void>;
  onEditArticle: (articleId: string) => void;
}

type FieldFilter = 'all' | 'meta' | 'featured-alt' | 'inline-alt';

function reasonBadge(reason: FlaggedReviewIssueReason, currentLen: number): {
  label: string;
  tone: string;
} {
  switch (reason) {
    case 'missing_meta':
      return {
        label: 'Missing Meta',
        tone: 'bg-[#FDF2F2] text-[#9E3535] border-[#F1D5D5]',
      };
    case 'short_meta':
      return {
        label: `Short Meta (${currentLen}c)`,
        tone: 'bg-[#FFFBF2] text-[#6B4F1D] border-[#EAD7B1]',
      };
    case 'long_meta':
      return {
        label: `Long Meta (${currentLen}c)`,
        tone: 'bg-[#FFFBF2] text-[#6B4F1D] border-[#EAD7B1]',
      };
    case 'missing_featured_alt':
      return {
        label: 'Featured Alt',
        tone: 'bg-[#F4EEF2] text-[#7A3F4D] border-[#DEC9D2]',
      };
    case 'missing_inline_alt':
      return {
        label: 'Inline Image Alt',
        tone: 'bg-[#F4EEF2] text-[#7A3F4D] border-[#DEC9D2]',
      };
  }
}

function charCountTone(kind: 'meta_description' | 'alt_text', len: number): string {
  if (len === 0) return 'text-[#9A9189]';
  if (kind === 'meta_description') {
    if (len >= 120 && len <= 155) return 'text-[#2D5F36] font-semibold';
    if (len <= 165) return 'text-[#6B4F1D] font-medium';
    return 'text-[#9E3535] font-semibold';
  }
  if (len >= 45 && len <= 125) return 'text-[#2D5F36] font-semibold';
  if (len <= 150) return 'text-[#6B4F1D] font-medium';
  return 'text-[#9E3535] font-semibold';
}

export function SeoBulkEditorTab({
  articles,
  globalSettings,
  products,
  categories,
  canEditGlobal,
  onRefresh,
  onEditArticle,
}: SeoBulkEditorTabProps) {
  const { role } = useAuth();
  const canWrite = role === 'super_admin' || role === 'editor';

  const [reviewsOnly, setReviewsOnly] = useState(true);
  const [includeLengthWarnings, setIncludeLengthWarnings] = useState(true);
  const [includeDrafts, setIncludeDrafts] = useState(false);
  const [fieldFilter, setFieldFilter] = useState<FieldFilter>('all');
  const [search, setSearch] = useState('');

  // Editable draft values & selections keyed by target.id
  const [draftValues, setDraftValues] = useState<Record<string, string>>({});
  const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>({});

  const [generatingAll, setGeneratingAll] = useState(false);
  const [genProgress, setGenProgress] = useState<{ done: number; total: number } | null>(null);
  const [generatingRowId, setGeneratingRowId] = useState<string | null>(null);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const collected = useMemo(
    () =>
      collectFlaggedReviewTargets(articles, {
        reviewsOnly,
        includeLengthWarnings,
        includeDrafts,
      }),
    [articles, reviewsOnly, includeLengthWarnings, includeDrafts]
  );

  const visibleTargets = useMemo(() => {
    const q = search.trim().toLowerCase();
    return collected.targets.filter((t) => {
      if (fieldFilter === 'meta' && t.field !== 'article_meta_description') return false;
      if (fieldFilter === 'featured-alt' && t.field !== 'article_featured_alt') return false;
      if (fieldFilter === 'inline-alt' && t.field !== 'article_inline_alt') return false;
      if (!q) return true;
      return (
        t.entityLabel.toLowerCase().includes(q) ||
        t.article.title.toLowerCase().includes(q) ||
        (t.article.productName || '').toLowerCase().includes(q) ||
        t.article.slug.toLowerCase().includes(q)
      );
    });
  }, [collected.targets, fieldFilter, search]);

  const readyToApplyTargets = useMemo(
    () =>
      visibleTargets.filter(
        (t) => selectedIds[t.id] && (draftValues[t.id] || '').trim().length > 0
      ),
    [visibleTargets, selectedIds, draftValues]
  );

  const allVisibleSelectedWithDraft =
    visibleTargets.length > 0 &&
    visibleTargets.every((t) => selectedIds[t.id]);

  const generatedCount = useMemo(
    () => collected.targets.filter((t) => (draftValues[t.id] || '').trim().length > 0).length,
    [collected.targets, draftValues]
  );

  const handleToggleAllVisible = () => {
    const nextState = !allVisibleSelectedWithDraft;
    setSelectedIds((prev) => {
      const updated = { ...prev };
      for (const t of visibleTargets) {
        updated[t.id] = nextState;
      }
      return updated;
    });
  };

  const handleGenerateBulk = async (onlySelected = false) => {
    if (!canWrite) return;
    const pool = onlySelected
      ? visibleTargets.filter((t) => selectedIds[t.id])
      : visibleTargets;
    if (pool.length === 0) {
      setError('Select at least one flagged item to generate.');
      return;
    }

    setError(null);
    setNotice(null);
    setGeneratingAll(true);
    setGenProgress({ done: 0, total: pool.length });

    try {
      const proposals = await requestSeoAutoFixProposals(pool, (done, total) => {
        setGenProgress({ done, total });
      });

      setDraftValues((prev) => {
        const next = { ...prev };
        for (const p of proposals) {
          next[p.target.id] = p.suggestedText;
        }
        return next;
      });
      setSelectedIds((prev) => {
        const next = { ...prev };
        for (const p of proposals) {
          next[p.target.id] = true;
        }
        return next;
      });

      setNotice(
        `Generated ${proposals.length} AI suggestion${proposals.length === 1 ? '' : 's'}. Review or edit inline, then click Apply Selected.`
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to generate AI SEO copy right now.'
      );
    } finally {
      setGeneratingAll(false);
      setGenProgress(null);
    }
  };

  const handleGenerateSingle = async (target: FlaggedReviewTarget) => {
    if (!canWrite) return;
    setError(null);
    setNotice(null);
    setGeneratingRowId(target.id);
    try {
      const proposals = await requestSeoAutoFixProposals([target]);
      const hit = proposals[0];
      if (!hit) {
        setError('AI did not return text for this item. Please try again.');
        return;
      }
      setDraftValues((prev) => ({ ...prev, [target.id]: hit.suggestedText }));
      setSelectedIds((prev) => ({ ...prev, [target.id]: true }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate copy for this row.');
    } finally {
      setGeneratingRowId(null);
    }
  };

  const handleApplySelected = async () => {
    if (!canWrite || readyToApplyTargets.length === 0) return;
    setError(null);
    setNotice(null);
    setApplying(true);

    try {
      const proposals: SeoAutoFixProposal[] = readyToApplyTargets.map((target) => ({
        target,
        suggestedText: (draftValues[target.id] || '').trim(),
        selected: true,
      }));

      const result = await applySeoAutoFixProposals({
        proposals,
        globalSettings,
        articles,
        products,
        categories,
        canEditGlobal,
      });

      setDraftValues((prev) => {
        const next = { ...prev };
        for (const t of readyToApplyTargets) {
          delete next[t.id];
        }
        return next;
      });
      setSelectedIds((prev) => {
        const next = { ...prev };
        for (const t of readyToApplyTargets) {
          delete next[t.id];
        }
        return next;
      });

      await onRefresh();
      setNotice(
        `Saved ${result.appliedMeta} meta description${result.appliedMeta === 1 ? '' : 's'} and ${result.appliedAlt} alt text${result.appliedAlt === 1 ? '' : 's'} across ${result.updatedDocs} review article${result.updatedDocs === 1 ? '' : 's'}.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to apply selected SEO updates.');
    } finally {
      setApplying(false);
    }
  };

  const checkedVisibleCount = visibleTargets.filter((t) => selectedIds[t.id]).length;

  return (
    <section className="bg-white border border-[#EAE1D8] rounded-2xl overflow-hidden">
      {/* Header */}
      <div className="px-6 py-5 border-b border-[#F2EBE4] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Wand2 className="w-5 h-5 text-[#A56572]" />
            <h2 className="font-serif text-xl font-semibold text-[#34312F]">
              Bulk AI Meta &amp; Alt-Text Editor
            </h2>
          </div>
          <p className="text-xs text-[#6B645E]">
            Automatically generate, review inline, and save missing or flagged meta descriptions and image alt text across SoftLifePicks review articles in one pass.
          </p>
        </div>

        {canWrite && (
          <div className="flex flex-wrap items-center gap-2">
            {checkedVisibleCount > 0 && checkedVisibleCount < visibleTargets.length && (
              <button
                type="button"
                onClick={() => void handleGenerateBulk(true)}
                disabled={generatingAll || applying}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#A56572]/40 bg-[#A56572]/10 text-[#7A3F4D] text-xs font-medium hover:bg-[#A56572]/15 disabled:opacity-50 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Generate Selected ({checkedVisibleCount})</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => void handleGenerateBulk(false)}
              disabled={generatingAll || applying || visibleTargets.length === 0}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#34312F] text-white text-xs font-medium hover:bg-[#4A4643] disabled:opacity-50 cursor-pointer"
            >
              {generatingAll ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              <span>
                {generatingAll && genProgress
                  ? `Generating ${genProgress.done}/${genProgress.total}…`
                  : `Generate All (${visibleTargets.length})`}
              </span>
            </button>

            <button
              type="button"
              onClick={() => void handleApplySelected()}
              disabled={applying || generatingAll || readyToApplyTargets.length === 0}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#2D5F36] text-white text-xs font-medium hover:bg-[#234B2A] disabled:opacity-45 cursor-pointer"
            >
              {applying ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <CheckCircle2 className="w-3.5 h-3.5" />
              )}
              <span>
                {applying
                  ? 'Saving…'
                  : `Apply Selected (${readyToApplyTargets.length})`}
              </span>
            </button>
          </div>
        )}
      </div>

      {/* Progress Bar */}
      {generatingAll && genProgress && (
        <div className="px-6 pt-3">
          <div className="w-full h-1.5 rounded-full bg-[#EFE8E1] overflow-hidden">
            <div
              className="h-full bg-[#A56572] transition-all duration-300"
              style={{
                width: `${Math.round((genProgress.done / Math.max(1, genProgress.total)) * 100)}%`,
              }}
            />
          </div>
        </div>
      )}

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

      <div className="p-6 space-y-5">
        {/* KPI Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="rounded-xl bg-[#FAF7F4] border border-[#EAE1D8] px-4 py-3">
            <p className="text-[11px] font-medium uppercase tracking-wide text-[#8A8078]">
              Flagged Articles
            </p>
            <p className="font-serif text-2xl font-semibold text-[#34312F] tabular-nums mt-0.5">
              {collected.counts.articles}
            </p>
          </div>
          <div className="rounded-xl bg-[#FDF2F2] border border-[#F1D5D5] px-4 py-3">
            <p className="text-[11px] font-medium uppercase tracking-wide text-[#9E3535]">
              Missing Meta
            </p>
            <p className="font-serif text-2xl font-semibold text-[#9E3535] tabular-nums mt-0.5">
              {collected.counts.metaMissing}
            </p>
          </div>
          <div className="rounded-xl bg-[#FFFBF2] border border-[#EAD7B1] px-4 py-3">
            <p className="text-[11px] font-medium uppercase tracking-wide text-[#6B4F1D]">
              Short / Long Meta
            </p>
            <p className="font-serif text-2xl font-semibold text-[#6B4F1D] tabular-nums mt-0.5">
              {collected.counts.metaLength}
            </p>
          </div>
          <div className="rounded-xl bg-[#F4EEF2] border border-[#DEC9D2] px-4 py-3">
            <p className="text-[11px] font-medium uppercase tracking-wide text-[#7A3F4D]">
              Missing Alt Text
            </p>
            <p className="font-serif text-2xl font-semibold text-[#7A3F4D] tabular-nums mt-0.5">
              {collected.counts.featuredAlt + collected.counts.inlineAlt}
            </p>
          </div>
          <div className="rounded-xl bg-[#F4F8F4] border border-[#D4E4D4] px-4 py-3">
            <p className="text-[11px] font-medium uppercase tracking-wide text-[#4C6B50]">
              Drafted / Ready
            </p>
            <p className="font-serif text-2xl font-semibold text-[#2D5F36] tabular-nums mt-0.5">
              {generatedCount}
            </p>
          </div>
        </div>

        {/* Filters & Scope Controls */}
        <div className="flex flex-col gap-3">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-3.5 h-3.5 text-[#8A8078] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search flagged review title, product, or slug..."
                className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-[#DFD5CA] bg-[#FAF7F4] text-xs text-[#34312F] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#A56572]/30"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'all', label: `All (${collected.targets.length})` },
                  {
                    id: 'meta',
                    label: `Meta (${collected.counts.metaMissing + collected.counts.metaLength})`,
                  },
                  {
                    id: 'featured-alt',
                    label: `Featured Alt (${collected.counts.featuredAlt})`,
                  },
                  {
                    id: 'inline-alt',
                    label: `Inline Alt (${collected.counts.inlineAlt})`,
                  },
                ] as Array<{ id: FieldFilter; label: string }>
              ).map((pill) => (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setFieldFilter(pill.id)}
                  className={`px-2.5 py-1 rounded-md border text-[11px] font-medium cursor-pointer transition-colors ${
                    fieldFilter === pill.id
                      ? 'bg-[#34312F] text-white border-[#34312F]'
                      : 'bg-white text-[#5E5751] border-[#DFD5CA] hover:border-[#C9A98F]'
                  }`}
                >
                  {pill.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-[#EAE1D8] bg-[#FAF7F4] text-[#5E5751] cursor-pointer">
              <input
                type="checkbox"
                checked={reviewsOnly}
                onChange={(e) => setReviewsOnly(e.target.checked)}
                className="accent-[#A56572]"
              />
              <span>Review articles only</span>
            </label>
            <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-[#EAE1D8] bg-[#FAF7F4] text-[#5E5751] cursor-pointer">
              <input
                type="checkbox"
                checked={includeLengthWarnings}
                onChange={(e) => setIncludeLengthWarnings(e.target.checked)}
                className="accent-[#A56572]"
              />
              <span>Include short/long meta (&lt;110 or &gt;160 chars)</span>
            </label>
            <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-[#EAE1D8] bg-[#FAF7F4] text-[#5E5751] cursor-pointer">
              <input
                type="checkbox"
                checked={includeDrafts}
                onChange={(e) => setIncludeDrafts(e.target.checked)}
                className="accent-[#A56572]"
              />
              <span>Include drafts</span>
            </label>
          </div>
        </div>

        {/* Bulk Editor Table */}
        {collected.targets.length === 0 ? (
          <div className="rounded-xl border border-[#D4E4D4] bg-[#F4F8F4] px-6 py-12 text-center space-y-2">
            <CheckCircle2 className="w-8 h-8 text-[#2D5F36] mx-auto" />
            <p className="font-serif text-lg font-semibold text-[#2D5F36]">
              Every flagged review article is optimized
            </p>
            <p className="text-xs text-[#4C6B50] max-w-md mx-auto">
              All matching {reviewsOnly ? 'review articles' : 'articles'} have meta descriptions within the ideal range and explicit alt text on featured and inline images.
            </p>
          </div>
        ) : visibleTargets.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#DFD5CA] bg-[#FAF7F4] px-6 py-8 text-center text-xs text-[#6B645E]">
            No flagged fields match your current search or filter.
          </div>
        ) : (
          <div className="border border-[#EAE1D8] rounded-xl overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-[#FAF7F4] text-[#6B645E] border-b border-[#EAE1D8] uppercase tracking-wider text-[10.5px]">
                <tr>
                  <th className="py-2.5 px-3 w-10">
                    <input
                      type="checkbox"
                      aria-label="Select all visible flagged items"
                      checked={allVisibleSelectedWithDraft}
                      onChange={handleToggleAllVisible}
                      className="accent-[#34312F] cursor-pointer"
                    />
                  </th>
                  <th className="py-2.5 px-3 font-medium">Review Article &amp; Flag</th>
                  <th className="py-2.5 px-3 font-medium">Current / Context</th>
                  <th className="py-2.5 px-3 font-medium min-w-[300px]">
                    AI Generated Copy (Editable)
                  </th>
                  {canWrite && <th className="py-2.5 px-3 text-right font-medium">Row</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F2EBE4]">
                {visibleTargets.map((target) => {
                  const badge = reasonBadge(target.reason, target.currentValue.length);
                  const draft = draftValues[target.id] ?? '';
                  const isChecked = Boolean(selectedIds[target.id]);
                  const isGeneratingThis = generatingRowId === target.id;
                  const idealLabel =
                    target.kind === 'meta_description' ? '120–155 ideal' : '45–125 ideal';

                  return (
                    <tr
                      key={target.id}
                      className={`align-top transition-colors ${
                        isChecked && draft ? 'bg-[#F4F8F4]/40' : 'hover:bg-[#FCF9F6]'
                      }`}
                    >
                      <td className="py-3 px-3">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={(e) =>
                            setSelectedIds((prev) => ({
                              ...prev,
                              [target.id]: e.target.checked,
                            }))
                          }
                          aria-label={`Select ${target.entityLabel}`}
                          className="accent-[#34312F] cursor-pointer mt-1"
                        />
                      </td>

                      <td className="py-3 px-3 max-w-[230px]">
                        <div className="space-y-1.5">
                          <p className="font-semibold text-[#34312F] line-clamp-2">
                            {target.article.title}
                          </p>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`inline-block px-1.5 py-0.5 rounded border text-[10px] font-semibold ${badge.tone}`}
                            >
                              {badge.label}
                            </span>
                            {target.article.status !== 'published' && (
                              <span className="px-1.5 py-0.5 rounded bg-[#FAF7F4] border border-[#DFD5CA] text-[10px] text-[#6B645E] capitalize">
                                {target.article.status}
                              </span>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => onEditArticle(target.article.id)}
                            className="inline-flex items-center gap-1 text-[10.5px] text-[#A56572] hover:underline cursor-pointer"
                          >
                            <Pencil className="w-2.5 h-2.5" />
                            <span>Open editor</span>
                          </button>
                        </div>
                      </td>

                      <td className="py-3 px-3 max-w-[220px]">
                        {target.kind === 'alt_text' ? (
                          <div className="flex items-start gap-2">
                            {target.previewImageUrl ? (() => {
                              const imgAttrs = buildResponsiveImageAttrs(target.previewImageUrl, '48px', [96, 192]);
                              return (
                                <img
                                  src={imgAttrs.src}
                                  srcSet={imgAttrs.srcSet}
                                  sizes={imgAttrs.sizes}
                                  alt=""
                                  loading="lazy"
                                  decoding="async"
                                  className="w-12 h-12 rounded-lg object-cover border border-[#EAE1D8] shrink-0 bg-[#FAF7F4]"
                                />
                              );
                            })() : (
                              <div className="w-12 h-12 rounded-lg border border-[#EAE1D8] bg-[#FAF7F4] flex items-center justify-center shrink-0">
                                <ImageIcon className="w-4 h-4 text-[#9A9189]" />
                              </div>
                            )}
                            <div className="min-w-0 space-y-0.5">
                              <p className="text-[11px] font-medium text-[#5E5751]">
                                {target.field === 'article_inline_alt'
                                  ? `Inline image #${(target.inlineImgIndex ?? 0) + 1}`
                                  : 'Featured image'}
                              </p>
                              <p className="text-[10.5px] text-[#8A8078] line-clamp-2">
                                {target.imageHint || 'No filename hint'}
                              </p>
                            </div>
                          </div>
                        ) : target.currentValue ? (
                          <p className="text-[11px] text-[#6B645E] line-clamp-3 leading-relaxed">
                            {target.currentValue}
                          </p>
                        ) : (
                          <span className="text-[11px] italic text-[#9A9189]">
                            No meta description set
                          </span>
                        )}
                      </td>

                      <td className="py-3 px-3">
                        <div className="space-y-1">
                          <textarea
                            rows={target.kind === 'meta_description' ? 3 : 2}
                            value={draft}
                            disabled={!canWrite}
                            onChange={(e) => {
                              const val = e.target.value;
                              setDraftValues((prev) => ({ ...prev, [target.id]: val }));
                              if (val.trim()) {
                                setSelectedIds((prev) => ({ ...prev, [target.id]: true }));
                              }
                            }}
                            placeholder={
                              target.kind === 'meta_description'
                                ? 'Click Generate to draft a 125–155 character meta description...'
                                : 'Click Generate to draft concise accessible alt text...'
                            }
                            className="w-full px-2.5 py-1.5 rounded-lg border border-[#DFD5CA] bg-white text-xs text-[#34312F] leading-relaxed focus:outline-none focus:ring-2 focus:ring-[#A56572]/30 resize-y"
                          />
                          <div className="flex items-center justify-between text-[10.5px] tabular-nums">
                            <span className={charCountTone(target.kind, draft.trim().length)}>
                              {draft.trim().length} chars
                            </span>
                            <span className="text-[#8A8078]">{idealLabel}</span>
                          </div>
                        </div>
                      </td>

                      {canWrite && (
                        <td className="py-3 px-3 text-right whitespace-nowrap">
                          <div className="inline-flex flex-col items-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => void handleGenerateSingle(target)}
                              disabled={isGeneratingThis || generatingAll || applying}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[#DFD5CA] bg-white text-[11px] font-medium text-[#34312F] hover:border-[#A56572] hover:text-[#7A3F4D] disabled:opacity-45 cursor-pointer"
                            >
                              {isGeneratingThis ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <RefreshCw className="w-3 h-3" />
                              )}
                              <span>{draft ? 'Regen' : 'Generate'}</span>
                            </button>
                            {draft && (
                              <button
                                type="button"
                                onClick={() => {
                                  setDraftValues((prev) => {
                                    const next = { ...prev };
                                    delete next[target.id];
                                    return next;
                                  });
                                  setSelectedIds((prev) => ({
                                    ...prev,
                                    [target.id]: false,
                                  }));
                                }}
                                className="inline-flex items-center gap-1 text-[10.5px] text-[#8A8078] hover:text-[#9E3535] cursor-pointer"
                              >
                                <Trash2 className="w-2.5 h-2.5" />
                                <span>Clear</span>
                              </button>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
