import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import { logActivity } from './cmsService';
import { sanitizeEditorialHtml } from './sanitizeHtml';
import { isSafeHttpUrl, slugify } from './seo';
import { toUtcDateKey } from './landingPageAbMath';
import type { RedirectRule } from '../types/cms';
import type {
  LandingAbStatus,
  LandingBlockType,
  LandingHeatmapBlockType,
  LandingHeatmapDevice,
  LandingHeatmapTargetKind,
  LandingPage,
  LandingPageAbDailyStat,
  LandingPageAbStat,
  LandingPageAbTest,
  LandingPageBlock,
  LandingPageHeatmapClick,
  LandingPageStatus,
  LandingPageTheme,
  LandingVariantKey,
} from '../types/landingPage';
import {
  DEFAULT_LANDING_DISCLOSURE,
  LANDING_THEME_PRESETS,
} from '../types/landingPage';

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
export const MAX_LANDING_BLOCKS = 20;

export function makeBlockId(prefix = 'blk'): string {
  const rand = Math.random().toString(36).slice(2, 7);
  return `${prefix}-${Date.now().toString(36).slice(-5)}-${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

export function normalizeLandingSlug(input: string): string {
  return slugify(input).slice(0, 120);
}

/**
 * Allows typing hyphens and spaces smoothly in a slug input without stripping
 * trailing hyphens before the user finishes typing the next word.
 */
export function sanitizeSlugDraft(input: string): string {
  return input
    .toLowerCase()
    .replace(/[\s_]+/g, '-')
    .replace(/[^a-z0-9-]/g, '')
    .replace(/-{2,}/g, '-')
    .replace(/^-+/, '')
    .slice(0, 120);
}

export function isValidLandingSlug(slug: string): boolean {
  return slug.length >= 1 && slug.length <= 160 && /^[a-z0-9-]+$/.test(slug);
}

export function buildLandingPagePath(slug: string): string {
  const clean = normalizeLandingSlug(slug);
  return `/lp/${clean}`;
}

export const LANDING_PAGE_CUSTOM_ORIGIN = (
  (typeof import.meta !== 'undefined' && import.meta.env?.VITE_PUBLIC_SITE_URL) ||
  'https://softlifepicks.com'
)
  .trim()
  .replace(/\/+$/, '');

export function buildLandingPageUrl(slug: string): string {
  const path = buildLandingPagePath(slug);
  return `${LANDING_PAGE_CUSTOM_ORIGIN}${path}`;
}

export function sanitizeLandingUrl(url?: string): string {
  const trimmed = (url || '').trim();
  if (!trimmed) return '';
  if (isSafeHttpUrl(trimmed)) return trimmed.slice(0, 2000);
  if (/^[a-z0-9.-]+\.[a-z]{2,}(\/.*)?$/i.test(trimmed)) {
    const candidate = `https://${trimmed}`;
    if (isSafeHttpUrl(candidate)) return candidate.slice(0, 2000);
  }
  return '';
}

function normalizeHex(val: string | undefined, fallback: string): string {
  const trimmed = (val || '').trim();
  return HEX_COLOR_RE.test(trimmed) ? trimmed.toUpperCase() : fallback;
}

export function normalizeLandingTheme(theme?: Partial<LandingPageTheme>): LandingPageTheme {
  const base = LANDING_THEME_PRESETS[0].theme;
  return {
    bgColor: normalizeHex(theme?.bgColor, base.bgColor),
    surfaceColor: normalizeHex(theme?.surfaceColor, base.surfaceColor),
    textColor: normalizeHex(theme?.textColor, base.textColor),
    mutedTextColor: normalizeHex(theme?.mutedTextColor, base.mutedTextColor),
    accentColor: normalizeHex(theme?.accentColor, base.accentColor),
    accentTextColor: normalizeHex(theme?.accentTextColor, base.accentTextColor),
    fontStyle:
      theme?.fontStyle === 'modern' || theme?.fontStyle === 'minimal' || theme?.fontStyle === 'editorial'
        ? theme.fontStyle
        : base.fontStyle,
    containerWidth:
      theme?.containerWidth === 'narrow' || theme?.containerWidth === 'wide' || theme?.containerWidth === 'standard'
        ? theme.containerWidth
        : base.containerWidth,
    buttonStyle:
      theme?.buttonStyle === 'rounded' || theme?.buttonStyle === 'square' || theme?.buttonStyle === 'pill'
        ? theme.buttonStyle
        : base.buttonStyle,
  };
}

export function createDefaultLandingBlock(type: LandingBlockType): LandingPageBlock {
  switch (type) {
    case 'hero':
      return {
        id: makeBlockId('hero'),
        type: 'hero',
        layout: 'split-right',
        eyebrow: 'Limited Campaign Edit',
        headline: 'Elevate Your Everyday Ritual',
        subheadline:
          'A curated collection of our most-loved beauty and home essentials, hand-picked exclusively for this campaign.',
        imageUrl: '',
        imageAlt: '',
        primaryCta: {
          text: 'Shop the Featured Pick',
          url: '',
          isAffiliate: true,
          openInNewTab: true,
        },
        secondaryCta: {
          text: 'See All Picks',
          url: '#featured-picks',
          openInNewTab: false,
        },
      };
    case 'text':
      return {
        id: makeBlockId('text'),
        type: 'text',
        align: 'center',
        heading: 'Why We Chose These Favorites',
        body: 'Every recommendation on this page was selected for comfort, lasting quality, and effortless daily use.',
      };
    case 'article-body':
      return {
        id: makeBlockId('art'),
        type: 'article-body',
        heading: '',
        width: 'narrow',
        content:
          '<h2>Why We Love This Pick</h2><p>Share your full editorial story, comparison notes, photos, tables, and affiliate links here — just like in the Product Review and Blog editor.</p>',
      };
    case 'image':
      return {
        id: makeBlockId('img'),
        type: 'image',
        width: 'contained',
        imageUrl: '',
        imageAlt: '',
        caption: '',
        linkUrl: '',
        isAffiliate: false,
      };
    case 'product-grid':
      return {
        id: makeBlockId('grid'),
        type: 'product-grid',
        heading: 'Top Campaign Picks',
        subheading: 'Tap any pick below to check live pricing and availability.',
        columns: 3,
        items: [],
      };
    case 'features':
      return {
        id: makeBlockId('feat'),
        type: 'features',
        heading: 'What Makes It Worth It',
        subheading: '',
        items: [
          {
            id: makeBlockId('fi'),
            title: 'Editor-Vetted Quality',
            description: 'Chosen after comparing materials, finishes, and real everyday durability.',
          },
          {
            id: makeBlockId('fi'),
            title: 'Effortless Daily Fit',
            description: 'Designed to blend seamlessly into calm morning and evening routines.',
          },
          {
            id: makeBlockId('fi'),
            title: 'Thoughtful Value',
            description: 'Balances elevated aesthetics with practical, reliable pricing.',
          },
        ],
      };
    case 'testimonial':
      return {
        id: makeBlockId('quote'),
        type: 'testimonial',
        quote: 'This quickly became the one piece in my routine I reach for every single morning.',
        author: 'Editorial Reader',
        role: 'Verified Campaign Pick',
        avatarUrl: '',
      };
    case 'faq':
      return {
        id: makeBlockId('faq'),
        type: 'faq',
        heading: 'Frequently Asked Questions',
        items: [
          {
            id: makeBlockId('fq'),
            question: 'How were these products selected?',
            answer: 'Our editorial team selects items based on quality, usability, and reader feedback.',
          },
          {
            id: makeBlockId('fq'),
            question: 'Where do the buttons link?',
            answer: 'Buttons link directly to trusted retail partners where you can view current pricing and stock.',
          },
        ],
      };
    case 'cta':
      return {
        id: makeBlockId('cta'),
        type: 'cta',
        style: 'accent',
        heading: 'Ready to Upgrade Your Routine?',
        body: 'Explore the current offer before this limited campaign edit wraps up.',
        button: {
          text: 'Shop Now',
          url: '',
          isAffiliate: true,
          openInNewTab: true,
        },
      };
    case 'divider':
      return {
        id: makeBlockId('div'),
        type: 'divider',
        variant: 'line',
      };
  }
}

