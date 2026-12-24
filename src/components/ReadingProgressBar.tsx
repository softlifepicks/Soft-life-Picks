import { type RefObject, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowUp, Check, ChevronDown } from 'lucide-react';
import { formatRemainingLabel } from '../lib/readingPace';

export interface ProgressTocItem {
  id: string;
  label: string;
  level?: 2 | 3;
}

export interface ReadingProgressState {
  ratio: number;
  percent: number;
  activeSectionId: string | null;
}

interface ReadingProgressBarProps {
  targetRef: RefObject<HTMLElement | null>;
  resetKey?: string;
  totalMinutes?: number;
  tocItems?: ProgressTocItem[];
  onProgressChange?: (state: ReadingProgressState) => void;
}

interface SectionMarker {
  id: string;
  label: string;
  ratio: number;
}

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

export function ReadingProgressBar({
  targetRef,
  resetKey,
  totalMinutes,
  tocItems,
  onProgressChange,
}: ReadingProgressBarProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const fillRef = useRef<HTMLDivElement>(null);
  const glintRef = useRef<HTMLDivElement>(null);
  const hudRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const onProgressChangeRef = useRef(onProgressChange);
  const tocItemsRef = useRef(tocItems);
  const lastReportedRef = useRef<{ percent: number; section: string | null }>({
    percent: -1,
    section: null,
  });
  const prevResetKeyRef = useRef(resetKey);
  const targetScrollRef = useRef(0);
  const articleTopRef = useRef(0);
  const isDraggingRef = useRef(false);

  const [ratio, setRatio] = useState(0);
  const [markers, setMarkers] = useState<SectionMarker[]>([]);
  const [activeSectionId, setActiveSectionId] = useState<string | null>(null);
  const [showHud, setShowHud] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [hoverInfo, setHoverInfo] = useState<{
    ratio: number;
    xPx: number;
    sectionLabel?: string;
  } | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  useEffect(() => {
    onProgressChangeRef.current = onProgressChange;
  }, [onProgressChange]);

  tocItemsRef.current = tocItems;
  const tocSignature = (tocItems || [])
    .map((item) => `${item.id}:${item.level ?? 2}:${item.label}`)
    .join('|');

  const majorTocItems = useMemo(
    () => (tocItemsRef.current || []).filter((item) => item.level !== 3),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tocSignature]
  );

  const scrollToRatio = useCallback(
    (nextRatio: number, smooth = true) => {
      const clamped = Math.min(1, Math.max(0, nextRatio));
      const maxScroll = targetScrollRef.current;
      const docMax = Math.max(document.documentElement.scrollHeight - window.innerHeight, 0);
      const effectiveMax = maxScroll > 0 ? maxScroll : docMax;
      const top = Math.max(0, Math.round(effectiveMax * clamped));
      const prefersReduced = Boolean(window.matchMedia?.(REDUCED_MOTION_QUERY).matches);
      window.scrollTo({
        top,
        behavior: smooth && !prefersReduced ? 'smooth' : 'auto',
      });
    },
    []
  );

  const scrollToSection = useCallback((id: string) => {
    const el = document.getElementById(id);
    if (!el) return;
    const prefersReduced = Boolean(window.matchMedia?.(REDUCED_MOTION_QUERY).matches);
    el.scrollIntoView({ behavior: prefersReduced ? 'auto' : 'smooth', block: 'start' });
    setMenuOpen(false);
  }, []);

  // Track scroll progress, article bounds, and chapter marker offsets
  useEffect(() => {
    if (prevResetKeyRef.current !== resetKey) {
      prevResetKeyRef.current = resetKey;
      lastReportedRef.current = { percent: -1, section: null };
    }

    let rafId: number | null = null;
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      Boolean(window.matchMedia?.(REDUCED_MOTION_QUERY).matches);

    const computeScrollMetrics = () => {
      const docEl = document.documentElement;
      const maxDocScroll = Math.max(docEl.scrollHeight - window.innerHeight, 0);
      const targetEl = targetRef.current;

      let targetScroll = maxDocScroll;
      let articleTop = 0;

      if (targetEl) {
        const rect = targetEl.getBoundingClientRect();
        articleTop = window.scrollY + rect.top;
        const articleBottom = window.scrollY + rect.bottom;
        const articleEndScroll = articleBottom - window.innerHeight;
        if (articleEndScroll > 0) {
          targetScroll =
            maxDocScroll > 0 ? Math.min(articleEndScroll, maxDocScroll) : articleEndScroll;
        }
      }

      targetScrollRef.current = targetScroll;
      articleTopRef.current = articleTop;
      return { targetScroll, maxDocScroll };
    };

    const recomputeMarkers = () => {
      const { targetScroll } = computeScrollMetrics();
      const currentMajor = (tocItemsRef.current || []).filter((item) => item.level !== 3);
      if (targetScroll <= 0 || currentMajor.length === 0) {
        setMarkers((prev) => (prev.length === 0 ? prev : []));
        return;
      }
      const nextMarkers: SectionMarker[] = [];
      for (const item of currentMajor) {
        const el = document.getElementById(item.id);
        if (!el) continue;
        const elScrollY = window.scrollY + el.getBoundingClientRect().top - 110;
        const r = Math.min(0.98, Math.max(0.02, elScrollY / targetScroll));
        nextMarkers.push({ id: item.id, label: item.label, ratio: r });
      }
      setMarkers((prev) => {
        if (
          prev.length === nextMarkers.length &&
          prev.every(
            (m, i) =>
              m.id === nextMarkers[i].id &&
              m.label === nextMarkers[i].label &&
              Math.abs(m.ratio - nextMarkers[i].ratio) < 0.001
          )
        ) {
          return prev;
        }
        return nextMarkers;
      });
    };

    const updateProgress = () => {
      rafId = null;
      const fill = fillRef.current;
      const glint = glintRef.current;
      const track = trackRef.current;
      if (!fill || !track) return;

      const { targetScroll } = computeScrollMetrics();
      const nextRatio =
        targetScroll > 0 ? Math.min(1, Math.max(0, window.scrollY / targetScroll)) : 0;
      const nextPercent = Math.round(nextRatio * 100);
      const smoothTransition =
        prefersReducedMotion || isDraggingRef.current
          ? 'none'
          : 'transform 120ms cubic-bezier(0.22, 1, 0.36, 1)';

      fill.style.transform = `scaleX(${nextRatio})`;
      fill.style.transition = smoothTransition;

      if (glint) {
        const xPx = Math.max(0, nextRatio * track.clientWidth);
        glint.style.transform = `translate3d(${xPx}px, -50%, 0)`;
        glint.style.opacity = nextRatio > 0.01 && nextRatio < 0.995 ? '1' : '0';
        glint.style.transition =
          prefersReducedMotion || isDraggingRef.current
            ? 'none'
            : 'transform 120ms cubic-bezier(0.22, 1, 0.36, 1), opacity 200ms ease';
      }

      // Active section lookup
      let currentSection: string | null = null;
      const currentToc = tocItemsRef.current;
      if (currentToc && currentToc.length > 0) {
        const viewportLine = 150;
        for (const item of currentToc) {
          const el = document.getElementById(item.id);
          if (!el) continue;
          if (el.getBoundingClientRect().top <= viewportLine) {
            currentSection = item.id;
          }
        }
      }

      const nextShowHud = window.scrollY > 180;
      setShowHud((prev) => (prev === nextShowHud ? prev : nextShowHud));

      const last = lastReportedRef.current;
      if (nextPercent !== last.percent || currentSection !== last.section) {
        lastReportedRef.current = { percent: nextPercent, section: currentSection };
        setRatio(nextRatio);
        setActiveSectionId(currentSection);
        onProgressChangeRef.current?.({
          ratio: nextRatio,
          percent: nextPercent,
          activeSectionId: currentSection,
        });
      }
    };

    const scheduleUpdate = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(updateProgress);
    };

    const handleResize = () => {
      recomputeMarkers();
      scheduleUpdate();
    };

    recomputeMarkers();
    updateProgress();

    // Delay one marker recomputation after layout/images settle
    const settleTimer = window.setTimeout(recomputeMarkers, 450);

    window.addEventListener('scroll', scheduleUpdate, { passive: true });
    window.addEventListener('resize', handleResize, { passive: true });
    window.addEventListener('load', handleResize);

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(handleResize);
      if (targetRef.current) resizeObserver.observe(targetRef.current);
      resizeObserver.observe(document.documentElement);
    }

    return () => {
      window.clearTimeout(settleTimer);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', scheduleUpdate);
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('load', handleResize);
      resizeObserver?.disconnect();
    };
  }, [targetRef, resetKey, totalMinutes, tocSignature]);

  // Close HUD section jump menu on outside click / Escape
  useEffect(() => {
    if (!menuOpen) return;
    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (hudRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setMenuOpen(false);
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [menuOpen]);

  const resolvePointerInfo = useCallback(
    (clientX: number) => {
      const track = trackRef.current;
      if (!track) return null;
      const rect = track.getBoundingClientRect();
      if (rect.width <= 0) return null;
      const rawRatio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
      const xPx = Math.min(rect.width - 12, Math.max(12, clientX - rect.left));
      // Find closest preceding chapter marker
      let sectionLabel: string | undefined;
      for (const m of markers) {
        if (m.ratio <= rawRatio + 0.025) {
          sectionLabel = m.label;
        }
      }
      return { ratio: rawRatio, xPx, sectionLabel };
    },
    [markers]
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const info = resolvePointerInfo(e.clientX);
    if (!info) return;
    isDraggingRef.current = true;
    setIsDragging(true);
    setHoverInfo(info);
    e.currentTarget.setPointerCapture?.(e.pointerId);
    scrollToRatio(info.ratio, false);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const info = resolvePointerInfo(e.clientX);
    if (!info) return;
    setHoverInfo(info);
    if (isDraggingRef.current) {
      scrollToRatio(info.ratio, false);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isDraggingRef.current) {
      isDraggingRef.current = false;
      setIsDragging(false);
      e.currentTarget.releasePointerCapture?.(e.pointerId);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      e.preventDefault();
      scrollToRatio(ratio + 0.05, true);
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      e.preventDefault();
      scrollToRatio(ratio - 0.05, true);
    } else if (e.key === 'Home') {
      e.preventDefault();
      scrollToRatio(0, true);
    } else if (e.key === 'End') {
      e.preventDefault();
      scrollToRatio(1, true);
    }
  };

  if (typeof document === 'undefined') return null;

  const percent = Math.round(ratio * 100);
  const isFinished = ratio >= 0.985;
  const remainingText =
    typeof totalMinutes === 'number' && totalMinutes > 0
      ? formatRemainingLabel(totalMinutes, ratio)
      : `${percent}% read`;
  const activeSectionLabel = tocItems?.find((i) => i.id === activeSectionId)?.label;
  const ringRadius = 6.5;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringDashOffset = ringCircumference * (1 - ratio);

  return createPortal(
    <>
      {/* Interactive Scrubbable Top Reading Progress Track */}
      <div
        ref={trackRef}
        role="slider"
        tabIndex={0}
        aria-label="Interactive article reading progress"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        aria-valuetext={
          typeof totalMinutes === 'number' && totalMinutes > 0
            ? `${percent}% read, ${remainingText}`
            : `${percent}% read`
        }
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onPointerLeave={() => {
          if (!isDraggingRef.current) setHoverInfo(null);
        }}
        onKeyDown={handleKeyDown}
        className={`group fixed top-0 left-0 right-0 z-[45] h-4 cursor-pointer select-none touch-none focus-visible:outline-none ${
          showHud || hoverInfo || isDragging ? 'opacity-100' : 'opacity-90 hover:opacity-100'
        } transition-opacity duration-200`}
      >
        {/* Visual Track Bar */}
        <div
          className={`relative w-full transition-all duration-200 bg-[#C9A98F]/18 ${
            isDragging ? 'h-[6px]' : 'h-[3px] group-hover:h-[5px]'
          }`}
        >
          <div
            ref={fillRef}
            className="h-full w-full origin-left scale-x-0 rounded-r-full bg-gradient-to-r from-[#A56572] via-[#D4958A] to-[#EBC4B4] will-change-transform"
          />

          {/* Subtle Chapter Tick Markers */}
          {markers.map((marker) => (
            <span
              key={marker.id}
              aria-hidden="true"
              style={{ left: `${marker.ratio * 100}%` }}
              className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full transition-all duration-150 pointer-events-none ${
                ratio >= marker.ratio
                  ? 'w-[3px] h-[3px] bg-white/85 group-hover:w-[5px] group-hover:h-[5px]'
                  : 'w-[3px] h-[3px] bg-[#8C715B]/55 group-hover:w-[5px] group-hover:h-[5px]'
              }`}
            />
          ))}

          {/* Moving Leading Glint */}
          <div
            ref={glintRef}
            aria-hidden="true"
            className="absolute top-1/2 -left-1.5 w-3 h-[5px] rounded-full bg-[#F5D6C8] shadow-[0_0_8px_2px_rgba(229,182,163,0.75)] opacity-0 pointer-events-none will-change-transform"
          />
        </div>

        {/* Hover / Scrub Live Tooltip */}
        {hoverInfo && (
          <div
            style={{
              left: `${Math.min(
                Math.max(hoverInfo.xPx, 96),
                Math.max(96, (trackRef.current?.clientWidth || 320) - 96)
              )}px`,
            }}
            className="fixed top-4 -translate-x-1/2 z-[46] pointer-events-none px-2.5 py-1 rounded-full bg-[#2E2926]/95 text-white text-[10px] font-medium shadow-lg whitespace-nowrap flex items-center gap-1.5"
          >
            {hoverInfo.sectionLabel && (
              <>
                <span className="max-w-[160px] truncate">{hoverInfo.sectionLabel}</span>
                <span aria-hidden="true" className="opacity-45">
                  ·
                </span>
              </>
            )}
            <span className="tabular-nums">{Math.round(hoverInfo.ratio * 100)}%</span>
            {typeof totalMinutes === 'number' && totalMinutes > 0 && (
              <>
                <span aria-hidden="true" className="opacity-45">
                  ·
                </span>
                <span className="tabular-nums opacity-85">
                  {formatRemainingLabel(totalMinutes, hoverInfo.ratio)}
                </span>
              </>
            )}
          </div>
        )}
      </div>

      {/* Desktop Calm Floating Reading Progress Pill (hidden on mobile to preserve viewport) */}
      <div
        ref={hudRef}
        className={`hidden sm:flex fixed top-3 right-4 z-[44] items-center transition-all duration-250 ${
          showHud || menuOpen
            ? 'opacity-100 translate-y-0 pointer-events-auto'
            : 'opacity-0 -translate-y-2 pointer-events-none'
        }`}
      >
        <button
          type="button"
          onClick={() => {
            if (majorTocItems.length > 0) {
              setMenuOpen((prev) => !prev);
            } else {
              scrollToRatio(0, true);
            }
          }}
          aria-expanded={majorTocItems.length > 0 ? menuOpen : undefined}
          aria-label={`Reading progress: ${percent}% complete, ${remainingText}. ${
            majorTocItems.length > 0 ? 'Click to jump between sections.' : 'Click to scroll to top.'
          }`}
          className="inline-flex items-center gap-2 pl-2 pr-2.5 py-1 rounded-full bg-[#FFFDFA]/94 backdrop-blur-md border border-[#E2D6CB] hover:border-[#A56572] shadow-sm text-[11px] font-medium text-[#34312F] cursor-pointer whitespace-nowrap"
        >
          <svg
            viewBox="0 0 18 18"
            className="w-4 h-4 -rotate-90 shrink-0"
            aria-hidden="true"
          >
            <circle
              cx="9"
              cy="9"
              r={ringRadius}
              fill="none"
              stroke="#EFE8E1"
              strokeWidth="2"
            />
            <circle
              cx="9"
              cy="9"
              r={ringRadius}
              fill="none"
              stroke={isFinished ? '#56845F' : '#A56572'}
              strokeWidth="2"
              strokeLinecap="round"
              strokeDasharray={ringCircumference}
              strokeDashoffset={ringDashOffset}
            />
          </svg>
          {isFinished ? (
            <span className="inline-flex items-center gap-1 text-[#32593A]">
              <Check className="w-3 h-3" strokeWidth={2.2} aria-hidden="true" />
              <span>Finished</span>
            </span>
          ) : (
            <span className="tabular-nums flex items-center gap-1.5">
              <span>{percent}%</span>
              {typeof totalMinutes === 'number' && totalMinutes > 0 && (
                <>
                  <span aria-hidden="true" className="text-[#C5BBB2]">
                    ·
                  </span>
                  <span className="text-[#6B645E]">{remainingText}</span>
                </>
              )}
            </span>
          )}
          {majorTocItems.length > 0 && (
            <ChevronDown
              className={`w-3 h-3 text-[#7B736C] transition-transform duration-200 ${
                menuOpen ? 'rotate-180' : ''
              }`}
              aria-hidden="true"
            />
          )}
        </button>

        {/* Quick Section Jump Popover */}
        {menuOpen && majorTocItems.length > 0 && (
          <div
            ref={menuRef}
            role="menu"
            aria-label="Jump to article section"
            className="absolute top-full right-0 mt-2 w-64 rounded-2xl bg-[#FFFDFA] border border-[#E2D6CB] shadow-lg p-3 space-y-2 dropdown-panel-transition"
          >
            <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-[#EFE8E1]">
              <span className="text-[11px] font-medium text-[#8C715B]">
                {activeSectionLabel ? 'Jump to section' : 'Reading progress'}
              </span>
              <span className="text-[11px] text-[#6B645E] tabular-nums">
                {percent}% · {remainingText}
              </span>
            </div>
            <div className="max-h-60 overflow-y-auto space-y-0.5 pr-0.5">
              {majorTocItems.map((item) => {
                const isActive = item.id === activeSectionId;
                const marker = markers.find((m) => m.id === item.id);
                const passed = Boolean(marker && ratio >= marker.ratio + 0.01 && !isActive);
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="menuitem"
                    onClick={() => scrollToSection(item.id)}
                    className={`w-full text-left flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl text-xs transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-[#F4E8E5] text-[#7D4652] font-medium'
                        : 'text-[#4A4643] hover:bg-[#F8F4F0] hover:text-[#34312F]'
                    }`}
                  >
                    <span className="truncate">{item.label}</span>
                    {passed && (
                      <Check
                        className="w-3 h-3 text-[#56845F] shrink-0"
                        strokeWidth={2.2}
                        aria-hidden="true"
                      />
                    )}
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                scrollToRatio(0, true);
              }}
              className="w-full flex items-center justify-center gap-1.5 pt-1.5 border-t border-[#EFE8E1] text-[11px] font-medium text-[#6B645E] hover:text-[#A56572] transition-colors cursor-pointer"
            >
              <ArrowUp className="w-3 h-3" aria-hidden="true" />
              <span>Back to top</span>
            </button>
          </div>
        )}
      </div>
    </>,
    document.body
  );
}
