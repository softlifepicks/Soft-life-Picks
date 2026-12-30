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

/**
 * Installs a gtag() shim that pushes the real `arguments` object to `window.dataLayer`.
 * CRITICAL: gtag.js ignores plain JS arrays pushed via rest parameters (...args) —
 * it strictly requires the native `arguments` object.
 */
function ensureGtagShim() {
  window.dataLayer = window.dataLayer || [];
  if (typeof window.gtag !== 'function') {
    window.gtag = function gtag() {
      // eslint-disable-next-line prefer-rest-params
      window.dataLayer!.push(arguments);
    };
    window.gtag('js', new Date());
  }
}

const configuredGtagIds = new Set<string>();

function hasAnyGtagScript(): boolean {
  return Boolean(
    document.querySelector('script[data-slp-gtag-src]') ||
      document.querySelector('script[src*="googletagmanager.com/gtag/js"]')
  );
}

function isGtagScriptPresent(measurementId: string): boolean {
  return Boolean(
    document.querySelector(`script[data-slp-gtag-src="${measurementId}"]`) ||
      document.querySelector(
        `script[src*="googletagmanager.com/gtag/js?id=${encodeURIComponent(measurementId)}"]`
      )
  );
}

function ensureGtagBase(tagId: string, measurementId: string) {
  ensureGtagShim();

  const alreadyLoadedForThisId = isGtagScriptPresent(measurementId);
  if (!hasAnyGtagScript()) {
    const script = document.createElement('script');
    script.async = true;
    script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(measurementId)}`;
    script.setAttribute('data-slp-tag-id', tagId);
    script.setAttribute('data-slp-gtag-src', measurementId);
    document.head.appendChild(script);
  }

  if (!alreadyLoadedForThisId && !configuredGtagIds.has(measurementId)) {
    configuredGtagIds.add(measurementId);
    window.gtag?.('config', measurementId, {
      page_path: `${window.location.pathname}${window.location.search}`,
      page_location: window.location.href,
      page_title: document.title,
    });
  }
}

/**
 * Fires a live GA4 test event from the admin tag card and reports whether gtag.js loaded
 * or appears blocked (e.g., by an ad blocker or network rule).
 */
export function sendGa4TestHit(
  measurementId: string
): Promise<{ status: 'sent' | 'blocked' | 'invalid'; message: string }> {
  const id = measurementId.trim().toUpperCase();
  if (!/^G-[A-Z0-9]{4,20}$/.test(id)) {
    return Promise.resolve({
      status: 'invalid',
      message: 'Invalid GA4 Measurement ID format.',
    });
  }

  ensureGtagShim();

  return new Promise((resolve) => {
    let settled = false;
    const finish = (status: 'sent' | 'blocked', message: string) => {
      if (settled) return;
      settled = true;
      resolve({ status, message });
    };

    const existing = document.querySelector<HTMLScriptElement>(
      `script[data-slp-gtag-src="${id}"], script[src*="googletagmanager.com/gtag/js?id=${encodeURIComponent(id)}"]`
    );

    const dispatchHit = () => {
      window.gtag?.('config', id, { send_page_view: false });
      window.gtag?.('event', 'page_view', {
        send_to: id,
        page_path: '/__slp_ga4_verification_ping',
        page_location: `${window.location.origin}/__slp_ga4_verification_ping`,
        page_title: 'SoftLifePicks GA4 Verification Ping',
      });
      finish(
        'sent',
        'Test hit sent! Open Google Analytics → Reports → Realtime to see it appear within ~30 seconds.'
      );
    };

    if (existing) {
      dispatchHit();
      return;
    }

    const script = document.createElement('script');
    script.async = true;
    script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(id)}`;
    script.setAttribute('data-slp-gtag-src', id);
    script.setAttribute('data-slp-tag-id', `verify_${id}`);

    const timer = window.setTimeout(() => {
      finish(
        'blocked',
        'Timed out loading gtag.js — check if an ad blocker or browser privacy shield is blocking googletagmanager.com.'
      );
    }, 6000);

    script.addEventListener('load', () => {
      window.clearTimeout(timer);
      dispatchHit();
    });
    script.addEventListener('error', () => {
      window.clearTimeout(timer);
      finish(
        'blocked',
        'Could not load gtag.js (blocked by an ad blocker, extension, or network filter).'
      );
    });

    document.head.appendChild(script);
  });
}

/**
 * Verifies a Google Ads (AW-/GT-) or Google Tag Manager (GTM-) tag directly from the admin panel.
 */
