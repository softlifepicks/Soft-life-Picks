import { useMemo } from 'react';
import {
  CheckCircle2,
  ListTree,
  Maximize2,
  Monitor,
  Smartphone,
  X,
} from 'lucide-react';
import { EditorialImage } from '../EditorialImage';
import { ReadingTimeBadge } from '../ReadingTimeBadge';
import { sanitizeEditorialHtml } from '../../lib/sanitizeHtml';
import { resolveFeaturedImageAlt } from '../../lib/seo';
import type { Article } from '../../types/cms';

interface LiveReviewPreviewPanelProps {
  article: Article;
  categoryLabel?: string;
  isReviewMode: boolean;
  viewport: 'desktop' | 'mobile';
  onViewportChange: (v: 'desktop' | 'mobile') => void;
  onExpandModal: () => void;
  onClose: () => void;
}

interface ExtractedHeading {
  level: 2 | 3;
  text: string;
}

interface LinkAudit {
  total: number;
  dofollow: number;
  nofollow: number;
  sponsored: number;
}

function analyzeContent(html: string): {
  headings: ExtractedHeading[];
  links: LinkAudit;
  imagesWithoutAlt: number;
} {
  if (!html || typeof window === 'undefined' || typeof DOMParser === 'undefined') {
    return {
      headings: [],
      links: { total: 0, dofollow: 0, nofollow: 0, sponsored: 0 },
      imagesWithoutAlt: 0,
    };
  }
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');

  const headings: ExtractedHeading[] = [];
  doc.querySelectorAll('h2, h3').forEach((el) => {
    const text = (el.textContent || '').trim();
    if (!text) return;
    headings.push({ level: el.tagName === 'H2' ? 2 : 3, text });
  });

  const links: LinkAudit = { total: 0, dofollow: 0, nofollow: 0, sponsored: 0 };
  doc.querySelectorAll('a[href]').forEach((el) => {
    const href = (el.getAttribute('href') || '').trim();
    if (!href) return;
    links.total += 1;
    const rel = (el.getAttribute('rel') || '').toLowerCase().split(/\s+/);
    if (rel.includes('sponsored')) links.sponsored += 1;
    else if (rel.includes('nofollow')) links.nofollow += 1;
    else links.dofollow += 1;
  });

  let imagesWithoutAlt = 0;
  doc.querySelectorAll('img').forEach((img) => {
    if (!(img.getAttribute('alt') || '').trim()) imagesWithoutAlt += 1;
  });

  return { headings, links, imagesWithoutAlt };
}

