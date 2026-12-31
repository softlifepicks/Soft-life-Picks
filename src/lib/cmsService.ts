import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getCountFromServer,
  getDoc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import {
  deleteUploadedImageFile,
  extractUploadedUrlsFromHtml,
  isManagedUploadUrl,
  normalizeUploadUrlForCompare,
} from './mediaUpload';
import {
  DEFAULT_AFFILIATE_LINKS,
  DEFAULT_ARTICLES,
  DEFAULT_ARTICLE_TEMPLATES,
  DEFAULT_CATEGORIES,
  DEFAULT_GLOBAL_SETTINGS,
  DEFAULT_HOMEPAGE_SETTINGS,
  DEFAULT_MEDIA,
  DEFAULT_PRODUCTS,
} from './defaults';
import {
  inferImageMimeType,
  normalizeImageMimeType,
  SUPPORTED_IMAGE_MIME_TYPES,
} from './imageFormats';
import { resolveFeaturedImageAlt } from './seo';
import type {
  ActivityLog,
  AffiliateClick,
  AffiliateLink,
  Article,
  ArticleComment,
  ArticleRevision,
  ArticleStat,
  ArticleStatus,
  ArticleTemplate,
  Category,
  CmsUser,
  ContactMessage,
  GlobalSettingsData,
  HomepageSettingsData,
  MediaItem,
  Product,
  PublicAuthor,
  RedirectRule,
  RoleAssignment,
  Subscriber,
} from '../types/cms';