export function createEmptyLandingPage(uid: string): LandingPage {
  const defaultSlug = `campaign-${Date.now().toString(36).slice(-5)}`;
  return {
    id: defaultSlug,
    slug: defaultSlug,
    title: 'New Campaign Landing Page',
    campaignLabel: 'Paid Ads',
    status: 'draft',
    metaDescription: '',
    ogImage: '',
    hideSiteChrome: true,
    showDisclosure: true,
    disclosureText: DEFAULT_LANDING_DISCLOSURE,
    theme: { ...LANDING_THEME_PRESETS[0].theme },
    blocks: [
      createDefaultLandingBlock('hero'),
      createDefaultLandingBlock('features'),
      createDefaultLandingBlock('cta'),
    ],
    updatedBy: uid,
  };
}

/**
 * Removes undefined keys recursively so Firestore accepts every object cleanly.
 */
function stripUndefined<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefined(item)) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (val !== undefined) {
        out[key] = stripUndefined(val);
      }
    }
    return out as T;
  }
  return value;
}

function sanitizeBlocks(blocks: LandingPageBlock[]): LandingPageBlock[] {
  return blocks.slice(0, MAX_LANDING_BLOCKS).map((raw) => {
    const block = stripUndefined(raw);
    const id = (block.id || makeBlockId(block.type)).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80);
    switch (block.type) {
      case 'hero':
        return {
          ...block,
          id,
          eyebrow: (block.eyebrow || '').slice(0, 120),
          headline: (block.headline || '').slice(0, 220),
          subheadline: (block.subheadline || '').slice(0, 600),
          imageUrl: sanitizeLandingUrl(block.imageUrl),
          imageAlt: (block.imageAlt || '').slice(0, 240),
          primaryCta: {
            text: (block.primaryCta?.text || '').slice(0, 80),
            url: sanitizeLandingUrl(block.primaryCta?.url),
            affiliateLinkId: (block.primaryCta?.affiliateLinkId || '').slice(0, 128),
            isAffiliate: Boolean(block.primaryCta?.isAffiliate),
            openInNewTab: block.primaryCta?.openInNewTab !== false,
          },
          secondaryCta: block.secondaryCta?.text
            ? {
                text: (block.secondaryCta.text || '').slice(0, 80),
                url: block.secondaryCta.url?.startsWith('#')
                  ? block.secondaryCta.url.slice(0, 100)
                  : sanitizeLandingUrl(block.secondaryCta.url),
                affiliateLinkId: (block.secondaryCta.affiliateLinkId || '').slice(0, 128),
                isAffiliate: Boolean(block.secondaryCta.isAffiliate),
                openInNewTab: Boolean(block.secondaryCta.openInNewTab),
              }
            : { text: '', url: '', openInNewTab: false },
        };
      case 'text':
        return {
          ...block,
          id,
          heading: (block.heading || '').slice(0, 200),
          body: (block.body || '').slice(0, 4000),
          imageUrl: sanitizeLandingUrl(block.imageUrl),
          imageAlt: (block.imageAlt || '').slice(0, 240),
        };
      case 'article-body':
        return {
          ...block,
          id,
          heading: (block.heading || '').slice(0, 200),
          width:
            block.width === 'standard' || block.width === 'wide' ? block.width : 'narrow',
          content: sanitizeEditorialHtml(block.content || '').slice(0, 60000),
        };
      case 'image':
        return {
          ...block,
          id,
          imageUrl: sanitizeLandingUrl(block.imageUrl),
          imageAlt: (block.imageAlt || '').slice(0, 240),
          caption: (block.caption || '').slice(0, 300),
          linkUrl: sanitizeLandingUrl(block.linkUrl),
          affiliateLinkId: (block.affiliateLinkId || '').slice(0, 128),
          isAffiliate: Boolean(block.isAffiliate),
        };
      case 'product-grid':
        return {
          ...block,
          id,
          heading: (block.heading || '').slice(0, 200),
          subheading: (block.subheading || '').slice(0, 400),
          columns: block.columns === 2 ? 2 : 3,
          items: (block.items || []).slice(0, 12).map((item) => ({
            id: (item.id || makeBlockId('card')).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64),
            title: (item.title || '').slice(0, 160),
            description: (item.description || '').slice(0, 400),
            imageUrl: sanitizeLandingUrl(item.imageUrl),
            imageAlt: (item.imageAlt || '').slice(0, 200),
            price: (item.price || '').slice(0, 40),
            badge: (item.badge || '').slice(0, 40),
            buttonText: (item.buttonText || 'Check Price').slice(0, 60),
            url: sanitizeLandingUrl(item.url),
            affiliateLinkId: (item.affiliateLinkId || '').slice(0, 128),
            isAffiliate: Boolean(item.isAffiliate),
            productId: (item.productId || '').slice(0, 128),
          })),
        };
      case 'features':
        return {
          ...block,
          id,
          heading: (block.heading || '').slice(0, 200),
          subheading: (block.subheading || '').slice(0, 400),
          items: (block.items || []).slice(0, 9).map((item) => ({
            id: (item.id || makeBlockId('fi')).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64),
            title: (item.title || '').slice(0, 120),
            description: (item.description || '').slice(0, 400),
            imageUrl: sanitizeLandingUrl(item.imageUrl),
            imageAlt: (item.imageAlt || '').slice(0, 200),
          })),
        };
      case 'testimonial':
        return {
          ...block,
          id,
          quote: (block.quote || '').slice(0, 1000),
          author: (block.author || '').slice(0, 120),
          role: (block.role || '').slice(0, 120),
          avatarUrl: sanitizeLandingUrl(block.avatarUrl),
        };
      case 'faq':
        return {
          ...block,
          id,
          heading: (block.heading || '').slice(0, 200),
          items: (block.items || []).slice(0, 12).map((item) => ({
            id: (item.id || makeBlockId('fq')).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64),
            question: (item.question || '').slice(0, 240),
            answer: (item.answer || '').slice(0, 1200),
          })),
        };
      case 'cta':
        return {
          ...block,
          id,
          style: block.style === 'dark' || block.style === 'soft' ? block.style : 'accent',
          heading: (block.heading || '').slice(0, 200),
          body: (block.body || '').slice(0, 600),
          imageUrl: sanitizeLandingUrl(block.imageUrl),
          imageAlt: (block.imageAlt || '').slice(0, 240),
          imageLayout: block.imageLayout === 'background' ? 'background' : 'top',
          ...(typeof block.fullWidthButton === 'boolean'
            ? { fullWidthButton: block.fullWidthButton }
            : {}),
          button: {
            text: (block.button?.text || 'Shop Now').slice(0, 80),
            url: sanitizeLandingUrl(block.button?.url),
            affiliateLinkId: (block.button?.affiliateLinkId || '').slice(0, 128),
            isAffiliate: Boolean(block.button?.isAffiliate),
            openInNewTab: block.button?.openInNewTab !== false,
          },
        };
      case 'divider':
        return {
          ...block,
          id,
          variant: block.variant === 'space' ? 'space' : 'line',
        };
    }
  });
}

