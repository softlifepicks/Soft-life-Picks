import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  Maximize2,
  Minimize2,
  Minus,
  MoveHorizontal,
  Plus,
} from 'lucide-react';
import { useTheme, type ReadingTheme } from '../context/ThemeContext';
import { formatRemainingLabel } from '../lib/readingPace';
import { resolveFeaturedImageAlt } from '../lib/seo';
import type { Article } from '../types/cms';
import { EditorialImage } from './EditorialImage';

type ReaderFontSize = 'sm' | 'base' | 'lg' | 'xl';
type ReaderWidth = 'narrow' | 'comfortable';

const FONT_SIZE_KEY = 'slp_reader_font_size_v1';
const WIDTH_KEY = 'slp_reader_width_v1';

const FONT_SIZE_ORDER: ReaderFontSize[] = ['sm', 'base', 'lg', 'xl'];

const FONT_SIZE_META: Record<ReaderFontSize, { label: string; className: string }> = {
  sm: { label: 'Small', className: 'text-[15.5px] leading-[1.78]' },
  base: { label: 'Default', className: 'text-[17px] leading-[1.82]' },
  lg: { label: 'Large', className: 'text-[19px] leading-[1.84]' },
  xl: { label: 'Extra large', className: 'text-[21px] leading-[1.86]' },
};

const WIDTH_META: Record<ReaderWidth, { label: string; className: string }> = {
  narrow: { label: 'Narrow', className: 'max-w-[56ch]' },
  comfortable: { label: 'Wide', className: 'max-w-[68ch]' },
};

const THEME_SWATCHES: Array<{
  id: ReadingTheme;
  label: string;
  swatchClass: string;
  checkClass: string;
}> = [
  {
    id: 'default',
    label: 'Default paper',
    swatchClass: 'bg-[#FDFBF7] border-[#D8CBBB]',
    checkClass: 'text-[#34312F]',
  },
  {
    id: 'sepia',
    label: 'Sepia paper',
    swatchClass: 'bg-[#EFE0C2] border-[#C9AE80]',
    checkClass: 'text-[#4A3825]',
  },
  {
    id: 'rose',
    label: 'Rose paper',
    swatchClass: 'bg-[#F4D9DF] border-[#CFA1AC]',
    checkClass: 'text-[#5A303C]',
  },
  {
    id: 'dark',
    label: 'Dark espresso',
    swatchClass: 'bg-[#26201D] border-[#4F433D]',
    checkClass: 'text-[#F3EDE7]',
  },
];

function readStoredFontSize(): ReaderFontSize {
  if (typeof window === 'undefined') return 'base';
  try {
    const val = window.localStorage.getItem(FONT_SIZE_KEY);
    if (val === 'sm' || val === 'base' || val === 'lg' || val === 'xl') return val;
  } catch {
    // Ignore storage read errors
  }
  return 'base';
}

function readStoredWidth(): ReaderWidth {
  if (typeof window === 'undefined') return 'comfortable';
  try {
    const val = window.localStorage.getItem(WIDTH_KEY);
    if (val === 'narrow' || val === 'comfortable') return val;
  } catch {
    // Ignore storage read errors
  }
  return 'comfortable';
}

interface ReaderModeOverlayProps {
  article: Article;
  sanitizedHtml: string;
  categoryName: string;
  subcategoryName?: string;
  authorName: string;
  publishedAt?: string;
  updatedAt?: string;
  readingMinutes: number;
  wordCount: number;
  heroImage?: string;
  heroAlt?: string;
  isReview: boolean;
  onClose: () => void;
}

