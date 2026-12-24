import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  FileText,
  MapPin,
  Users,
  X,
} from 'lucide-react';
import type { DirectoryAuthor } from '../lib/authors';
import { smoothScrollToElement } from '../lib/smoothScroll';
import { EditorialImage } from './EditorialImage';
import { AuthorProfileCard } from './AuthorProfileCard';

interface AuthorBadgeFiltersProps {
  authors: DirectoryAuthor[];
  selectedAuthor: string;
  feedType: 'blog' | 'reviews';
  totalCount: number;
  onSelectAuthor: (authorKey: string) => void;
  scrollTargetId?: string;
}

export function AuthorBadgeFilters({
  authors,
  selectedAuthor,
  feedType,
  totalCount,
  onSelectAuthor,
  scrollTargetId,
}: AuthorBadgeFiltersProps) {
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const pillRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);
  const [indicator, setIndicator] = useState<{
    left: number;
    width: number;
    ready: boolean;
    isAll: boolean;
  }>({ left: 0, width: 0, ready: false, isAll: true });

  const selectedLower = selectedAuthor.trim().toLowerCase();
  const isAllActive = !selectedAuthor || selectedAuthor === 'all';

  const activeAuthorKey = isAllActive
    ? '__all__'
    : authors.find(
        (a) =>
          a.key.toLowerCase() === selectedLower ||
          a.displayName.toLowerCase() === selectedLower
      )?.key || '__all__';

  const updateScrollState = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 4);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  }, []);

  const updateIndicator = useCallback(
    (shouldCenter = false) => {
      const track = trackRef.current;
      const scroller = scrollerRef.current;
      const activeEl = pillRefs.current.get(activeAuthorKey);
      if (!track || !activeEl) {
        setIndicator((prev) => ({ ...prev, ready: false }));
        return;
      }

      const left = activeEl.offsetLeft;
      const width = activeEl.offsetWidth;
      setIndicator({
        left,
        width,
        ready: width > 0,
        isAll: activeAuthorKey === '__all__',
      });

      if (shouldCenter && scroller) {
        const targetLeft = left - scroller.clientWidth / 2 + width / 2;
        scroller.scrollTo({
          left: Math.max(0, targetLeft),
          behavior: 'smooth',
        });
      }
    },
    [activeAuthorKey]
  );

  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    updateScrollState();
    const raf = window.requestAnimationFrame(() => updateIndicator(false));
    scroller.addEventListener('scroll', updateScrollState, { passive: true });
    const ro =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            updateScrollState();
            updateIndicator(false);
          })
        : null;
    ro?.observe(scroller);
    if (trackRef.current) ro?.observe(trackRef.current);
    window.addEventListener('resize', updateScrollState);
    return () => {
      window.cancelAnimationFrame(raf);
      scroller.removeEventListener('scroll', updateScrollState);
      ro?.disconnect();
      window.removeEventListener('resize', updateScrollState);
    };
  }, [authors.length, totalCount, updateScrollState, updateIndicator]);

  useEffect(() => {
    const raf = window.requestAnimationFrame(() => updateIndicator(true));
    return () => window.cancelAnimationFrame(raf);
  }, [activeAuthorKey, updateIndicator]);

  if (authors.length === 0) return null;

  const getCount = (author: DirectoryAuthor) =>
    feedType === 'reviews' ? author.reviewCount : author.blogCount;

  const handleSelect = (key: string) => {
    const isAlreadyActive = selectedLower === key.toLowerCase();
    onSelectAuthor(isAlreadyActive ? 'all' : key);
    if (scrollTargetId && !isAlreadyActive) {
      smoothScrollToElement(scrollTargetId);
    }
  };

  const scrollRail = (direction: 'left' | 'right') => {
    const el = scrollerRef.current;
    if (!el) return;
    const distance = Math.max(220, Math.round(el.clientWidth * 0.65));
    el.scrollBy({
      left: direction === 'left' ? -distance : distance,
      behavior: 'smooth',
    });
  };

  const setPillRef = (key: string) => (el: HTMLButtonElement | null) => {
    if (el) pillRefs.current.set(key, el);
    else pillRefs.current.delete(key);
  };

  return (
    <div
      className="flex items-center gap-2.5 min-w-0"
      role="group"
      aria-label={`Quick filter ${feedType === 'reviews' ? 'reviews' : 'blog posts'} by author`}
    >
      <span className="inline-flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-[#7B736C] shrink-0 whitespace-nowrap">
        <Users className="w-3.5 h-3.5 text-[#A56572]" aria-hidden="true" />
        <span className="hidden sm:inline">Writers:</span>
      </span>

      <div className="relative flex-1 min-w-0">
        {/* Animated Left Scroll Chevron */}
        <button
          type="button"
          aria-label="Scroll authors left"
          aria-hidden={!canScrollLeft}
          tabIndex={canScrollLeft ? 0 : -1}
          onClick={() => scrollRail('left')}
          className={`absolute left-0 top-1/2 -translate-y-1/2 z-20 w-7 h-7 rounded-full bg-[#FFFDFA] border border-[#DFD5CA] text-[#34312F] hover:border-[#A56572] hover:text-[#A56572] active:scale-95 flex items-center justify-center matte-shadow-xs transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none cursor-pointer ${
            canScrollLeft
              ? 'opacity-100 translate-x-0 scale-100 pointer-events-auto'
              : 'opacity-0 -translate-x-2 scale-90 pointer-events-none'
          }`}
        >
          <ChevronLeft className="w-4 h-4" aria-hidden="true" />
        </button>

        {/* Scrollable Rail */}
        <div
          ref={scrollerRef}
          className={`flex items-center overflow-x-auto scroll-smooth snap-x py-1.5 px-0.5 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden transition-[mask-image] duration-300 ${
            canScrollLeft && canScrollRight
              ? '[mask-image:linear-gradient(to_right,transparent,black_38px,black_calc(100%-38px),transparent)]'
              : canScrollLeft
              ? '[mask-image:linear-gradient(to_right,transparent,black_38px,black_100%)]'
              : canScrollRight
              ? '[mask-image:linear-gradient(to_right,black_0%,black_calc(100%-38px),transparent)]'
              : ''
          }`}
        >
          <div ref={trackRef} className="relative flex items-center gap-2 flex-nowrap">
            {/* Sliding Active Highlight Capsule */}
            <div
              aria-hidden="true"
              className={`absolute top-0 bottom-0 left-0 rounded-full pointer-events-none transition-[transform,width,background-color,opacity,box-shadow] duration-[360ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
                indicator.ready ? 'opacity-100' : 'opacity-0'
              } ${
                indicator.isAll
                  ? 'bg-[#34312F] ring-2 ring-[#34312F]/15 matte-shadow-xs'
                  : 'bg-[#A56572] ring-2 ring-[#A56572]/20 matte-shadow-xs'
              }`}
              style={{
                width: `${indicator.width}px`,
                transform: `translate3d(${indicator.left}px, 0, 0)`,
              }}
            />

            {/* All Writers Pill */}
            <button
              ref={setPillRef('__all__')}
              type="button"
              aria-pressed={activeAuthorKey === '__all__'}
              onClick={() => onSelectAuthor('all')}
              className={`relative z-10 snap-start inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border text-xs font-medium whitespace-nowrap shrink-0 transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none hover:-translate-y-0.5 active:scale-[0.96] cursor-pointer ${
                activeAuthorKey === '__all__'
                  ? 'border-transparent bg-transparent text-white'
                  : 'bg-[#FFFDFA] border-[#DFD5CA] text-[#5E5751] hover:border-[#C9A98F] hover:text-[#34312F]'
              }`}
            >
              <span>All Writers</span>
              <span
                className={`inline-flex items-center justify-center min-w-[1.2rem] px-1 py-0.5 rounded-full text-[10px] leading-none font-semibold tabular-nums transition-colors duration-300 ${
                  activeAuthorKey === '__all__'
                    ? 'bg-white/20 text-white'
                    : 'bg-[#F4ECE7] text-[#7B736C]'
                }`}
              >
                {totalCount}
              </span>
            </button>

            {/* Individual Author Pills */}
            {authors.map((author) => {
              const count = getCount(author);
              const active = activeAuthorKey === author.key;

              return (
                <button
                  key={author.key}
                  ref={setPillRef(author.key)}
                  type="button"
                  aria-pressed={active}
                  onClick={() => handleSelect(author.key)}
                  className={`group/pill relative z-10 snap-start inline-flex items-center gap-2 pl-1.5 pr-3 py-1 rounded-full border text-xs font-medium whitespace-nowrap shrink-0 transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none hover:-translate-y-0.5 active:scale-[0.96] cursor-pointer ${
                    active
                      ? 'border-transparent bg-transparent text-white'
                      : 'bg-[#FFFDFA] border-[#DFD5CA] text-[#34312F] hover:border-[#C9A98F] hover:bg-[#FAF7F4]'
                  }`}
                >
                  <span
                    className={`w-5 h-5 rounded-full overflow-hidden border bg-[#F4E8E5] text-[#A56572] flex items-center justify-center font-serif text-[10px] font-semibold shrink-0 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover/pill:scale-105 ${
                      active ? 'border-white/50 scale-105' : 'border-[#E7DFD7]'
                    }`}
                  >
                    {author.avatarUrl ? (
                      <EditorialImage
                        src={author.avatarUrl}
                        alt={author.displayName}
                        fallbackTitle={author.displayName}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <span>{author.displayName.charAt(0).toUpperCase()}</span>
                    )}
                  </span>
                  <span>{author.displayName}</span>
                  <span
                    className={`inline-flex items-center justify-center min-w-[1.15rem] px-1 py-0.5 rounded-full text-[10px] leading-none font-semibold tabular-nums transition-colors duration-300 ${
                      active ? 'bg-white/25 text-white' : 'bg-[#F4ECE7] text-[#7B736C]'
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}

            <Link
              to="/authors"
              className="group/all relative z-10 snap-start inline-flex items-center gap-1 px-3 py-1.5 rounded-full border border-dashed border-[#DFD5CA] hover:border-[#A56572] text-xs font-medium text-[#A56572] hover:bg-[#FFFDFA] whitespace-nowrap shrink-0 transition-all duration-200 hover:-translate-y-0.5 active:scale-[0.96]"
            >
              <span>All Authors</span>
              <ArrowRight
                className="w-3 h-3 transition-transform duration-200 group-hover/all:translate-x-0.5"
                aria-hidden="true"
              />
            </Link>
          </div>
        </div>

        {/* Animated Right Scroll Chevron */}
        <button
          type="button"
          aria-label="Scroll authors right"
          aria-hidden={!canScrollRight}
          tabIndex={canScrollRight ? 0 : -1}
          onClick={() => scrollRail('right')}
          className={`absolute right-0 top-1/2 -translate-y-1/2 z-20 w-7 h-7 rounded-full bg-[#FFFDFA] border border-[#DFD5CA] text-[#34312F] hover:border-[#A56572] hover:text-[#A56572] active:scale-95 flex items-center justify-center matte-shadow-xs transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none cursor-pointer ${
            canScrollRight
              ? 'opacity-100 translate-x-0 scale-100 pointer-events-auto'
              : 'opacity-0 translate-x-2 scale-90 pointer-events-none'
          }`}
        >
          <ChevronRight className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

interface ActiveAuthorBannerProps {
  author: DirectoryAuthor;
  onClear: () => void;
}

export function ActiveAuthorBanner({ author, onClear }: ActiveAuthorBannerProps) {
  return (
    <div className="panel-transition space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[11px] uppercase tracking-widest text-[#A56572] font-medium">
          Filtered by Author
        </p>
        <button
          type="button"
          onClick={onClear}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#7B736C] hover:text-[#A56572] transition-colors cursor-pointer"
        >
          <X className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Show all writers</span>
        </button>
      </div>
      <AuthorProfileCard author={author} variant="editorial" showDirectoryLink />
    </div>
  );
}

interface BrowseAuthorsShelfProps {
  authors: DirectoryAuthor[];
  feedType: 'blog' | 'reviews';
  onSelectAuthor: (authorKey: string) => void;
  scrollTargetId?: string;
}

export function BrowseAuthorsShelf({
  authors,
  feedType,
  onSelectAuthor,
  scrollTargetId,
}: BrowseAuthorsShelfProps) {
  if (authors.length === 0) return null;

  const displayAuthors = authors.slice(0, 6);
  const heading =
    feedType === 'reviews' ? 'Discover Reviews by Writer' : 'Meet the Writers Behind the Journal';
  const subLabel = feedType === 'reviews' ? 'Trusted Reviewers' : 'Editorial Contributors';

  return (
    <section
      aria-label={heading}
      className="max-w-6xl mx-auto px-5 sm:px-8 pt-6 pb-14 border-t border-[#EFE8E1]"
    >
      <div className="flex flex-wrap items-end justify-between gap-4 mb-7 pt-8">
        <div>
          <p className="text-xs uppercase tracking-widest text-[#A56572] font-medium mb-1">
            {subLabel}
          </p>
          <h2 className="font-serif text-2xl sm:text-3xl font-semibold text-[#34312F]">
            {heading}
          </h2>
        </div>
        <Link
          to="/authors"
          className="group inline-flex items-center gap-1.5 text-xs font-medium text-[#A56572] hover:text-[#7D4652] transition-colors"
        >
          <span>Explore full directory</span>
          <ArrowRight className="w-3.5 h-3.5 transition-transform duration-200 group-hover:translate-x-0.5" />
        </Link>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
        {displayAuthors.map((author) => {
          const count = feedType === 'reviews' ? author.reviewCount : author.blogCount;
          const unitLabel =
            feedType === 'reviews'
              ? count === 1
                ? 'review'
                : 'reviews'
              : count === 1
              ? 'story'
              : 'stories';
          const profileUrl = `/authors/${encodeURIComponent(author.slug)}`;

          return (
            <article
              key={author.key}
              className="group matte-card rounded-2xl p-5 flex flex-col justify-between gap-4"
            >
              <button
                type="button"
                onClick={() => {
                  onSelectAuthor(author.key);
                  if (scrollTargetId) smoothScrollToElement(scrollTargetId);
                }}
                className="text-left flex flex-col gap-3 cursor-pointer"
              >
                <div className="flex items-start gap-3.5">
                  <div className="w-14 h-14 rounded-full overflow-hidden border border-[#E7DFD7] bg-[#F4E8E5] shrink-0 flex items-center justify-center font-serif text-xl font-semibold text-[#A56572] group-hover:border-[#C9A98F] transition-colors">
                    {author.avatarUrl ? (
                      <EditorialImage
                        src={author.avatarUrl}
                        alt={author.displayName}
                        fallbackTitle={author.displayName}
                        className="w-full h-full object-cover matte-img-zoom"
                      />
                    ) : (
                      <span>{author.displayName.charAt(0).toUpperCase()}</span>
                    )}
                  </div>
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <p className="text-[10px] uppercase tracking-widest text-[#A56572] font-medium truncate">
                      {author.roleLabel}
                    </p>
                    <h3 className="font-serif text-lg font-semibold text-[#34312F] group-hover:text-[#A56572] transition-colors leading-snug truncate">
                      {author.displayName}
                    </h3>
                    {author.location && (
                      <p className="inline-flex items-center gap-1 text-[11px] text-[#7B736C] truncate max-w-full">
                        <MapPin className="w-3 h-3 shrink-0" aria-hidden="true" />
                        <span className="truncate">{author.location}</span>
                      </p>
                    )}
                  </div>
                </div>

                {author.expertise ? (
                  <p className="text-xs text-[#7B736C] line-clamp-1">
                    Covers: <span className="text-[#5E5751]">{author.expertise}</span>
                  </p>
                ) : (
                  <p className="text-xs text-[#5E5751] line-clamp-2 leading-relaxed">
                    {author.bio}
                  </p>
                )}
              </button>

              <div className="pt-3 border-t border-[#F3ECE6] flex items-center justify-between gap-3 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    onSelectAuthor(author.key);
                    if (scrollTargetId) smoothScrollToElement(scrollTargetId);
                  }}
                  className="inline-flex items-center gap-1.5 font-medium text-[#34312F] hover:text-[#A56572] transition-colors cursor-pointer tabular-nums"
                >
                  {feedType === 'reviews' ? (
                    <FileText className="w-3.5 h-3.5 text-[#A56572]" aria-hidden="true" />
                  ) : (
                    <BookOpen className="w-3.5 h-3.5 text-[#A56572]" aria-hidden="true" />
                  )}
                  <span>
                    Filter {count} {unitLabel}
                  </span>
                </button>

                <Link
                  to={profileUrl}
                  className="inline-flex items-center gap-1 text-[#7B736C] hover:text-[#A56572] transition-colors whitespace-nowrap"
                >
                  <span>Profile</span>
                  <ArrowRight className="w-3 h-3" aria-hidden="true" />
                </Link>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
