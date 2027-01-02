import { useEffect, useMemo, useState } from 'react';
import { buildResponsiveImageAttrs } from '../../lib/responsiveImages';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Code2,
  Copy,
  Download,
  ExternalLink,
  FlaskConical,
  Loader2,
  Monitor,
  Pencil,
  RotateCcw,
  Search,
  Smartphone,
  Sparkles,
  Star,
  ThumbsDown,
  ThumbsUp,
  Undo2,
  Wand2,
  X,
  XCircle,
} from 'lucide-react';
import { isProductReviewArticle } from '../../lib/articleKind';
import { validateArticleSchema } from '../../lib/seoAdvancedTools';
import {
  applyQuickFixToJsonLd,
  buildReviewSchemaPreset,
  generateAiReviewSchema,
  inspectJsonLdForReview,
  type AiSchemaGenerationMode,
  type QuickFixId,
  type ReviewSchemaPresetKind,
} from '../../lib/seoReviewSchemaTester';
import type { Article, GlobalSettingsData, Product } from '../../types/cms';

interface SeoReviewSchemaTesterProps {
  articles: Article[];
  products: Product[];
  globalSettings: GlobalSettingsData;
  onEditArticle?: (articleId: string) => void;
}

type CheckFilter = 'all' | 'issues' | 'pass';