function getTimestampMillis(value: unknown): number {
  if (!value) return 0;
  if (typeof value === 'object' && value !== null && 'toMillis' in value) {
    const ts = value as { toMillis?: () => number };
    if (typeof ts.toMillis === 'function') {
      const ms = ts.toMillis();
      return Number.isFinite(ms) ? ms : 0;
    }
  }
  if (typeof value === 'string') {
    const ms = Date.parse(value);
    return Number.isNaN(ms) ? 0 : ms;
  }
  return 0;
}

/**
 * Admin-only listing of all campaign landing pages (draft + published).
 * Public visitors are denied `list` access by Firestore security rules.
 */
export async function fetchLandingPagesLimited(): Promise<LandingPage[]> {
  try {
    const snap = await getDocs(query(collection(db, 'landingPages'), limit(100)));
    return snap.docs
      .map((d) => normalizeLandingDoc(d.id, d.data() as Partial<LandingPage>))
      .sort((a, b) => getTimestampMillis(b.updatedAt) - getTimestampMillis(a.updatedAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'landingPages');
  }
}

export interface LandingPageActivityEntry {
  id: string;
  actorName: string;
  action: string;
  targetTitle: string;
  createdAt?: unknown;
}

/**
 * Fetches recent admin/editor activity entries for landing pages.
 * Sorted client-side to avoid requiring a composite Firestore index.
 */
export async function fetchLandingPageActivityLogs(
  maxDocs = 30
): Promise<LandingPageActivityEntry[]> {
  try {
    const q = query(
      collection(db, 'activityLogs'),
      where('targetType', '==', 'landing-page'),
      limit(Math.max(1, Math.min(100, maxDocs)))
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data() as Partial<LandingPageActivityEntry>;
        return {
          id: data.id || d.id,
          actorName: typeof data.actorName === 'string' ? data.actorName : 'Admin',
          action: typeof data.action === 'string' ? data.action : 'updated landing page',
          targetTitle: typeof data.targetTitle === 'string' ? data.targetTitle : '',
          createdAt: data.createdAt,
        };
      })
      .sort((a, b) => getTimestampMillis(b.createdAt) - getTimestampMillis(a.createdAt));
  } catch (err) {
    console.warn('Landing page activity logs unavailable:', err);
    return [];
  }
}

export function cloneBlocksWithFreshIds(blocks: LandingPageBlock[]): LandingPageBlock[] {
  const raw = JSON.parse(JSON.stringify(blocks || [])) as LandingPageBlock[];
  return raw.map((block) => ({
    ...block,
    id: makeBlockId(block.type),
  }));
}

export function createDefaultAbTestFromPage(page: LandingPage): LandingPageAbTest {
  const altTheme =
    page.theme.bgColor === LANDING_THEME_PRESETS[0].theme.bgColor
      ? { ...LANDING_THEME_PRESETS[1].theme }
      : { ...page.theme };
  return {
    enabled: true,
    status: 'running',
    splitPercentB: 50,
    labelA: 'Control (Original)',
    labelB: 'Variation B',
    goalLabel: 'CTA / Affiliate Click',
    themeB: altTheme,
    blocksB: cloneBlocksWithFreshIds(page.blocks),
    startedAt: new Date().toISOString(),
  };
}

function sanitizeAbTest(ab?: Partial<LandingPageAbTest>): LandingPageAbTest | undefined {
  if (!ab) return undefined;
  const status: LandingAbStatus =
    ab.status === 'running' ||
    ab.status === 'paused' ||
    ab.status === 'winner_a' ||
    ab.status === 'winner_b'
      ? ab.status
      : 'paused';
  const splitRaw = Number(ab.splitPercentB);
  const splitPercentB = Number.isFinite(splitRaw)
    ? Math.max(10, Math.min(90, Math.round(splitRaw)))
    : 50;
  return stripUndefined({
    enabled: Boolean(ab.enabled),
    status,
    splitPercentB,
    labelA: (ab.labelA || 'Control (Original)').trim().slice(0, 80) || 'Control (Original)',
    labelB: (ab.labelB || 'Variation B').trim().slice(0, 80) || 'Variation B',
    goalLabel: (ab.goalLabel || 'CTA / Affiliate Click').trim().slice(0, 80),
    themeB: normalizeLandingTheme(ab.themeB),
    blocksB: sanitizeBlocks(Array.isArray(ab.blocksB) ? ab.blocksB : []),
    startedAt: (ab.startedAt || new Date().toISOString()).slice(0, 64),
  });
}

function normalizeLandingDoc(docId: string, data: Partial<LandingPage>): LandingPage {
  const rawAb = data.abTest;
  const normalizedAb = rawAb
    ? {
        enabled: Boolean(rawAb.enabled),
        status: (rawAb.status === 'running' ||
        rawAb.status === 'paused' ||
        rawAb.status === 'winner_a' ||
        rawAb.status === 'winner_b'
          ? rawAb.status
          : 'paused') as LandingAbStatus,
        splitPercentB:
          typeof rawAb.splitPercentB === 'number'
            ? Math.max(10, Math.min(90, Math.round(rawAb.splitPercentB)))
            : 50,
        labelA: rawAb.labelA || 'Control (Original)',
        labelB: rawAb.labelB || 'Variation B',
        goalLabel: rawAb.goalLabel || 'CTA / Affiliate Click',
        themeB: normalizeLandingTheme(rawAb.themeB),
        blocksB: Array.isArray(rawAb.blocksB) ? rawAb.blocksB : [],
        startedAt: rawAb.startedAt || '',
      }
    : undefined;

  return {
    id: data.id || docId,
    slug: data.slug || docId,
    title: data.title || 'Untitled Campaign',
    campaignLabel: data.campaignLabel || '',
    status: data.status === 'published' ? 'published' : 'draft',
    metaDescription: data.metaDescription || '',
    ogImage: data.ogImage || '',
    hideSiteChrome: data.hideSiteChrome !== false,
    showDisclosure: data.showDisclosure !== false,
    disclosureText: data.disclosureText ?? DEFAULT_LANDING_DISCLOSURE,
    theme: normalizeLandingTheme(data.theme),
    blocks: Array.isArray(data.blocks) ? data.blocks : [],
    abTest: normalizedAb,
    updatedBy: data.updatedBy || '',
    createdAt: data.createdAt,
    updatedAt: data.updatedAt,
  };
}