export function verifyGoogleTagLive(
  type: 'ga4' | 'google_ads' | 'gtm',
  rawId: string
): Promise<{ status: 'sent' | 'blocked' | 'invalid'; message: string }> {
  const id = rawId.trim().toUpperCase();
  if (type === 'ga4') {
    return sendGa4TestHit(id);
  }

  if (type === 'google_ads') {
    if (!/^(AW-[0-9]{6,15}|GT-[A-Z0-9]{4,20})$/.test(id)) {
      return Promise.resolve({
        status: 'invalid',
        message: 'Invalid Google Ads / Google Tag ID format (expected AW-... or GT-...).',
      });
    }
    ensureGtagShim();
    return new Promise((resolve) => {
      let settled = false;
      const finish = (status: 'sent' | 'blocked', message: string) => {
        if (settled) return;
        settled = true;
        resolve({ status, message });
      };
      const existing = document.querySelector<HTMLScriptElement>(
        `script[data-slp-gtag-src="${id}"], script[src*="googletagmanager.com/gtag/js?id=${encodeURIComponent(id)}"]`
      );
      const dispatch = () => {
        window.gtag?.('config', id);
        finish(
          'sent',
          `Google Ads tag ${id} loaded cleanly. Remember to publish your site so Google Ads sees it in the live HTML <head>.`
        );
      };
      if (existing) {
        dispatch();
        return;
      }
      const script = document.createElement('script');
      script.async = true;
      script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(id)}`;
      script.setAttribute('data-slp-gtag-src', id);
      script.setAttribute('data-slp-tag-id', `verify_${id}`);
      const timer = window.setTimeout(() => {
        finish(
          'blocked',
          'Timed out loading gtag.js — check if an ad blocker or privacy extension is blocking googletagmanager.com.'
        );
      }, 6000);
      script.addEventListener('load', () => {
        window.clearTimeout(timer);
        dispatch();
      });
      script.addEventListener('error', () => {
        window.clearTimeout(timer);
        finish(
          'blocked',
          'Could not load gtag.js (blocked by an ad blocker, extension, or network filter).'
        );
      });
      document.head.appendChild(script);
    });
  }

  // GTM container verification
  if (!/^GTM-[A-Z0-9]{4,16}$/.test(id)) {
    return Promise.resolve({
      status: 'invalid',
      message: 'Invalid GTM Container ID format (expected GTM-XXXXXXX).',
    });
  }
  return fetch(`https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(id)}`, {
    method: 'GET',
    mode: 'no-cors',
  })
    .then(() => ({
      status: 'sent' as const,
      message: `GTM container ${id} is reachable from this browser. In Google Ads, make sure: (1) your site is republished so ${id} appears in the live HTML <head>, and (2) your Google Ads tag is published inside GTM (tagmanager.google.com).`,
    }))
    .catch(() => ({
      status: 'blocked' as const,
      message: `Could not reach ${id} from this browser — check if an ad blocker or privacy shield is blocking googletagmanager.com.`,
    }));
}

function ensureGtmScript(tagId: string, containerId: string) {
  if (
    document.querySelector(`script[data-slp-gtm-id="${containerId}"]`) ||
    document.querySelector(
      `script[src*="googletagmanager.com/gtm.js?id=${encodeURIComponent(containerId)}"]`
    )
  ) {
    return;
  }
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
  const isAdminRoute = pathname.startsWith('/admin');

  useEffect(() => {
    let cancelled = false;

    const syncTags = async () => {
      try {
        const rows = await fetchEnabledSiteTagsPublic();
        if (!cancelled) {
          setActiveTags(rows.filter((t) => t.enabled && isValidSiteTagValue(t.type, t.value, t.metaName)));
        }
      } catch (err) {
        console.warn('Site tags sync failed:', err);
      }
    };

    void syncTags();

    const handleUpdate = () => {
      void syncTags();
    };
    window.addEventListener(SITE_TAGS_UPDATED_EVENT, handleUpdate);

    return () => {
      cancelled = true;
      window.removeEventListener(SITE_TAGS_UPDATED_EVENT, handleUpdate);
    };
  }, []);

  // Reconcile document.head with currently enabled tags
  useEffect(() => {
    const activeIdSet = new Set(activeTags.map((t) => t.id));

    // Clean up any dynamically injected tag element that was removed or disabled
    document.querySelectorAll('[data-slp-tag-id]').forEach((node) => {
      const id = node.getAttribute('data-slp-tag-id');
      if (id && !id.startsWith('verify_') && !activeIdSet.has(id)) {
        node.parentNode?.removeChild(node);
      }
    });

    for (const tag of activeTags) {
      if (!isValidSiteTagValue(tag.type, tag.value, tag.metaName)) continue;

      if (tag.type === 'ga4' || tag.type === 'google_ads') {
        // Keep verification meta tags everywhere, but don't auto-fire analytics on admin screens
        if (isAdminRoute) continue;
        ensureGtagBase(tag.id, tag.value.trim().toUpperCase());
      } else if (tag.type === 'gtm') {
        if (isAdminRoute) continue;
        ensureGtmScript(tag.id, tag.value.trim().toUpperCase());
      } else if (tag.type === 'meta_pixel') {
        if (isAdminRoute) continue;
        ensureMetaPixel(tag.id, tag.value.trim());
      } else {
        const metaName = getMetaTagNameForSiteTag(tag);
        if (!metaName) continue;
        let meta = document.querySelector<HTMLMetaElement>(
          `meta[data-slp-tag-id="${tag.id}"], meta[name="${metaName}"][data-slp-ssr-tag="1"]`
        );
        if (!meta) {
          meta = document.createElement('meta');
          meta.setAttribute('data-slp-tag-id', tag.id);
          document.head.appendChild(meta);
        }
        meta.setAttribute('name', metaName);
        meta.setAttribute('content', tag.value.trim());
      }
    }
  }, [activeTags, isAdminRoute]);

  // Send SPA page_view events to active GA4 measurement tags on client-side navigation
  useEffect(() => {
    if (isAdminRoute) return;
    const fullPath = `${pathname}${search}`;
    if (!fullPath || lastTrackedPathRef.current === fullPath) return;

    const ga4Tags = activeTags.filter(
      (t) => t.type === 'ga4' && isValidSiteTagValue(t.type, t.value)
    );
    if (ga4Tags.length === 0) return;

    ensureGtagShim();
    if (typeof window.gtag !== 'function') return;

    // Initial page view was already sent by SSR <head> snippet or ensureGtagBase()
    if (lastTrackedPathRef.current === '') {
      lastTrackedPathRef.current = fullPath;
      return;
    }

    lastTrackedPathRef.current = fullPath;
    for (const tag of ga4Tags) {
      window.gtag('event', 'page_view', {
        send_to: tag.value.trim().toUpperCase(),
        page_path: fullPath,
        page_location: window.location.href,
        page_title: document.title,
      });
    }
  }, [pathname, search, activeTags, isAdminRoute]);

  return null;
}
