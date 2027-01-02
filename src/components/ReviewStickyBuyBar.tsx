import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Bookmark, ExternalLink, X } from 'lucide-react';
import { trackAffiliateClick } from '../lib/cmsService';
import { EditorialImage } from './EditorialImage';

interface ReviewStickyBuyBarProps {
  targetRef: React.RefObject<HTMLElement | null>;
  resetKey: string;
  productName: string;
  brandName?: string;
  price?: string;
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

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const isShowing = Boolean(amazonUrl) && !dismissed && visible;
    if (isShowing) {
      document.documentElement.style.setProperty('--sticky-bar-offset', '72px');
    } else {
      document.documentElement.style.removeProperty('--sticky-bar-offset');
    }
    return () => {
      document.documentElement.style.removeProperty('--sticky-bar-offset');
    };
  }, [amazonUrl, dismissed, visible]);

  if (!amazonUrl || dismissed || !visible || typeof document === 'undefined') return null;

  return createPortal(
    <aside
      aria-label="Quick shop bar"
      className="fixed inset-x-0 bottom-0 z-40 pb-3 sm:pb-4 pointer-events-none"
    >
      <div className="max-w-6xl mx-auto px-3 sm:px-8 pointer-events-none">
        <div className="grid grid-cols-1 lg:grid-cols-12 lg:gap-10 pointer-events-none">
          <div className="lg:col-span-8 pointer-events-auto bg-[#FFFDFA] border border-[#E8DDD4] rounded-2xl px-3.5 sm:px-5 py-2.5 sm:py-3 shadow-[0_12px_36px_-10px_rgba(52,49,47,0.22)] flex items-center justify-between gap-2.5 sm:gap-3">
        <div className="flex items-center gap-3 min-w-0 flex-1">
          {imageUrl && (
            <div className="hidden sm:block w-11 h-11 rounded-xl overflow-hidden bg-[#F2EAE2] border border-[#EAE1D6] shrink-0">
              <EditorialImage
                src={imageUrl}
                alt={productName}
                fallbackTitle={productName}
                width={88}
                height={88}
                sizes="44px"
                className="w-full h-full object-cover"
              />
            </div>
          )}
          <div className="min-w-0">
            <p className="font-serif text-sm sm:text-base font-semibold text-[#34312F] truncate leading-tight">
              {productName}
            </p>
            <div className="flex items-center gap-2 text-[11px] text-[#7B736C] mt-0.5 tabular-nums min-w-0">
              {brandName && <span className="hidden md:inline truncate max-w-[130px]">{brandName}</span>}
              {price && (
                <span className="font-medium text-[#34312F] shrink-0">
                  {price}
                </span>
              )}
              {hasVerdict && (
                <a
                  href="#verdict"
                  className="hidden sm:inline text-[#A56572] hover:text-[#7D4652] underline underline-offset-2 font-medium whitespace-nowrap shrink-0"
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
            className={`w-9 h-9 rounded-full border flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
              isSaved
                ? 'bg-[#F4E8E5] border-[#E2C9C2] text-[#A56572]'
                : 'bg-[#FCF9F4] border-[#EAE1D6] text-[#5E5751] hover:border-[#A56572] hover:text-[#A56572]'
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
            className="inline-flex items-center gap-1.5 px-3.5 sm:px-5 h-9 rounded-full bg-[#A56572] hover:bg-[#925562] text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0"
          >
            <span>Check Price</span>
            <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          </a>

          <button
            type="button"
            onClick={() => setDismissed(true)}
            aria-label="Hide quick shop bar"
            className="w-8 h-8 rounded-full text-[#7B736C] hover:text-[#34312F] hover:bg-[#F2EAE2] flex items-center justify-center transition-colors cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
          </div>
        </div>
      </div>
    </aside>,
    document.body
  );
}