const LP_CACHE_PREFIX = 'slp_lp_page_v1_';
const LP_CACHE_MAX_AGE_MS = 2 * 60 * 1000;
const landingPageMemoryCache = new Map<string, { ts: number; page: LandingPage }>();

export function clearLandingPageCache(rawSlug?: string): void {
  if (!rawSlug) {
    landingPageMemoryCache.clear();
    return;
  }
  const slug = normalizeLandingSlug(rawSlug);
  if (!slug) return;
  landingPageMemoryCache.delete(slug);
  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage.removeItem(`${LP_CACHE_PREFIX}${slug}`);
    } catch {
      // Ignore storage errors
    }
  }
}

export function writeLandingPageCache(page: LandingPage): void {
  if (page.status !== 'published') return;
  const slug = normalizeLandingSlug(page.slug);
  if (!slug) return;
  const entry = { ts: Date.now(), page };
  landingPageMemoryCache.set(slug, entry);
  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage.setItem(`${LP_CACHE_PREFIX}${slug}`, JSON.stringify(entry));
    } catch {
      // Ignore quota / private mode errors
    }
  }
}

export function readCachedLandingPage(rawSlug: string): LandingPage | null {
  const slug = normalizeLandingSlug(rawSlug);
  if (!isValidLandingSlug(slug)) return null;
  const mem = landingPageMemoryCache.get(slug);
  if (mem && Date.now() - mem.ts <= LP_CACHE_MAX_AGE_MS) {
    return mem.page;
  }
  if (typeof window !== 'undefined') {
    try {
      const raw = window.sessionStorage.getItem(`${LP_CACHE_PREFIX}${slug}`);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as { ts?: number; page?: Partial<LandingPage> };
      if (!parsed || typeof parsed.ts !== 'number' || !parsed.page) return null;
      if (Date.now() - parsed.ts > LP_CACHE_MAX_AGE_MS) return null;
      const normalized = normalizeLandingDoc(slug, parsed.page);
      landingPageMemoryCache.set(slug, { ts: parsed.ts, page: normalized });
      return normalized;
    } catch {
      return null;
    }
  }
  return null;
}

export function readSsrInjectedLandingPage(rawSlug: string): LandingPage | null {
  if (typeof document === 'undefined') return null;
  const slug = normalizeLandingSlug(rawSlug);
  if (!isValidLandingSlug(slug)) return null;
  try {
    const el = document.getElementById('__slp_lp_data__');
    if (!el || !el.textContent) return null;
    const raw = JSON.parse(el.textContent) as Partial<LandingPage>;
    if (!raw || typeof raw !== 'object') return null;
    const docSlug = normalizeLandingSlug(raw.slug || raw.id || '');
    if (docSlug !== slug || raw.status !== 'published') return null;
    const normalized = normalizeLandingDoc(slug, raw);
    writeLandingPageCache(normalized);
    return normalized;
  } catch {
    return null;
  }
}

/**
 * Single-document lookup by exact slug.
 * Public visitors can only fetch published pages; admins/editors can also preview drafts.
 */
export async function fetchLandingPageBySlug(rawSlug: string): Promise<LandingPage | null> {
  const slug = normalizeLandingSlug(rawSlug);
  if (!isValidLandingSlug(slug)) return null;
  try {
    const snap = await getDoc(doc(db, 'landingPages', slug));
    if (!snap.exists()) return null;
    const normalized = normalizeLandingDoc(snap.id, snap.data() as Partial<LandingPage>);
    if (normalized.status === 'published') {
      writeLandingPageCache(normalized);
    }
    return normalized;
  } catch (err) {
    // Draft or missing pages return permission-denied / not-found for public visitors;
    // return null so the visitor sees a clean unavailable page without leaking state.
    console.warn('Landing page lookup unavailable:', err);
    return null;
  }
}

export async function checkLandingSlugAvailable(
  slug: string,
  ignoreSlug?: string
): Promise<boolean> {
  const clean = normalizeLandingSlug(slug);
  if (!isValidLandingSlug(clean)) return false;
  if (ignoreSlug && clean === normalizeLandingSlug(ignoreSlug)) return true;
  try {
    const snap = await getDoc(doc(db, 'landingPages', clean));
    return !snap.exists();
  } catch {
    return false;
  }
}

export interface SaveLandingPageOptions {
  isNew: boolean;
  originalSlug?: string;
}