export function ReaderModeOverlay({
  article,
  sanitizedHtml,
  categoryName,
  subcategoryName,
  authorName,
  publishedAt,
  updatedAt,
  readingMinutes,
  wordCount,
  heroImage,
  heroAlt,
  isReview,
  onClose,
}: ReaderModeOverlayProps) {
  const { readingTheme, setReadingTheme } = useTheme();
  const [fontSize, setFontSize] = useState<ReaderFontSize>(readStoredFontSize);
  const [width, setWidth] = useState<ReaderWidth>(readStoredWidth);
  const [progress, setProgress] = useState(0);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  const fontIdx = FONT_SIZE_ORDER.indexOf(fontSize);

  const updateFontSize = (next: ReaderFontSize) => {
    setFontSize(next);
    try {
      window.localStorage.setItem(FONT_SIZE_KEY, next);
    } catch {
      // Ignore storage write errors
    }
  };

  const toggleWidth = () => {
    const next: ReaderWidth = width === 'comfortable' ? 'narrow' : 'comfortable';
    setWidth(next);
    try {
      window.localStorage.setItem(WIDTH_KEY, next);
    } catch {
      // Ignore storage write errors
    }
  };

  // Lock background body scroll and focus overlay on mount
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    scrollContainerRef.current?.focus({ preventScroll: true });

    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  // Escape key closes reader mode
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  // Track internal scroll progress smoothly via requestAnimationFrame
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    let rafId: number | null = null;

    const update = () => {
      rafId = null;
      const maxScroll = Math.max(el.scrollHeight - el.clientHeight, 0);
      const nextRatio = maxScroll > 0 ? Math.min(1, Math.max(0, el.scrollTop / maxScroll)) : 1;
      setProgress(nextRatio);
    };

    const schedule = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(update);
    };

    update();
    el.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule, { passive: true });
    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      el.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
    };
  }, [fontSize, width, article.slug]);

  const percent = Math.round(progress * 100);
  const remainingLabel = formatRemainingLabel(readingMinutes, progress);
  const showUpdated =
    updatedAt && updatedAt.slice(0, 10) !== (publishedAt || '').slice(0, 10);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      ref={scrollContainerRef}
      role="dialog"
      aria-modal="true"
      aria-label={`Reader mode: ${article.title}`}
      tabIndex={-1}
      className="fixed inset-0 z-[90] overflow-y-auto overscroll-contain bg-[#FCF9F4] text-[#34312F] focus:outline-none modal-backdrop-transition"
    >
      {/* Minimal Distraction-Free Top Toolbar */}
      <div className="sticky top-0 z-20 bg-[#FCF9F4]/95 backdrop-blur-md border-b border-[#EAE1D8]">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          {/* Title & Live Progress */}
          <div className="min-w-0 flex items-center gap-3">
            <span className="hidden md:inline-flex items-center gap-1.5 text-[11px] uppercase tracking-[0.18em] font-medium text-[#A56572] shrink-0">
              <Maximize2 className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
              <span>Reader</span>
            </span>
            <span
              className="hidden md:block w-px h-4 bg-[#EAE1D8] shrink-0"
              aria-hidden="true"
            />
            <span className="font-serif text-sm sm:text-base font-medium text-[#34312F] truncate">
              {article.title}
            </span>
            <span className="hidden sm:inline-block text-[11px] text-[#7B736C] tabular-nums whitespace-nowrap shrink-0">
              {progress >= 0.985 ? 'Finished' : `${percent}% · ${remainingLabel}`}
            </span>
          </div>

          {/* Reading Controls */}
          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            {/* Font Size Stepper */}
            <div
              role="group"
              aria-label="Text size"
              className="inline-flex items-center rounded-full border border-[#EAE1D8] bg-[#FFFDFA] p-0.5"
            >
              <button
                type="button"
                disabled={fontIdx <= 0}
                onClick={() => updateFontSize(FONT_SIZE_ORDER[Math.max(0, fontIdx - 1)])}
                aria-label="Decrease text size"
                title="Smaller text"
                className="w-7 h-7 rounded-full inline-flex items-center justify-center text-[#5E5751] hover:text-[#34312F] hover:bg-[#F8F4F0] disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
              >
                <Minus className="w-3.5 h-3.5" strokeWidth={2} />
              </button>
              <span
                className="px-1.5 text-[11px] font-medium text-[#5E5751] select-none tabular-nums"
                aria-live="polite"
                title={`Current text size: ${FONT_SIZE_META[fontSize].label}`}
              >
                Aa
              </span>
              <button
                type="button"
                disabled={fontIdx >= FONT_SIZE_ORDER.length - 1}
                onClick={() =>
                  updateFontSize(
                    FONT_SIZE_ORDER[Math.min(FONT_SIZE_ORDER.length - 1, fontIdx + 1)]
                  )
                }
                aria-label="Increase text size"
                title="Larger text"
                className="w-7 h-7 rounded-full inline-flex items-center justify-center text-[#5E5751] hover:text-[#34312F] hover:bg-[#F8F4F0] disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" strokeWidth={2} />
              </button>
            </div>

            {/* Line Width Toggle (desktop/tablet) */}
            <button
              type="button"
              onClick={toggleWidth}
              aria-label={`Switch to ${width === 'comfortable' ? 'narrow' : 'wide'} reading width`}
              title={`Reading width: ${WIDTH_META[width].label}`}
              className="hidden sm:inline-flex items-center gap-1.5 px-2.5 h-8 rounded-full border border-[#EAE1D8] bg-[#FFFDFA] text-[11px] font-medium text-[#5E5751] hover:border-[#A56572] hover:text-[#34312F] transition-colors cursor-pointer whitespace-nowrap"
            >
              <MoveHorizontal className="w-3.5 h-3.5" strokeWidth={1.8} aria-hidden="true" />
              <span>{WIDTH_META[width].label}</span>
            </button>

            {/* Paper Theme Swatches */}
            <div
              role="group"
              aria-label="Reading paper theme"
              className="hidden sm:inline-flex items-center gap-1.5 px-2 h-8 rounded-full border border-[#EAE1D8] bg-[#FFFDFA]"
            >
              {THEME_SWATCHES.map((swatch) => {
                const active = readingTheme === swatch.id;
                return (
                  <button
                    key={swatch.id}
                    type="button"
                    aria-label={swatch.label}
                    aria-pressed={active}
                    title={swatch.label}
                    onClick={() => setReadingTheme(swatch.id)}
                    className={`w-5 h-5 rounded-full border inline-flex items-center justify-center transition-transform cursor-pointer ${
                      swatch.swatchClass
                    } ${active ? 'ring-2 ring-[#A56572]/55 scale-105' : 'hover:scale-105'}`}
                  >
                    {active && (
                      <Check className={`w-2.5 h-2.5 ${swatch.checkClass}`} strokeWidth={3} />
                    )}
                  </button>
                );
              })}
            </div>

            {/* Exit Button */}
            <button
              type="button"
              onClick={onClose}
              aria-label="Exit reader mode"
              title="Exit reader mode (Esc)"
              className="inline-flex items-center gap-1.5 px-3 h-8 rounded-full border border-[#EAE1D8] bg-[#FFFDFA] hover:border-[#A56572] hover:text-[#A56572] text-xs font-medium text-[#34312F] transition-colors cursor-pointer whitespace-nowrap"
            >
              <Minimize2 className="w-3.5 h-3.5" strokeWidth={1.85} aria-hidden="true" />
              <span>Exit</span>
            </button>
          </div>
        </div>

        {/* Hairline Scroll Progress Indicator */}
        <div className="h-[2px] w-full bg-[#EFE8E1] overflow-hidden" aria-hidden="true">
          <div
            style={{ transform: `scaleX(${progress})` }}
            className="h-full w-full origin-left bg-gradient-to-r from-[#A56572] via-[#D4958A] to-[#C9A98F] transition-transform duration-100"
          />
        </div>
      </div>

      {/* Focused Reading Column */}
      <article className={`mx-auto px-5 sm:px-8 pt-10 sm:pt-14 pb-20 ${WIDTH_META[width].className}`}>
        {/* Mobile Theme Switcher */}
        <div className="sm:hidden flex items-center justify-between gap-2 pb-6 mb-6 border-b border-[#EFE8E1]">
          <span className="text-[11px] uppercase tracking-wider text-[#7B736C] tabular-nums">
            {progress >= 0.985 ? 'Finished' : `${percent}% · ${remainingLabel}`}
          </span>
          <div
            role="group"
            aria-label="Reading paper theme"
            className="inline-flex items-center gap-2"
          >
            {THEME_SWATCHES.map((swatch) => {
              const active = readingTheme === swatch.id;
              return (
                <button
                  key={swatch.id}
                  type="button"
                  aria-label={swatch.label}
                  aria-pressed={active}
                  onClick={() => setReadingTheme(swatch.id)}
                  className={`w-5 h-5 rounded-full border inline-flex items-center justify-center cursor-pointer ${
                    swatch.swatchClass
                  } ${active ? 'ring-2 ring-[#A56572]/55 scale-105' : ''}`}
                >
                  {active && (
                    <Check className={`w-2.5 h-2.5 ${swatch.checkClass}`} strokeWidth={3} />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Header */}
        <header className="mb-9 space-y-4">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#7B736C]">
            <span className="uppercase tracking-[0.18em] font-medium text-[#A56572]">
              {categoryName}
              {subcategoryName ? ` · ${subcategoryName}` : ''}
            </span>
            <span aria-hidden="true">·</span>
            <span>{isReview ? 'Review' : 'Journal'}</span>
            {publishedAt && (
              <>
                <span aria-hidden="true">·</span>
                <time dateTime={publishedAt} className="tabular-nums">
                  {publishedAt.slice(0, 10)}
                </time>
              </>
            )}
            {showUpdated && updatedAt && (
              <>
                <span aria-hidden="true">·</span>
                <time dateTime={updatedAt} className="tabular-nums">
                  Updated {updatedAt.slice(0, 10)}
                </time>
              </>
            )}
          </div>

          <h1 className="font-serif text-3xl sm:text-5xl font-semibold text-[#34312F] leading-[1.14] text-balance">
            {article.title}
          </h1>

          {article.shortDescription && (
            <p className="text-base sm:text-lg text-[#5E5751] leading-relaxed">
              {article.shortDescription}
            </p>
          )}

          <div className="pt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#7B736C] border-b border-[#EFE8E1] pb-5">
            <span>
              By <span className="font-medium text-[#34312F]">{authorName}</span>
            </span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{readingMinutes} min read</span>
            {wordCount > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{wordCount.toLocaleString()} words</span>
              </>
            )}
          </div>
        </header>

        {/* Hero Image */}
        {heroImage && (
          <figure className="mb-10">
            <div className="rounded-xl overflow-hidden border border-[#EAE1D8] bg-[#F2EAE2]">
              <EditorialImage
                src={heroImage}
                alt={heroAlt || resolveFeaturedImageAlt(article.featuredImageAlt, heroImage, article.title)}
                eager
                width={960}
                height={640}
                sizes="(max-width: 768px) 100vw, 720px"
                fallbackTitle={article.title}
                className="w-full h-auto block"
              />
            </div>
            {article.featuredImageAlt && (
              <figcaption className="mt-2.5 text-xs text-[#7B736C] text-center">
                {article.featuredImageAlt}
              </figcaption>
            )}
          </figure>
        )}

        {/* Scaled Body Copy */}
        <div className={`space-y-9 ${FONT_SIZE_META[fontSize].className}`}>
          {article.productOverview && (
            <section>
              <h2 className="font-serif text-2xl sm:text-3xl font-semibold text-[#34312F] mb-3">
                Product Overview
              </h2>
              <p className="text-[#4A4643]">{article.productOverview}</p>
            </section>
          )}

          {article.designQuality && (
            <section>
              <h2 className="font-serif text-2xl sm:text-3xl font-semibold text-[#34312F] mb-3">
                Design &amp; Quality
              </h2>
              <p className="text-[#4A4643]">{article.designQuality}</p>
            </section>
          )}

          {article.performanceExperience && (
            <section>
              <h2 className="font-serif text-2xl sm:text-3xl font-semibold text-[#34312F] mb-3">
                Performance &amp; Daily Experience
              </h2>
              <p className="text-[#4A4643]">{article.performanceExperience}</p>
            </section>
          )}

          {sanitizedHtml && (
            <section
              className="editorial-prose"
              dangerouslySetInnerHTML={{ __html: sanitizedHtml }}
            />
          )}

          {(article.whoShouldBuy || article.whoMightSkip) && (
            <section className="grid grid-cols-1 sm:grid-cols-2 gap-6 pt-4 border-t border-[#EFE8E1]">
              {article.whoShouldBuy && (
                <div>
                  <h3 className="font-serif text-xl sm:text-2xl font-semibold text-[#34312F] mb-2">
                    Who Should Buy It
                  </h3>
                  <p className="text-[#4A4643]">{article.whoShouldBuy}</p>
                </div>
              )}
              {article.whoMightSkip && (
                <div>
                  <h3 className="font-serif text-xl sm:text-2xl font-semibold text-[#34312F] mb-2">
                    Who Might Skip It
                  </h3>
                  <p className="text-[#4A4643]">{article.whoMightSkip}</p>
                </div>
              )}
            </section>
          )}

          {article.finalVerdict && (
            <section className="bg-[#F8F4F0] border border-[#E7DFD7] rounded-2xl p-6 sm:p-7">
              <h2 className="font-serif text-2xl sm:text-3xl font-semibold text-[#34312F] mb-3">
                Final Verdict
              </h2>
              <p className="text-[#4A4643]">{article.finalVerdict}</p>
            </section>
          )}
        </div>

        {/* Quiet End-of-Article Colophon */}
        <footer className="mt-14 pt-8 border-t border-[#EFE8E1] flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[#7B736C]">
          <span>
            End of {isReview ? 'review' : 'article'} · Press{' '}
            <kbd className="px-1.5 py-0.5 rounded border border-[#EAE1D8] bg-[#FFFDFA] text-[#5E5751] font-sans text-[11px]">
              Esc
            </kbd>{' '}
            to return
          </span>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full border border-[#EAE1D8] bg-[#FFFDFA] hover:border-[#A56572] hover:text-[#A56572] text-xs font-medium text-[#34312F] transition-colors cursor-pointer"
          >
            <Minimize2 className="w-3.5 h-3.5" strokeWidth={1.85} aria-hidden="true" />
            <span>Exit Reader Mode</span>
          </button>
        </footer>
      </article>
    </div>,
    document.body
  );
}
