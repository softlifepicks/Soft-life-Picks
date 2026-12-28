import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import {
  fetchEnabledSiteTagsPublic,
  getMetaTagNameForSiteTag,
  isValidSiteTagValue,
  SITE_TAGS_UPDATED_EVENT,
  type SiteTag,
} from '../lib/siteTags';

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
    fbq?: ((...args: unknown[]) => void) & {
      callMethod?: (...args: unknown[]) => void;
      queue?: unknown[][];
      loaded?: boolean;
      version?: string;
      push?: (...args: unknown[]) => void;
    };
    _fbq?: unknown;
  }
}

function ensureGtagBase(tagId: string, measurementId: string) {
  window.dataLayer = window.dataLayer || [];
  if (typeof window.gtag !== 'function') {
    window.gtag = function gtag(...args: unknown[]) {
      window.dataLayer!.push(args);
    };
    window.gtag('js', new Date());
  }

  const src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(measurementId)}`;
  if (!document.querySelector(`script[data-slp-gtag-src="${measurementId}"]`)) {
    const script = document.createElement('script');
    script.async = true;
    script.src = src;
    script.setAttribute('data-slp-tag-id', tagId);
    script.setAttribute('data-slp-gtag-src', measurementId);
    document.head.appendChild(script);
  }

  window.gtag('config', measurementId);
}

function ensureGtmScript(tagId: string, containerId: string) {
  if (document.querySelector(`script[data-slp-gtm-id="${containerId}"]`)) return;
  window.dataLayer = window.dataLayer || [];
  window.dataLayer.push({ 'gtm.start': new Date().getTime(), event: 'gtm.js' });

  const script = document.createElement('script');
  script.async = true;
  script.src = `https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(containerId)}`;
  script.setAttribute('data-slp-tag-id', tagId);
  script.setAttribute('data-slp-gtm-id', containerId);
  document.head.appendChild(script);
}

function ensureMetaPixel(tagId: string, pixelId: string) {
  if (document.querySelector(`script[data-slp-pixel-id="${pixelId}"]`)) return;
  if (typeof window.fbq !== 'function') {
    const fbqFn = function (...args: unknown[]) {
      if (fbqFn.callMethod) {
        fbqFn.callMethod(...args);
      } else {
        fbqFn.queue?.push(args);
      }
    } as NonNullable<Window['fbq']>;
    fbqFn.push = fbqFn;
    fbqFn.loaded = true;
    fbqFn.version = '2.0';
    fbqFn.queue = [];
    window.fbq = fbqFn;
    window._fbq = fbqFn;
  }

  const script = document.createElement('script');
  script.async = true;
  script.src = 'https://connect.facebook.net/en_US/fbevents.js';
  script.setAttribute('data-slp-tag-id', tagId);
  script.setAttribute('data-slp-pixel-id', pixelId);
  document.head.appendChild(script);

  window.fbq('init', pixelId);
  window.fbq('track', 'PageView');
}

export function SiteTagsInjector() {
  const { pathname, search } = useLocation();
  const [activeTags, setActiveTags] = useState<SiteTag[]>([]);
  const lastTrackedPathRef = useRef<string>('');

  useEffect(() => {
    let cancelled = false;

    const syncTags = async () => {
      try {
        const rows = await fetchEnabledSiteTagsPublic();
        if (!cancelled) {
          setActiveTags(rows.filter((t) => t.enabled && isValidSiteTagValue(t.type, t.value, t.metaName)));
        }
      } catch {
        // Ignore transient read issues so public pages never fail to render
      }
    };

    const w = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    let idleId: number | undefined;
    let timerId: number | undefined;
    if (typeof w.requestIdleCallback === 'function') {
      idleId = w.requestIdleCallback(() => {
        void syncTags();
      }, { timeout: 2000 });
    } else {
      timerId = window.setTimeout(() => {
        void syncTags();
      }, 1000);
    }

    const handleUpdate = () => {
      void syncTags();
    };
    window.addEventListener(SITE_TAGS_UPDATED_EVENT, handleUpdate);

    return () => {
      cancelled = true;
      if (idleId !== undefined && typeof w.cancelIdleCallback === 'function') {
        w.cancelIdleCallback(idleId);
      }
      if (timerId !== undefined) {
        window.clearTimeout(timerId);
      }
      window.removeEventListener(SITE_TAGS_UPDATED_EVENT, handleUpdate);
    };
  }, []);

  // Reconcile document.head with currently enabled tags
  useEffect(() => {
    const activeIdSet = new Set(activeTags.map((t) => t.id));

    // Clean up any tag element that was removed or disabled
    document
      .querySelectorAll('[data-slp-tag-id]')
      .forEach((node) => {
        const id = node.getAttribute('data-slp-tag-id');
        if (id && !activeIdSet.has(id)) {
          node.parentNode?.removeChild(node);
        }
      });

    for (const tag of activeTags) {
      if (!isValidSiteTagValue(tag.type, tag.value, tag.metaName)) continue;

      if (tag.type === 'ga4' || tag.type === 'google_ads') {
        ensureGtagBase(tag.id, tag.value.trim());
      } else if (tag.type === 'gtm') {
        ensureGtmScript(tag.id, tag.value.trim());
      } else if (tag.type === 'meta_pixel') {
        ensureMetaPixel(tag.id, tag.value.trim());
      } else {
        const metaName = getMetaTagNameForSiteTag(tag);
        if (!metaName) continue;
        let meta = document.querySelector<HTMLMetaElement>(`meta[data-slp-tag-id="${tag.id}"]`);
        if (!meta) {
          meta = document.createElement('meta');
          meta.setAttribute('data-slp-tag-id', tag.id);
          document.head.appendChild(meta);
        }
        meta.setAttribute('name', metaName);
        meta.setAttribute('content', tag.value.trim());
      }
    }
  }, [activeTags]);

  // Send SPA page_path updates to active GA4 measurement tags on navigation
  useEffect(() => {
    const fullPath = `${pathname}${search}`;
    if (!fullPath || lastTrackedPathRef.current === fullPath) return;
    if (typeof window.gtag !== 'function') return;

    const ga4Tags = activeTags.filter((t) => t.type === 'ga4' && isValidSiteTagValue(t.type, t.value));
    if (ga4Tags.length === 0) return;

    // Avoid firing duplicate initial page view before gtag first init
    if (lastTrackedPathRef.current === '') {
      lastTrackedPathRef.current = fullPath;
      return;
    }

    lastTrackedPathRef.current = fullPath;
    for (const tag of ga4Tags) {
      window.gtag('config', tag.value.trim(), { page_path: fullPath });
    }
  }, [pathname, search, activeTags]);

  return null;
}