export function makeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${Date.now().toString(36)}-${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

export async function logActivity(
  action: string,
  targetType: string,
  targetTitle: string,
  actorName?: string
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  const id = makeId('log');
  try {
    await setDoc(doc(db, 'activityLogs', id), {
      id,
      actorId: uid,
      actorName: (actorName || auth.currentUser?.displayName || auth.currentUser?.email || 'Admin').slice(0, 120),
      action: action.slice(0, 120),
      targetType: targetType.slice(0, 60),
      targetTitle: targetTitle.slice(0, 220),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    console.warn('Activity log skipped:', err);
  }
}

// =========================================================================
// Public Read Queries
// =========================================================================
export async function fetchPublicCatalog(): Promise<{
  categories: Category[];
  products: Product[];
  articles: Article[];
  affiliateLinks: AffiliateLink[];
  articleStats: ArticleStat[];
  publicAuthors: PublicAuthor[];
  redirects: RedirectRule[];
  globalSettings: GlobalSettingsData;
  homepageSettings: HomepageSettingsData;
  fromFirestore: boolean;
}> {
  try {
    const [catSnap, prodSnap, artSnap, affSnap, globalSnap, homeSnap, statsSnap, authorsSnap, redirectsSnap] =
      await Promise.all([
        getDocs(query(collection(db, 'categories'), orderBy('sortOrder', 'asc'), limit(120))),
        getDocs(query(collection(db, 'products'), limit(150))),
        getDocs(query(collection(db, 'articles'), where('status', '==', 'published'), limit(150))),
        getDocs(query(collection(db, 'affiliateLinks'), limit(120))),
        getDoc(doc(db, 'siteSettings', 'global')),
        getDoc(doc(db, 'siteSettings', 'homepage')),
        getDocs(query(collection(db, 'articleStats'), limit(150))).catch(() => null),
        getDocs(query(collection(db, 'publicAuthors'), limit(80))).catch(() => null),
        getDocs(query(collection(db, 'redirects'), limit(200))).catch(() => null),
      ]);

    const isCatalogInitialized = globalSnap.exists() || homeSnap.exists();
    const hasDbData =
      isCatalogInitialized || !catSnap.empty || !prodSnap.empty || !artSnap.empty || !affSnap.empty;

    const categories =
      catSnap.empty && !isCatalogInitialized
        ? DEFAULT_CATEGORIES
        : catSnap.docs.map((d) => d.data() as Category);
    const products =
      prodSnap.empty && !isCatalogInitialized
        ? DEFAULT_PRODUCTS
        : prodSnap.docs.map((d) => d.data() as Product);
    const articles =
      artSnap.empty && !isCatalogInitialized
        ? DEFAULT_ARTICLES
        : artSnap.docs
            .map((d) => normalizeArticleFromDoc(d.data() as Article))
            .sort((a, b) => (b.publishedAt || '').localeCompare(a.publishedAt || ''));
    const affiliateLinks =
      affSnap.empty && !isCatalogInitialized
        ? DEFAULT_AFFILIATE_LINKS
        : affSnap.docs.map((d) => d.data() as AffiliateLink);

    const articleStats = statsSnap ? statsSnap.docs.map((d) => d.data() as ArticleStat) : [];
    const publicAuthors = authorsSnap ? authorsSnap.docs.map((d) => d.data() as PublicAuthor) : [];
    const redirects = redirectsSnap ? redirectsSnap.docs.map((d) => d.data() as RedirectRule) : [];

    const globalSettings: GlobalSettingsData = globalSnap.exists()
      ? { ...DEFAULT_GLOBAL_SETTINGS, ...(globalSnap.data().data as Partial<GlobalSettingsData>) }
      : DEFAULT_GLOBAL_SETTINGS;
    const homepageSettings: HomepageSettingsData = homeSnap.exists()
      ? { ...DEFAULT_HOMEPAGE_SETTINGS, ...(homeSnap.data().data as Partial<HomepageSettingsData>) }
      : DEFAULT_HOMEPAGE_SETTINGS;

    return {
      categories,
      products,
      articles,
      affiliateLinks,
      articleStats,
      publicAuthors,
      redirects,
      globalSettings,
      homepageSettings,
      fromFirestore: hasDbData,
    };
  } catch (err) {
    console.warn('Falling back to baseline catalog due to read error:', err);
    return {
      categories: DEFAULT_CATEGORIES,
      products: DEFAULT_PRODUCTS,
      articles: DEFAULT_ARTICLES,
      affiliateLinks: DEFAULT_AFFILIATE_LINKS,
      articleStats: [],
      publicAuthors: [],
      redirects: [],
      globalSettings: DEFAULT_GLOBAL_SETTINGS,
      homepageSettings: DEFAULT_HOMEPAGE_SETTINGS,
      fromFirestore: false,
    };
  }
}

// =========================================================================
// Public Submissions, Analytics & Affiliate Click Tracking
// =========================================================================
export async function subscribeNewsletter(
  email: string,
  source = 'homepage',
  consentGiven = true
): Promise<void> {
  const id = makeId('sub');
  try {
    await setDoc(doc(db, 'subscribers', id), {
      id,
      email: email.trim().toLowerCase().slice(0, 200),
      status: 'subscribed',
      source: source.slice(0, 80),
      consentGiven: Boolean(consentGiven),
      consentText: consentGiven
        ? 'Agreed to receive weekly SoftLifePicks editorial emails and updates.'
        : 'Subscribed without explicit marketing opt-in box.',
      consentTimestamp: new Date().toISOString(),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `subscribers/${id}`);
  }
}

export async function submitContactMessage(payload: {
  name: string;
  email: string;
  subject: string;
  message: string;
}): Promise<void> {
  const id = makeId('msg');
  try {
    await setDoc(doc(db, 'contactMessages', id), {
      id,
      name: payload.name.trim().slice(0, 120),
      email: payload.email.trim().toLowerCase().slice(0, 200),
      subject: payload.subject.trim().slice(0, 200),
      message: payload.message.trim().slice(0, 4000),
      read: false,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `contactMessages/${id}`);
  }
}

export async function trackAffiliateClick(
  input?:
    | string
    | {
        affiliateLinkId?: string;
        productId?: string;
        productName?: string;
        articleId?: string;
        articleSlug?: string;
        source?: string;
      }
): Promise<void> {
  const opts = typeof input === 'string' ? { affiliateLinkId: input, source: 'site' } : input || {};
  try {
    if (opts.affiliateLinkId) {
      const ref = doc(db, 'affiliateLinks', opts.affiliateLinkId);
      const snap = await getDoc(ref);
      if (snap.exists()) {
        await updateDoc(ref, {
          clicks: increment(1),
          updatedAt: serverTimestamp(),
        });
      }
    }

    if (opts.productId || opts.affiliateLinkId || opts.articleSlug) {
      const clickId = makeId('clk');
      await setDoc(doc(db, 'affiliateClicks', clickId), {
        id: clickId,
        productId: (opts.productId || '').slice(0, 128),
        productName: (opts.productName || '').slice(0, 220),
        articleId: (opts.articleId || '').slice(0, 128),
        articleSlug: (opts.articleSlug || '').slice(0, 160),
        affiliateLinkId: (opts.affiliateLinkId || '').slice(0, 128),
        source: (opts.source || 'article-cta').slice(0, 80),
        createdAt: serverTimestamp(),
      });
    }
  } catch (err) {
    console.warn('Click tracking skipped:', err);
  }
}

function detectTrafficSource(): 'google' | 'pinterest' | 'direct' | 'referral' {
  if (typeof window === 'undefined' || typeof document === 'undefined') return 'direct';
  const ref = (document.referrer || '').toLowerCase();
  const params = new URLSearchParams(window.location.search);
  const utm = (params.get('utm_source') || '').toLowerCase();
  if (utm.includes('pinterest') || ref.includes('pinterest.') || ref.includes('pin.it')) {
    return 'pinterest';
  }
  if (utm.includes('google') || ref.includes('google.')) {
    return 'google';
  }
  if (!ref) return 'direct';
  try {
    const refHost = new URL(ref).hostname;
    if (refHost === window.location.hostname) return 'direct';
    return 'referral';
  } catch {
    return 'direct';
  }
}

export async function recordArticleView(article: Pick<Article, 'id' | 'slug' | 'status'>): Promise<void> {
  if (typeof window === 'undefined' || !article.id || article.status !== 'published') return;
  if (typeof navigator !== 'undefined' && navigator.webdriver) return;
  // Do not inflate analytics on admin previews or repeated renders in same session
  const sessionKey = `slp_viewed_${article.id}`;
  try {
    if (window.sessionStorage.getItem(sessionKey)) return;
    window.sessionStorage.setItem(sessionKey, '1');
  } catch {
    // Ignore storage error
  }

  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(article.id)) return;
  const source = detectTrafficSource();
  const statRef = doc(db, 'articleStats', article.id);

  try {
    const snap = await getDoc(statRef);
    if (!snap.exists()) {
      await setDoc(statRef, {
        id: article.id,
        articleId: article.id,
        slug: (article.slug || '').slice(0, 160),
        views: 1,
        sourceGoogle: source === 'google' ? 1 : 0,
        sourcePinterest: source === 'pinterest' ? 1 : 0,
        sourceDirect: source === 'direct' ? 1 : 0,
        sourceReferral: source === 'referral' ? 1 : 0,
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(statRef, {
        slug: (article.slug || '').slice(0, 160),
        views: increment(1),
        ...(source === 'google' ? { sourceGoogle: increment(1) } : {}),
        ...(source === 'pinterest' ? { sourcePinterest: increment(1) } : {}),
        ...(source === 'direct' ? { sourceDirect: increment(1) } : {}),
        ...(source === 'referral' ? { sourceReferral: increment(1) } : {}),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    console.warn('Article view tracking skipped:', err);
  }
}

// =========================================================================
// Admin Starter Catalog Seeder (Explicit Admin Action Only)
// =========================================================================
export async function initializeStarterCatalogInFirestore(): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Must be signed in as Admin.');

  const batch1 = writeBatch(db);
  for (const cat of DEFAULT_CATEGORIES) {
    batch1.set(doc(db, 'categories', cat.id), {
      ...cat,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }
  for (const prod of DEFAULT_PRODUCTS) {
    batch1.set(doc(db, 'products', prod.id), {
      ...prod,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }
  await batch1.commit();

  const batch2 = writeBatch(db);
  for (const art of DEFAULT_ARTICLES) {
    const ref = doc(db, 'articles', art.id);
    const snap = await getDoc(ref);
    const existingCreatedAt = snap.exists() ? snap.data()?.createdAt : null;
    const clean = sanitizeArticlePayload({ ...art, authorId: uid }, uid);
    batch2.set(ref, {
      ...clean,
      createdAt: isFirestoreTimestamp(existingCreatedAt) ? existingCreatedAt : serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }
  for (const link of DEFAULT_AFFILIATE_LINKS) {
    batch2.set(doc(db, 'affiliateLinks', link.id), {
      ...link,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }
  for (const media of DEFAULT_MEDIA) {
    batch2.set(doc(db, 'media', media.id), {
      ...media,
      uploadedBy: uid,
      createdAt: serverTimestamp(),
    });
  }
  batch2.set(doc(db, 'siteSettings', 'global'), {
    id: 'global',
    data: DEFAULT_GLOBAL_SETTINGS,
    updatedAt: serverTimestamp(),
  });
  batch2.set(doc(db, 'siteSettings', 'homepage'), {
    id: 'homepage',
    data: DEFAULT_HOMEPAGE_SETTINGS,
    updatedAt: serverTimestamp(),
  });
  await batch2.commit();

  await logActivity('Initialized starter catalog', 'System', 'Categories, Products & Reviews');
}

export const EXAMPLE_PACK_IDS = {
  products: ['prod-velvet-lip-balm', 'prod-cashmere-wrap'],
  articles: [
    'art-velvet-lip-balm',
    'art-cashmere-wrap',
    'art-blog-morning-ritual',
    'art-blog-capsule-wardrobe',
    'art-blog-calm-bedroom',
  ],
  affiliateLinks: ['aff-velvet-lip-balm', 'aff-cashmere-wrap'],
} as const;

export async function seedExampleContentInFirestore(): Promise<{
  addedProducts: number;
  addedArticles: number;
  addedLinks: number;
}> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Must be signed in as Admin.');

  const batch = writeBatch(db);
  let addedProducts = 0;
  let addedArticles = 0;
  let addedLinks = 0;

  for (const prodId of EXAMPLE_PACK_IDS.products) {
    const prod = DEFAULT_PRODUCTS.find((p) => p.id === prodId);
    if (!prod) continue;
    const ref = doc(db, 'products', prod.id);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      batch.set(ref, {
        ...prod,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      addedProducts++;
    }
  }

  for (const linkId of EXAMPLE_PACK_IDS.affiliateLinks) {
    const link = DEFAULT_AFFILIATE_LINKS.find((l) => l.id === linkId);
    if (!link) continue;
    const ref = doc(db, 'affiliateLinks', link.id);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      batch.set(ref, {
        ...link,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      addedLinks++;
    }
  }

  for (const artId of EXAMPLE_PACK_IDS.articles) {
    const art = DEFAULT_ARTICLES.find((a) => a.id === artId);
    if (!art) continue;
    const ref = doc(db, 'articles', art.id);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      const clean = sanitizeArticlePayload({ ...art, authorId: uid }, uid);
      batch.set(ref, {
        ...clean,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      addedArticles++;
    }
  }

  if (addedProducts + addedArticles + addedLinks > 0) {
    await batch.commit();
    await logActivity(
      'Added example content',
      'System',
      `${addedProducts} products, ${addedArticles} posts`
    );
  }

  return { addedProducts, addedArticles, addedLinks };
}

type StarterCollectionName = 'categories' | 'products' | 'articles' | 'affiliateLinks' | 'media';

async function ensureCatalogInitializedBeforeDelete(
  targetCollection: StarterCollectionName,
  deletedId: string
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;

  try {
    const [globalSnap, homeSnap] = await Promise.all([
      getDoc(doc(db, 'siteSettings', 'global')),
      getDoc(doc(db, 'siteSettings', 'homepage')),
    ]);
    if (globalSnap.exists() || homeSnap.exists()) return;

    const [catSnap, prodSnap, artSnap, affSnap, mediaSnap] = await Promise.all([
      getDocs(query(collection(db, 'categories'), limit(1))),
      getDocs(query(collection(db, 'products'), limit(1))),
      getDocs(query(collection(db, 'articles'), limit(1))),
      getDocs(query(collection(db, 'affiliateLinks'), limit(1))),
      getDocs(query(collection(db, 'media'), limit(1))),
    ]);

    const batch1 = writeBatch(db);
    let batch1Ops = 0;

    if (catSnap.empty) {
      for (const cat of DEFAULT_CATEGORIES) {
        if (targetCollection === 'categories' && cat.id === deletedId) continue;
        batch1.set(doc(db, 'categories', cat.id), {
          ...cat,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        batch1Ops++;
      }
    }

    if (prodSnap.empty) {
      for (const prod of DEFAULT_PRODUCTS) {
        if (targetCollection === 'products' && prod.id === deletedId) continue;
        batch1.set(doc(db, 'products', prod.id), {
          ...prod,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        batch1Ops++;
      }
    }

    if (batch1Ops > 0) {
      await batch1.commit();
    }

    const batch2 = writeBatch(db);
    let batch2Ops = 0;

    if (artSnap.empty) {
      for (const art of DEFAULT_ARTICLES) {
        if (targetCollection === 'articles' && art.id === deletedId) continue;
        const clean = sanitizeArticlePayload({ ...art, authorId: uid }, uid);
        batch2.set(doc(db, 'articles', art.id), {
          ...clean,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        batch2Ops++;
      }
    }

    if (affSnap.empty) {
      for (const link of DEFAULT_AFFILIATE_LINKS) {
        if (targetCollection === 'affiliateLinks' && link.id === deletedId) continue;
        batch2.set(doc(db, 'affiliateLinks', link.id), {
          ...link,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        batch2Ops++;
      }
    }

    if (mediaSnap.empty) {
      for (const media of DEFAULT_MEDIA) {
        if (targetCollection === 'media' && media.id === deletedId) continue;
        batch2.set(doc(db, 'media', media.id), {
          ...media,
          uploadedBy: uid,
          createdAt: serverTimestamp(),
        });
        batch2Ops++;
      }
    }

    if (batch2Ops > 0) {
      await batch2.commit();
    }

    const settingsBatch = writeBatch(db);
    settingsBatch.set(doc(db, 'siteSettings', 'global'), {
      id: 'global',
      data: DEFAULT_GLOBAL_SETTINGS,
      updatedAt: serverTimestamp(),
    });
    settingsBatch.set(doc(db, 'siteSettings', 'homepage'), {
      id: 'homepage',
      data: DEFAULT_HOMEPAGE_SETTINGS,
      updatedAt: serverTimestamp(),
    });
    await settingsBatch.commit();
  } catch (err) {
    console.warn('Pre-delete catalog initialization skipped:', err);
  }
}

// =========================================================================
// Admin CRUD Operations
// =========================================================================
export async function fetchAdminArticles(role: string, uid: string): Promise<Article[]> {
  try {
    const q =
      role === 'author'
        ? query(collection(db, 'articles'), where('authorId', '==', uid), limit(200))
        : query(collection(db, 'articles'), limit(200));
    const snap = await getDocs(q);
    return snap.docs.map((d) => normalizeArticleFromDoc(d.data() as Article));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'articles');
  }
}

function isFirestoreTimestamp(val: unknown): boolean {
  return Boolean(
    val && typeof val === 'object' && typeof (val as { toMillis?: unknown }).toMillis === 'function'
  );
}

/**
 * Converts a Date, Firestore Timestamp, serialized timestamp object, epoch ms,
 * or string into a valid string under 64 characters for Firestore `isOptStr(..., 64)` fields
 * such as `publishedAt` and `scheduledAt`.
 */
export function formatArticleDateString(val: unknown): string {
  if (val == null || val === '') return '';
  if (typeof val === 'string') {
    return truncateSafe(val.trim(), 64);
  }
  if (val instanceof Date) {
    return Number.isNaN(val.getTime()) ? '' : truncateSafe(val.toISOString(), 64);
  }
  if (typeof val === 'number' && Number.isFinite(val)) {
    const d = new Date(val);
    return Number.isNaN(d.getTime()) ? '' : truncateSafe(d.toISOString(), 64);
  }
  if (typeof val === 'object') {
    const maybeTs = val as { toDate?: () => Date; seconds?: number; _seconds?: number };
    if (typeof maybeTs.toDate === 'function') {
      const d = maybeTs.toDate();
      return d instanceof Date && !Number.isNaN(d.getTime())
        ? truncateSafe(d.toISOString(), 64)
        : '';
    }
    const secs =
      typeof maybeTs.seconds === 'number'
        ? maybeTs.seconds
        : typeof maybeTs._seconds === 'number'
        ? maybeTs._seconds
        : null;
    if (secs !== null && Number.isFinite(secs)) {
      const d = new Date(secs * 1000);
      return Number.isNaN(d.getTime()) ? '' : truncateSafe(d.toISOString(), 64);
    }
  }
  return '';
}

function normalizeArticleFromDoc(art: Article): Article {
  return {
    ...art,
    publishedAt: formatArticleDateString(art.publishedAt),
    scheduledAt: formatArticleDateString(art.scheduledAt),
  };
}

function needsSchemaNormalization(
  existingData: Record<string, unknown>,
  expectedId: string,
  allowedKeys: ReadonlySet<string>
): boolean {
  if (existingData.id !== expectedId) return true;
  if (!isFirestoreTimestamp(existingData.createdAt)) return true;
  if ('publishedAt' in existingData && typeof existingData.publishedAt !== 'string') return true;
  if ('scheduledAt' in existingData && typeof existingData.scheduledAt !== 'string') return true;
  return Object.keys(existingData).some((key) => !allowedKeys.has(key));
}

const ARTICLE_ALLOWED_KEYS = new Set([
  'id', 'title', 'slug', 'featuredImage', 'featuredImageAlt', 'shortDescription', 'content',
  'summary', 'productOverview', 'designQuality', 'performanceExperience', 'whoShouldBuy', 'whoMightSkip', 'finalVerdict',
  'specs', 'pros', 'cons', 'faqs',
  'authorId', 'authorName', 'authorBio', 'authorAvatar', 'categorySlug', 'subcategorySlug', 'tags', 'status', 'publishedAt', 'scheduledAt',
  'productId', 'productName', 'productRating', 'ratingVerified', 'amazonUrl', 'affiliateLinkId',
  'seoTitle', 'metaDescription', 'focusKeywords', 'canonicalUrl', 'ogImage', 'noIndex', 'bestPick', 'featured', 'pinned',
  'createdAt', 'updatedAt',
]);

const PRODUCT_ALLOWED_KEYS = new Set([
  'id', 'name', 'brand', 'image', 'imageAlt', 'morePhotos', 'description',
  'categorySlug', 'subcategorySlug', 'price', 'priceNotePrivate', 'rating', 'ratingVerified',
  'marketplace', 'asin', 'amazonUrl', 'network', 'brandStorefrontUrl', 'pros', 'cons',
  'affiliateLinkId', 'relatedArticleSlug', 'featured', 'editorsFavorite', 'createdAt', 'updatedAt',
]);

const CATEGORY_ALLOWED_KEYS = new Set([
  'id', 'name', 'slug', 'description', 'bannerImage', 'bannerAlt', 'parentSlug',
  'categoryType', 'seoTitle', 'seoDescription', 'sortOrder', 'createdAt', 'updatedAt',
]);

const utf8Encoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;

function truncateSafe(val: unknown, maxBytes: number): string {
  const str = String(val ?? '');
  if (!str) return '';
  const sliced = str.length > maxBytes ? str.slice(0, maxBytes) : str;
  if (!utf8Encoder) return sliced;
  if (utf8Encoder.encode(sliced).length <= maxBytes) return sliced;
  let bytes = 0;
  let out = '';
  for (let i = 0; i < sliced.length; ) {
    const cp = sliced.codePointAt(i)!;
    const ch = String.fromCodePoint(cp);
    const chBytes = utf8Encoder.encode(ch).length;
    if (bytes + chBytes > maxBytes) break;
    out += ch;
    bytes += chBytes;
    i += ch.length;
  }
  return out;
}

function normalizeOptionalUrl(val?: string): string {
  const raw = String(val ?? '')
    .replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, '')
    .trim();
  if (!raw) return '';
  if (/^(uploads|src\/assets|assets)\//i.test(raw)) {
    return truncateSafe(`/${raw}`, 2000);
  }
  const withProto = (/^www\./i.test(raw) ? `https://${raw}` : raw).replace(
    /^(https?):\/\//i,
    (_m, proto: string) => `${proto.toLowerCase()}://`
  );
  if (/^https?:\/\/[^\s]*$/.test(withProto) || /^\/[^/\s][^\s]*$/.test(withProto)) {
    return truncateSafe(withProto, 2000);
  }
  if (/^https?:\/\//.test(withProto) || /^\/[^/]/.test(withProto)) {
    return truncateSafe(withProto.replace(/\s+/g, '%20'), 2000);
  }
  return '';
}

function sanitizeArticlePayload(article: Article, fallbackUid: string): Article {
  const cleanId = isValidDocIdString(article.id) ? article.id : makeId('art');
  const cleanTitle = truncateSafe((article.title || '').trim(), 300) || 'Untitled Review';
  const cleanSlug =
    (article.slug || '')
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 160) || makeId('review').toLowerCase();
  const cleanCategorySlug =
    (article.categorySlug || 'beauty')
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 100) || 'beauty';
  const cleanAuthorId =
    (article.authorId || fallbackUid || 'admin').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128) ||
    'admin';
  const summaryText = truncateSafe((article.summary || '').trim(), 3000);
  const shortDesc = truncateSafe((article.shortDescription || summaryText).trim(), 1000);
  const ratingVal =
    typeof article.productRating === 'number' && Number.isFinite(article.productRating)
      ? Math.min(5, Math.max(0, article.productRating))
      : 4.8;
  const cleanStatus: ArticleStatus = ['published', 'draft', 'scheduled', 'unpublished'].includes(
    article.status
  )
    ? article.status
    : 'draft';
  const rawPublishedAt = formatArticleDateString(article.publishedAt);
  const cleanPublishedAt =
    cleanStatus === 'published' && !rawPublishedAt
      ? new Date().toISOString()
      : rawPublishedAt;
  const cleanScheduledAt = formatArticleDateString(article.scheduledAt);

  const rawSpecs = Array.isArray(article.specs) ? article.specs : [];
  const rawPros = Array.isArray(article.pros) ? article.pros : [];
  const rawCons = Array.isArray(article.cons) ? article.cons : [];
  const rawFaqs = Array.isArray(article.faqs) ? article.faqs : [];
  const rawTags = Array.isArray(article.tags) ? article.tags : [];

  return {
    id: cleanId,
    title: cleanTitle,
    slug: cleanSlug,
    featuredImage: normalizeOptionalUrl(article.featuredImage),
    featuredImageAlt: truncateSafe(
      resolveFeaturedImageAlt(article.featuredImageAlt, normalizeOptionalUrl(article.featuredImage)),
      400
    ),
    shortDescription: shortDesc,
    content: truncateSafe(article.content || '<p></p>', 250000),
    summary: summaryText,
    productOverview: truncateSafe((article.productOverview || '').trim(), 10000),
    designQuality: truncateSafe((article.designQuality || '').trim(), 10000),
    performanceExperience: truncateSafe((article.performanceExperience || '').trim(), 10000),
    whoShouldBuy: truncateSafe((article.whoShouldBuy || '').trim(), 3000),
    whoMightSkip: truncateSafe((article.whoMightSkip || '').trim(), 3000),
    finalVerdict: truncateSafe((article.finalVerdict || '').trim(), 4000),
    specs: rawSpecs
      .filter((s) => s && (String(s.label || '').trim() || String(s.value || '').trim()))
      .slice(0, 40)
      .map((s) => ({
        label: truncateSafe(s.label || '', 120),
        value: truncateSafe(s.value || '', 300),
      })),
    pros: rawPros.map((p) => truncateSafe(String(p).trim(), 500)).filter(Boolean).slice(0, 30),
    cons: rawCons.map((c) => truncateSafe(String(c).trim(), 500)).filter(Boolean).slice(0, 30),
    faqs: rawFaqs
      .filter((f) => f && String(f.question || '').trim() && String(f.answer || '').trim())
      .slice(0, 30)
      .map((f) => ({
        question: truncateSafe(String(f.question).trim(), 400),
        answer: truncateSafe(String(f.answer).trim(), 2000),
      })),
    authorId: cleanAuthorId,
    authorName: truncateSafe((article.authorName || '').trim(), 120) || 'Soft Life Picks Edit',
    authorBio: truncateSafe((article.authorBio || '').trim(), 600),
    authorAvatar: normalizeOptionalUrl(article.authorAvatar),
    categorySlug: cleanCategorySlug,
    subcategorySlug: truncateSafe((article.subcategorySlug || '').trim(), 100),
    tags: Array.from(
      rawTags.reduce((map, t) => {
        const clean = truncateSafe(String(t).trim(), 80);
        const key = clean.toLowerCase();
        if (clean && !map.has(key)) map.set(key, clean);
        return map;
      }, new Map<string, string>()).values()
    ).slice(0, 20),
    status: cleanStatus,
    publishedAt: cleanPublishedAt,
    scheduledAt: cleanScheduledAt,
    productId: truncateSafe((article.productId || '').trim(), 128),
    productName: truncateSafe((article.productName || '').trim(), 300),
    productRating: ratingVal,
    ratingVerified: Boolean(article.ratingVerified ?? true),
    amazonUrl: normalizeOptionalUrl(article.amazonUrl),
    affiliateLinkId: truncateSafe((article.affiliateLinkId || '').trim(), 128),
    seoTitle: truncateSafe((article.seoTitle || '').trim(), 200),
    metaDescription: truncateSafe((article.metaDescription || '').trim(), 500),
    focusKeywords: truncateSafe((article.focusKeywords || '').trim(), 500),
    canonicalUrl: truncateSafe((article.canonicalUrl || '').trim(), 1000),
    ogImage: normalizeOptionalUrl(article.ogImage),
    noIndex: Boolean(article.noIndex),
    bestPick: Boolean(article.bestPick),
    featured: Boolean(article.featured),
    pinned: Boolean(article.pinned),
  };
}

const ARTICLE_REQUIRED_KEYS = new Set([
  'id',
  'title',
  'slug',
  'shortDescription',
  'content',
  'authorId',
  'authorName',
  'categorySlug',
  'status',
]);

function compactArticleForCreate(clean: Article): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(clean)) {
    if (value === undefined) continue;
    if (ARTICLE_REQUIRED_KEYS.has(key)) {
      out[key] = value;
      continue;
    }
    if (typeof value === 'string' && value === '') continue;
    if (Array.isArray(value) && value.length === 0) continue;
    out[key] = value;
  }
  return out;
}

function compactArticleForUpdate(
  clean: Article,
  existingData: Record<string, unknown> | null
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(clean)) {
    if (key === 'id' || key === 'createdAt' || key === 'updatedAt' || value === undefined) continue;
    if (ARTICLE_REQUIRED_KEYS.has(key)) {
      out[key] = value;
      continue;
    }
    const isEmpty =
      (typeof value === 'string' && value === '') ||
      (Array.isArray(value) && value.length === 0);
    if (isEmpty) {
      if (existingData && key in existingData) {
        out[key] = deleteField();
      }
      continue;
    }
    out[key] = value;
  }
  return out;
}

function diagnoseArticlePayload(clean: Article): string[] {
  const issues: string[] = [];
  const data = clean as unknown as Record<string, unknown>;
  const extraKeys = Object.keys(data).filter((k) => !ARTICLE_ALLOWED_KEYS.has(k));
  if (extraKeys.length > 0) issues.push(`extraKeys(${extraKeys.join('|')})`);

  const strLen = (val: unknown, max: number, min = 0) =>
    typeof val === 'string' && val.length >= min && val.length <= max;
  const urlOk = (v: unknown) =>
    typeof v === 'string' &&
    v.length <= 2000 &&
    (v === '' || /^https?:\/\/[^\r\n]*$/.test(v) || /^\/[^/\r\n][^\r\n]*$/.test(v));

  if (!isValidDocIdString(clean.id)) issues.push('id');
  if (!strLen(clean.title, 300, 1)) issues.push('title');
  if (!/^[a-z0-9-]{1,160}$/.test(clean.slug || '')) issues.push('slug');
  if (!urlOk(clean.featuredImage)) issues.push('featuredImage');
  if (!strLen(clean.featuredImageAlt, 400)) issues.push('featuredImageAlt');
  if (!strLen(clean.shortDescription, 1000)) issues.push('shortDescription');
  if (!strLen(clean.content, 250000)) issues.push('content');
  if (!strLen(clean.summary, 3000)) issues.push('summary');
  if (!strLen(clean.productOverview, 10000)) issues.push('productOverview');
  if (!strLen(clean.designQuality, 10000)) issues.push('designQuality');
  if (!strLen(clean.performanceExperience, 10000)) issues.push('performanceExperience');
  if (!strLen(clean.whoShouldBuy, 3000)) issues.push('whoShouldBuy');
  if (!strLen(clean.whoMightSkip, 3000)) issues.push('whoMightSkip');
  if (!strLen(clean.finalVerdict, 4000)) issues.push('finalVerdict');
  if (!Array.isArray(clean.specs) || clean.specs.length > 40 || (clean.specs.length > 0 && (typeof clean.specs[0] !== 'object' || clean.specs[0] === null || Array.isArray(clean.specs[0])))) issues.push('specs');
  if (!Array.isArray(clean.pros) || clean.pros.length > 30 || (clean.pros.length > 0 && typeof clean.pros[0] !== 'string')) issues.push('pros');
  if (!Array.isArray(clean.cons) || clean.cons.length > 30 || (clean.cons.length > 0 && typeof clean.cons[0] !== 'string')) issues.push('cons');
  if (!Array.isArray(clean.faqs) || clean.faqs.length > 30 || (clean.faqs.length > 0 && (typeof clean.faqs[0] !== 'object' || clean.faqs[0] === null || Array.isArray(clean.faqs[0])))) issues.push('faqs');
  if (!isValidDocIdString(clean.authorId)) issues.push('authorId');
  if (!strLen(clean.authorName, 120, 1)) issues.push('authorName');
  if (!strLen(clean.authorBio, 600)) issues.push('authorBio');
  if (!urlOk(clean.authorAvatar)) issues.push('authorAvatar');
  if (!/^[a-z0-9-]{1,100}$/.test(clean.categorySlug || '')) issues.push('categorySlug');
  if (!strLen(clean.subcategorySlug, 100)) issues.push('subcategorySlug');
  if (!Array.isArray(clean.tags) || clean.tags.length > 20 || (clean.tags.length > 0 && typeof clean.tags[0] !== 'string')) issues.push('tags');
  if (!['published', 'draft', 'scheduled', 'unpublished'].includes(clean.status)) issues.push('status');
  if (!strLen(clean.publishedAt, 64)) issues.push('publishedAt');
  if (!strLen(clean.scheduledAt, 64)) issues.push('scheduledAt');
  if (!strLen(clean.productId, 128)) issues.push('productId');
  if (!strLen(clean.productName, 300)) issues.push('productName');
  if (typeof clean.productRating !== 'number' || !Number.isFinite(clean.productRating) || clean.productRating < 0 || clean.productRating > 5) issues.push('productRating');
  if (typeof clean.ratingVerified !== 'boolean') issues.push('ratingVerified');
  if (!urlOk(clean.amazonUrl)) issues.push('amazonUrl');
  if (!strLen(clean.affiliateLinkId, 128)) issues.push('affiliateLinkId');
  if (!strLen(clean.seoTitle, 200)) issues.push('seoTitle');
  if (!strLen(clean.metaDescription, 500)) issues.push('metaDescription');
  if (!strLen(clean.focusKeywords, 500)) issues.push('focusKeywords');
  if (!strLen(clean.canonicalUrl, 1000)) issues.push('canonicalUrl');
  if (!urlOk(clean.ogImage)) issues.push('ogImage');
  if (typeof clean.noIndex !== 'boolean') issues.push('noIndex');
  if (typeof clean.bestPick !== 'boolean') issues.push('bestPick');
  if (typeof clean.featured !== 'boolean') issues.push('featured');
  if (typeof clean.pinned !== 'boolean') issues.push('pinned');
  return issues;
}

export async function fetchArticleBySlugForAdmin(slug: string): Promise<Article | null> {
  try {
    const snap = await getDocs(
      query(collection(db, 'articles'), where('slug', '==', slug), limit(1))
    );
    if (snap.empty) return null;
    return normalizeArticleFromDoc(snap.docs[0].data() as Article);
  } catch {
    return null;
  }
}

function isValidDocIdString(val: unknown): val is string {
  return typeof val === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(val);
}

export async function saveArticleRevision(article: Article, editorName?: string): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid || !isValidDocIdString(article.id)) return;
  const revId = makeId('rev');
  try {
    await setDoc(doc(db, 'articleRevisions', revId), {
      id: revId,
      articleId: article.id,
      title: (article.title || 'Untitled').slice(0, 300),
      slug: (article.slug || '').slice(0, 160),
      shortDescription: (article.shortDescription || '').slice(0, 1000),
      summary: (article.summary || '').slice(0, 3000),
      content: (article.content || '<p></p>').slice(0, 250000),
      status: ['published', 'draft', 'scheduled', 'unpublished'].includes(article.status)
        ? article.status
        : 'draft',
      editorId: uid,
      editorName: (editorName || auth.currentUser?.displayName || auth.currentUser?.email || 'Editor').slice(0, 120),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    console.warn('Revision snapshot skipped:', err);
  }
}

export async function fetchArticleRevisions(articleId: string): Promise<ArticleRevision[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'articleRevisions'), where('articleId', '==', articleId), limit(30))
    );
    return snap.docs
      .map((d) => d.data() as ArticleRevision)
      .sort((a, b) => {
        const am = (a.createdAt as { toMillis?: () => number } | undefined)?.toMillis?.() || 0;
        const bm = (b.createdAt as { toMillis?: () => number } | undefined)?.toMillis?.() || 0;
        return bm - am;
      });
  } catch {
    return [];
  }
}

export async function saveArticle(
  article: Article,
  isNew: boolean,
  options?: { skipRevision?: boolean; skipActivityLog?: boolean; editorName?: string }
): Promise<void> {
  const clean = sanitizeArticlePayload(article, auth.currentUser?.uid || 'admin');
  const docId = clean.id;
  const path = `articles/${docId}`;
  const docRef = doc(db, 'articles', docId);
  let shouldCreate = isNew;
  let readDiag = 'skipped';
  let step = 'init';
  let existingData: Record<string, unknown> | null = null;

  try {
    step = 'read_existing';
    try {
      const existingSnap = await getDoc(docRef);
      if (!existingSnap.exists()) {
        shouldCreate = true;
        readDiag = 'not_found';
      } else {
        shouldCreate = false;
        readDiag = 'found';
        existingData = existingSnap.data() as Record<string, unknown>;
      }
    } catch (readErr) {
      readDiag = `err:${readErr instanceof Error ? readErr.message : String(readErr)}`;
      if (!isNew) throw readErr;
    }

    if (shouldCreate) {
      step = 'create_article';
      const createDoc = compactArticleForCreate(clean);
      await setDoc(docRef, {
        ...createDoc,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      if (!options?.skipActivityLog) {
        step = 'log_activity';
        await logActivity(`Created article (${clean.status})`, 'Article', clean.title);
      }
    } else if (existingData && needsSchemaNormalization(existingData, docId, ARTICLE_ALLOWED_KEYS)) {
      step = 'normalize_article';
      const normalizedDoc = compactArticleForCreate(clean);
      await setDoc(docRef, {
        ...normalizedDoc,
        id: isValidDocIdString(existingData.id) ? existingData.id : docId,
        createdAt: isFirestoreTimestamp(existingData.createdAt)
          ? existingData.createdAt
          : serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      if (!options?.skipActivityLog) {
        step = 'log_activity';
        await logActivity(`Updated article (${clean.status})`, 'Article', clean.title);
      }
    } else {
      step = 'update_article';
      const updatePayload = compactArticleForUpdate(clean, existingData);
      await updateDoc(docRef, {
        ...updatePayload,
        updatedAt: serverTimestamp(),
      });
      if (!options?.skipActivityLog) {
        step = 'log_activity';
        await logActivity(`Updated article (${clean.status})`, 'Article', clean.title);
      }
    }

    if (!options?.skipRevision) {
      step = 'save_revision';
      await saveArticleRevision(clean, options?.editorName);
    }

    if (existingData) {
      const prevUrls = collectArticleUploadUrls({
        featuredImage: typeof existingData.featuredImage === 'string' ? existingData.featuredImage : '',
        authorAvatar: typeof existingData.authorAvatar === 'string' ? existingData.authorAvatar : '',
        ogImage: typeof existingData.ogImage === 'string' ? existingData.ogImage : '',
        content: typeof existingData.content === 'string' ? existingData.content : '',
      });
      const nextSet = new Set(
        collectArticleUploadUrls(clean).map(normalizeUploadUrlForCompare)
      );
      const removedUrls = prevUrls.filter(
        (u) => !nextSet.has(normalizeUploadUrlForCompare(u))
      );
      if (removedUrls.length > 0) {
        void cleanupOrphanedMediaForUrls(removedUrls);
      }
    }
  } catch (error) {
    const issues = diagnoseArticlePayload(clean);
    const urlTag = (v?: string) => (!v ? 'empty' : v.startsWith('http') ? 'http' : v.startsWith('/') ? 'rel' : `other:${v.slice(0, 12)}`);
    let tokenDiag = '';
    let userDocDiag = 'no_auth';
    if (auth.currentUser) {
      try {
        const res = await auth.currentUser.getIdTokenResult();
        const tokenEmail = typeof res.claims.email === 'string' ? res.claims.email : 'missing';
        const tokenVerified = `${String(res.claims.email_verified)}(${typeof res.claims.email_verified})`;
        tokenDiag = `email=${tokenEmail}, verified=${tokenVerified}, project=${auth.app.options.projectId || 'unknown'}`;
      } catch {
        tokenDiag = 'token_err';
      }
      try {
        const uSnap = await getDoc(doc(db, 'users', auth.currentUser.uid));
        if (uSnap.exists()) {
          const ud = uSnap.data() as { role?: string; status?: string };
          userDocDiag = `exists(role=${ud.role},status=${ud.status})`;
        } else {
          userDocDiag = 'missing';
        }
      } catch (uErr) {
        userDocDiag = `err(${uErr instanceof Error ? uErr.message : String(uErr)})`;
      }
    }
    const requiredKeys = ['id', 'title', 'slug', 'shortDescription', 'content', 'authorId', 'authorName', 'categorySlug', 'status'];
    const dataRec = clean as unknown as Record<string, unknown>;
    const missingKeys = requiredKeys.filter((k) => !(k in dataRec));
    const errCode =
      error && typeof error === 'object' && 'code' in error ? String((error as { code?: unknown }).code) : 'unknown';
    const specs0 = clean.specs?.[0]
      ? Object.entries(clean.specs[0])
          .map(([k, v]) => `${k}:${typeof v}`)
          .join('|')
      : 'none';
    const existingDiag = existingData
      ? `exKeys=${Object.keys(existingData).length}, exIdOk=${existingData.id === docId}, exTs=${isFirestoreTimestamp(existingData.createdAt)}`
      : 'ex=none';
    const payloadDiag = [
      `step=${step}`,
      `code=${errCode}`,
      `read=${readDiag}`,
      existingDiag,
      `userDoc=${userDocDiag}`,
      tokenDiag,
      `keys=${Object.keys(dataRec).length}`,
      missingKeys.length ? `missing=${missingKeys.join('|')}` : '',
      `id=${clean.id}`,
      `titleLen=${clean.title.length}`,
      `slugLen=${clean.slug.length}`,
      `cat=${clean.categorySlug}`,
      `authorId=${clean.authorId}`,
      `authorNameLen=${clean.authorName.length}`,
      `status=${clean.status}`,
      `pub=${clean.publishedAt || 'empty'}(${(clean.publishedAt || '').length})`,
      `sched=${clean.scheduledAt || 'empty'}(${(clean.scheduledAt || '').length})`,
      `rating=${clean.productRating}(${typeof clean.productRating})`,
      `fImg=${urlTag(clean.featuredImage)}(${(clean.featuredImage || '').length}):${(clean.featuredImage || '').slice(0, 60)}`,
      `aAv=${urlTag(clean.authorAvatar)}(${(clean.authorAvatar || '').length})`,
      `amz=${urlTag(clean.amazonUrl)}(${(clean.amazonUrl || '').length})`,
      `og=${urlTag(clean.ogImage)}(${(clean.ogImage || '').length})`,
      `arr=${clean.specs?.length ?? 0}/${clean.pros?.length ?? 0}/${clean.cons?.length ?? 0}/${clean.faqs?.length ?? 0}/${clean.tags?.length ?? 0}`,
      `specs0=${specs0}`,
      `contentLen=${clean.content.length}`,
    ]
      .filter(Boolean)
      .join(', ');

    if (issues.length > 0) {
      console.error('Article validation issues:', issues);
    }
    console.error('Article save diagnostic:', payloadDiag);
    const baseMsg = error instanceof Error ? error.message : String(error);
    const wrappedError = new Error(
      `${baseMsg}${issues.length > 0 ? ` [Invalid fields: ${issues.join(', ')}]` : ''} [${payloadDiag}]`
    );
    handleFirestoreError(
      wrappedError,
      shouldCreate ? OperationType.CREATE : OperationType.UPDATE,
      path
    );
  }
}

export async function bulkUpdateArticlesStatus(
  targetArticles: Article[],
  status: ArticleStatus
): Promise<void> {
  const nowIso = new Date().toISOString();
  for (const art of targetArticles) {
    const existingPublishedAt = formatArticleDateString(art.publishedAt);
    await saveArticle(
      {
        ...art,
        status,
        publishedAt: status === 'published' ? existingPublishedAt || nowIso : existingPublishedAt,
        scheduledAt: formatArticleDateString(art.scheduledAt),
      },
      false,
      { skipRevision: true }
    );
  }
}

function collectArticleUploadUrls(
  art: Partial<Pick<Article, 'featuredImage' | 'authorAvatar' | 'ogImage' | 'content'>>
): string[] {
  return [
    art.featuredImage || '',
    art.authorAvatar || '',
    art.ogImage || '',
    ...extractUploadedUrlsFromHtml(art.content),
  ].filter(isManagedUploadUrl);
}

function collectProductUploadUrls(
  prod: Partial<Pick<Product, 'image' | 'morePhotos'>>
): string[] {
  const gallery = Array.isArray(prod.morePhotos) ? prod.morePhotos : [];
  return [prod.image || '', ...gallery].filter(isManagedUploadUrl);
}

/**
 * Deletes Media Library documents and underlying storage files for any managed
 * upload URLs that are no longer referenced anywhere across live site content.
 */
async function cleanupOrphanedMediaForUrls(
  candidateUrls: string[],
  exclude?: {
    articleIds?: string[];
    productIds?: string[];
    categoryIds?: string[];
    authorIds?: string[];
  }
): Promise<void> {
  try {
    const uniqueCandidates = new Map<string, string>();
    for (const raw of candidateUrls) {
      if (!isManagedUploadUrl(raw)) continue;
      const key = normalizeUploadUrlForCompare(raw);
      if (!uniqueCandidates.has(key)) {
        uniqueCandidates.set(key, raw.trim());
      }
    }
    if (uniqueCandidates.size === 0) return;

    const exArticles = new Set(exclude?.articleIds || []);
    const exProducts = new Set(exclude?.productIds || []);
    const exCategories = new Set(exclude?.categoryIds || []);
    const exAuthors = new Set(exclude?.authorIds || []);

    const [articlesSnap, productsSnap, categoriesSnap, authorsSnap, mediaSnap, globalSnap, homeSnap] =
      await Promise.all([
        getDocs(query(collection(db, 'articles'), limit(500))),
        getDocs(query(collection(db, 'products'), limit(500))),
        getDocs(query(collection(db, 'categories'), limit(200))),
        getDocs(query(collection(db, 'publicAuthors'), limit(200))),
        getDocs(query(collection(db, 'media'), limit(500))),
        getDoc(doc(db, 'siteSettings', 'global')),
        getDoc(doc(db, 'siteSettings', 'homepage')),
      ]);

    const referenced = new Set<string>();
    const addRef = (u?: unknown) => {
      if (typeof u === 'string' && isManagedUploadUrl(u)) {
        referenced.add(normalizeUploadUrlForCompare(u));
      }
    };

    for (const d of articlesSnap.docs) {
      if (exArticles.has(d.id)) continue;
      const data = d.data() as Partial<Article>;
      for (const u of collectArticleUploadUrls(data)) addRef(u);
    }
    for (const d of productsSnap.docs) {
      if (exProducts.has(d.id)) continue;
      const data = d.data() as Partial<Product>;
      for (const u of collectProductUploadUrls(data)) addRef(u);
    }
    for (const d of categoriesSnap.docs) {
      if (exCategories.has(d.id)) continue;
      const data = d.data() as Partial<Category>;
      addRef(data.bannerImage);
    }
    for (const d of authorsSnap.docs) {
      if (exAuthors.has(d.id)) continue;
      const data = d.data() as Partial<PublicAuthor>;
      addRef(data.avatarUrl);
      addRef(data.coverImageUrl);
    }
    if (globalSnap.exists()) {
      const data = (globalSnap.data() as { data?: Partial<GlobalSettingsData> })?.data;
      addRef(data?.logoUrl);
      addRef(data?.faviconUrl);
    }
    if (homeSnap.exists()) {
      const data = (homeSnap.data() as { data?: Partial<HomepageSettingsData> })?.data;
      addRef(data?.heroImage);
    }

    const unusedKeys = Array.from(uniqueCandidates.keys()).filter((k) => !referenced.has(k));
    if (unusedKeys.length === 0) return;

    const unusedKeySet = new Set(unusedKeys);
    for (const d of mediaSnap.docs) {
      const data = d.data() as Partial<MediaItem>;
      if (typeof data.url === 'string' && unusedKeySet.has(normalizeUploadUrlForCompare(data.url))) {
        try {
          await deleteDoc(doc(db, 'media', d.id));
        } catch {
          // Best-effort media record cleanup
        }
      }
    }

    for (const key of unusedKeys) {
      const rawUrl = uniqueCandidates.get(key);
      if (rawUrl) {
        await deleteUploadedImageFile(rawUrl);
      }
    }
  } catch (err) {
    console.warn('Orphaned media cleanup skipped:', err);
  }
}

export async function bulkDeleteArticles(targetArticles: Article[]): Promise<void> {
  const candidateUrls: string[] = [];
  const deletedIds: string[] = [];
  for (const art of targetArticles) {
    await ensureCatalogInitializedBeforeDelete('articles', art.id);
    await deleteDoc(doc(db, 'articles', art.id));
    await logActivity('Deleted article', 'Article', art.title || art.id);
    candidateUrls.push(...collectArticleUploadUrls(art));
    deletedIds.push(art.id);
  }
  await cleanupOrphanedMediaForUrls(candidateUrls, { articleIds: deletedIds });
}

export async function publishDueScheduledArticles(
  articles: Article[],
  role: string
): Promise<number> {
  if (role !== 'super_admin' && role !== 'editor') return 0;
  const nowIso = new Date().toISOString();
  const due = articles.filter((a) => {
    const scheduledStr = formatArticleDateString(a.scheduledAt);
    if (a.status !== 'scheduled' || !scheduledStr) return false;
    const targetIso = scheduledStr.length === 10 ? `${scheduledStr}T00:00:00.000Z` : scheduledStr;
    return targetIso <= nowIso;
  });
  let publishedCount = 0;
  for (const art of due) {
    try {
      const scheduledStr = formatArticleDateString(art.scheduledAt);
      await saveArticle(
        {
          ...art,
          status: 'published',
          publishedAt: scheduledStr || nowIso,
          scheduledAt: scheduledStr,
        },
        false,
        { skipRevision: true }
      );
      publishedCount++;
    } catch {
      // Ignore individual scheduling edge errors
    }
  }
  return publishedCount;
}

export async function deleteArticleById(article: Article): Promise<void> {
  try {
    await ensureCatalogInitializedBeforeDelete('articles', article.id);
    await deleteDoc(doc(db, 'articles', article.id));
    await logActivity('Deleted article', 'Article', article.title || article.id);
    await cleanupOrphanedMediaForUrls(collectArticleUploadUrls(article), {
      articleIds: [article.id],
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `articles/${article.id}`);
  }
}

export async function saveProduct(product: Product, isNew: boolean): Promise<void> {
  const path = `products/${product.id}`;
  const docRef = doc(db, 'products', product.id);
  const cleanCategorySlug =
    (product.categorySlug || 'beauty')
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 100) || 'beauty';
  const normalizedAmazonUrl = normalizeOptionalUrl(product.amazonUrl);
  const derivedLinkId =
    (product.affiliateLinkId || '').trim().slice(0, 128) ||
    (normalizedAmazonUrl
      ? `aff-${product.id}`.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128)
      : '');
  const cleanProduct: Product = {
    id: product.id,
    name: (product.name || '').trim().slice(0, 300) || 'Untitled Product',
    brand: (product.brand || '').trim().slice(0, 120) || 'Soft Life Picks',
    image: normalizeOptionalUrl(product.image),
    imageAlt: (product.imageAlt || '').trim().slice(0, 300),
    morePhotos: (product.morePhotos || []).map((u) => normalizeOptionalUrl(u)).filter(Boolean).slice(0, 12),
    description: (product.description || '').trim().slice(0, 1500),
    categorySlug: cleanCategorySlug,
    subcategorySlug: (product.subcategorySlug || '').trim().slice(0, 100),
    price: (product.price || '').trim().slice(0, 40),
    priceNotePrivate: (product.priceNotePrivate || '').trim().slice(0, 80),
    rating:
      typeof product.rating === 'number' && Number.isFinite(product.rating)
        ? Math.min(5, Math.max(0, product.rating))
        : 4.6,
    ratingVerified: Boolean(product.ratingVerified),
    marketplace: (product.marketplace || 'Amazon US (amazon.com)').trim().slice(0, 120),
    asin: (product.asin || '').trim().slice(0, 30),
    amazonUrl: normalizedAmazonUrl,
    network: (product.network || 'Amazon').trim().slice(0, 60),
    brandStorefrontUrl: normalizeOptionalUrl(product.brandStorefrontUrl),
    pros: (product.pros || []).map((s) => String(s).trim()).filter(Boolean).slice(0, 15),
    cons: (product.cons || []).map((s) => String(s).trim()).filter(Boolean).slice(0, 15),
    affiliateLinkId: derivedLinkId,
    relatedArticleSlug: (product.relatedArticleSlug || '').trim().slice(0, 160),
    featured: Boolean(product.featured),
    editorsFavorite: Boolean(product.editorsFavorite),
  };
  try {
    let shouldCreate = isNew;
    let existingData: Record<string, unknown> | null = null;
    if (!shouldCreate) {
      const existingSnap = await getDoc(docRef);
      if (!existingSnap.exists()) {
        shouldCreate = true;
      } else {
        existingData = existingSnap.data() as Record<string, unknown>;
      }
    }

    if (shouldCreate) {
      await setDoc(docRef, {
        ...cleanProduct,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await logActivity('Added product', 'Product', cleanProduct.name);
    } else if (
      existingData &&
      needsSchemaNormalization(existingData, product.id, PRODUCT_ALLOWED_KEYS)
    ) {
      await setDoc(docRef, {
        ...cleanProduct,
        id: isValidDocIdString(existingData.id) ? existingData.id : product.id,
        createdAt: isFirestoreTimestamp(existingData.createdAt)
          ? existingData.createdAt
          : serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await logActivity('Updated product', 'Product', cleanProduct.name);
    } else {
      const { id: _id, ...updatable } = cleanProduct;
      await updateDoc(docRef, {
        ...updatable,
        updatedAt: serverTimestamp(),
      });
      await logActivity('Updated product', 'Product', cleanProduct.name);
    }

    if (existingData) {
      const prevUrls = collectProductUploadUrls({
        image: typeof existingData.image === 'string' ? existingData.image : '',
        morePhotos: Array.isArray(existingData.morePhotos)
          ? (existingData.morePhotos as string[])
          : [],
      });
      const nextSet = new Set(
        collectProductUploadUrls(cleanProduct).map(normalizeUploadUrlForCompare)
      );
      const removedUrls = prevUrls.filter(
        (u) => !nextSet.has(normalizeUploadUrlForCompare(u))
      );
      if (removedUrls.length > 0) {
        void cleanupOrphanedMediaForUrls(removedUrls);
      }
    }
    if (cleanProduct.amazonUrl && cleanProduct.affiliateLinkId) {
      await syncProductAffiliateLink(cleanProduct, 0).catch((syncErr) => {
        console.warn('Affiliate link sync skipped:', syncErr);
      });
    }
  } catch (error) {
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function deleteProductById(product: Product): Promise<void> {
  try {
    await ensureCatalogInitializedBeforeDelete('products', product.id);
    await deleteDoc(doc(db, 'products', product.id));
    await logActivity('Deleted product', 'Product', product.name || product.id);
    await cleanupOrphanedMediaForUrls(collectProductUploadUrls(product), {
      productIds: [product.id],
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `products/${product.id}`);
  }
}

export async function saveCategory(category: Category, isNew: boolean): Promise<void> {
  const path = `categories/${category.id}`;
  const docRef = doc(db, 'categories', category.id);
  const cleanSlug =
    (category.slug || '')
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 100) || makeId('category').toLowerCase();
  const cleanCategory: Category = {
    id: category.id,
    name: (category.name || '').trim().slice(0, 100) || 'Untitled Category',
    slug: cleanSlug,
    description: (category.description || '').trim().slice(0, 1000),
    bannerImage: normalizeOptionalUrl(category.bannerImage),
    bannerAlt: (category.bannerAlt || '').trim().slice(0, 300),
    parentSlug: (category.parentSlug || '').trim().slice(0, 100),
    categoryType:
      category.categoryType === 'blog' || category.categoryType === 'reviews'
        ? category.categoryType
        : 'all',
    seoTitle: (category.seoTitle || '').trim().slice(0, 200),
    seoDescription: (category.seoDescription || '').trim().slice(0, 500),
    sortOrder: Number.isFinite(Number(category.sortOrder)) ? Number(category.sortOrder) : 40,
  };
  try {
    let shouldCreate = isNew;
    let existingData: Record<string, unknown> | null = null;
    if (!shouldCreate) {
      const existingSnap = await getDoc(docRef);
      if (!existingSnap.exists()) {
        shouldCreate = true;
      } else {
        existingData = existingSnap.data() as Record<string, unknown>;
      }
    }

    if (shouldCreate) {
      await setDoc(docRef, {
        ...cleanCategory,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await logActivity('Created category', 'Category', cleanCategory.name);
    } else if (
      existingData &&
      needsSchemaNormalization(existingData, category.id, CATEGORY_ALLOWED_KEYS)
    ) {
      await setDoc(docRef, {
        ...cleanCategory,
        id: isValidDocIdString(existingData.id) ? existingData.id : category.id,
        createdAt: isFirestoreTimestamp(existingData.createdAt)
          ? existingData.createdAt
          : serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await logActivity('Updated category', 'Category', cleanCategory.name);
    } else {
      const { id: _id, ...updatable } = cleanCategory;
      await updateDoc(docRef, {
        ...updatable,
        updatedAt: serverTimestamp(),
      });
      await logActivity('Updated category', 'Category', cleanCategory.name);
    }

    if (
      existingData &&
      typeof existingData.bannerImage === 'string' &&
      isManagedUploadUrl(existingData.bannerImage) &&
      normalizeUploadUrlForCompare(existingData.bannerImage) !==
        normalizeUploadUrlForCompare(cleanCategory.bannerImage || '')
    ) {
      void cleanupOrphanedMediaForUrls([existingData.bannerImage]);
    }
  } catch (error) {
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function deleteCategoryById(category: Category): Promise<void> {
  try {
    await ensureCatalogInitializedBeforeDelete('categories', category.id);
    await deleteDoc(doc(db, 'categories', category.id));
    await logActivity('Deleted category', 'Category', category.name || category.id);
    const bannerImage = category.bannerImage || '';
    if (isManagedUploadUrl(bannerImage)) {
      await cleanupOrphanedMediaForUrls([bannerImage], {
        categoryIds: [category.id],
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `categories/${category.id}`);
  }
}

export async function fetchMediaLibrary(): Promise<MediaItem[]> {
  try {
    const snap = await getDocs(query(collection(db, 'media'), limit(200)));
    return snap.docs.map((d) => d.data() as MediaItem);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'media');
  }
}

export async function saveMediaItem(item: MediaItem, isNew: boolean): Promise<void> {
  const path = `media/${item.id}`;
  const docRef = doc(db, 'media', item.id);
  const normalizedMime = normalizeImageMimeType(item.mimeType);
  const cleanMime = (SUPPORTED_IMAGE_MIME_TYPES as readonly string[]).includes(normalizedMime)
    ? normalizedMime
    : inferImageMimeType(item.filename || item.url);
  const cleanUrl = normalizeOptionalUrl(item.url);
  const cleanFilename = (item.filename || 'image.jpg').trim().slice(0, 240);
  const cleanAlt = (item.altText || '').trim().slice(0, 300);

  try {
    let shouldCreate = isNew;
    let existing: Partial<MediaItem> | null = null;
    if (!shouldCreate) {
      const existingSnap = await getDoc(docRef);
      if (!existingSnap.exists()) {
        shouldCreate = true;
      } else {
        existing = existingSnap.data() as Partial<MediaItem>;
      }
    }

    if (shouldCreate) {
      const uid = auth.currentUser?.uid || item.uploadedBy || 'admin';
      await setDoc(docRef, {
        id: item.id,
        filename: cleanFilename,
        url: cleanUrl,
        altText: cleanAlt,
        mimeType: cleanMime,
        sizeBytes: Number.isFinite(Number(item.sizeBytes)) ? Math.max(0, Number(item.sizeBytes)) : 0,
        uploadedBy: uid,
        createdAt: serverTimestamp(),
      });
      await logActivity('Added media', 'Media', cleanFilename);
    } else {
      const cleanSizeBytes = Number.isFinite(Number(item.sizeBytes))
        ? Math.max(0, Math.round(Number(item.sizeBytes)))
        : 0;
      const updateFields: Record<string, string | number> = {
        altText: cleanAlt,
        filename: cleanFilename,
      };
      if (cleanUrl && (!existing || existing.url !== cleanUrl)) {
        updateFields.url = cleanUrl;
      }
      if (cleanMime && existing && existing.mimeType !== cleanMime) {
        updateFields.mimeType = cleanMime;
      }
      if (
        Number.isFinite(Number(item.sizeBytes)) &&
        cleanSizeBytes > 0 &&
        existing &&
        Number(existing.sizeBytes) !== cleanSizeBytes
      ) {
        updateFields.sizeBytes = cleanSizeBytes;
      }
      await updateDoc(docRef, updateFields);
      await logActivity('Updated media details', 'Media', cleanFilename);
    }
  } catch (error) {
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function deleteMediaItem(item: MediaItem): Promise<void> {
  try {
    await ensureCatalogInitializedBeforeDelete('media', item.id);
    await deleteDoc(doc(db, 'media', item.id));
    await deleteUploadedImageFile(item.url);
    await logActivity('Deleted media', 'Media', item.filename || item.id);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `media/${item.id}`);
  }
}

export async function saveAffiliateLink(link: AffiliateLink, isNew: boolean): Promise<void> {
  const path = `affiliateLinks/${link.id}`;
  const docRef = doc(db, 'affiliateLinks', link.id);
  const cleanLink: AffiliateLink = {
    id: link.id,
    label: (link.label || '').trim().slice(0, 180) || 'Untitled Link',
    destinationUrl: normalizeOptionalUrl(link.destinationUrl),
    productId: (link.productId || '').trim().slice(0, 128),
    productName: (link.productName || '').trim().slice(0, 180),
    clicks: Number.isFinite(Number(link.clicks)) ? Math.max(0, Number(link.clicks)) : 0,
    active: Boolean(link.active),
  };

  try {
    let shouldCreate = isNew;
    if (!shouldCreate) {
      const existingSnap = await getDoc(docRef);
      if (!existingSnap.exists()) {
        shouldCreate = true;
      }
    }

    if (shouldCreate) {
      await setDoc(docRef, {
        ...cleanLink,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await logActivity('Created affiliate link', 'Affiliate', cleanLink.label);
    } else {
      const { id: _id, ...updatable } = cleanLink;
      await updateDoc(docRef, {
        ...updatable,
        updatedAt: serverTimestamp(),
      });
      await logActivity('Updated affiliate link', 'Affiliate', cleanLink.label);
    }
  } catch (error) {
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function syncProductAffiliateLink(
  product: Product,
  initialClicks = 0
): Promise<string | null> {
  const destUrl = normalizeOptionalUrl(product.amazonUrl);
  if (!destUrl) return null;
  const linkId =
    (product.affiliateLinkId || '').trim().slice(0, 128) ||
    `aff-${product.id}`.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  if (!linkId) return null;

  const linkRef = doc(db, 'affiliateLinks', linkId);
  const existingSnap = await getDoc(linkRef);
  const cleanLabel = (product.name || '').trim().slice(0, 180) || 'Product Affiliate Link';
  const cleanProductName = (product.name || '').trim().slice(0, 180);

  if (existingSnap.exists()) {
    await updateDoc(linkRef, {
      label: cleanLabel,
      destinationUrl: destUrl,
      productId: product.id.slice(0, 128),
      productName: cleanProductName,
      updatedAt: serverTimestamp(),
    });
  } else {
    await setDoc(linkRef, {
      id: linkId,
      label: cleanLabel,
      destinationUrl: destUrl,
      productId: product.id.slice(0, 128),
      productName: cleanProductName,
      clicks: Number.isFinite(initialClicks) ? Math.max(0, Math.round(initialClicks)) : 0,
      active: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  if (product.affiliateLinkId !== linkId) {
    const productRef = doc(db, 'products', product.id);
    const prodSnap = await getDoc(productRef);
    if (prodSnap.exists()) {
      await updateDoc(productRef, {
        affiliateLinkId: linkId,
        updatedAt: serverTimestamp(),
      });
    }
  }

  return linkId;
}

export async function deleteAffiliateLinkById(link: AffiliateLink): Promise<void> {
  try {
    await ensureCatalogInitializedBeforeDelete('affiliateLinks', link.id);
    await deleteDoc(doc(db, 'affiliateLinks', link.id));
    await logActivity('Deleted affiliate link', 'Affiliate', link.label || link.id);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `affiliateLinks/${link.id}`);
  }
}

export async function fetchSubscribers(): Promise<Subscriber[]> {
  try {
    const snap = await getDocs(query(collection(db, 'subscribers'), limit(500)));
    return snap.docs.map((d) => d.data() as Subscriber);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'subscribers');
  }
}

export async function createSubscriberByAdmin(payload: {
  email: string;
  source?: string;
  status?: 'subscribed' | 'unsubscribed';
}): Promise<void> {
  const id = makeId('sub');
  try {
    await setDoc(doc(db, 'subscribers', id), {
      id,
      email: payload.email.trim().toLowerCase().slice(0, 200),
      status: payload.status || 'subscribed',
      source: (payload.source || 'admin').trim().slice(0, 80) || 'admin',
      createdAt: serverTimestamp(),
    });
    await logActivity('Added subscriber', 'Newsletter', payload.email.trim().toLowerCase());
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `subscribers/${id}`);
  }
}

export async function updateSubscriberByAdmin(
  id: string,
  updates: Partial<Pick<Subscriber, 'email' | 'source' | 'status'>>
): Promise<void> {
  try {
    const payload: Record<string, string> = {};
    if (updates.status) payload.status = updates.status;
    if (typeof updates.email === 'string') payload.email = updates.email.trim().toLowerCase().slice(0, 200);
    if (typeof updates.source === 'string') payload.source = updates.source.trim().slice(0, 80) || 'admin';
    await updateDoc(doc(db, 'subscribers', id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `subscribers/${id}`);
  }
}

export async function updateSubscriberStatus(id: string, status: 'subscribed' | 'unsubscribed'): Promise<void> {
  await updateSubscriberByAdmin(id, { status });
}

export async function deleteSubscriberById(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'subscribers', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `subscribers/${id}`);
  }
}

export async function fetchContactMessages(): Promise<ContactMessage[]> {
  try {
    const snap = await getDocs(query(collection(db, 'contactMessages'), limit(300)));
    return snap.docs.map((d) => d.data() as ContactMessage);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'contactMessages');
  }
}

export async function markMessageRead(id: string, read: boolean): Promise<void> {
  try {
    await updateDoc(doc(db, 'contactMessages', id), { read });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `contactMessages/${id}`);
  }
}

export async function deleteContactMessageById(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'contactMessages', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `contactMessages/${id}`);
  }
}

export async function saveSiteSetting(
  settingId: 'global' | 'homepage',
  data: GlobalSettingsData | HomepageSettingsData
): Promise<void> {
  try {
    const docRef = doc(db, 'siteSettings', settingId);
    const existingSnap = await getDoc(docRef);
    const prevData = existingSnap.exists()
      ? (existingSnap.data() as { data?: Record<string, unknown> })?.data
      : undefined;

    await setDoc(docRef, {
      id: settingId,
      data,
      updatedAt: serverTimestamp(),
    });
    await logActivity(
      `Updated ${settingId} settings`,
      'Settings',
      settingId === 'global' ? 'Global & SEO Settings' : 'Homepage Layout'
    );

    if (prevData) {
      const nextRec = data as unknown as Record<string, unknown>;
      const fields = settingId === 'global' ? ['logoUrl', 'faviconUrl'] : ['heroImage'];
      const removedUrls = fields
        .map((f) => ({
          prev: typeof prevData[f] === 'string' ? (prevData[f] as string) : '',
          next: typeof nextRec[f] === 'string' ? (nextRec[f] as string) : '',
        }))
        .filter(
          ({ prev, next }) =>
            isManagedUploadUrl(prev) &&
            normalizeUploadUrlForCompare(prev) !== normalizeUploadUrlForCompare(next)
        )
        .map(({ prev }) => prev);
      if (removedUrls.length > 0) {
        void cleanupOrphanedMediaForUrls(removedUrls);
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `siteSettings/${settingId}`);
  }
}

export async function fetchActivityLogs(): Promise<ActivityLog[]> {
  try {
    const snap = await getDocs(query(collection(db, 'activityLogs'), orderBy('createdAt', 'desc'), limit(20)));
    return snap.docs.map((d) => d.data() as ActivityLog);
  } catch {
    return [];
  }
}

export async function deleteActivityLogById(logId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'activityLogs', logId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `activityLogs/${logId}`);
  }
}

export async function deleteActivityLogsBatch(logIds: string[]): Promise<void> {
  if (logIds.length === 0) return;
  try {
    for (let i = 0; i < logIds.length; i += 450) {
      const batch = writeBatch(db);
      for (const id of logIds.slice(i, i + 450)) {
        batch.delete(doc(db, 'activityLogs', id));
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, 'activityLogs');
  }
}

export async function fetchUsersAndAssignments(): Promise<{
  users: CmsUser[];
  assignments: RoleAssignment[];
}> {
  try {
    const [usersSnap, assignSnap] = await Promise.all([
      getDocs(query(collection(db, 'users'), limit(200))),
      getDocs(query(collection(db, 'roleAssignments'), limit(200))),
    ]);
    return {
      users: usersSnap.docs.map((d) => d.data() as CmsUser),
      assignments: assignSnap.docs.map((d) => d.data() as RoleAssignment),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'users');
  }
}

export async function saveRoleAssignment(assignment: RoleAssignment): Promise<void> {
  const emailKey = assignment.email.trim().toLowerCase();
  const docRef = doc(db, 'roleAssignments', emailKey);
  const cleanName = assignment.displayName.trim().slice(0, 120) || emailKey;
  try {
    const existingSnap = await getDoc(docRef);
    if (existingSnap.exists()) {
      await updateDoc(docRef, {
        displayName: cleanName,
        role: assignment.role,
        status: assignment.status,
        updatedAt: serverTimestamp(),
      });
      await logActivity(`Updated role invite (${assignment.role})`, 'User', emailKey);
    } else {
      await setDoc(docRef, {
        email: emailKey,
        displayName: cleanName,
        role: assignment.role,
        status: assignment.status,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await logActivity(`Assigned role (${assignment.role})`, 'User', emailKey);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `roleAssignments/${emailKey}`);
  }
}

export async function updateCmsUserRole(user: CmsUser, role: CmsUser['role'], status: CmsUser['status']): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', user.uid), {
      role,
      status,
      updatedAt: serverTimestamp(),
    });
    await logActivity(`Updated user role (${role})`, 'User', user.email);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${user.uid}`);
  }
}

export async function syncPublicAuthor(
  author: {
    id: string;
    displayName: string;
    bio?: string;
    avatarUrl?: string;
    coverImageUrl?: string;
    roleLabel?: string;
    expertise?: string;
    location?: string;
    websiteUrl?: string;
    socialInstagram?: string;
    socialPinterest?: string;
    socialLinkedin?: string;
  },
  throwOnError = false
): Promise<void> {
  if (!isValidDocIdString(author.id)) {
    if (throwOnError) throw new Error('Invalid author ID.');
    return;
  }
  const cleanDisplayName = (author.displayName || 'Editorial Contributor').trim().slice(0, 120);
  const payload: Record<string, unknown> = {
    id: author.id,
    displayName: cleanDisplayName,
    bio: (author.bio || '').trim().slice(0, 600),
    avatarUrl: normalizeOptionalUrl(author.avatarUrl),
    roleLabel: (author.roleLabel || 'Editorial Team').trim().slice(0, 80),
    updatedAt: serverTimestamp(),
  };

  if (author.expertise !== undefined) {
    payload.expertise = author.expertise.trim().slice(0, 160);
  }
  if (author.coverImageUrl !== undefined) {
    payload.coverImageUrl = normalizeOptionalUrl(author.coverImageUrl);
  }
  if (author.location !== undefined) {
    payload.location = author.location.trim().slice(0, 100);
  }
  if (author.websiteUrl !== undefined) {
    payload.websiteUrl = normalizeOptionalUrl(author.websiteUrl);
  }
  if (author.socialInstagram !== undefined) {
    payload.socialInstagram = normalizeOptionalUrl(author.socialInstagram);
  }
  if (author.socialPinterest !== undefined) {
    payload.socialPinterest = normalizeOptionalUrl(author.socialPinterest);
  }
  if (author.socialLinkedin !== undefined) {
    payload.socialLinkedin = normalizeOptionalUrl(author.socialLinkedin);
  }

  try {
    await setDoc(doc(db, 'publicAuthors', author.id), payload, { merge: true });
  } catch (err) {
    if (throwOnError) {
      throw err instanceof Error ? err : new Error('Unable to sync author directory.');
    }
    console.warn('Public author sync skipped:', err);
  }
}

export async function savePublicAuthor(
  author: Omit<PublicAuthor, 'updatedAt'>,
  isNew: boolean
): Promise<void> {
  const cleanId = (author.id || '').trim();
  if (!isValidDocIdString(cleanId)) {
    throw new Error('Invalid author ID.');
  }
  const cleanName = (author.displayName || '').trim().slice(0, 120);
  if (!cleanName) {
    throw new Error('Author name is required.');
  }
  const payload: Record<string, unknown> = {
    id: cleanId,
    displayName: cleanName,
    bio: (author.bio || '').trim().slice(0, 600),
    avatarUrl: normalizeOptionalUrl(author.avatarUrl),
    coverImageUrl: normalizeOptionalUrl(author.coverImageUrl),
    roleLabel: (author.roleLabel || 'Editorial Contributor').trim().slice(0, 80),
    expertise: (author.expertise || '').trim().slice(0, 160),
    location: (author.location || '').trim().slice(0, 100),
    websiteUrl: normalizeOptionalUrl(author.websiteUrl),
    socialInstagram: normalizeOptionalUrl(author.socialInstagram),
    socialPinterest: normalizeOptionalUrl(author.socialPinterest),
    socialLinkedin: normalizeOptionalUrl(author.socialLinkedin),
    updatedAt: serverTimestamp(),
  };

  try {
    const docRef = doc(db, 'publicAuthors', cleanId);
    const existingSnap = !isNew ? await getDoc(docRef) : null;
    const prevData =
      existingSnap && existingSnap.exists()
        ? (existingSnap.data() as Partial<PublicAuthor>)
        : null;

    await setDoc(docRef, payload, { merge: !isNew });
    await logActivity(
      isNew ? 'Added author profile' : 'Updated author profile',
      'Author',
      cleanName
    );

    if (prevData) {
      const removedUrls = [
        { prev: prevData.avatarUrl || '', next: String(payload.avatarUrl || '') },
        { prev: prevData.coverImageUrl || '', next: String(payload.coverImageUrl || '') },
      ]
        .filter(
          ({ prev, next }) =>
            isManagedUploadUrl(prev) &&
            normalizeUploadUrlForCompare(prev) !== normalizeUploadUrlForCompare(next)
        )
        .map(({ prev }) => prev);
      if (removedUrls.length > 0) {
        void cleanupOrphanedMediaForUrls(removedUrls);
      }
    }
  } catch (error) {
    handleFirestoreError(
      error,
      isNew ? OperationType.CREATE : OperationType.UPDATE,
      `publicAuthors/${cleanId}`
    );
  }
}

export async function deletePublicAuthorById(author: PublicAuthor): Promise<void> {
  if (!isValidDocIdString(author.id)) {
    throw new Error('Invalid author ID.');
  }
  try {
    await deleteDoc(doc(db, 'publicAuthors', author.id));
    await logActivity('Deleted author profile', 'Author', author.displayName);
    const urls = [author.avatarUrl || '', author.coverImageUrl || ''].filter(
      isManagedUploadUrl
    );
    if (urls.length > 0) {
      await cleanupOrphanedMediaForUrls(urls, { authorIds: [author.id] });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `publicAuthors/${author.id}`);
  }
}

export async function syncAuthorInfoAcrossArticles(
  author: Pick<PublicAuthor, 'id' | 'displayName' | 'bio' | 'avatarUrl'>,
  articles: Article[]
): Promise<number> {
  const cleanName = author.displayName.trim().slice(0, 120);
  const cleanBio = (author.bio || '').trim().slice(0, 600);
  const cleanAvatar = normalizeOptionalUrl(author.avatarUrl);

  const matching = articles.filter((a) => {
    if (a.authorId !== author.id) return false;
    return (
      (a.authorName || '').trim() !== cleanName ||
      (a.authorBio || '').trim() !== cleanBio ||
      (a.authorAvatar || '').trim() !== cleanAvatar
    );
  });

  if (matching.length === 0) return 0;

  let updatedCount = 0;
  for (const art of matching) {
    await saveArticle(
      {
        ...art,
        authorName: cleanName,
        authorBio: cleanBio,
        authorAvatar: cleanAvatar,
      },
      false,
      { skipRevision: true, skipActivityLog: true }
    );
    updatedCount += 1;
  }
  if (updatedCount > 0) {
    await logActivity(`Synced author bio across ${updatedCount} posts`, 'Author', cleanName);
  }
  return updatedCount;
}

export async function assignAuthorToArticles(
  author: Pick<PublicAuthor, 'id' | 'displayName' | 'bio' | 'avatarUrl'>,
  articleIdsToAssign: string[],
  allArticles: Article[]
): Promise<number> {
  const cleanName = author.displayName.trim().slice(0, 120);
  const cleanBio = (author.bio || '').trim().slice(0, 600);
  const cleanAvatar = normalizeOptionalUrl(author.avatarUrl);
  const targetSet = new Set(articleIdsToAssign);

  const changed = allArticles.filter(
    (art) =>
      targetSet.has(art.id) &&
      (art.authorId !== author.id ||
        (art.authorName || '').trim() !== cleanName ||
        (art.authorBio || '').trim() !== cleanBio ||
        (art.authorAvatar || '').trim() !== cleanAvatar)
  );

  if (changed.length === 0) return 0;

  let updatedCount = 0;
  for (const art of changed) {
    await saveArticle(
      {
        ...art,
        authorId: author.id,
        authorName: cleanName,
        authorBio: cleanBio,
        authorAvatar: cleanAvatar,
      },
      false,
      { skipRevision: true, skipActivityLog: true }
    );
    updatedCount += 1;
  }
  if (updatedCount > 0) {
    await logActivity(`Assigned ${updatedCount} posts to author`, 'Author', cleanName);
  }
  return updatedCount;
}

export async function fetchPublicAuthors(): Promise<PublicAuthor[]> {
  try {
    const snap = await getDocs(query(collection(db, 'publicAuthors'), limit(80)));
    return snap.docs.map((d) => d.data() as PublicAuthor);
  } catch {
    return [];
  }
}

export async function updateCmsUserProfile(
  user: CmsUser,
  updates: {
    displayName: string;
    bio?: string;
    avatarUrl?: string;
    role: CmsUser['role'];
    status: CmsUser['status'];
  }
): Promise<void> {
  try {
    const cleanName = updates.displayName.trim().slice(0, 120) || user.displayName;
    const cleanBio = (updates.bio || '').trim().slice(0, 600);
    const cleanAvatar = normalizeOptionalUrl(updates.avatarUrl ?? user.avatarUrl);
    await updateDoc(doc(db, 'users', user.uid), {
      displayName: cleanName,
      bio: cleanBio,
      avatarUrl: cleanAvatar,
      role: updates.role,
      status: updates.status,
      updatedAt: serverTimestamp(),
    });
    await syncPublicAuthor({
      id: user.uid,
      displayName: cleanName,
      bio: cleanBio,
      avatarUrl: cleanAvatar,
      roleLabel:
        updates.role === 'super_admin'
          ? 'Editor in Chief'
          : updates.role === 'editor'
            ? 'Senior Editor'
            : 'Contributing Writer',
    });
    await logActivity('Updated user account', 'User', user.email);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${user.uid}`);
  }
}

export async function deleteCmsUserById(user: CmsUser): Promise<void> {
  try {
    await deleteDoc(doc(db, 'users', user.uid));
    if (user.email) {
      await deleteDoc(doc(db, 'roleAssignments', user.email.toLowerCase())).catch(() => {});
    }
    await logActivity('Deleted user account', 'User', user.email);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `users/${user.uid}`);
  }
}

export async function deleteRoleAssignment(emailKey: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'roleAssignments', emailKey));
    await logActivity('Removed role assignment', 'User', emailKey);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `roleAssignments/${emailKey}`);
  }
}

// =========================================================================
// Custom Article Templates
// =========================================================================
export async function fetchArticleTemplates(): Promise<ArticleTemplate[]> {
  try {
    const snap = await getDocs(query(collection(db, 'articleTemplates'), limit(80)));
    const custom = snap.docs.map((d) => d.data() as ArticleTemplate);
    return [...DEFAULT_ARTICLE_TEMPLATES, ...custom];
  } catch {
    return DEFAULT_ARTICLE_TEMPLATES;
  }
}

export async function saveArticleTemplate(template: ArticleTemplate, isNew: boolean): Promise<void> {
  const uid = auth.currentUser?.uid || 'admin';
  const payload = {
    id: template.id,
    name: (template.name || 'Custom Template').trim().slice(0, 140),
    description: (template.description || '').trim().slice(0, 400),
    categorySlug: (template.categorySlug || 'beauty').trim().slice(0, 100),
    summaryTemplate: (template.summaryTemplate || '').trim().slice(0, 2000),
    contentTemplate: (template.contentTemplate || '<p></p>').slice(0, 120000),
    specs: (template.specs || []).slice(0, 40),
    faqs: (template.faqs || []).slice(0, 30),
  };
  try {
    if (isNew) {
      await setDoc(doc(db, 'articleTemplates', template.id), {
        ...payload,
        createdBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const { id: _id, ...updatable } = payload;
      await updateDoc(doc(db, 'articleTemplates', template.id), {
        ...updatable,
        updatedAt: serverTimestamp(),
      });
    }
    await logActivity(isNew ? 'Saved article template' : 'Updated article template', 'Template', payload.name);
  } catch (error) {
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, `articleTemplates/${template.id}`);
  }
}

export async function deleteArticleTemplateById(id: string, name?: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'articleTemplates', id));
    await logActivity('Deleted article template', 'Template', name || id);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `articleTemplates/${id}`);
  }
}

// =========================================================================
// Redirect Manager (301 / 302)
// =========================================================================
export async function fetchRedirects(): Promise<RedirectRule[]> {
  try {
    const snap = await getDocs(query(collection(db, 'redirects'), limit(200)));
    return snap.docs.map((d) => d.data() as RedirectRule);
  } catch {
    return [];
  }
}

export async function saveRedirectRule(rule: RedirectRule, isNew: boolean): Promise<void> {
  const cleanFrom = rule.fromPath.trim().startsWith('/')
    ? rule.fromPath.trim().slice(0, 300)
    : `/${rule.fromPath.trim()}`.slice(0, 300);
  const cleanTo = rule.toPath.trim().slice(0, 1000);
  const cleanCode: 301 | 302 = rule.statusCode === 302 ? 302 : 301;

  try {
    if (isNew) {
      await setDoc(doc(db, 'redirects', rule.id), {
        id: rule.id,
        fromPath: cleanFrom,
        toPath: cleanTo,
        statusCode: cleanCode,
        active: Boolean(rule.active),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(doc(db, 'redirects', rule.id), {
        fromPath: cleanFrom,
        toPath: cleanTo,
        statusCode: cleanCode,
        active: Boolean(rule.active),
        updatedAt: serverTimestamp(),
      });
    }
    await logActivity(`${isNew ? 'Created' : 'Updated'} ${cleanCode} redirect`, 'SEO', `${cleanFrom} → ${cleanTo}`);
  } catch (error) {
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, `redirects/${rule.id}`);
  }
}

export async function deleteRedirectRuleById(rule: RedirectRule): Promise<void> {
  try {
    await deleteDoc(doc(db, 'redirects', rule.id));
    await logActivity('Deleted redirect', 'SEO', rule.fromPath);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `redirects/${rule.id}`);
  }
}

// =========================================================================
// Article Comments & Moderation
// =========================================================================
export async function fetchApprovedArticleComments(articleId: string): Promise<ArticleComment[]> {
  try {
    const snap = await getDocs(
      query(
        collection(db, 'articleComments'),
        where('articleId', '==', articleId),
        where('status', '==', 'approved'),
        limit(100)
      )
    );
    return snap.docs.map((d) => d.data() as ArticleComment);
  } catch {
    return [];
  }
}

export async function fetchApprovedCommentsForArticles(
  articleIds: string[]
): Promise<ArticleComment[]> {
  const uniqueIds = Array.from(new Set(articleIds.filter(Boolean))).slice(0, 30);
  if (uniqueIds.length === 0) return [];
  const chunks: string[][] = [];
  for (let i = 0; i < uniqueIds.length; i += 10) {
    chunks.push(uniqueIds.slice(i, i + 10));
  }
  try {
    const snaps = await Promise.all(
      chunks.map((chunk) =>
        getDocs(
          query(
            collection(db, 'articleComments'),
            where('articleId', 'in', chunk),
            where('status', '==', 'approved'),
            limit(60)
          )
        )
      )
    );
    return snaps.flatMap((snap) => snap.docs.map((d) => d.data() as ArticleComment));
  } catch {
    return [];
  }
}

export async function fetchAllArticleComments(): Promise<ArticleComment[]> {
  try {
    const snap = await getDocs(query(collection(db, 'articleComments'), limit(300)));
    return snap.docs.map((d) => d.data() as ArticleComment);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'articleComments');
  }
}

export async function fetchPendingCommentsCount(): Promise<number> {
  try {
    const snap = await getCountFromServer(
      query(collection(db, 'articleComments'), where('status', '==', 'pending'))
    );
    return snap.data().count;
  } catch {
    return 0;
  }
}

export async function submitArticleComment(payload: {
  articleId: string;
  articleSlug: string;
  authorName: string;
  content: string;
  rating?: number;
  helpful?: boolean;
  kind?: 'thought' | 'question' | 'answer';
  parentId?: string;
  topic?: string;
  isOfficial?: boolean;
}): Promise<void> {
  const id = makeId('cmt');
  const data: Record<string, unknown> = {
    id,
    articleId: payload.articleId.slice(0, 128),
    articleSlug: payload.articleSlug.slice(0, 160),
    authorName: payload.authorName.trim().slice(0, 80),
    content: payload.content.trim().slice(0, 2000),
    status: 'pending',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (payload.kind && ['thought', 'question', 'answer'].includes(payload.kind)) {
    data.kind = payload.kind;
  }
  if (payload.parentId && payload.parentId.trim()) {
    data.parentId = payload.parentId.trim().slice(0, 128);
  }
  if (payload.topic && payload.topic.trim()) {
    data.topic = payload.topic.trim().slice(0, 40);
  }
  if (payload.isOfficial === true && payload.parentId && payload.parentId.trim()) {
    data.isOfficial = true;
  }
  if (typeof payload.rating === 'number' && Number.isFinite(payload.rating)) {
    const clamped = Math.round(Math.min(5, Math.max(0, payload.rating)));
    if (clamped >= 1 && clamped <= 5) {
      data.rating = clamped;
    }
  }
  if (typeof payload.helpful === 'boolean') {
    data.helpful = payload.helpful;
  }
  try {
    await setDoc(doc(db, 'articleComments', id), data);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `articleComments/${id}`);
  }
}

export async function submitOfficialArticleReply(payload: {
  articleId: string;
  articleSlug: string;
  parentId: string;
  authorName: string;
  content: string;
  topic?: string;
}): Promise<ArticleComment> {
  const id = makeId('cmt');
  const cleanName = payload.authorName.trim().slice(0, 80) || 'Editorial Team';
  const cleanContent = payload.content.trim().slice(0, 2000);
  const data: Record<string, unknown> = {
    id,
    articleId: payload.articleId.slice(0, 128),
    articleSlug: payload.articleSlug.slice(0, 160),
    authorName: cleanName,
    content: cleanContent,
    kind: 'answer',
    parentId: payload.parentId.trim().slice(0, 128),
    isOfficial: true,
    status: 'approved',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (payload.topic && payload.topic.trim()) {
    data.topic = payload.topic.trim().slice(0, 40);
  }
  try {
    await setDoc(doc(db, 'articleComments', id), data);
    await logActivity('Posted official Q&A reply', 'Comment', payload.articleSlug);
    return {
      id,
      articleId: data.articleId as string,
      articleSlug: data.articleSlug as string,
      authorName: cleanName,
      content: cleanContent,
      kind: 'answer',
      parentId: data.parentId as string,
      ...(typeof data.topic === 'string' ? { topic: data.topic } : {}),
      isOfficial: true,
      status: 'approved',
      createdAt: { toDate: () => new Date(), toMillis: () => Date.now() },
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `articleComments/${id}`);
  }
}

export async function moderateArticleComment(
  id: string,
  status: 'approved' | 'pending' | 'spam'
): Promise<void> {
  try {
    await updateDoc(doc(db, 'articleComments', id), {
      status,
      updatedAt: serverTimestamp(),
    });
    await logActivity(`Moderated comment (${status})`, 'Comment', id);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `articleComments/${id}`);
  }
}

export async function updateArticleCommentEntry(
  id: string,
  patch: {
    content?: string;
    topic?: string;
    kind?: 'thought' | 'question' | 'answer';
    status?: 'approved' | 'pending' | 'spam';
    isOfficial?: boolean;
  }
): Promise<void> {
  const updateData: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (typeof patch.content === 'string') {
    updateData.content = patch.content.trim().slice(0, 2000);
  }
  if (typeof patch.topic === 'string') {
    updateData.topic = patch.topic.trim().slice(0, 40);
  }
  if (patch.kind && ['thought', 'question', 'answer'].includes(patch.kind)) {
    updateData.kind = patch.kind;
  }
  if (patch.status && ['approved', 'pending', 'spam'].includes(patch.status)) {
    updateData.status = patch.status;
  }
  if (typeof patch.isOfficial === 'boolean') {
    updateData.isOfficial = patch.isOfficial;
  }
  try {
    await updateDoc(doc(db, 'articleComments', id), updateData);
    await logActivity('Updated reader Q&A entry', 'Comment', id);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `articleComments/${id}`);
  }
}

export async function bulkModerateArticleComments(
  ids: string[],
  status: 'approved' | 'pending' | 'spam'
): Promise<void> {
  if (ids.length === 0) return;
  try {
    const batch = writeBatch(db);
    ids.forEach((id) => {
      batch.update(doc(db, 'articleComments', id), {
        status,
        updatedAt: serverTimestamp(),
      });
    });
    await batch.commit();
    await logActivity(`Bulk moderated ${ids.length} entries (${status})`, 'Comment', status);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, 'articleComments/bulk');
  }
}

export async function fetchQaQueueCounts(): Promise<{ pendingCount: number; openQuestionsCount: number }> {
  try {
    const snap = await getDocs(query(collection(db, 'articleComments'), limit(300)));
    const rows = snap.docs.map((d) => d.data() as ArticleComment);
    const pendingCount = rows.filter((c) => c.status === 'pending').length;
    const approvedIds = new Set(rows.filter((c) => c.status === 'approved').map((c) => c.id));
    const answeredParentIds = new Set<string>();
    rows.forEach((c) => {
      if (c.status === 'approved' && c.parentId && approvedIds.has(c.parentId)) {
        answeredParentIds.add(c.parentId);
      }
    });
    const openQuestionsCount = rows.filter(
      (c) => c.status === 'approved' && c.kind === 'question' && !answeredParentIds.has(c.id)
    ).length;
    return { pendingCount, openQuestionsCount };
  } catch {
    return { pendingCount: 0, openQuestionsCount: 0 };
  }
}

export async function deleteArticleCommentById(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'articleComments', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `articleComments/${id}`);
  }
}

// =========================================================================
// Analytics Reporting Helpers
// =========================================================================
export async function fetchArticleStats(): Promise<ArticleStat[]> {
  try {
    const snap = await getDocs(query(collection(db, 'articleStats'), limit(200)));
    return snap.docs.map((d) => d.data() as ArticleStat);
  } catch {
    return [];
  }
}

export async function fetchAffiliateClicks(): Promise<AffiliateClick[]> {
  try {
    const snap = await getDocs(query(collection(db, 'affiliateClicks'), limit(300)));
    return snap.docs.map((d) => d.data() as AffiliateClick);
  } catch {
    return [];
  }
}

// =========================================================================
// Live Category Reader Polls
// =========================================================================
export interface CategoryPollCounts {
  option0: number;
  option1: number;
  option2: number;
  option3: number;
  totalVotes: number;
}

const EMPTY_POLL_COUNTS: CategoryPollCounts = {
  option0: 0,
  option1: 0,
  option2: 0,
  option3: 0,
  totalVotes: 0,
};

function normalizePollSlug(slug: string): string {
  return slug
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120) || 'general';
}

function parsePollCounts(raw: Record<string, unknown> | undefined): CategoryPollCounts {
  if (!raw) return EMPTY_POLL_COUNTS;
  const o0 = typeof raw.option0 === 'number' && Number.isFinite(raw.option0) ? Math.max(0, Math.round(raw.option0)) : 0;
  const o1 = typeof raw.option1 === 'number' && Number.isFinite(raw.option1) ? Math.max(0, Math.round(raw.option1)) : 0;
  const o2 = typeof raw.option2 === 'number' && Number.isFinite(raw.option2) ? Math.max(0, Math.round(raw.option2)) : 0;
  const o3 = typeof raw.option3 === 'number' && Number.isFinite(raw.option3) ? Math.max(0, Math.round(raw.option3)) : 0;
  return {
    option0: o0,
    option1: o1,
    option2: o2,
    option3: o3,
    totalVotes: o0 + o1 + o2 + o3,
  };
}

export function subscribeCategoryPoll(
  categorySlug: string,
  onChange: (counts: CategoryPollCounts) => void
): () => void {
  const pollId = normalizePollSlug(categorySlug);
  const pollRef = doc(db, 'categoryPolls', pollId);
  return onSnapshot(
    pollRef,
    (snap) => {
      onChange(snap.exists() ? parsePollCounts(snap.data() as Record<string, unknown>) : EMPTY_POLL_COUNTS);
    },
    () => {
      onChange(EMPTY_POLL_COUNTS);
    }
  );
}

export async function castCategoryPollVote(
  categorySlug: string,
  optionIndex: 0 | 1 | 2 | 3
): Promise<CategoryPollCounts> {
  const pollId = normalizePollSlug(categorySlug);
  const pollRef = doc(db, 'categoryPolls', pollId);
  try {
    return await runTransaction(db, async (tx) => {
      const snap = await tx.get(pollRef);
      if (!snap.exists()) {
        const next: CategoryPollCounts = {
          option0: optionIndex === 0 ? 1 : 0,
          option1: optionIndex === 1 ? 1 : 0,
          option2: optionIndex === 2 ? 1 : 0,
          option3: optionIndex === 3 ? 1 : 0,
          totalVotes: 1,
        };
        tx.set(pollRef, {
          id: pollId,
          categorySlug: pollId,
          ...next,
          updatedAt: serverTimestamp(),
        });
        return next;
      }
      const prev = parsePollCounts(snap.data() as Record<string, unknown>);
      const next: CategoryPollCounts = {
        option0: prev.option0 + (optionIndex === 0 ? 1 : 0),
        option1: prev.option1 + (optionIndex === 1 ? 1 : 0),
        option2: prev.option2 + (optionIndex === 2 ? 1 : 0),
        option3: prev.option3 + (optionIndex === 3 ? 1 : 0),
        totalVotes: prev.totalVotes + 1,
      };
      tx.update(pollRef, {
        ...next,
        updatedAt: serverTimestamp(),
      });
      return next;
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `categoryPolls/${pollId}`);
  }
}
