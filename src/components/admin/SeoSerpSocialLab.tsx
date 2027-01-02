import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  ExternalLink,
  Globe,
  Monitor,
  Search,
  Share2,
  Smartphone,
} from 'lucide-react';
import { saveArticle } from '../../lib/cmsService';
import {
  DESKTOP_DESC_MAX_PX,
  DESKTOP_TITLE_MAX_PX,
  MOBILE_DESC_MAX_PX,
  MOBILE_TITLE_MAX_PX,
  estimatePixelWidth,
} from '../../lib/seoAdvancedTools';
import { getArticleUrl } from '../../lib/seo';
import { buildResponsiveImageAttrs } from '../../lib/responsiveImages';
import type { Article, GlobalSettingsData } from '../../types/cms';

interface SeoSerpSocialLabProps {
  articles: Article[];
  globalSettings: GlobalSettingsData;
  onRefresh: () => Promise<void>;
  onOpenFullEditor: (articleId: string) => void;
}

const HOMEPAGE_ID = '__homepage__';

export function SeoSerpSocialLab({
  articles,
  globalSettings,
  onRefresh,
  onOpenFullEditor,
}: SeoSerpSocialLabProps) {
  const sortedArticles = useMemo(
    () =>
      [...articles].sort((a, b) => {
        if (a.status === 'published' && b.status !== 'published') return -1;
        if (a.status !== 'published' && b.status === 'published') return 1;
        return a.title.localeCompare(b.title);
      }),
    [articles]
  );

  const [selectedId, setSelectedId] = useState<string>(
    sortedArticles[0]?.id || HOMEPAGE_ID
  );
  const [filterText, setFilterText] = useState('');
  const [device, setDevice] = useState<'desktop' | 'mobile'>('desktop');

  const selectedArticle = useMemo(
    () =>
      selectedId === HOMEPAGE_ID
        ? null
        : sortedArticles.find((a) => a.id === selectedId) || null,
    [selectedId, sortedArticles]
  );

  const filteredOptions = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    if (!q) return sortedArticles;
    return sortedArticles.filter(
      (a) =>
        a.title.toLowerCase().includes(q) ||
        a.slug.toLowerCase().includes(q) ||
        (a.focusKeywords || '').toLowerCase().includes(q)
    );
  }, [sortedArticles, filterText]);

  const [seoTitle, setSeoTitle] = useState('');
  const [metaDescription, setMetaDescription] = useState('');
  const [focusKeywords, setFocusKeywords] = useState('');
  const [ogImage, setOgImage] = useState('');
  const [featuredImageAlt, setFeaturedImageAlt] = useState('');
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    if (selectedArticle) {
      setSeoTitle(selectedArticle.seoTitle || '');
      setMetaDescription(selectedArticle.metaDescription || '');
      setFocusKeywords(selectedArticle.focusKeywords || '');
      setOgImage(selectedArticle.ogImage || '');
      setFeaturedImageAlt(selectedArticle.featuredImageAlt || '');
    } else {
      setSeoTitle(globalSettings.seoDefaultTitle || '');
      setMetaDescription(globalSettings.seoDefaultDescription || '');
      setFocusKeywords('');
      setOgImage(globalSettings.seoOgImage || '');
      setFeaturedImageAlt('');
    }
    setSavedNotice(false);
    setSaveError(null);
  }, [selectedArticle, globalSettings]);

  const displayTitle = selectedArticle
    ? (seoTitle || selectedArticle.title || '').trim()
    : (seoTitle || globalSettings.brandName).trim();
  const displayDesc = selectedArticle
    ? (metaDescription || selectedArticle.shortDescription || '').trim()
    : (metaDescription || globalSettings.seoDefaultDescription || '').trim();
  const displayPath = selectedArticle ? getArticleUrl(selectedArticle) : '/';
  const displayImage =
    (ogImage || selectedArticle?.featuredImage || globalSettings.seoOgImage || '').trim();

  const titleMaxPx = device === 'desktop' ? DESKTOP_TITLE_MAX_PX : MOBILE_TITLE_MAX_PX;
  const descMaxPx = device === 'desktop' ? DESKTOP_DESC_MAX_PX : MOBILE_DESC_MAX_PX;
  const titlePx = estimatePixelWidth(displayTitle, 'title');
  const descPx = estimatePixelWidth(displayDesc, 'description');
  const titlePct = Math.min(100, Math.round((titlePx / titleMaxPx) * 100));
  const descPct = Math.min(100, Math.round((descPx / descMaxPx) * 100));

  const primaryKeyword = focusKeywords
    .split(',')
    .map((k) => k.trim().toLowerCase())
    .filter(Boolean)[0];
  const kwInTitle = primaryKeyword ? displayTitle.toLowerCase().includes(primaryKeyword) : null;
  const kwInDesc = primaryKeyword ? displayDesc.toLowerCase().includes(primaryKeyword) : null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedArticle) return;
    setSaving(true);
    setSavedNotice(false);
    setSaveError(null);
    try {
      await saveArticle(
        {
          ...selectedArticle,
          seoTitle: seoTitle.trim(),
          metaDescription: metaDescription.trim(),
          focusKeywords: focusKeywords.trim(),
          ogImage: ogImage.trim(),
          featuredImageAlt: featuredImageAlt.trim(),
        },
        false,
        { skipRevision: true }
      );
      await onRefresh();
      setSavedNotice(true);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Unable to save SEO preview updates.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Selector Bar */}
      <div className="bg-white border border-[#EAE1D8] rounded-xl p-5 flex flex-col lg:flex-row lg:items-center gap-4">
        <div className="relative flex-1 max-w-xs">
          <Search className="w-3.5 h-3.5 text-[#8A8078] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
            placeholder="Filter posts by title or keyword..."
            className="w-full pl-8 pr-3 py-2 bg-[#FAF7F4] border border-[#DFD5CA] rounded-lg text-xs focus:outline-none focus:border-[#A56572]"
          />
        </div>

        <select
          value={selectedId}
          onChange={(e) => setSelectedId(e.target.value)}
          aria-label="Choose page for SERP preview"
          className="flex-1 px-3.5 py-2 bg-white border border-[#DFD5CA] rounded-lg text-xs text-[#34312F] focus:outline-none focus:border-[#A56572]"
        >
          <option value={HOMEPAGE_ID}>Homepage (Default SEO Settings)</option>
          {filteredOptions.map((art) => (
            <option key={art.id} value={art.id}>
              [{art.status}] {art.title}
            </option>
          ))}
        </select>

        <div className="inline-flex items-center rounded-lg border border-[#DFD5CA] bg-[#FAF7F4] p-0.5 shrink-0 self-start">
          <button
            type="button"
            onClick={() => setDevice('desktop')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer transition-colors ${
              device === 'desktop'
                ? 'bg-white text-[#34312F] shadow-xs'
                : 'text-[#6B645E] hover:text-[#34312F]'
            }`}
          >
            <Monitor className="w-3.5 h-3.5" />
            <span>Desktop</span>
          </button>
          <button
            type="button"
            onClick={() => setDevice('mobile')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer transition-colors ${
              device === 'mobile'
                ? 'bg-white text-[#34312F] shadow-xs'
                : 'text-[#6B645E] hover:text-[#34312F]'
            }`}
          >
            <Smartphone className="w-3.5 h-3.5" />
            <span>Mobile</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Live Previews */}
        <div className="xl:col-span-6 space-y-5">
          {/* Google SERP Preview */}
          <section className="bg-white border border-[#EAE1D8] rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Globe className="w-4 h-4 text-[#A56572]" />
                <h2 className="font-serif text-lg font-semibold text-[#34312F]">
                  Google Search Preview ({device === 'desktop' ? 'Desktop' : 'Mobile'})
                </h2>
              </div>
              {selectedArticle && (
                <a
                  href={displayPath}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-[#8C6A50] hover:underline"
                >
                  <span>Live page</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>

            <div
              className={`rounded-xl border border-[#E5E7EB] bg-white p-5 ${
                device === 'mobile' ? 'max-w-[380px]' : 'w-full'
              }`}
            >
              <div className="flex items-center gap-2.5 mb-2">
                <picture className="w-7 h-7 shrink-0 block">
                  <source type="image/webp" srcSet="/assets/aistudio/SITE_FEVICON_85313967.webp" />
                  <img
                    src="/assets/aistudio/SITE_FEVICON_85313967.png"
                    alt=""
                    loading="lazy"
                    decoding="async"
                    className="w-7 h-7 rounded-full border border-[#EFE8E1] object-cover"
                  />
                </picture>
                <div className="min-w-0 leading-tight">
                  <p className="text-[13px] text-[#202124] font-normal truncate">
                    {globalSettings.brandName}
                  </p>
                  <p className="text-[11px] text-[#4D5156] truncate">
                    https://softlifepicks.com
                    {displayPath !== '/' ? ` › ${displayPath.replace(/^\//, '').replace(/\//g, ' › ')}` : ''}
                  </p>
                </div>
              </div>

              <h3
                className={`text-[#1A0DAB] font-normal leading-snug hover:underline ${
                  device === 'mobile' ? 'text-[18px] line-clamp-2' : 'text-[20px] line-clamp-1'
                }`}
              >
                {displayTitle}
              </h3>

              <p
                className={`text-[#4D5156] mt-1 leading-relaxed ${
                  device === 'mobile' ? 'text-[13px] line-clamp-3' : 'text-[13.5px] line-clamp-2'
                }`}
              >
                {displayDesc || 'No meta description set. Google will auto-generate a snippet from page content.'}
              </p>
            </div>

            {/* Keyword Alignment Check */}
            {primaryKeyword && (
              <div className="grid grid-cols-2 gap-3 text-xs pt-1">
                <div
                  className={`rounded-lg border px-3 py-2 flex items-center justify-between ${
                    kwInTitle
                      ? 'bg-[#F4F8F4] border-[#D4E4D4] text-[#2D5F36]'
                      : 'bg-[#FFFBF2] border-[#EAD7B1] text-[#6B4F1D]'
                  }`}
                >
                  <span>Keyword in title</span>
                  <span className="font-semibold">{kwInTitle ? 'Yes' : 'Missing'}</span>
                </div>
                <div
                  className={`rounded-lg border px-3 py-2 flex items-center justify-between ${
                    kwInDesc
                      ? 'bg-[#F4F8F4] border-[#D4E4D4] text-[#2D5F36]'
                      : 'bg-[#FFFBF2] border-[#EAD7B1] text-[#6B4F1D]'
                  }`}
                >
                  <span>Keyword in description</span>
                  <span className="font-semibold">{kwInDesc ? 'Yes' : 'Missing'}</span>
                </div>
              </div>
            )}
          </section>

          {/* Open Graph / Social Share Preview */}
          <section className="bg-white border border-[#EAE1D8] rounded-xl p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Share2 className="w-4 h-4 text-[#A56572]" />
              <h2 className="font-serif text-lg font-semibold text-[#34312F]">
                Social Share Card Preview (Open Graph)
              </h2>
            </div>

            <div className="rounded-xl border border-[#DFD5CA] overflow-hidden bg-[#FAF7F4]">
              <div className="aspect-[1200/630] bg-[#EFE8E1] relative overflow-hidden">
                {displayImage ? (() => {
                  const imgAttrs = buildResponsiveImageAttrs(displayImage, '(max-width: 640px) 100vw, 560px');
                  return (
                    <img
                      src={imgAttrs.src}
                      srcSet={imgAttrs.srcSet}
                      sizes={imgAttrs.sizes}
                      alt={featuredImageAlt || displayTitle}
                      loading="lazy"
                      decoding="async"
                      className="w-full h-full object-cover"
                    />
                  );
                })() : (
                  <div className="w-full h-full flex items-center justify-center text-xs text-[#7B736C]">
                    No Open Graph or featured image set
                  </div>
                )}
              </div>
              <div className="p-4 bg-white border-t border-[#EAE1D8] space-y-1">
                <p className="text-[11px] uppercase tracking-wider text-[#7B736C]">
                  softlifepicks.com
                </p>
                <p className="font-serif text-base font-semibold text-[#34312F] line-clamp-1">
                  {displayTitle}
                </p>
                <p className="text-xs text-[#5E5751] line-clamp-2">{displayDesc}</p>
              </div>
            </div>
          </section>
        </div>

        {/* Inline Editor */}
        <section className="xl:col-span-6 bg-white border border-[#EAE1D8] rounded-xl p-6 space-y-4 h-fit">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="font-serif text-lg font-semibold text-[#34312F]">
                {selectedArticle ? 'Optimize Selected Post' : 'Homepage Preview'}
              </h2>
              <p className="text-xs text-[#7B736C] mt-0.5">
                {selectedArticle
                  ? 'Changes save directly to this article without opening the full editor.'
                  : 'Edit homepage defaults under the Redirects & Settings tab.'}
              </p>
            </div>
            {selectedArticle && (
              <button
                type="button"
                onClick={() => onOpenFullEditor(selectedArticle.id)}
                className="text-xs font-medium text-[#8C6A50] hover:underline shrink-0 cursor-pointer"
              >
                Full Editor
              </button>
            )}
          </div>

          <form onSubmit={handleSave} className="space-y-4">
            {saveError && (
              <div className="p-3 bg-[#FDF2F2] border border-[#F1D5D5] rounded-lg text-xs text-[#9E3535]">
                {saveError}
              </div>
            )}
            {savedNotice && (
              <div className="p-3 bg-[#F4F8F4] border border-[#D4E4D4] rounded-lg text-xs text-[#2D5F36] flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5" />
                <span>Saved SEO preview changes to Firestore.</span>
              </div>
            )}

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-medium text-[#5E5751]">SEO Title</label>
                <span
                  className={`text-[11px] tabular-nums ${
                    titlePx > titleMaxPx ? 'text-[#9E3535] font-medium' : 'text-[#7B736C]'
                  }`}
                >
                  {displayTitle.length} chars · ~{titlePx}/{titleMaxPx}px
                </span>
              </div>
              <input
                type="text"
                value={seoTitle}
                onChange={(e) => setSeoTitle(e.target.value)}
                disabled={!selectedArticle}
                placeholder={selectedArticle?.title || globalSettings.seoDefaultTitle}
                className="w-full px-3.5 py-2 border border-[#DFD5CA] rounded-lg text-sm disabled:bg-[#FAF7F4] disabled:text-[#7B736C]"
              />
              <div className="h-1.5 rounded-full bg-[#EFE8E1] mt-1.5 overflow-hidden">
                <div
                  className={`h-full transition-all ${
                    titlePx > titleMaxPx
                      ? 'bg-[#9E3535]'
                      : titlePx >= titleMaxPx * 0.55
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
                    descPx > descMaxPx ? 'text-[#9E3535] font-medium' : 'text-[#7B736C]'
                  }`}
                >
                  {displayDesc.length} chars · ~{descPx}/{descMaxPx}px
                </span>
              </div>
              <textarea
                rows={3}
                value={metaDescription}
                onChange={(e) => setMetaDescription(e.target.value)}
                disabled={!selectedArticle}
                placeholder={selectedArticle?.shortDescription || globalSettings.seoDefaultDescription}
                className="w-full px-3.5 py-2 border border-[#DFD5CA] rounded-lg text-sm disabled:bg-[#FAF7F4] disabled:text-[#7B736C]"
              />
              <div className="h-1.5 rounded-full bg-[#EFE8E1] mt-1.5 overflow-hidden">
                <div
                  className={`h-full transition-all ${
                    descPx > descMaxPx
                      ? 'bg-[#9E3535]'
                      : descPx >= descMaxPx * 0.55
                      ? 'bg-[#2D5F36]'
                      : 'bg-[#C9A98F]'
                  }`}
                  style={{ width: `${descPct}%` }}
                />
              </div>
            </div>

            {selectedArticle && (
              <>
                <div>
                  <label className="block text-xs font-medium text-[#5E5751] mb-1">
                    Focus Keywords (comma-separated)
                  </label>
                  <input
                    type="text"
                    value={focusKeywords}
                    onChange={(e) => setFocusKeywords(e.target.value)}
                    placeholder="e.g. elf power grip primer review, sticky primer"
                    className="w-full px-3.5 py-2 border border-[#DFD5CA] rounded-lg text-xs"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#5E5751] mb-1">
                    Open Graph Image URL Override
                  </label>
                  <input
                    type="text"
                    value={ogImage}
                    onChange={(e) => setOgImage(e.target.value)}
                    placeholder="Leave blank to use featured image"
                    className="w-full px-3.5 py-2 border border-[#DFD5CA] rounded-lg text-xs font-mono"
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
                    placeholder="Describe the image clearly for search engines"
                    className="w-full px-3.5 py-2 border border-[#DFD5CA] rounded-lg text-xs"
                  />
                </div>

                <div className="pt-2 flex justify-end">
                  <button
                    type="submit"
                    disabled={saving}
                    className="px-5 py-2.5 bg-[#34312F] text-white text-xs font-medium rounded-lg hover:bg-[#4B4643] disabled:opacity-60 cursor-pointer"
                  >
                    {saving ? 'Saving...' : 'Save SEO Updates'}
                  </button>
                </div>
              </>
            )}
          </form>
        </section>
      </div>
    </div>
  );
}