export function SeoReviewSchemaTester({
  articles,
  products,
  globalSettings,
  onEditArticle,
}: SeoReviewSchemaTesterProps) {
  const [reviewsOnly, setReviewsOnly] = useState(true);
  const [articleSearch, setArticleSearch] = useState('');
  const [previewDevice, setPreviewDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [checkFilter, setCheckFilter] = useState<CheckFilter>('all');
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(0);
  const [copiedMode, setCopiedMode] = useState<'json' | 'script' | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [aiLoadingMode, setAiLoadingMode] = useState<AiSchemaGenerationMode | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [previousJsonBeforeAi, setPreviousJsonBeforeAi] = useState<string | null>(null);
  const [aiResult, setAiResult] = useState<{
    mode: AiSchemaGenerationMode;
    beforeScore: number;
    afterScore: number;
    filledFields: string[];
    notes: string[];
  } | null>(null);

  const reviewArticles = useMemo(
    () => articles.filter((a) => isProductReviewArticle(a)),
    [articles]
  );

  const candidateArticles = useMemo(() => {
    const base = reviewsOnly && reviewArticles.length > 0 ? reviewArticles : articles;
    const q = articleSearch.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (a) =>
        a.title.toLowerCase().includes(q) ||
        (a.productName || '').toLowerCase().includes(q) ||
        a.slug.toLowerCase().includes(q)
    );
  }, [articles, reviewArticles, reviewsOnly, articleSearch]);

  const [selectedId, setSelectedId] = useState<string>(
    reviewArticles[0]?.id || articles[0]?.id || ''
  );

  const selectedArticle = useMemo(() => {
    const direct = candidateArticles.find((a) => a.id === selectedId);
    if (direct) return direct;
    const fallback = articles.find((a) => a.id === selectedId);
    if (fallback && !reviewsOnly) return fallback;
    return candidateArticles[0] || reviewArticles[0] || articles[0] || null;
  }, [candidateArticles, articles, reviewArticles, selectedId, reviewsOnly]);

  const linkedProduct = useMemo(() => {
    if (!selectedArticle) return undefined;
    return products.find(
      (p) => p.id === selectedArticle.productId || p.relatedArticleSlug === selectedArticle.slug
    );
  }, [products, selectedArticle]);

  const generatedPayload = useMemo(() => {
    if (!selectedArticle) return { json: '', canonicalUrl: 'https://softlifepicks.com' };
    const validated = validateArticleSchema(selectedArticle, linkedProduct, globalSettings);
    return {
      json: JSON.stringify(validated.jsonLd, null, 2),
      canonicalUrl: validated.canonicalUrl,
    };
  }, [selectedArticle, linkedProduct, globalSettings]);

  const [editorJson, setEditorJson] = useState<string>('');
  const [loadedKey, setLoadedKey] = useState<string>('');

  // Auto-load generated JSON-LD whenever user switches the selected article
  useEffect(() => {
    const nextKey = selectedArticle ? `${selectedArticle.id}:${generatedPayload.json.length}` : '';
    if (!selectedArticle) return;
    if (loadedKey === '' || loadedKey.split(':')[0] !== selectedArticle.id) {
      setEditorJson(generatedPayload.json);
      setLoadedKey(nextKey);
      setOpenFaqIdx(0);
      setAiError(null);
      setAiResult(null);
      setPreviousJsonBeforeAi(null);
    }
  }, [selectedArticle, generatedPayload.json, loadedKey]);

  const isModified = useMemo(
    () => editorJson.trim() !== generatedPayload.json.trim() && editorJson.trim() !== '',
    [editorJson, generatedPayload.json]
  );

  const report = useMemo(() => inspectJsonLdForReview(editorJson), [editorJson]);

  const visibleChecks = useMemo(() => {
    if (checkFilter === 'issues') return report.checks.filter((c) => c.severity !== 'pass');
    if (checkFilter === 'pass') return report.checks.filter((c) => c.severity === 'pass');
    return report.checks;
  }, [report.checks, checkFilter]);

  const flashNotice = (msg: string) => {
    setActionNotice(msg);
    setTimeout(() => {
      setActionNotice((cur) => (cur === msg ? null : cur));
    }, 2600);
  };

  const handleResetToArticle = () => {
    setEditorJson(generatedPayload.json);
    setOpenFaqIdx(0);
    setAiError(null);
    setAiResult(null);
    setPreviousJsonBeforeAi(null);
    flashNotice('Reset editor to the selected article’s live JSON-LD.');
  };

  const handleGenerateWithAi = async (mode: AiSchemaGenerationMode) => {
    if (aiLoadingMode) return;
    if (!editorJson.trim() && !selectedArticle) {
      setAiError('Select an article or paste partial JSON-LD markup first.');
      return;
    }

    const beforeJson = editorJson;
    const beforeReport = inspectJsonLdForReview(beforeJson);
    setAiLoadingMode(mode);
    setAiError(null);

    try {
      const result = await generateAiReviewSchema({
        currentJsonLd: beforeJson,
        article: selectedArticle,
        product: linkedProduct,
        globalSettings,
        missingChecks: beforeReport.checks,
        mode,
      });

      const afterReport = inspectJsonLdForReview(result.jsonLdString);
      setPreviousJsonBeforeAi(beforeJson);
      setEditorJson(result.jsonLdString);
      setOpenFaqIdx(0);
      setAiResult({
        mode,
        beforeScore: beforeReport.validSyntax ? beforeReport.score : 0,
        afterScore: afterReport.score,
        filledFields: result.filledFields,
        notes: result.notes,
      });
      flashNotice(
        mode === 'full-regenerate'
          ? 'Regenerated full JSON-LD review schema.'
          : 'Auto-completed missing review schema fields.'
      );
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Could not generate JSON-LD schema. Please try again.';
      setAiError(message);
    } finally {
      setAiLoadingMode(null);
    }
  };

  const handleUndoAi = () => {
    if (previousJsonBeforeAi === null) return;
    setEditorJson(previousJsonBeforeAi);
    setPreviousJsonBeforeAi(null);
    setAiResult(null);
    setAiError(null);
    flashNotice('Restored previous JSON-LD markup.');
  };

  const handleLoadPreset = (kind: ReviewSchemaPresetKind) => {
    setEditorJson(buildReviewSchemaPreset(kind));
    setOpenFaqIdx(0);
    flashNotice(
      kind === 'minimal'
        ? 'Loaded minimal Product + Review template.'
        : kind === 'review-with-offers'
        ? 'Loaded full Review + Offer template.'
        : 'Loaded full Product Review template.'
    );
  };

  const handleQuickFix = (fixId: QuickFixId, label?: string) => {
    const updated = applyQuickFixToJsonLd(editorJson, fixId);
    setEditorJson(updated);
    flashNotice(label ? `Applied quick fix: ${label}.` : 'Applied quick fix.');
  };

  const handleFormat = () => {
    if (!report.validSyntax) return;
    setEditorJson(applyQuickFixToJsonLd(editorJson, 'prettify'));
    flashNotice('Formatted JSON-LD.');
  };

  const handleCopy = async (kind: 'json' | 'script') => {
    const trimmed = editorJson.trim();
    if (!trimmed) return;
    const text =
      kind === 'script'
        ? `<script type="application/ld+json">\n${trimmed}\n</script>`
        : trimmed;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedMode(kind);
      setTimeout(() => setCopiedMode(null), 1800);
    } catch {
      setCopiedMode(null);
    }
  };

  const handleDownload = () => {
    if (!editorJson.trim()) return;
    const blob = new Blob([editorJson], { type: 'application/ld+json;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${selectedArticle?.slug || 'review-schema'}-jsonld.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const testUrl = report.preview?.url || generatedPayload.canonicalUrl;

  const scoreTone =
    !report.validSyntax || report.errorCount > 0
      ? 'bg-[#FDF2F2] text-[#9E3535] border-[#F1D5D5]'
      : report.score >= 85
      ? 'bg-[#F2F8F3] text-[#2D5F36] border-[#BFD8C4]'
      : 'bg-[#FFFBF2] text-[#6B4F1D] border-[#EAD7B1]';

  const breadcrumbDisplay = (() => {
    if (report.preview?.breadcrumbs && report.preview.breadcrumbs.length > 0) {
      return report.preview.breadcrumbs.join(' › ');
    }
    if (report.preview?.url) {
      try {
        const parsed = new URL(report.preview.url);
        const parts = parsed.pathname.split('/').filter(Boolean);
        return [parsed.origin, ...parts].join(' › ');
      } catch {
        return report.preview.url;
      }
    }
    return 'https://softlifepicks.com';
  })();

  return (
    <section
      id="seo-review-schema-tester"
      className="bg-white border border-[#EAE1D8] rounded-2xl overflow-hidden"
    >
      {/* Header */}
      <div className="px-6 py-5 border-b border-[#F2EBE4] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <FlaskConical className="w-5 h-5 text-[#A56572]" />
            <h2 className="font-serif text-xl font-semibold text-[#34312F]">
              Interactive Review Schema Tester
            </h2>
          </div>
          <p className="text-xs text-[#6B645E]">
            Edit, test, and verify JSON-LD structured data for review articles with live Google rich result previews and one-click fixes.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold tabular-nums ${scoreTone}`}
          >
            {report.validSyntax && report.errorCount === 0 ? (
              <CheckCircle2 className="w-3.5 h-3.5" />
            ) : (
              <XCircle className="w-3.5 h-3.5" />
            )}
            <span>
              {editorJson.trim()
                ? report.validSyntax
                  ? `Schema Score: ${report.score}/100`
                  : 'Invalid JSON'
                : 'Ready to test'}
            </span>
          </span>

          {report.validSyntax && (
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-[#EAE1D8] bg-[#FAF7F4] text-[11px] font-medium tabular-nums">
              <span className="text-[#2D5F36]">{report.passCount} pass</span>
              <span className="text-[#DFD5CA]">·</span>
              <span className="text-[#6B4F1D]">{report.warnCount} warn</span>
              <span className="text-[#DFD5CA]">·</span>
              <span className="text-[#9E3535]">{report.errorCount} error</span>
            </div>
          )}

          {selectedArticle && onEditArticle && (
            <button
              type="button"
              onClick={() => onEditArticle(selectedArticle.id)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#DFD5CA] bg-white text-xs font-medium text-[#34312F] hover:bg-[#FAF7F4] cursor-pointer"
            >
              <Pencil className="w-3.5 h-3.5 text-[#A56572]" />
              <span>Edit Article</span>
            </button>
          )}
        </div>
      </div>

      {/* Article Selector & Preset Toolbar */}
      <div className="px-6 py-4 bg-[#FAF7F4]/70 border-b border-[#F2EBE4] space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center gap-3">
          <div className="relative flex-1 min-w-0">
            <Search className="w-3.5 h-3.5 text-[#8A8078] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={articleSearch}
              onChange={(e) => setArticleSearch(e.target.value)}
              placeholder="Filter review articles by title or product..."
              aria-label="Filter review articles"
              className="w-full pl-8 pr-3 py-2 bg-white border border-[#DFD5CA] rounded-lg text-xs text-[#34312F] placeholder:text-[#9A9189] focus:outline-none focus:ring-2 focus:ring-[#A56572]/30"
            />
          </div>

          <select
            value={selectedArticle?.id || ''}
            onChange={(e) => setSelectedId(e.target.value)}
            aria-label="Select review article to test"
            className="lg:w-[340px] px-3 py-2 bg-white border border-[#DFD5CA] rounded-lg text-xs text-[#34312F]"
          >
            {candidateArticles.length === 0 ? (
              <option value="">No matching articles</option>
            ) : (
              candidateArticles.map((art) => {
                const rating = Number(art.productRating || 0);
                return (
                  <option key={art.id} value={art.id}>
                    {rating > 0 ? `★ ${rating.toFixed(1)} · ` : ''}
                    [{art.status}] {art.title}
                  </option>
                );
              })
            )}
          </select>

          <button
            type="button"
            onClick={() => setReviewsOnly((prev) => !prev)}
            className={`px-3 py-2 rounded-lg border text-xs font-medium shrink-0 cursor-pointer transition-colors ${
              reviewsOnly
                ? 'bg-[#A56572]/10 border-[#A56572]/40 text-[#7A3F4D]'
                : 'bg-white border-[#DFD5CA] text-[#5E5751] hover:text-[#34312F]'
            }`}
          >
            Reviews Only ({reviewArticles.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-[#7B736C] mr-1">Starter templates:</span>
            <button
              type="button"
              onClick={() => handleLoadPreset('product-review-full')}
              className="px-2.5 py-1 rounded-md border border-[#DFD5CA] bg-white text-[11px] font-medium text-[#34312F] hover:border-[#C9A98F] cursor-pointer"
            >
              Full Review
            </button>
            <button
              type="button"
              onClick={() => handleLoadPreset('review-with-offers')}
              className="px-2.5 py-1 rounded-md border border-[#DFD5CA] bg-white text-[11px] font-medium text-[#34312F] hover:border-[#C9A98F] cursor-pointer"
            >
              Review + Offer
            </button>
            <button
              type="button"
              onClick={() => handleLoadPreset('minimal')}
              className="px-2.5 py-1 rounded-md border border-[#DFD5CA] bg-white text-[11px] font-medium text-[#34312F] hover:border-[#C9A98F] cursor-pointer"
            >
              Minimal
            </button>
          </div>

          {actionNotice && (
            <span className="text-[11px] font-medium text-[#2D5F36]">{actionNotice}</span>
          )}
        </div>

        {/* AI Schema Generator Bar */}
        <div className="pt-2.5 border-t border-[#EAE1D8] flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
          <div className="flex items-start sm:items-center gap-2 min-w-0">
            <Sparkles className="w-4 h-4 text-[#A56572] shrink-0 mt-0.5 sm:mt-0" />
            <p className="text-[11px] text-[#5E5751] leading-snug">
              <span className="font-semibold text-[#34312F]">AI Schema Generator:</span>{' '}
              Auto-completes missing review fields using only your real article &amp; product details (never invents prices or ratings).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {previousJsonBeforeAi !== null && (
              <button
                type="button"
                onClick={handleUndoAi}
                disabled={Boolean(aiLoadingMode)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#DFD5CA] bg-white text-[11px] font-medium text-[#34312F] hover:bg-[#FAF7F4] disabled:opacity-50 cursor-pointer"
              >
                <Undo2 className="w-3.5 h-3.5" />
                <span>Undo AI</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => handleGenerateWithAi('full-regenerate')}
              disabled={Boolean(aiLoadingMode) || (!selectedArticle && !editorJson.trim())}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#DFD5CA] bg-white text-xs font-medium text-[#34312F] hover:border-[#A56572] hover:text-[#7A3F4D] disabled:opacity-50 cursor-pointer"
            >
              {aiLoadingMode === 'full-regenerate' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#A56572]" />
              ) : (
                <Wand2 className="w-3.5 h-3.5 text-[#A56572]" />
              )}
              <span>
                {aiLoadingMode === 'full-regenerate' ? 'Regenerating...' : 'Regenerate Full'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => handleGenerateWithAi('complete-missing')}
              disabled={Boolean(aiLoadingMode) || (!selectedArticle && !editorJson.trim())}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#A56572] text-white text-xs font-medium hover:bg-[#8E5360] disabled:opacity-50 cursor-pointer transition-colors"
            >
              {aiLoadingMode === 'complete-missing' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              <span>
                {aiLoadingMode === 'complete-missing'
                  ? 'Completing...'
                  : report.warnCount + report.errorCount > 0
                  ? `AI Auto-Complete (${report.warnCount + report.errorCount})`
                  : 'AI Auto-Complete'}
              </span>
            </button>
          </div>
        </div>

        {/* AI Error Banner */}
        {aiError && (
          <div className="rounded-xl border border-[#F1D5D5] bg-[#FDF2F2] px-3.5 py-2.5 flex items-start justify-between gap-3 text-xs text-[#9E3535]">
            <div className="flex items-start gap-2 min-w-0">
              <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="leading-snug">{aiError}</span>
            </div>
            <button
              type="button"
              onClick={() => setAiError(null)}
              aria-label="Dismiss AI schema error"
              className="p-0.5 rounded hover:bg-[#F5DFDF] cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* AI Generation Summary Banner */}
        {aiResult && (
          <div className="rounded-xl border border-[#BFD8C4] bg-[#F2F8F3] px-4 py-3 space-y-2 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-[#2D5F36] shrink-0" />
                <span className="font-semibold text-[#234A2B]">
                  {aiResult.mode === 'full-regenerate'
                    ? 'Full review schema generated'
                    : 'Missing schema fields auto-completed'}
                </span>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white border border-[#BFD8C4] text-[11px] font-semibold text-[#2D5F36] tabular-nums">
                  {aiResult.beforeScore} → {aiResult.afterScore}
                  {aiResult.afterScore - aiResult.beforeScore !== 0 && (
                    <span className="opacity-80">
                      ({aiResult.afterScore - aiResult.beforeScore > 0 ? '+' : ''}
                      {aiResult.afterScore - aiResult.beforeScore})
                    </span>
                  )}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setAiResult(null)}
                aria-label="Dismiss AI summary"
                className="p-0.5 rounded text-[#2D5F36] hover:bg-[#E1EFE4] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            {aiResult.filledFields.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                {aiResult.filledFields.map((field, idx) => (
                  <span
                    key={`${field}-${idx}`}
                    className="px-2 py-0.5 rounded bg-white border border-[#D4E4D4] text-[10.5px] font-medium text-[#2D5F36]"
                  >
                    {field}
                  </span>
                ))}
              </div>
            )}

            {aiResult.notes.length > 0 && (
              <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-[#355E3C]">
                {aiResult.notes.map((note, idx) => (
                  <li key={idx}>{note}</li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>

      {/* Main Interactive Split Workbench */}
      <div className="p-6 grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* LEFT PANE: Editable JSON-LD Workbench */}
        <div className="xl:col-span-5 flex flex-col space-y-2.5 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Code2 className="w-4 h-4 text-[#A56572]" />
              <span className="text-xs font-semibold text-[#34312F]">Live JSON-LD Editor</span>
              {isModified && (
                <span className="text-[10px] font-medium px-2 py-0.5 rounded bg-[#FFFBF2] border border-[#EAD7B1] text-[#6B4F1D]">
                  Modified
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {isModified && selectedArticle && (
                <button
                  type="button"
                  onClick={handleResetToArticle}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[#DFD5CA] bg-white text-[11px] text-[#34312F] hover:bg-[#FAF7F4] cursor-pointer"
                  title="Restore this article's live generated schema"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Reset</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleFormat}
                disabled={!report.validSyntax}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[#DFD5CA] bg-white text-[11px] text-[#34312F] hover:bg-[#FAF7F4] disabled:opacity-40 cursor-pointer"
                title="Format JSON-LD"
              >
                <Sparkles className="w-3 h-3" />
                <span>Format</span>
              </button>
              <button
                type="button"
                onClick={() => handleCopy('json')}
                disabled={!editorJson.trim()}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[#DFD5CA] bg-white text-[11px] text-[#34312F] hover:bg-[#FAF7F4] disabled:opacity-40 cursor-pointer"
              >
                {copiedMode === 'json' ? (
                  <Check className="w-3 h-3 text-[#2D5F36]" />
                ) : (
                  <Copy className="w-3 h-3" />
                )}
                <span>{copiedMode === 'json' ? 'Copied' : 'JSON'}</span>
              </button>
              <button
                type="button"
                onClick={() => handleCopy('script')}
                disabled={!editorJson.trim()}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[#DFD5CA] bg-white text-[11px] text-[#34312F] hover:bg-[#FAF7F4] disabled:opacity-40 cursor-pointer"
              >
                {copiedMode === 'script' ? (
                  <Check className="w-3 h-3 text-[#2D5F36]" />
                ) : (
                  <Code2 className="w-3 h-3" />
                )}
                <span>{copiedMode === 'script' ? 'Copied' : 'Script'}</span>
              </button>
              <button
                type="button"
                onClick={handleDownload}
                disabled={!editorJson.trim()}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[#DFD5CA] bg-white text-[11px] text-[#34312F] hover:bg-[#FAF7F4] disabled:opacity-40 cursor-pointer"
                title="Download JSON-LD file"
              >
                <Download className="w-3 h-3" />
              </button>
            </div>
          </div>

          <textarea
            value={editorJson}
            onChange={(e) => setEditorJson(e.target.value)}
            spellCheck={false}
            aria-label="Interactive JSON-LD structured data editor"
            placeholder='Paste JSON-LD or a <script type="application/ld+json"> snippet here to verify...'
            className="w-full min-h-[500px] flex-1 rounded-xl bg-[#23201E] text-[#F5EFE9] p-4 text-[11.5px] font-mono leading-relaxed border border-[#3A3532] focus:outline-none focus:ring-2 focus:ring-[#A56572] resize-y"
          />

          {/* Live Editor Status Bar */}
          <div
            className={`rounded-lg border px-3 py-2 text-[11px] flex flex-wrap items-center justify-between gap-2 ${
              !editorJson.trim()
                ? 'bg-[#FAF7F4] border-[#EAE1D8] text-[#6B645E]'
                : report.validSyntax
                ? 'bg-[#F4F8F4] border-[#D4E4D4] text-[#2D5F36]'
                : 'bg-[#FDF2F2] border-[#F1D5D5] text-[#9E3535]'
            }`}
          >
            <span className="font-medium truncate">
              {!editorJson.trim()
                ? 'Paste markup or choose a review article above.'
                : report.validSyntax
                ? `Valid JSON-LD · ${report.nodeCount} node${report.nodeCount === 1 ? '' : 's'} · ${report.schemaTypes.length} type${report.schemaTypes.length === 1 ? '' : 's'}`
                : report.syntaxLine
                ? `Syntax error at line ${report.syntaxLine}${report.syntaxColumn ? `, col ${report.syntaxColumn}` : ''}`
                : 'Syntax error — check commas, quotes, and braces.'}
            </span>
            <span className="tabular-nums opacity-80">{editorJson.length.toLocaleString()} chars</span>
          </div>

          {/* Detected @type tags */}
          {report.schemaTypes.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              {report.schemaTypes.map((typeName) => (
                <span
                  key={typeName}
                  className="px-2 py-0.5 rounded bg-[#FAF7F4] border border-[#EAE1D8] font-mono text-[10.5px] text-[#34312F]"
                >
                  {typeName}
                </span>
              ))}
            </div>
          )}
        </div>

        {/* RIGHT PANE: Real-Time Preview + Eligibility + Field Verification */}
        <div className="xl:col-span-7 space-y-5 min-w-0">
          {/* Live Google Rich Snippet Preview */}
          <div className="rounded-xl border border-[#EAE1D8] bg-[#FAF7F4] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#6B645E]">
                Live Google Rich Snippet Preview
              </span>
              <div className="inline-flex items-center rounded-md border border-[#DFD5CA] bg-white p-0.5">
                <button
                  type="button"
                  onClick={() => setPreviewDevice('desktop')}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium cursor-pointer ${
                    previewDevice === 'desktop'
                      ? 'bg-[#34312F] text-white'
                      : 'text-[#6B645E] hover:text-[#34312F]'
                  }`}
                >
                  <Monitor className="w-3 h-3" />
                  <span>Desktop</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewDevice('mobile')}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium cursor-pointer ${
                    previewDevice === 'mobile'
                      ? 'bg-[#34312F] text-white'
                      : 'text-[#6B645E] hover:text-[#34312F]'
                  }`}
                >
                  <Smartphone className="w-3 h-3" />
                  <span>Mobile</span>
                </button>
              </div>
            </div>

            {!report.preview ? (
              <div className="bg-white border border-dashed border-[#DFD5CA] rounded-lg p-6 text-center text-xs text-[#7B736C]">
                Fix JSON syntax errors or load a review article to see the live snippet preview.
              </div>
            ) : (
              <div
                className={`bg-white border border-[#E5E7EB] rounded-lg p-4 space-y-2 transition-all ${
                  previewDevice === 'mobile' ? 'max-w-[375px] mx-auto shadow-xs' : 'w-full'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1 space-y-1">
                    <p className="text-[11px] text-[#4D5156] truncate">{breadcrumbDisplay}</p>
                    <p
                      className={`text-[#1A0DAB] font-normal leading-snug line-clamp-2 ${
                        previewDevice === 'mobile' ? 'text-[16px]' : 'text-[19px]'
                      }`}
                    >
                      {report.preview.headline}
                    </p>
                  </div>
                  {report.preview.imageUrl && /^https?:\/\//i.test(report.preview.imageUrl) && (() => {
                    const imgAttrs = buildResponsiveImageAttrs(report.preview.imageUrl, '64px', [128, 256]);
                    return (
                      <img
                        src={imgAttrs.src}
                        srcSet={imgAttrs.srcSet}
                        sizes={imgAttrs.sizes}
                        alt={report.preview.headline}
                        loading="lazy"
                        decoding="async"
                        className="w-16 h-16 rounded-lg object-cover border border-[#EAE1D8] shrink-0 bg-[#FAF7F4]"
                        onError={(e) => {
                          (e.currentTarget as HTMLImageElement).style.display = 'none';
                        }}
                      />
                    );
                  })()}
                </div>

                {/* Rating / Offer / Author Meta Row */}
                {(report.preview.ratingValue !== null ||
                  report.preview.priceText ||
                  report.preview.authorName) && (
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#4D5156]">
                    {report.preview.ratingValue !== null && (
                      <span className="inline-flex items-center gap-1">
                        <span className="inline-flex items-center text-[#E37400]">
                          {[1, 2, 3, 4, 5].map((starIdx) => (
                            <Star
                              key={starIdx}
                              className={`w-3.5 h-3.5 ${
                                starIdx <= Math.round(report.preview!.ratingValue || 0)
                                  ? 'fill-current'
                                  : 'text-[#DADCE0]'
                              }`}
                            />
                          ))}
                        </span>
                        <span className="font-medium tabular-nums">
                          {report.preview.ratingValue.toFixed(1)}/{report.preview.bestRating}
                        </span>
                      </span>
                    )}
                    {report.preview.authorName && (
                      <span>· Review by {report.preview.authorName}</span>
                    )}
                    {report.preview.datePublished && (
                      <span>· {report.preview.datePublished}</span>
                    )}
                    {report.preview.priceText && (
                      <span className="font-medium text-[#202124]">
                        · {report.preview.priceText}
                      </span>
                    )}
                    {report.preview.availabilityText && (
                      <span className="text-[#188038]">· {report.preview.availabilityText}</span>
                    )}
                  </div>
                )}

                {report.preview.description && (
                  <p className="text-xs leading-relaxed text-[#4D5156] line-clamp-2">
                    {report.preview.description}
                  </p>
                )}

                {/* Pros & Cons Live Preview */}
                {(report.preview.pros.length > 0 || report.preview.cons.length > 0) && (
                  <div className="pt-2 border-t border-[#EFE8E1] grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-[11px]">
                    {report.preview.pros.length > 0 && (
                      <div className="space-y-1">
                        <p className="font-semibold text-[#188038] inline-flex items-center gap-1">
                          <ThumbsUp className="w-3 h-3" />
                          <span>Pros</span>
                        </p>
                        <ul className="space-y-0.5 text-[#3C4043] pl-4 list-disc">
                          {report.preview.pros.slice(0, 3).map((pro, idx) => (
                            <li key={idx} className="truncate">
                              {pro}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {report.preview.cons.length > 0 && (
                      <div className="space-y-1">
                        <p className="font-semibold text-[#B3261E] inline-flex items-center gap-1">
                          <ThumbsDown className="w-3 h-3" />
                          <span>Cons</span>
                        </p>
                        <ul className="space-y-0.5 text-[#3C4043] pl-4 list-disc">
                          {report.preview.cons.slice(0, 3).map((con, idx) => (
                            <li key={idx} className="truncate">
                              {con}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                )}

                {/* FAQPage Live Preview */}
                {report.preview.faqs.length > 0 && (
                  <div className="pt-2 border-t border-[#EFE8E1] space-y-1">
                    {report.preview.faqs.slice(0, 3).map((faq, idx) => {
                      const isOpen = openFaqIdx === idx;
                      return (
                        <div key={idx} className="border border-[#ECEFF1] rounded-md">
                          <button
                            type="button"
                            onClick={() => setOpenFaqIdx(isOpen ? null : idx)}
                            className="w-full px-2.5 py-1.5 flex items-center justify-between gap-2 text-left text-[11px] font-medium text-[#202124] cursor-pointer"
                          >
                            <span className="truncate">{faq.question}</span>
                            {isOpen ? (
                              <ChevronUp className="w-3 h-3 shrink-0 text-[#5F6368]" />
                            ) : (
                              <ChevronDown className="w-3 h-3 shrink-0 text-[#5F6368]" />
                            )}
                          </button>
                          {isOpen && (
                            <p className="px-2.5 pb-2 text-[11px] text-[#4D5156] leading-relaxed">
                              {faq.answer}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Rich Result Eligibility Matrix */}
          {report.eligibility.length > 0 && (
            <div className="space-y-2">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#6B645E]">
                Rich Result Eligibility
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {report.eligibility.map((item) => {
                  const style =
                    item.status === 'eligible'
                      ? 'bg-[#F4F8F4] border-[#D4E4D4] text-[#2D5F36]'
                      : item.status === 'error'
                      ? 'bg-[#FDF2F2] border-[#F1D5D5] text-[#9E3535]'
                      : item.status === 'partial'
                      ? 'bg-[#FFFBF2] border-[#EAD7B1] text-[#6B4F1D]'
                      : 'bg-[#FAF7F4] border-[#EAE1D8] text-[#6B645E]';
                  return (
                    <div
                      key={item.id}
                      className={`rounded-xl border px-3 py-2.5 space-y-0.5 ${style}`}
                    >
                      <div className="flex items-center gap-1.5 text-xs font-semibold">
                        {item.status === 'eligible' ? (
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        ) : item.status === 'error' ? (
                          <XCircle className="w-3.5 h-3.5 shrink-0" />
                        ) : (
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0 opacity-80" />
                        )}
                        <span className="truncate">{item.label}</span>
                      </div>
                      <p className="text-[10.5px] opacity-90 truncate">{item.summary}</p>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Field-by-Field Verification Checklist */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#6B645E]">
                Field Verification Checklist
              </p>
              <div className="inline-flex items-center rounded-md border border-[#EAE1D8] bg-[#FAF7F4] p-0.5">
                {(
                  [
                    { id: 'all', label: `All (${report.checks.length})` },
                    { id: 'issues', label: `Issues (${report.warnCount + report.errorCount})` },
                    { id: 'pass', label: `Passing (${report.passCount})` },
                  ] as Array<{ id: CheckFilter; label: string }>
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setCheckFilter(tab.id)}
                    className={`px-2 py-1 rounded text-[11px] font-medium cursor-pointer ${
                      checkFilter === tab.id
                        ? 'bg-white text-[#34312F] shadow-xs'
                        : 'text-[#6B645E] hover:text-[#34312F]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {visibleChecks.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#DFD5CA] bg-[#FAF7F4] p-4 text-center text-xs text-[#6B645E]">
                {report.checks.length === 0
                  ? 'Add JSON-LD on the left to inspect every required field.'
                  : checkFilter === 'issues'
                  ? 'No warnings or errors — every check passed.'
                  : 'No passing checks yet.'}
              </div>
            ) : (
              <div className="max-h-[300px] overflow-y-auto space-y-2 pr-1">
                {visibleChecks.map((check) => (
                  <div
                    key={check.id}
                    className={`rounded-xl border p-3 flex items-start justify-between gap-3 ${
                      check.severity === 'pass'
                        ? 'bg-[#F4F8F4] border-[#D4E4D4]'
                        : check.severity === 'warn'
                        ? 'bg-[#FFFBF2] border-[#EAD7B1]'
                        : 'bg-[#FDF2F2] border-[#F1D5D5]'
                    }`}
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      {check.severity === 'pass' ? (
                        <CheckCircle2 className="w-4 h-4 text-[#2D5F36] shrink-0 mt-0.5" />
                      ) : check.severity === 'warn' ? (
                        <AlertTriangle className="w-4 h-4 text-[#6B4F1D] shrink-0 mt-0.5" />
                      ) : (
                        <XCircle className="w-4 h-4 text-[#9E3535] shrink-0 mt-0.5" />
                      )}
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-xs font-semibold text-[#34312F]">
                            {check.label}
                          </span>
                          <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-white/80 border border-black/5 text-[#5E5751]">
                            {check.path}
                          </span>
                        </div>
                        <p className="text-[11px] text-[#5E5751]">{check.detail}</p>
                      </div>
                    </div>

                    {check.fixId && report.validSyntax && (
                      <button
                        type="button"
                        onClick={() => handleQuickFix(check.fixId!, check.fixLabel)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white border border-[#DFD5CA] text-[11px] font-medium text-[#34312F] hover:border-[#A56572] hover:text-[#7A3F4D] shrink-0 cursor-pointer"
                      >
                        <Wand2 className="w-3 h-3 text-[#A56572]" />
                        <span>{check.fixLabel || 'Quick Fix'}</span>
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* External Validators */}
          <div className="pt-2 border-t border-[#F2EBE4] flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-[11px] text-[#7B736C]">
              Double-check live URL in official validators:
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <a
                href={`https://search.google.com/test/rich-results?url=${encodeURIComponent(testUrl)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#DFD5CA] bg-white text-[11px] font-medium text-[#34312F] hover:bg-[#FAF7F4]"
              >
                <span>Google Rich Results</span>
                <ExternalLink className="w-3 h-3" />
              </a>
              <a
                href={`https://validator.schema.org/#url=${encodeURIComponent(testUrl)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#DFD5CA] bg-white text-[11px] font-medium text-[#34312F] hover:bg-[#FAF7F4]"
              >
                <span>Schema.org Validator</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