export async function saveLandingPage(
  page: LandingPage,
  options: SaveLandingPageOptions
): Promise<LandingPage> {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('You must be signed in as an admin or editor to save landing pages.');
  }
  const cleanSlug = normalizeLandingSlug(page.slug || page.title);
  if (!isValidLandingSlug(cleanSlug)) {
    throw new Error('Please enter a valid URL slug (letters, numbers, and hyphens only).');
  }
  const title = (page.title || '').trim().slice(0, 180);
  if (!title) {
    throw new Error('Please enter a title for your landing page.');
  }

  const normalizedOldSlug = options.originalSlug ? normalizeLandingSlug(options.originalSlug) : '';
  const isRenaming = !options.isNew && Boolean(normalizedOldSlug) && normalizedOldSlug !== cleanSlug;

  if (options.isNew || isRenaming) {
    const available = await checkLandingSlugAvailable(cleanSlug, options.isNew ? undefined : normalizedOldSlug);
    if (!available) {
      throw new Error(`The URL "/lp/${cleanSlug}" is already in use. Please choose another slug.`);
    }
  }

  const sanitizedAb = sanitizeAbTest(page.abTest);
  const basePayload = stripUndefined({
    id: cleanSlug,
    slug: cleanSlug,
    title,
    campaignLabel: (page.campaignLabel || '').trim().slice(0, 80),
    status: (page.status === 'published' ? 'published' : 'draft') as LandingPageStatus,
    metaDescription: (page.metaDescription || '').trim().slice(0, 320),
    ogImage: sanitizeLandingUrl(page.ogImage),
    hideSiteChrome: page.hideSiteChrome !== false,
    showDisclosure: page.showDisclosure !== false,
    disclosureText: (page.disclosureText || DEFAULT_LANDING_DISCLOSURE).trim().slice(0, 320),
    theme: normalizeLandingTheme(page.theme),
    blocks: sanitizeBlocks(page.blocks || []),
    ...(sanitizedAb ? { abTest: sanitizedAb } : {}),
    updatedBy: uid,
  });

  try {
    if (options.isNew) {
      await setDoc(doc(db, 'landingPages', cleanSlug), {
        ...basePayload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await logActivity('created landing page', 'landing-page', `${title} (/lp/${cleanSlug})`);
    } else if (isRenaming) {
      const oldRef = doc(db, 'landingPages', normalizedOldSlug);
      const oldSnap = await getDoc(oldRef);
      const batch = writeBatch(db);
      batch.set(doc(db, 'landingPages', cleanSlug), {
        ...basePayload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      if (oldSnap.exists()) {
        batch.delete(oldRef);
      }
      await batch.commit();

      // Best-effort carry over aggregate view/click stats so renaming does not zero analytics.
      try {
        const oldStatRef = doc(db, 'landingPageAbStats', normalizedOldSlug);
        const oldStatSnap = await getDoc(oldStatRef);
        if (oldStatSnap.exists()) {
          const oldStat = oldStatSnap.data() as Partial<LandingPageAbStat>;
          await setDoc(doc(db, 'landingPageAbStats', cleanSlug), {
            id: cleanSlug,
            slug: cleanSlug,
            viewsA: oldStat.viewsA || 0,
            conversionsA: oldStat.conversionsA || 0,
            viewsB: oldStat.viewsB || 0,
            conversionsB: oldStat.conversionsB || 0,
            updatedAt: serverTimestamp(),
          });
        }
      } catch {
        // Non-blocking if stats doc does not exist or rules restrict copy
      }

      // Automatically create a 301 redirect from the old slug to the new slug and flatten chains.
      try {
        await upsertLandingSlugRedirect(normalizedOldSlug, cleanSlug);
      } catch (redirErr) {
        console.warn('Auto landing redirect skipped:', redirErr);
      }

      await logActivity(
        'renamed landing page URL',
        'landing-page',
        `${title} (/lp/${normalizedOldSlug} → /lp/${cleanSlug})`
      );
    } else {
      const updateFields: Record<string, unknown> = {
        title: basePayload.title,
        campaignLabel: basePayload.campaignLabel,
        status: basePayload.status,
        metaDescription: basePayload.metaDescription,
        ogImage: basePayload.ogImage,
        hideSiteChrome: basePayload.hideSiteChrome,
        showDisclosure: basePayload.showDisclosure,
        disclosureText: basePayload.disclosureText,
        theme: basePayload.theme,
        blocks: basePayload.blocks,
        updatedBy: uid,
        updatedAt: serverTimestamp(),
      };
      if (sanitizedAb) {
        updateFields.abTest = sanitizedAb;
      }
      await updateDoc(doc(db, 'landingPages', cleanSlug), updateFields);
      await logActivity('updated landing page', 'landing-page', `${title} (/lp/${cleanSlug})`);
    }

    const savedPage: LandingPage = {
      ...basePayload,
      createdAt: page.createdAt,
      updatedAt: new Date().toISOString(),
    };
    if (normalizedOldSlug) clearLandingPageCache(normalizedOldSlug);
    clearLandingPageCache(cleanSlug);
    if (savedPage.status === 'published') {
      writeLandingPageCache(savedPage);
    }
    return savedPage;
  } catch (error) {
    handleFirestoreError(
      error,
      options.isNew ? OperationType.CREATE : OperationType.UPDATE,
      `landingPages/${cleanSlug}`
    );
  }
}

export async function renameLandingPageSlug(
  page: LandingPage,
  rawNewSlug: string
): Promise<LandingPage> {
  const newSlug = normalizeLandingSlug(rawNewSlug);
  if (!isValidLandingSlug(newSlug)) {
    throw new Error('Please enter a valid URL slug (letters, numbers, and hyphens only).');
  }
  const oldSlug = normalizeLandingSlug(page.slug);
  if (newSlug === oldSlug) {
    return page;
  }
  return saveLandingPage(
    { ...page, id: newSlug, slug: newSlug },
    { isNew: false, originalSlug: oldSlug }
  );
}

export async function cloneLandingPageWithSlug(
  page: LandingPage,
  rawNewSlug: string,
  options?: { status?: LandingPageStatus }
): Promise<LandingPage> {
  const newSlug = normalizeLandingSlug(rawNewSlug);
  if (!isValidLandingSlug(newSlug)) {
    throw new Error('Please enter a valid URL slug (letters, numbers, and hyphens only).');
  }
  return saveLandingPage(
    {
      ...page,
      id: newSlug,
      slug: newSlug,
      status: options?.status ?? 'draft',
      blocks: cloneBlocksWithFreshIds(page.blocks),
      abTest: page.abTest
        ? {
            ...page.abTest,
            blocksB: cloneBlocksWithFreshIds(page.abTest.blocksB),
          }
        : undefined,
    },
    { isNew: true }
  );
}

// =========================================================================
// Old-Slug 301 Redirect Helpers (reuses existing `redirects` collection)
// =========================================================================

export function buildLandingRedirectId(rawSlug: string): string {
  const clean = normalizeLandingSlug(rawSlug);
  const base = `lp-redir-${clean}`.replace(/[^a-zA-Z0-9_-]/g, '');
  if (base.length <= 128) return base;
  let hash = 0;
  for (let i = 0; i < clean.length; i += 1) {
    hash = ((hash << 5) - hash + clean.charCodeAt(i)) | 0;
  }
  const suffix = Math.abs(hash).toString(36).slice(0, 8);
  return `${base.slice(0, 119)}-${suffix}`;
}

async function upsertLandingSlugRedirect(oldSlug: string, newSlug: string): Promise<void> {
  const fromPath = buildLandingPagePath(oldSlug);
  const toPath = buildLandingPagePath(newSlug);
  if (fromPath === toPath) return;

  const newRedirectId = buildLandingRedirectId(oldSlug);
  const targetSelfId = buildLandingRedirectId(newSlug);

  // If renaming back to an older slug, remove any obsolete self-redirect.
  await deleteDoc(doc(db, 'redirects', targetSelfId)).catch(() => {});

  // Flatten any existing redirects pointing to the old slug so there are no multi-hop chains.
  try {
    const chainSnap = await getDocs(
      query(collection(db, 'redirects'), where('toPath', '==', fromPath), limit(25))
    );
    if (!chainSnap.empty) {
      const batch = writeBatch(db);
      for (const d of chainSnap.docs) {
        const data = d.data() as Partial<RedirectRule>;
        if (data.fromPath === toPath) {
          batch.delete(d.ref);
        } else {
          batch.update(d.ref, {
            toPath,
            active: true,
            statusCode: 301,
            updatedAt: serverTimestamp(),
          });
        }
      }
      await batch.commit();
    }
  } catch {
    // Non-blocking chain flatten
  }

  const ref = doc(db, 'redirects', newRedirectId);
  const existing = await getDoc(ref);
  if (existing.exists()) {
    await updateDoc(ref, {
      fromPath,
      toPath,
      statusCode: 301,
      active: true,
      updatedAt: serverTimestamp(),
    });
  } else {
    await setDoc(ref, {
      id: newRedirectId,
      fromPath,
      toPath,
      statusCode: 301,
      active: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }
}

export async function lookupLandingRedirectTarget(rawOldSlug: string): Promise<string | null> {
  const slug = normalizeLandingSlug(rawOldSlug);
  if (!isValidLandingSlug(slug)) return null;
  const fromPath = buildLandingPagePath(slug);

  // Fast path: 1 direct document lookup by deterministic ID.
  try {
    const directSnap = await getDoc(doc(db, 'redirects', buildLandingRedirectId(slug)));
    if (directSnap.exists()) {
      const rule = directSnap.data() as Partial<RedirectRule>;
      if (rule.active && rule.toPath && rule.toPath !== fromPath) {
        return rule.toPath;
      }
    }
  } catch {
    // Fall through to query fallback
  }

  // Fallback for manually created redirects in SEO Settings.
  try {
    const q = query(
      collection(db, 'redirects'),
      where('fromPath', '==', fromPath),
      limit(5)
    );
    const snap = await getDocs(q);
    for (const d of snap.docs) {
      const rule = d.data() as Partial<RedirectRule>;
      if (rule.active && rule.toPath && rule.toPath !== fromPath) {
        return rule.toPath;
      }
    }
  } catch {
    return null;
  }
  return null;
}

export async function fetchLandingRedirectsForTarget(rawSlug: string): Promise<RedirectRule[]> {
  const slug = normalizeLandingSlug(rawSlug);
  if (!isValidLandingSlug(slug)) return [];
  const toPath = buildLandingPagePath(slug);
  try {
    const q = query(
      collection(db, 'redirects'),
      where('toPath', '==', toPath),
      limit(30)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as RedirectRule);
  } catch {
    return [];
  }
}

export async function fetchAllLandingRedirects(): Promise<RedirectRule[]> {
  try {
    const snap = await getDocs(query(collection(db, 'redirects'), limit(200)));
    return snap.docs
      .map((d) => d.data() as RedirectRule)
      .filter((r) => typeof r.fromPath === 'string' && r.fromPath.startsWith('/lp/'));
  } catch {
    return [];
  }
}

export async function createManualLandingRedirect(
  rawFromSlug: string,
  rawToSlug: string
): Promise<RedirectRule> {
  const fromSlug = normalizeLandingSlug(rawFromSlug);
  const toSlug = normalizeLandingSlug(rawToSlug);
  if (!isValidLandingSlug(fromSlug) || !isValidLandingSlug(toSlug)) {
    throw new Error('Please enter valid old and target URL slugs.');
  }
  if (fromSlug === toSlug) {
    throw new Error('The old slug and target slug cannot be the same.');
  }
  await upsertLandingSlugRedirect(fromSlug, toSlug);
  const id = buildLandingRedirectId(fromSlug);
  const fromPath = buildLandingPagePath(fromSlug);
  const toPath = buildLandingPagePath(toSlug);
  await logActivity('created landing page redirect', 'landing-page', `${fromPath} → ${toPath}`);
  return {
    id,
    fromPath,
    toPath,
    statusCode: 301,
    active: true,
  };
}

export async function deleteLandingRedirectById(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'redirects', id));
    await logActivity('deleted landing page redirect', 'landing-page', id);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `redirects/${id}`);
  }
}

export async function toggleLandingPageStatus(
  page: LandingPage,
  nextStatus: LandingPageStatus
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  try {
    await updateDoc(doc(db, 'landingPages', page.slug), {
      status: nextStatus,
      updatedBy: uid,
      updatedAt: serverTimestamp(),
    });
    clearLandingPageCache(page.slug);
    await logActivity(
      nextStatus === 'published' ? 'published landing page' : 'unpublished landing page',
      'landing-page',
      `${page.title} (/lp/${page.slug})`
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `landingPages/${page.slug}`);
  }
}

export async function deleteLandingPage(page: LandingPage): Promise<void> {
  try {
    await deleteDoc(doc(db, 'landingPages', page.slug));
    clearLandingPageCache(page.slug);
    // Clean up associated anonymous A/B metrics, daily rollups, and heatmap clicks if present.
    await deleteDoc(doc(db, 'landingPageAbStats', page.slug)).catch(() => {});
    await clearLandingPageAbDailyStats(page.slug).catch(() => {});
    await clearLandingPageHeatmapClicks(page.slug, { skipLog: true }).catch(() => {});
    await logActivity('deleted landing page', 'landing-page', `${page.title} (/lp/${page.slug})`);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `landingPages/${page.slug}`);
  }
}

