import React, { useEffect, useState } from 'react';
import { Check, ExternalLink, X } from 'lucide-react';
import { saveArticle } from '../../lib/cmsService';
import {
  DESKTOP_DESC_MAX_PX,
  DESKTOP_TITLE_MAX_PX,
  estimatePixelWidth,
} from '../../lib/seoAdvancedTools';
import { getArticleUrl } from '../../lib/seo';
import type { Article } from '../../types/cms';

interface SeoArticleQuickEditModalProps {
  article: Article | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
  onOpenFullEditor: (articleId: string) => void;
}

export function SeoArticleQuickEditModal({
  article,
  onClose,
  onSaved,
  onOpenFullEditor,
}: SeoArticleQuickEditModalProps) {
  const [seoTitle, setSeoTitle] = useState('');
  const [metaDescription, setMetaDescription] = useState('');
  const [focusKeywords, setFocusKeywords] = useState('');
  const [canonicalUrl, setCanonicalUrl] = useState('');
  const [featuredImageAlt, setFeaturedImageAlt] = useState('');
  const [noIndex, setNoIndex] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedMsg, setSavedMsg] = useState(false);

  useEffect(() => {
    if (!article) return;
    setSeoTitle(article.seoTitle || '');
    setMetaDescription(article.metaDescription || '');
    setFocusKeywords(article.focusKeywords || '');
    setCanonicalUrl(article.canonicalUrl || '');
    setFeaturedImageAlt(article.featuredImageAlt || '');
    setNoIndex(Boolean(article.noIndex));
    setError(null);
    setSavedMsg(false);
  }, [article]);

  if (!article) return null;

  const effectiveTitle = (seoTitle || article.title || '').trim();
  const effectiveDesc = (metaDescription || article.shortDescription || '').trim();
  const titlePx = estimatePixelWidth(effectiveTitle, 'title');
  const descPx = estimatePixelWidth(effectiveDesc, 'description');
  const titlePct = Math.min(100, Math.round((titlePx / DESKTOP_TITLE_MAX_PX) * 100));
  const descPct = Math.min(100, Math.round((descPx / DESKTOP_DESC_MAX_PX) * 100));
  const articlePath = getArticleUrl(article);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setSavedMsg(false);
    try {
      await saveArticle(
        {
          ...article,
          seoTitle: seoTitle.trim(),
          metaDescription: metaDescription.trim(),
          focusKeywords: focusKeywords.trim(),
          canonicalUrl: canonicalUrl.trim(),
          featuredImageAlt: featuredImageAlt.trim(),
          noIndex,
        },
        false,
        { skipRevision: true }
      );
      await onSaved();
      setSavedMsg(true);
      setTimeout(() => onClose(), 550);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save SEO fields.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#1E1B18]/45 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Quick edit article SEO"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-[#FFFDFA] border border-[#EAE1D8] rounded-2xl shadow-xl p-6 space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-[#EFE8E1] pb-4">
          <div className="min-w-0">
            <p className="text-[11px] uppercase tracking-wider font-medium text-[#A56572]">
              Quick SEO Editor
            </p>
            <h2 className="font-serif text-xl font-semibold text-[#34312F] mt-0.5 truncate">
              {article.title}
            </h2>
            <p className="text-xs font-mono text-[#7B736C] mt-0.5 truncate">{articlePath}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close quick SEO editor"
            className="p-1.5 rounded-lg text-[#7B736C] hover:text-[#34312F] hover:bg-[#F3ECE6] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Live Google Snippet Preview */}
        <div className="rounded-xl bg-white border border-[#EAE1D8] p-4 space-y-1">
          <p className="text-[11px] text-[#5F6368] truncate">
            https://softlifepicks.com{articlePath}
          </p>
          <p className="text-[17px] leading-snug text-[#1A0DAB] font-medium line-clamp-1">
            {effectiveTitle}
          </p>
          <p className="text-xs leading-relaxed text-[#4D5156] line-clamp-2">
            {effectiveDesc || 'Add a compelling meta description to control your search snippet.'}
          </p>
        </div>

        <form onSubmit={handleSave} className="space-y-4">
          {error && (
            <div className="p-3 bg-[#FDF2F2] border border-[#F1D5D5] rounded-lg text-xs text-[#9E3535]">
              {error}
            </div>
          )}
          {savedMsg && (
            <div className="p-3 bg-[#F4F8F4] border border-[#D4E4D4] rounded-lg text-xs text-[#2D5F36] flex items-center gap-1.5">
              <Check className="w-3.5 h-3.5" />
              <span>SEO settings saved.</span>
            </div>
          )}

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-xs font-medium text-[#5E5751]">SEO Title</label>
              <span
                className={`text-[11px] tabular-nums ${
                  titlePx > DESKTOP_TITLE_MAX_PX ? 'text-[#9E3535] font-medium' : 'text-[#7B736C]'
                }`}
              >
                {effectiveTitle.length} chars · ~{titlePx}/{DESKTOP_TITLE_MAX_PX}px
              </span>
            </div>
            <input
              type="text"
              value={seoTitle}
              onChange={(e) => setSeoTitle(e.target.value)}
              placeholder={article.title}
              className="w-full px-3.5 py-2 bg-white border border-[#DFD5CA] rounded-lg text-sm focus:outline-none focus:border-[#A56572]"
            />
            <div className="h-1.5 rounded-full bg-[#EFE8E1] mt-1.5 overflow-hidden">
              <div
                className={`h-full transition-all ${
                  titlePx > DESKTOP_TITLE_MAX_PX
                    ? 'bg-[#9E3535]'
                    : titlePx >= 340
                    ? 'bg-[#2D5F36]'
                    : 'bg-[#C9A98F]'
                }`}
                style={{ width: `${titlePct}%` }}
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-xs font-medium text-[#5E5751]">Meta Description</label>
              <span
                className={`text-[11px] tabular-nums ${
                  descPx > DESKTOP_DESC_MAX_PX ? 'text-[#9E3535] font-medium' : 'text-[#7B736C]'
                }`}
              >
                {effectiveDesc.length} chars · ~{descPx}/{DESKTOP_DESC_MAX_PX}px
              </span>
            </div>
            <textarea
              rows={3}
              value={metaDescription}
              onChange={(e) => setMetaDescription(e.target.value)}
              placeholder={article.shortDescription}
              className="w-full px-3.5 py-2 bg-white border border-[#DFD5CA] rounded-lg text-sm focus:outline-none focus:border-[#A56572]"
            />
            <div className="h-1.5 rounded-full bg-[#EFE8E1] mt-1.5 overflow-hidden">
              <div
                className={`h-full transition-all ${
                  descPx > DESKTOP_DESC_MAX_PX
                    ? 'bg-[#9E3535]'
                    : descPx >= 520
                    ? 'bg-[#2D5F36]'
                    : 'bg-[#C9A98F]'
                }`}
                style={{ width: `${descPct}%` }}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#5E5751] mb-1">
                Focus Keywords (comma-separated)
              </label>
              <input
                type="text"
                value={focusKeywords}
                onChange={(e) => setFocusKeywords(e.target.value)}
                placeholder="e.g. silk pillowcase review, best silk pillowcase"
                className="w-full px-3.5 py-2 bg-white border border-[#DFD5CA] rounded-lg text-xs focus:outline-none focus:border-[#A56572]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#5E5751] mb-1">
                Featured Image Alt Text
              </label>
              <input
                type="text"
                value={featuredImageAlt}
                onChange={(e) => setFeaturedImageAlt(e.target.value)}
                placeholder="Descriptive alt text for search & accessibility"
                className="w-full px-3.5 py-2 bg-white border border-[#DFD5CA] rounded-lg text-xs focus:outline-none focus:border-[#A56572]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#5E5751] mb-1">
              Canonical URL Override (optional)
            </label>
            <input
              type="text"
              value={canonicalUrl}
              onChange={(e) => setCanonicalUrl(e.target.value)}
              placeholder={`https://softlifepicks.com${articlePath}`}
              className="w-full px-3.5 py-2 bg-white border border-[#DFD5CA] rounded-lg text-xs font-mono focus:outline-none focus:border-[#A56572]"
            />
          </div>

          <label className="flex items-center gap-2 text-xs text-[#34312F]">
            <input
              type="checkbox"
              checked={noIndex}
              onChange={(e) => setNoIndex(e.target.checked)}
            />
            <span>Hide this article from search engines (noindex)</span>
          </label>

          <div className="pt-4 border-t border-[#EFE8E1] flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenFullEditor(article.id);
              }}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#8C6A50] hover:underline cursor-pointer"
            >
              <span>Open Full Article Editor</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </button>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 border border-[#DFD5CA] bg-white rounded-lg text-xs text-[#34312F] hover:bg-[#F8F4F0] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2 bg-[#34312F] text-white rounded-lg text-xs font-medium hover:bg-[#4B4643] disabled:opacity-60 cursor-pointer"
              >
                {saving ? 'Saving...' : 'Save SEO Changes'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
