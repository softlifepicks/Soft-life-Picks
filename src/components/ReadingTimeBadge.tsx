import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Clock } from 'lucide-react';
import { getReadingTimeStats, type ReadingTimeInput } from '../lib/seo';
import {
  READING_PACE_CHANGED_EVENT,
  READING_PACE_MAP,
  READING_PACE_OPTIONS,
  calculateReadingMinutes,
  formatRemainingLabel,
  loadReadingPace,
  saveReadingPace,
  type ReadingPaceId,
} from '../lib/readingPace';

interface ReadingTimeBadgeProps {
  article: ReadingTimeInput;
  size?: 'xs' | 'sm';
  showWordCount?: boolean;
  interactive?: boolean;
  progressRatio?: number;
  sectionCount?: number;
  className?: string;
}

export function ReadingTimeBadge({
  article,
  size = 'sm',
  showWordCount = false,
  interactive = false,
  progressRatio,
  sectionCount,
  className = '',
}: ReadingTimeBadgeProps) {
  const [pace, setPace] = useState<ReadingPaceId>(() =>
    interactive ? loadReadingPace() : 'normal'
  );
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!interactive) return;
    const sync = () => setPace(loadReadingPace());
    sync();
    window.addEventListener(READING_PACE_CHANGED_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(READING_PACE_CHANGED_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, [interactive]);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (!containerRef.current?.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const { wordCount, minutes: baseMinutes } = useMemo(
    () => getReadingTimeStats(article),
    [
      article.title,
      article.shortDescription,
      article.summary,
      article.content,
      article.productOverview,
      article.designQuality,
      article.performanceExperience,
      article.whoShouldBuy,
      article.whoMightSkip,
      article.finalVerdict,
      article.pros,
      article.cons,
      article.specs,
      article.faqs,
    ]
  );

  const minutes = interactive ? calculateReadingMinutes(wordCount, pace) : baseMinutes;
  const label = `${minutes} min read`;
  const wordText =
    showWordCount && wordCount > 0
      ? ` · ${wordCount.toLocaleString()} ${wordCount === 1 ? 'word' : 'words'}`
      : '';
  const tooltip =
    wordCount > 0
      ? `Estimated reading time (~${wordCount.toLocaleString()} ${
          wordCount === 1 ? 'word' : 'words'
        } at ${READING_PACE_MAP[pace].wpm} wpm)`
      : 'Estimated reading time';

  const sizeClasses =
    size === 'xs' ? 'px-2 py-0.5 text-[10px] gap-1' : 'px-2.5 py-0.5 text-[11px] gap-1';

  const iconClasses = size === 'xs' ? 'w-2.5 h-2.5' : 'w-3 h-3';

  if (!interactive) {
    return (
      <span
        title={tooltip}
        aria-label={`${label}${wordCount > 0 ? `, about ${wordCount.toLocaleString()} words` : ''}`}
        className={`inline-flex items-center rounded-full bg-[#F8F4F0] border border-[#EAE1D8] font-medium text-[#5E5751] tabular-nums whitespace-nowrap shrink-0 transition-colors ${sizeClasses} ${className}`.trim()}
      >
        <Clock
          className={`${iconClasses} text-[#A56572] shrink-0`}
          strokeWidth={1.75}
          aria-hidden="true"
        />
        <span>
          {label}
          {wordText && <span className="text-[#7B736C] font-normal">{wordText}</span>}
        </span>
      </span>
    );
  }

  const ratio = typeof progressRatio === 'number' ? Math.min(1, Math.max(0, progressRatio)) : 0;
  const percent = Math.round(ratio * 100);
  const remainingLabel = formatRemainingLabel(minutes, ratio);

  return (
    <span ref={containerRef} className="relative inline-flex items-center">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-haspopup="dialog"
        title={`${tooltip}. Click to adjust reading pace`}
        aria-label={`${label}${
          wordCount > 0 ? `, about ${wordCount.toLocaleString()} words` : ''
        }. Adjust reading pace.`}
        className={`inline-flex items-center rounded-full border font-medium tabular-nums whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
          open
            ? 'bg-[#F4E8E5] border-[#A56572] text-[#7D4652]'
            : 'bg-[#F8F4F0] border-[#EAE1D8] hover:border-[#A56572] text-[#5E5751] hover:text-[#34312F]'
        } ${sizeClasses} ${className}`.trim()}
      >
        <Clock
          className={`${iconClasses} text-[#A56572] shrink-0`}
          strokeWidth={1.75}
          aria-hidden="true"
        />
        <span>
          {label}
          {wordText && <span className="text-[#7B736C] font-normal">{wordText}</span>}
        </span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Estimated reading time and pace"
          className="absolute left-0 top-full mt-2 z-30 w-68 max-w-[calc(100vw-2.5rem)] rounded-2xl bg-[#FFFDFA] border border-[#E2D6CB] shadow-lg p-3.5 space-y-3 text-left normal-case tracking-normal dropdown-panel-transition"
        >
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="font-serif text-base font-semibold text-[#34312F]">
                Mindful Reading Pace
              </span>
              <span className="text-[11px] font-medium text-[#A56572] tabular-nums">
                {label}
              </span>
            </div>
            <p className="text-[11px] text-[#6B645E] tabular-nums">
              {[
                wordCount > 0 ? `${wordCount.toLocaleString()} words` : '',
                typeof sectionCount === 'number' && sectionCount > 0
                  ? `${sectionCount} ${sectionCount === 1 ? 'section' : 'sections'}`
                  : '',
                ratio > 0.02 ? remainingLabel : '',
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
          </div>

          {typeof progressRatio === 'number' && (
            <div className="space-y-1">
              <div className="h-1.5 w-full rounded-full bg-[#EFE8E1] overflow-hidden">
                <div
                  style={{ transform: `scaleX(${ratio})` }}
                  className="h-full w-full origin-left bg-[#A56572] rounded-full transition-transform duration-200"
                />
              </div>
              <div className="flex items-center justify-between text-[10px] text-[#7B736C] tabular-nums">
                <span>{percent}% read</span>
                <span>{remainingLabel}</span>
              </div>
            </div>
          )}

          <div className="space-y-1.5 pt-1 border-t border-[#EFE8E1]">
            {READING_PACE_OPTIONS.map((option) => {
              const active = pace === option.id;
              const optionMinutes = calculateReadingMinutes(wordCount, option.id);
              return (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setPace(option.id);
                    saveReadingPace(option.id);
                  }}
                  className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl border text-left transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#F4E8E5] border-[#E2C9C2] text-[#7D4652]'
                      : 'bg-[#FAF7F4]/70 border-transparent hover:border-[#EAE1D8] text-[#34312F]'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-xs font-medium">
                      <span>{option.label}</span>
                      {active && (
                        <Check className="w-3 h-3 shrink-0" strokeWidth={2.2} aria-hidden="true" />
                      )}
                    </div>
                    <p className="text-[10px] text-[#6B645E] leading-snug">
                      {option.description} · {option.wpm} wpm
                    </p>
                  </div>
                  <span className="text-[11px] font-medium tabular-nums shrink-0">
                    {optionMinutes}m
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </span>
  );
}