// =========================================================================
// A/B Variation Testing Routing & Conversion Tracking
// =========================================================================

const AB_ASSIGN_PREFIX = 'slp_lp_ab_';
const AB_VIEWED_PREFIX = 'slp_lp_ab_viewed_';
const AB_CONV_PREFIX = 'slp_lp_ab_conv_';

export function resolveLandingVariantForVisitor(
  page: LandingPage,
  explicitOverride?: string | null
): { variant: LandingVariantKey; shouldTrack: boolean } {
  const forced = (explicitOverride || '').trim().toUpperCase();
  if (forced === 'A' || forced === 'B') {
    if (forced === 'B' && !page.abTest) {
      return { variant: 'A', shouldTrack: false };
    }
    return { variant: forced, shouldTrack: false };
  }

  const ab = page.abTest;
  if (!ab || !ab.enabled) {
    return { variant: 'A', shouldTrack: false };
  }
  if (ab.status === 'winner_a' || ab.status === 'paused') {
    return { variant: 'A', shouldTrack: false };
  }
  if (ab.status === 'winner_b') {
    return { variant: 'B', shouldTrack: false };
  }

  // Test is actively running — stickily assign A or B per visitor browser.
  const storageKey = `${AB_ASSIGN_PREFIX}${page.slug}`;
  if (typeof window !== 'undefined') {
    try {
      const saved = window.localStorage.getItem(storageKey);
      if (saved === 'A' || saved === 'B') {
        return { variant: saved, shouldTrack: true };
      }
      const bucket = Math.random() * 100;
      const assigned: LandingVariantKey = bucket < ab.splitPercentB ? 'B' : 'A';
      window.localStorage.setItem(storageKey, assigned);
      return { variant: assigned, shouldTrack: true };
    } catch {
      // Storage unavailable (private mode); fall back to in-memory random split.
    }
  }
  const fallbackAssigned: LandingVariantKey =
    Math.random() * 100 < ab.splitPercentB ? 'B' : 'A';
  return { variant: fallbackAssigned, shouldTrack: true };
}

