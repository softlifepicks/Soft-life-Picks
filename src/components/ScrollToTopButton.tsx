import { useEffect, useRef, useState } from 'react';
import { ArrowUp } from 'lucide-react';
import { smoothScrollToTop } from '../lib/smoothScroll';

const SHOW_THRESHOLD_PX = 360;
const RING_RADIUS = 20;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

export function ScrollToTopButton() {
  const [visible, setVisible] = useState(false);
  const progressCircleRef = useRef<SVGCircleElement>(null);
  const visibleRef = useRef(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    let rafId: number | null = null;
    let maxScroll = 0;

    const measureMaxScroll = () => {
      maxScroll = Math.max(
        document.documentElement.scrollHeight - window.innerHeight,
        0
      );
    };

    const update = () => {
      rafId = null;
      const scrollY = window.scrollY || document.documentElement.scrollTop || 0;
      if (maxScroll <= 0) measureMaxScroll();
      const ratio = maxScroll > 0 ? Math.min(1, Math.max(0, scrollY / maxScroll)) : 0;

      if (progressCircleRef.current) {
        const offset = RING_CIRCUMFERENCE * (1 - ratio);
        progressCircleRef.current.style.strokeDashoffset = String(offset);
      }

      const shouldShow = scrollY > SHOW_THRESHOLD_PX;
      if (shouldShow !== visibleRef.current) {
        visibleRef.current = shouldShow;
        setVisible(shouldShow);
      }
    };

    const schedule = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(update);
    };

    const handleResize = () => {
      measureMaxScroll();
      schedule();
    };

    measureMaxScroll();
    update();
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', handleResize, { passive: true });

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && document.body) {
      resizeObserver = new ResizeObserver(handleResize);
      resizeObserver.observe(document.body);
    }

    return () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', handleResize);
      resizeObserver?.disconnect();
    };
  }, []);

  return (
    <button
      type="button"
      onClick={() => smoothScrollToTop()}
      aria-label="Scroll to top"
      title="Back to top"
      tabIndex={visible ? 0 : -1}
      aria-hidden={!visible}
      className={`group fixed bottom-[calc(1.25rem+var(--sticky-bar-offset,0px))] right-5 lg:bottom-7 lg:right-7 z-30 w-11 h-11 rounded-full bg-[#FCF9F4] text-[#34312F] hover:text-[#A56572] matte-shadow-sm border border-[#E8DDD4] hover:border-[#C3A68D] inline-flex items-center justify-center cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A56572]/40 focus-visible:ring-offset-2 transition-[opacity,transform,bottom,color,border-color,box-shadow,background-color] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
        visible
          ? 'opacity-100 translate-y-0 scale-100 pointer-events-auto'
          : 'opacity-0 translate-y-3 scale-90 pointer-events-none'
      }`}
    >
      <svg
        className="absolute inset-0 w-full h-full -rotate-90 pointer-events-none"
        viewBox="0 0 44 44"
        aria-hidden="true"
      >
        <circle
          cx="22"
          cy="22"
          r={RING_RADIUS}
          fill="none"
          stroke="#EFE8E1"
          strokeWidth="1.75"
        />
        <circle
          ref={progressCircleRef}
          cx="22"
          cy="22"
          r={RING_RADIUS}
          fill="none"
          stroke="#A56572"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeDasharray={RING_CIRCUMFERENCE}
          strokeDashoffset={RING_CIRCUMFERENCE}
        />
      </svg>
      <ArrowUp className="w-4 h-4 relative z-10 transition-transform duration-200 group-hover:-translate-y-0.5" strokeWidth={1.85} />
    </button>
  );
}
