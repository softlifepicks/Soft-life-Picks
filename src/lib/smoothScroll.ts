/**
 * Shared motion-safe smooth scrolling helpers.
 * Always respects the user's `prefers-reduced-motion` preference.
 */

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function getScrollBehavior(): ScrollBehavior {
  return prefersReducedMotion() ? 'auto' : 'smooth';
}

export function smoothScrollToTop(behaviorOverride?: ScrollBehavior): void {
  if (typeof window === 'undefined') return;
  const behavior = behaviorOverride ?? getScrollBehavior();
  window.scrollTo({ top: 0, left: 0, behavior });
}

export function smoothScrollToElement(
  target: Element | string | null | undefined,
  options?: { block?: ScrollLogicalPosition; behavior?: ScrollBehavior }
): boolean {
  if (typeof document === 'undefined' || !target) return false;
  const el = typeof target === 'string' ? document.getElementById(target) : target;
  if (!el) return false;

  el.scrollIntoView({
    behavior: options?.behavior ?? getScrollBehavior(),
    block: options?.block ?? 'start',
  });
  return true;
}

export function smoothScrollToHash(
  hash: string,
  options?: { behavior?: ScrollBehavior; maxRetries?: number }
): void {
  if (typeof window === 'undefined' || !hash || hash === '#') return;
  const rawId = hash.startsWith('#') ? hash.slice(1) : hash;
  let id = rawId;
  try {
    id = decodeURIComponent(rawId);
  } catch {
    // Keep rawId if URI decoding fails
  }
  if (!id) return;

  const attempt = (remaining: number) => {
    const found = smoothScrollToElement(id, {
      block: 'start',
      behavior: options?.behavior ?? getScrollBehavior(),
    });
    if (!found && remaining > 0) {
      window.requestAnimationFrame(() => attempt(remaining - 1));
    }
  };

  attempt(options?.maxRetries ?? 12);
}