export async function recordLandingPageAbView(
  rawSlug: string,
  variant: LandingVariantKey
): Promise<void> {
  const slug = normalizeLandingSlug(rawSlug);
  if (!isValidLandingSlug(slug)) return;

  if (typeof window !== 'undefined') {
    try {
      const key = `${AB_VIEWED_PREFIX}${slug}`;
      if (window.sessionStorage.getItem(key) === variant) return;
      window.sessionStorage.setItem(key, variant);
    } catch {
      // Continue without session dedupe if storage blocked.
    }
  }

  const dateKey = toUtcDateKey(new Date());
  const dailyId = `${slug}__${dateKey}`;
  const ref = doc(db, 'landingPageAbStats', slug);
  const dailyRef = doc(db, 'landingPageAbDailyStats', dailyId);
  try {
    await runTransaction(db, async (tx) => {
      const [snap, dailySnap] = await Promise.all([tx.get(ref), tx.get(dailyRef)]);
      if (!snap.exists()) {
        tx.set(ref, {
          id: slug,
          slug,
          viewsA: variant === 'A' ? 1 : 0,
          conversionsA: 0,
          viewsB: variant === 'B' ? 1 : 0,
          conversionsB: 0,
          updatedAt: serverTimestamp(),
        });
      } else {
        const curr = snap.data() as Partial<LandingPageAbStat>;
        tx.update(ref, {
          viewsA: (curr.viewsA || 0) + (variant === 'A' ? 1 : 0),
          conversionsA: curr.conversionsA || 0,
          viewsB: (curr.viewsB || 0) + (variant === 'B' ? 1 : 0),
          conversionsB: curr.conversionsB || 0,
          updatedAt: serverTimestamp(),
        });
      }

      if (!dailySnap.exists()) {
        tx.set(dailyRef, {
          id: dailyId,
          slug,
          dateKey,
          viewsA: variant === 'A' ? 1 : 0,
          conversionsA: 0,
          viewsB: variant === 'B' ? 1 : 0,
          conversionsB: 0,
          updatedAt: serverTimestamp(),
        });
      } else {
        const currDaily = dailySnap.data() as Partial<LandingPageAbDailyStat>;
        tx.update(dailyRef, {
          viewsA: (currDaily.viewsA || 0) + (variant === 'A' ? 1 : 0),
          conversionsA: currDaily.conversionsA || 0,
          viewsB: (currDaily.viewsB || 0) + (variant === 'B' ? 1 : 0),
          conversionsB: currDaily.conversionsB || 0,
          updatedAt: serverTimestamp(),
        });
      }
    });
  } catch (err) {
    console.warn('A/B view tracking skipped:', err);
  }
}

export async function recordLandingPageAbConversion(
  rawSlug: string,
  variant: LandingVariantKey
): Promise<void> {
  const slug = normalizeLandingSlug(rawSlug);
  if (!isValidLandingSlug(slug)) return;

  if (typeof window !== 'undefined') {
    try {
      const key = `${AB_CONV_PREFIX}${slug}`;
      if (window.sessionStorage.getItem(key) === variant) return;
      window.sessionStorage.setItem(key, variant);
    } catch {
      // Continue without session dedupe if storage blocked.
    }
  }

  const dateKey = toUtcDateKey(new Date());
  const dailyId = `${slug}__${dateKey}`;
  const ref = doc(db, 'landingPageAbStats', slug);
  const dailyRef = doc(db, 'landingPageAbDailyStats', dailyId);
  try {
    await runTransaction(db, async (tx) => {
      const [snap, dailySnap] = await Promise.all([tx.get(ref), tx.get(dailyRef)]);
      if (!snap.exists()) {
        // View doc should already exist; skip conversion-only create to satisfy rules.
        return;
      }
      const curr = snap.data() as Partial<LandingPageAbStat>;
      tx.update(ref, {
        viewsA: curr.viewsA || 0,
        conversionsA: (curr.conversionsA || 0) + (variant === 'A' ? 1 : 0),
        viewsB: curr.viewsB || 0,
        conversionsB: (curr.conversionsB || 0) + (variant === 'B' ? 1 : 0),
        updatedAt: serverTimestamp(),
      });
      if (dailySnap.exists()) {
        const currDaily = dailySnap.data() as Partial<LandingPageAbDailyStat>;
        tx.update(dailyRef, {
          viewsA: currDaily.viewsA || 0,
          conversionsA: (currDaily.conversionsA || 0) + (variant === 'A' ? 1 : 0),
          viewsB: currDaily.viewsB || 0,
          conversionsB: (currDaily.conversionsB || 0) + (variant === 'B' ? 1 : 0),
          updatedAt: serverTimestamp(),
        });
      }
    });
  } catch (err) {
    console.warn('A/B conversion tracking skipped:', err);
  }
}

export async function fetchLandingPageAbStatsMap(): Promise<Record<string, LandingPageAbStat>> {
  try {
    const snap = await getDocs(query(collection(db, 'landingPageAbStats'), limit(100)));
    const map: Record<string, LandingPageAbStat> = {};
    for (const d of snap.docs) {
      const data = d.data() as Partial<LandingPageAbStat>;
      map[d.id] = {
        id: data.id || d.id,
        slug: data.slug || d.id,
        viewsA: data.viewsA || 0,
        conversionsA: data.conversionsA || 0,
        viewsB: data.viewsB || 0,
        conversionsB: data.conversionsB || 0,
        updatedAt: data.updatedAt,
      };
    }
    return map;
  } catch (err) {
    console.warn('A/B stats map unavailable:', err);
    return {};
  }
}

export async function fetchLandingPageAbStat(rawSlug: string): Promise<LandingPageAbStat | null> {
  const slug = normalizeLandingSlug(rawSlug);
  if (!isValidLandingSlug(slug)) return null;
  try {
    const snap = await getDoc(doc(db, 'landingPageAbStats', slug));
    if (!snap.exists()) return null;
    const data = snap.data() as Partial<LandingPageAbStat>;
    return {
      id: data.id || snap.id,
      slug: data.slug || snap.id,
      viewsA: data.viewsA || 0,
      conversionsA: data.conversionsA || 0,
      viewsB: data.viewsB || 0,
      conversionsB: data.conversionsB || 0,
      updatedAt: data.updatedAt,
    };
  } catch {
    return null;
  }
}

export async function fetchLandingPageAbDailyStats(
  rawSlug: string,
  maxDocs = 366
): Promise<LandingPageAbDailyStat[]> {
  const slug = normalizeLandingSlug(rawSlug);
  if (!isValidLandingSlug(slug)) return [];
  try {
    const q = query(
      collection(db, 'landingPageAbDailyStats'),
      where('slug', '==', slug),
      limit(Math.max(1, Math.min(732, maxDocs)))
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data() as Partial<LandingPageAbDailyStat>;
        return {
          id: data.id || d.id,
          slug: data.slug || slug,
          dateKey: typeof data.dateKey === 'string' ? data.dateKey : '',
          viewsA: typeof data.viewsA === 'number' ? data.viewsA : 0,
          conversionsA: typeof data.conversionsA === 'number' ? data.conversionsA : 0,
          viewsB: typeof data.viewsB === 'number' ? data.viewsB : 0,
          conversionsB: typeof data.conversionsB === 'number' ? data.conversionsB : 0,
          updatedAt: data.updatedAt,
        };
      })
      .sort((a, b) => a.dateKey.localeCompare(b.dateKey));
  } catch (err) {
    console.warn('Daily A/B stats unavailable:', err);
    return [];
  }
}

