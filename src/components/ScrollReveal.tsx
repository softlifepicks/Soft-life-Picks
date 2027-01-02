import React, { useEffect, useRef, useState } from 'react';

interface ScrollRevealProps {
  children: React.ReactNode;
  className?: string;
  /** Delay before revealing in milliseconds (kept subtle for natural feel). */
  delay?: number;
  /** Reveal variant: gentle upward drift or pure opacity fade. */
  variant?: 'up' | 'fade';
  /** Render immediately visible on mount (good for above-the-fold hero content). */
  immediate?: boolean;
  /** Apply automatic short stagger timing to direct children. */
  stagger?: boolean;
}

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

export function ScrollReveal({
  children,
  className = '',
  delay = 0,
  variant = 'up',
  immediate = false,
  stagger = false,
}: ScrollRevealProps) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [isVisible, setIsVisible] = useState<boolean>(() => {
    if (immediate) return true;
    if (typeof window === 'undefined') return true;
    if (window.matchMedia?.(REDUCED_MOTION_QUERY).matches) return true;
    return !('IntersectionObserver' in window);
  });

  useEffect(() => {
    if (immediate || isVisible) return;
    const node = ref.current;
    if (!node || typeof window === 'undefined') {
      setIsVisible(true);
      return;
    }

    if (window.matchMedia?.(REDUCED_MOTION_QUERY).matches || !('IntersectionObserver' in window)) {
      setIsVisible(true);
      return;
    }

    // Reveal immediately if already inside or above the viewport on mount.
    const rect = node.getBoundingClientRect();
    if (rect.top < window.innerHeight * 0.96) {
      setIsVisible(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setIsVisible(true);
            observer.disconnect();
            break;
          }
        }
      },
      {
        rootMargin: '80px 0px -16px 0px',
        threshold: 0.01,
      }
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, [immediate, isVisible]);

  const variantClass = variant === 'fade' ? 'reveal-fade' : 'reveal-up';
  const style = delay > 0 ? ({ '--reveal-delay': `${delay}ms` } as React.CSSProperties) : undefined;

  return (
    <div
      ref={ref}
      style={style}
      className={`${stagger ? 'reveal-stagger' : variantClass} ${isVisible ? 'is-visible' : ''} ${className}`.trim()}
    >
      {children}
    </div>
  );
}
