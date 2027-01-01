import { useEffect, useState } from 'react';
import { Bookmark, ExternalLink, Star, X } from 'lucide-react';
import { trackAffiliateClick } from '../lib/cmsService';
import { EditorialImage } from './EditorialImage';

interface ReviewStickyBuyBarProps {
  targetRef: React.RefObject<HTMLElement | null>;
  resetKey: string;
  productName: string;
  brandName?: string;
  price?: string;
  rating?: number;
  imageUrl?: string;
  amazonUrl: string;
  affiliateLinkId?: string;
  productId?: string;
  articleId: string;
  articleSlug: string;
  hasVerdict?: boolean;
  isSaved: boolean;
  onToggleSave: () => void;
}

export function ReviewStickyBuyBar({
  targetRef,
  resetKey,
  productName,
  brandName,
  price,
  rating,
  imageUrl,
  amazonUrl,
  affiliateLinkId,
  productId,
  articleId,
  articleSlug,
  hasVerdict = false,
  isSaved,
  onToggleSave,
}: ReviewStickyBuyBarProps) {
  const [visible, setVisible] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    setDismissed(false);
    setVisible(false);
  }, [resetKey]);

  useEffect(() => {
    const el = targetRef.current;
    if (!el || typeof window === 'undefined') return;

    if (typeof IntersectionObserver !== 'undefined') {
      const observer = new IntersectionObserver(
        (entries) => {
          const entry = entries[0];
          if (!entry) return;
          // Show only after the reader scrolls past the showcase buy box
          const scrolledPast = !entry.isIntersecting && entry.boundingClientRect.bottom < 0;
          setVisible(scrolledPast);
        },
        { threshold: 0 }
      );
      observer.observe(el);
      return () => observer.disconnect();
    }

    const onScroll = () => {
      setVisible(window.scrollY > 560);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener('scroll', onScroll);
  }, [targetRef, resetKey]);

  if (!amazonUrl || dismissed || !visible) return null;

  const formattedRating =
    typeof rating === 'number' && Number.isFinite(rating) && rating > 0
      ? rating.toFixed(1)
      : null;

  return (
    <aside
      aria-label="Quick shop bar"
      className="fixed inset-x-0 bottom-0 z-40 px-3 sm:px-6 pb-3 sm:pb-4 pointer-events-none"
    >
      <div className="max-w-3xl mx-auto pointer-events-auto bg-[#FFFDFA]/95 backdrop-blur-md border border-[#E5DBD1] rounded-2xl px-3.5 sm:px-5 py-2.5 sm:py-3 shadow-[0_12px_36px_-10px_rgba(52,49,47,0.22)] flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0 flex-1">
          {imageUrl && (
            <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-xl overflow-hidden bg-[#F2EAE2] border border-[#EAE1D6] shrink-0">
              <EditorialImage
                src={imageUrl}
                alt={productName}
                fallbackTitle={productName}
                width={96}
                height={96}
                sizes="48px"
                className="w-full h-full object-cover"
              />
            </div>
          )}
          <div className="min-w-0">
            <p className="font-serif text-sm sm:text-base font-semibold text-[#34312F] truncate leading-tight">
              {productName}
            </p>
            <div className="flex items-center gap-2 text-[11px] text-[#7B736C] mt-0.5 tabular-nums">
              {brandName && <span className="hidden sm:inline truncate max-w-[140px]">{brandName}</span>}
              {formattedRating && (
                <span className="inline-flex items-center gap-0.5 text-[#34312F] font-medium">
                  <Star className="w-3 h-3 fill-[#A56572] text-[#A56572]" aria-hidden="true" />
                  <span>{formattedRating}</span>
                </span>
              )}
              {price && (
                <span className="font-medium text-[#34312F]">
                  {price}
                </span>
              )}
              {hasVerdict && (
                <a
                  href="#verdict"
                  className="hidden md:inline text-[#A56572] hover:text-[#7D4652] underline underline-offset-2 font-medium"
                >
                  Jump to verdict
                </a>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={onToggleSave}
            aria-label={isSaved ? 'Remove pick from wishlist' : 'Save pick to wishlist'}
            aria-pressed={isSaved}
            title={isSaved ? 'Saved' : 'Save pick'}
            className={`w-9 h-9 rounded-full border flex items-center justify-center transition-colors cursor-pointer ${
              isSaved
                ? 'bg-[#F4E8E5] border-[#E2C9C2] text-[#A56572]'
                : 'bg-white border-[#DFD5CA] text-[#5E5751] hover:border-[#A56572] hover:text-[#A56572]'
            }`}
          >
            <Bookmark className={`w-4 h-4 ${isSaved ? 'fill-current' : ''}`} strokeWidth={1.75} />
          </button>

          <a
            href={amazonUrl}
            target="_blank"
            rel="noopener noreferrer sponsored nofollow"
            onClick={() =>
              trackAffiliateClick({
                affiliateLinkId,
                productId,
                productName,
                articleId,
                articleSlug,
                source: 'review-sticky-bar',
              })
            }
            className="inline-flex items-center gap-1.5 px-4 sm:px-5 h-9 rounded-full bg-[#A56572] hover:bg-[#925562] text-white text-xs font-medium transition-colors whitespace-nowrap"
          >
            <span>Check Price</span>
            <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          </a>

          <button
            type="button"
            onClick={() => setDismissed(true)}
            aria-label="Hide quick shop bar"
            className="w-8 h-8 rounded-full text-[#8A8078] hover:text-[#34312F] hover:bg-[#F4EEE8] flex items-center justify-center transition-colors cursor-pointer"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>
    </aside>
  );
}