export async function clearLandingPageAbDailyStats(rawSlug: string): Promise<number> {
  const slug = normalizeLandingSlug(rawSlug);
  if (!isValidLandingSlug(slug)) return 0;
  const q = query(
    collection(db, 'landingPageAbDailyStats'),
    where('slug', '==', slug),
    limit(500)
  );
  const snap = await getDocs(q);
  if (snap.empty) return 0;
  const batch = writeBatch(db);
  for (const d of snap.docs) {
    batch.delete(d.ref);
  }
  await batch.commit();
  return snap.docs.length;
}

export async function resetLandingPageAbStats(rawSlug: string): Promise<void> {
  const slug = normalizeLandingSlug(rawSlug);
  if (!isValidLandingSlug(slug)) return;
  try {
    await setDoc(doc(db, 'landingPageAbStats', slug), {
      id: slug,
      slug,
      viewsA: 0,
      conversionsA: 0,
      viewsB: 0,
      conversionsB: 0,
      updatedAt: serverTimestamp(),
    });
    await clearLandingPageAbDailyStats(slug).catch(() => {});
    await logActivity('reset A/B test stats', 'landing-page', `/lp/${slug}`);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `landingPageAbStats/${slug}`);
  }
}

// =========================================================================
// Click-Tracking Heatmap Events (per Variant A / B)
// =========================================================================

const HEATMAP_SESSION_PREFIX = 'slp_lp_hm_cnt_';
const MAX_HEATMAP_CLICKS_PER_SESSION = 25;
const VALID_HEATMAP_BLOCK_TYPES = new Set<LandingHeatmapBlockType>([
  'hero',
  'text',
  'article-body',
  'image',
  'product-grid',
  'features',
  'testimonial',
  'faq',
  'cta',
  'divider',
  'footer',
  'other',
]);

function clampPct(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(Math.max(0, Math.min(100, value)) * 10) / 10;
}

export interface RecordHeatmapClickInput {
  slug: string;
  variant: LandingVariantKey;
  xPct: number;
  yPct: number;
  blockId: string;
  blockType: string;
  blockX: number;
  blockY: number;
  targetKind: LandingHeatmapTargetKind;
  targetLabel?: string;
  device: LandingHeatmapDevice;
}

export async function recordLandingPageHeatmapClick(
  input: RecordHeatmapClickInput
): Promise<void> {
  const slug = normalizeLandingSlug(input.slug);
  if (!isValidLandingSlug(slug)) return;

  if (typeof window !== 'undefined') {
    try {
      const key = `${HEATMAP_SESSION_PREFIX}${slug}`;
      const count = Number(window.sessionStorage.getItem(key) || '0');
      if (count >= MAX_HEATMAP_CLICKS_PER_SESSION) return;
      window.sessionStorage.setItem(key, String(count + 1));
    } catch {
      // Allow recording even if sessionStorage is unavailable.
    }
  }

  const rand = Math.random().toString(36).slice(2, 8);
  const clickId = `hm-${Date.now().toString(36)}-${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
  const cleanBlockId = (input.blockId || '')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 80);
  const blockType: LandingHeatmapBlockType = VALID_HEATMAP_BLOCK_TYPES.has(
    input.blockType as LandingHeatmapBlockType
  )
    ? (input.blockType as LandingHeatmapBlockType)
    : 'other';
  const cleanLabel = (input.targetLabel || '').replace(/\s+/g, ' ').trim().slice(0, 80);

  const payload: Record<string, unknown> = {
    id: clickId,
    slug,
    variant: input.variant === 'B' ? 'B' : 'A',
    xPct: clampPct(input.xPct),
    yPct: clampPct(input.yPct),
    blockId: cleanBlockId,
    blockType,
    blockX: clampPct(input.blockX),
    blockY: clampPct(input.blockY),
    targetKind:
      input.targetKind === 'cta' ||
      input.targetKind === 'link' ||
      input.targetKind === 'image'
        ? input.targetKind
        : 'content',
    device: input.device === 'mobile' ? 'mobile' : 'desktop',
    createdAt: serverTimestamp(),
  };
  if (cleanLabel) {
    payload.targetLabel = cleanLabel;
  }

  try {
    await setDoc(doc(db, 'landingPageHeatmapClicks', clickId), payload);
  } catch (err) {
    console.warn('Heatmap click tracking skipped:', err);
  }
}

export async function fetchLandingPageHeatmapClicks(
  rawSlug: string,
  maxDocs = 800
): Promise<LandingPageHeatmapClick[]> {
  const slug = normalizeLandingSlug(rawSlug);
  if (!isValidLandingSlug(slug)) return [];
  try {
    const q = query(
      collection(db, 'landingPageHeatmapClicks'),
      where('slug', '==', slug),
      limit(Math.max(1, Math.min(1500, maxDocs)))
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data() as Partial<LandingPageHeatmapClick>;
      return {
        id: data.id || d.id,
        slug: data.slug || slug,
        variant: data.variant === 'B' ? 'B' : 'A',
        xPct: typeof data.xPct === 'number' ? data.xPct : 0,
        yPct: typeof data.yPct === 'number' ? data.yPct : 0,
        blockId: typeof data.blockId === 'string' ? data.blockId : '',
        blockType: (VALID_HEATMAP_BLOCK_TYPES.has(data.blockType as LandingHeatmapBlockType)
          ? data.blockType
          : 'other') as LandingHeatmapBlockType,
        blockX: typeof data.blockX === 'number' ? data.blockX : 50,
        blockY: typeof data.blockY === 'number' ? data.blockY : 50,
        targetKind:
          data.targetKind === 'cta' ||
          data.targetKind === 'link' ||
          data.targetKind === 'image'
            ? data.targetKind
            : 'content',
        targetLabel: typeof data.targetLabel === 'string' ? data.targetLabel : undefined,
        device: data.device === 'mobile' ? 'mobile' : 'desktop',
        createdAt: data.createdAt,
      };
    });
  } catch (err) {
    console.warn('Heatmap clicks unavailable:', err);
    return [];
  }
}

export async function clearLandingPageHeatmapClicks(
  rawSlug: string,
  options?: { variant?: LandingVariantKey; skipLog?: boolean }
): Promise<number> {
  const slug = normalizeLandingSlug(rawSlug);
  if (!isValidLandingSlug(slug)) return 0;
  try {
    const q = query(
      collection(db, 'landingPageHeatmapClicks'),
      where('slug', '==', slug),
      limit(500)
    );
    const snap = await getDocs(q);
    const docsToDelete = options?.variant
      ? snap.docs.filter((d) => (d.data() as Partial<LandingPageHeatmapClick>).variant === options.variant)
      : snap.docs;
    if (docsToDelete.length === 0) return 0;
    const batch = writeBatch(db);
    for (const d of docsToDelete) {
      batch.delete(d.ref);
    }
    await batch.commit();
    if (!options?.skipLog) {
      await logActivity(
        'cleared landing page heatmap clicks',
        'landing-page',
        options?.variant ? `/lp/${slug} (Variation ${options.variant})` : `/lp/${slug}`
      );
    }
    return docsToDelete.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `landingPageHeatmapClicks/${slug}`);
  }
}