export function LiveReviewPreviewPanel({
  article,
  categoryLabel,
  isReviewMode,
  viewport,
  onViewportChange,
  onExpandModal,
  onClose,
}: LiveReviewPreviewPanelProps) {
  const sanitizedHtml = useMemo(
    () => sanitizeEditorialHtml(article.content || '<p></p>'),
    [article.content]
  );

  const audit = useMemo(() => analyzeContent(sanitizedHtml), [sanitizedHtml]);

  const validFaqs = useMemo(
    () =>
      (article.faqs || []).filter(
        (faq) => faq?.question?.trim() && faq?.answer?.trim()
      ),
    [article.faqs]
  );

  const hasSummary = Boolean((article.summary || article.shortDescription || '').trim());
  const hasImage = Boolean((article.featuredImage || '').trim());
  const hasFeaturedAlt =
    !hasImage || Boolean(resolveFeaturedImageAlt(article.featuredImageAlt, article.featuredImage));

  const checksPassed =
    (article.title.trim().length >= 8 ? 1 : 0) +
    (hasSummary ? 1 : 0) +
    (hasImage ? 1 : 0) +
    (hasFeaturedAlt && audit.imagesWithoutAlt === 0 ? 1 : 0) +
    (audit.headings.length > 0 ? 1 : 0);

  return (
    <section
      aria-label="Live article preview"
      className="rounded-3xl border border-[#E5DBD1] bg-[#F6EFE9] overflow-hidden matte-shadow-xs flex flex-col max-h-[calc(100vh-6rem)]"
    >
      {/* Preview Toolbar */}
      <div className="px-4 sm:px-5 py-3 bg-[#FFFCF8] border-b border-[#EAE0D6] flex flex-wrap items-center justify-between gap-2.5 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="text-[11px] uppercase tracking-[0.18em] font-semibold text-[#A56572]">
            Live Preview
          </span>
          <ReadingTimeBadge article={article} size="xs" showWordCount />
        </div>

        <div className="flex items-center gap-1.5">
          <div
            role="group"
            aria-label="Preview viewport width"
            className="inline-flex items-center gap-0.5 p-0.5 rounded-full bg-[#F5EFEA] border border-[#E6DCD4]"
          >
            <button
              type="button"
              onClick={() => onViewportChange('desktop')}
              aria-pressed={viewport === 'desktop'}
              title="Desktop preview"
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium transition-colors cursor-pointer ${
                viewport === 'desktop'
                  ? 'bg-white text-[#34312F] shadow-2xs'
                  : 'text-[#6B645E] hover:text-[#34312F]'
              }`}
            >
              <Monitor className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Desktop</span>
            </button>
            <button
              type="button"
              onClick={() => onViewportChange('mobile')}
              aria-pressed={viewport === 'mobile'}
              title="Mobile preview"
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium transition-colors cursor-pointer ${
                viewport === 'mobile'
                  ? 'bg-white text-[#34312F] shadow-2xs'
                  : 'text-[#6B645E] hover:text-[#34312F]'
              }`}
            >
              <Smartphone className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Mobile</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onExpandModal}
            title="Open full-screen preview"
            aria-label="Open full-screen preview"
            className="h-7 w-7 rounded-full border border-[#E6DCD4] bg-white text-[#5E5751] hover:text-[#34312F] hover:border-[#C9A98F] flex items-center justify-center transition-colors cursor-pointer"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            title="Close split preview"
            aria-label="Close split preview"
            className="h-7 w-7 rounded-full border border-[#E6DCD4] bg-white text-[#5E5751] hover:text-[#34312F] hover:border-[#C9A98F] flex items-center justify-center transition-colors cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Scrollable Live Rendered Document */}
      <div className="flex-1 overflow-y-auto p-4 sm:p-6 flex justify-center">
        <article
          className={`bg-[#FCF9F4] border border-[#EAE1D6] rounded-3xl shadow-xs transition-all h-fit w-full ${
            viewport === 'mobile'
              ? 'max-w-[375px] p-5'
              : 'max-w-3xl p-6 sm:p-8'
          }`}
        >
          <div className="flex flex-wrap items-center gap-2 mb-3">
            <span className="text-[10px] uppercase tracking-[0.18em] text-[#A56572] font-medium">
              {categoryLabel || article.categorySlug}
            </span>
            <span aria-hidden="true" className="text-[#C9BFAF]">·</span>
            <span className="text-[11px] text-[#7B736C] capitalize">
              {isReviewMode ? 'Product Review' : 'Journal Story'}
            </span>
          </div>

          <h1
            className={`font-serif font-semibold text-[#34312F] leading-[1.12] tracking-[-0.015em] mb-3 text-balance ${
              viewport === 'mobile' ? 'text-2xl' : 'text-3xl sm:text-[2.15rem]'
            }`}
          >
            {article.title || (isReviewMode ? 'Untitled Review' : 'Untitled Story')}
          </h1>

          <p className="text-xs text-[#7B736C] mb-6">
            By {article.authorName || 'Editorial Team'} ·{' '}
            {article.publishedAt ? article.publishedAt.slice(0, 10) : 'Draft'}
            {typeof article.productRating === 'number' && isReviewMode && (
              <>
                {' '}
                · <span className="text-[#A56572] font-medium tabular-nums">{article.productRating.toFixed(1)}/5</span>
              </>
            )}
          </p>

          {hasImage && (
            <div className="aspect-[16/10] rounded-2xl overflow-hidden bg-[#F2EAE2] border border-[#E8DDD4] mb-6">
              <EditorialImage
                src={article.featuredImage}
                alt={resolveFeaturedImageAlt(article.featuredImageAlt, article.featuredImage, article.title)}
                fallbackTitle={article.title || 'Featured image'}
                className="w-full h-full object-cover"
              />
            </div>
          )}

          {hasSummary && (
            <div className="bg-[#FAF4EE] border border-[#EAE0D6] rounded-2xl p-4 sm:p-5 mb-6">
              <p className="text-[10px] uppercase tracking-[0.16em] text-[#8C715B] font-medium mb-1.5">
                Quick Summary
              </p>
              <p className="text-sm text-[#4A4643] leading-[1.7]">
                {article.summary || article.shortDescription}
              </p>
            </div>
          )}

          {audit.headings.length > 0 && (
            <div className="bg-white border border-[#EAE0D6] rounded-2xl p-4 mb-6">
              <p className="inline-flex items-center gap-1.5 text-[10px] uppercase tracking-[0.16em] text-[#7B736C] font-medium mb-2">
                <ListTree className="w-3.5 h-3.5 text-[#A56572]" />
                <span>Table of Contents ({audit.headings.length})</span>
              </p>
              <ul className="space-y-1 text-xs text-[#5E5751]">
                {audit.headings.map((h, i) => (
                  <li
                    key={`${h.text}-${i}`}
                    className={h.level === 3 ? 'pl-4 text-[#7B736C]' : 'font-medium text-[#34312F]'}
                  >
                    {h.text}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div
            className="editorial-prose text-[#34312F] text-[15px] leading-[1.78] max-w-none [&_img]:rounded-2xl [&_img]:max-w-full"
            dangerouslySetInnerHTML={{ __html: sanitizedHtml }}
          />

          {validFaqs.length > 0 && (
            <div className="mt-8 pt-6 border-t border-[#E8DDD4] space-y-3">
              <h2 className="font-serif text-xl font-semibold text-[#34312F]">
                Frequently Asked Questions
              </h2>
              <div className="divide-y divide-[#EAE0D6] border border-[#E8DDD4] rounded-2xl bg-white overflow-hidden">
                {validFaqs.map((faq, idx) => (
                  <div key={idx} className="p-4 space-y-1.5">
                    <p className="font-serif text-[15px] font-medium text-[#34312F]">
                      {faq.question}
                    </p>
                    <p className="text-xs sm:text-[13px] text-[#5E5751] leading-relaxed">
                      {faq.answer}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </article>
      </div>

      {/* Live Editorial Check Strip */}
      <div className="px-4 sm:px-5 py-2.5 bg-[#FFFCF8] border-t border-[#EAE0D6] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#6A615A] shrink-0">
        <span className="inline-flex items-center gap-1.5 font-medium text-[#34312F]">
          <CheckCircle2
            className={`w-3.5 h-3.5 ${
              checksPassed === 5 ? 'text-[#4E6B58]' : 'text-[#A56572]'
            }`}
          />
          <span className="tabular-nums">{checksPassed}/5 editorial checks</span>
        </span>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums">
          <span>{audit.headings.length} headings</span>
          <span>{validFaqs.length} FAQs</span>
          <span>
            {audit.links.total} links
            {audit.links.total > 0 &&
              ` (${audit.links.dofollow} dofollow · ${audit.links.nofollow} nofollow · ${audit.links.sponsored} sponsored)`}
          </span>
          {(audit.imagesWithoutAlt > 0 || !hasFeaturedAlt) && (
            <span className="text-[#9E5A3C] font-medium">
              Missing alt text
            </span>
          )}
        </div>
      </div>
    </section>
  );
}
