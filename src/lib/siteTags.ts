import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebase';

export const SITE_TAGS_COLLECTION = 'siteTags';
export const SITE_TAGS_UPDATED_EVENT = 'slp:site-tags-updated';

export type SiteTagType =
  | 'ga4'
  | 'gtm'
  | 'google_ads'
  | 'google_verify'
  | 'bing_verify'
  | 'pinterest_verify'
  | 'meta_pixel'
  | 'custom_meta';

export interface SiteTag {
  id: string;
  label: string;
  type: SiteTagType;
  value: string;
  metaName?: string;
  placement: 'head';
  enabled: boolean;
  recordedBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SiteTagMetaOption {
  type: SiteTagType;
  label: string;
  shortLabel: string;
  placeholder: string;
  helper: string;
  metaTagName?: string;
}

export const SITE_TAG_TYPE_OPTIONS: SiteTagMetaOption[] = [
  {
    type: 'ga4',
    label: 'Google Analytics 4 (gtag.js)',
    shortLabel: 'GA4',
    placeholder: 'G-1FSWHH77FX',
    helper: 'Paste your GA4 Measurement ID (G-XXXXXXXXXX) or full gtag.js snippet.',
  },
  {
    type: 'gtm',
    label: 'Google Tag Manager',
    shortLabel: 'GTM',
    placeholder: 'GTM-XXXXXXX',
    helper: 'Paste your GTM Container ID (GTM-XXXXXXX) or container script snippet.',
  },
  {
    type: 'google_ads',
    label: 'Google Ads / Google Tag',
    shortLabel: 'Google Ads',
    placeholder: 'AW-1234567890 or GT-XXXXXXXX',
    helper: 'Paste your Google Ads Tag ID (AW-XXXXXXXXX), Google Tag ID (GT-XXXXXXXX), or full gtag.js snippet.',
  },
  {
    type: 'google_verify',
    label: 'Google Search Console Verification',
    shortLabel: 'Google Verify',
    placeholder: 'abc123XYZ...',
    helper: 'Meta content token from Google Search Console HTML tag verification.',
    metaTagName: 'google-site-verification',
  },
  {
    type: 'bing_verify',
    label: 'Bing Webmaster Verification',
    shortLabel: 'Bing Verify',
    placeholder: '123456ABCDEF...',
    helper: 'Meta content token from Bing Webmaster Tools (msvalidate.01).',
    metaTagName: 'msvalidate.01',
  },
  {
    type: 'pinterest_verify',
    label: 'Pinterest Domain Verification',
    shortLabel: 'Pinterest',
    placeholder: 'abc123def456...',
    helper: 'Meta content token from Pinterest Business domain claiming.',
    metaTagName: 'p:domain_verify',
  },
  {
    type: 'meta_pixel',
    label: 'Meta (Facebook) Pixel',
    shortLabel: 'Meta Pixel',
    placeholder: '123456789012345',
    helper: 'Numeric Meta Pixel ID (digits only) or Pixel snippet.',
  },
  {
    type: 'custom_meta',
    label: 'Custom Verification Meta Tag',
    shortLabel: 'Custom Meta',
    placeholder: 'verification-token',
    helper: 'Adds a safe <meta name="..." content="..."> tag inside <head>.',
  },
];

const GA4_REGEX = /^G-[A-Z0-9]{4,20}$/;
const GTM_REGEX = /^GTM-[A-Z0-9]{4,16}$/;
const ADS_REGEX = /^(AW-[0-9]{6,15}|GT-[A-Z0-9]{4,20})$/;
const META_PIXEL_REGEX = /^[0-9]{8,22}$/;
const VERIFY_REGEX = /^[a-zA-Z0-9_\-.=+/]{4,180}$/;
const META_NAME_REGEX = /^[a-zA-Z0-9._:-]{2,64}$/;
const CUSTOM_META_VAL_REGEX = /^[^<>\r\n]{1,200}$/;

export function isValidSiteTagValue(
  type: SiteTagType,
  value: string,
  metaName = ''
): boolean {
  const v = value.trim();
  const m = metaName.trim();
  if (!v || v.length > 200) return false;
  switch (type) {
    case 'ga4':
      return GA4_REGEX.test(v);
    case 'gtm':
      return GTM_REGEX.test(v);
    case 'google_ads':
      return ADS_REGEX.test(v);
    case 'meta_pixel':
      return META_PIXEL_REGEX.test(v);
    case 'google_verify':
    case 'bing_verify':
    case 'pinterest_verify':
      return VERIFY_REGEX.test(v);
    case 'custom_meta':
      return META_NAME_REGEX.test(m) && CUSTOM_META_VAL_REGEX.test(v);
    default:
      return false;
  }
}

export function validateSiteTagInput(input: {
  label: string;
  type: SiteTagType;
  value: string;
  metaName?: string;
}): string | null {
  const label = input.label.trim();
  if (!label) return 'Please enter a short label (for example, "GA4 SoftLifePicks").';
  if (label.length > 80) return 'Label must be 80 characters or fewer.';

  const value = input.value.trim();
  if (!value) return 'Please enter a tag ID or verification token.';

  if (input.type === 'ga4' && !GA4_REGEX.test(value)) {
    return 'GA4 Measurement ID must look like G-1FSWHH77FX (uppercase G- followed by letters/numbers).';
  }
  if (input.type === 'gtm' && !GTM_REGEX.test(value)) {
    return 'GTM Container ID must look like GTM-XXXXXXX.';
  }
  if (input.type === 'google_ads' && !ADS_REGEX.test(value)) {
    return 'Google Ads Tag ID must look like AW-1234567890 or GT-XXXXXXXX.';
  }
  if (input.type === 'meta_pixel' && !META_PIXEL_REGEX.test(value)) {
    return 'Meta Pixel ID must be 8 to 22 digits only.';
  }
  if (
    (input.type === 'google_verify' ||
      input.type === 'bing_verify' ||
      input.type === 'pinterest_verify') &&
    !VERIFY_REGEX.test(value)
  ) {
    return 'Verification token should be 4–180 safe characters (letters, numbers, -, _, ., =, +, /).';
  }
  if (input.type === 'custom_meta') {
    const metaName = (input.metaName || '').trim();
    if (!META_NAME_REGEX.test(metaName)) {
      return 'Meta name must be 2–64 characters using letters, numbers, dots, colons, hyphens, or underscores.';
    }
    if (!CUSTOM_META_VAL_REGEX.test(value)) {
      return 'Meta content cannot contain < or > characters or line breaks.';
    }
  }
  return null;
}

export function parsePastedTagSnippet(raw: string): {
  type?: SiteTagType;
  value: string;
  metaName?: string;
} {
  const text = raw.trim();
  if (!text) return { value: '' };

  // <meta name="..." content="...">
  const metaMatch = text.match(/<meta\b[^>]*>/i);
  if (metaMatch) {
    const tag = metaMatch[0];
    const nameMatch = tag.match(/name\s*=\s*["']([^"']+)["']/i);
    const contentMatch = tag.match(/content\s*=\s*["']([^"']+)["']/i);
    if (contentMatch && contentMatch[1]) {
      const name = (nameMatch?.[1] || '').trim();
      const content = contentMatch[1].trim();
      const lower = name.toLowerCase();
      if (lower === 'google-site-verification') return { type: 'google_verify', value: content };
      if (lower === 'msvalidate.01') return { type: 'bing_verify', value: content };
      if (lower === 'p:domain_verify') return { type: 'pinterest_verify', value: content };
      return { type: 'custom_meta', metaName: name, value: content };
    }
  }

  // GA4 G-XXXXXXXX
  const ga4Match = text.match(/\b(G-[A-Z0-9]{4,20})\b/i);
  if (ga4Match) return { type: 'ga4', value: ga4Match[1].toUpperCase() };

  // GTM GTM-XXXXXXX
  const gtmMatch = text.match(/\b(GTM-[A-Z0-9]{4,16})\b/i);
  if (gtmMatch) return { type: 'gtm', value: gtmMatch[1].toUpperCase() };

  // Google Ads AW-XXXXXXXX or Google Tag GT-XXXXXXXX
  const adsMatch = text.match(/\b(AW-[0-9]{6,15}|GT-[A-Z0-9]{4,20})\b/i);
  if (adsMatch) return { type: 'google_ads', value: adsMatch[1].toUpperCase() };

  // Meta Pixel fbq('init', '1234567890')
  const pixelMatch = text.match(/fbq\(\s*['"]init['"]\s*,\s*['"]([0-9]{8,22})['"]/i);
  if (pixelMatch) return { type: 'meta_pixel', value: pixelMatch[1] };

  return { value: text };
}

export function getMetaTagNameForSiteTag(tag: Pick<SiteTag, 'type' | 'metaName'>): string | null {
  switch (tag.type) {
    case 'google_verify':
      return 'google-site-verification';
    case 'bing_verify':
      return 'msvalidate.01';
    case 'pinterest_verify':
      return 'p:domain_verify';
    case 'custom_meta':
      return tag.metaName?.trim() || null;
    default:
      return null;
  }
}

export function buildTagSnippetPreview(tag: Pick<SiteTag, 'type' | 'value' | 'metaName'>): string {
  const val = tag.value.trim();
  if (tag.type === 'ga4' || tag.type === 'google_ads') {
    return `<script async src="https://www.googletagmanager.com/gtag/js?id=${val}"></script>\n<script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config','${val}');</script>`;
  }
  if (tag.type === 'gtm') {
    return `<script>(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src='https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);})(window,document,'script','dataLayer','${val}');</script>`;
  }
  if (tag.type === 'meta_pixel') {
    return `<script>fbq('init', '${val}'); fbq('track', 'PageView');</script>`;
  }
  const metaName = getMetaTagNameForSiteTag(tag) || 'verification';
  return `<meta name="${metaName}" content="${val}" />`;
}

function makeTagId(): string {
  return `tag_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function notifySiteTagsUpdated() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(SITE_TAGS_UPDATED_EVENT));
  }
}

export async function fetchEnabledSiteTagsPublic(): Promise<SiteTag[]> {
  try {
    const q = query(
      collection(db, SITE_TAGS_COLLECTION),
      where('enabled', '==', true),
      limit(25)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as SiteTag);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, SITE_TAGS_COLLECTION);
    return [];
  }
}

export async function fetchSiteTagsAdmin(): Promise<SiteTag[]> {
  try {
    const q = query(collection(db, SITE_TAGS_COLLECTION), limit(50));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as SiteTag)
      .sort((a, b) => a.label.localeCompare(b.label));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, SITE_TAGS_COLLECTION);
    return [];
  }
}

export async function createSiteTag(input: {
  label: string;
  type: SiteTagType;
  value: string;
  metaName?: string;
  enabled?: boolean;
}): Promise<SiteTag> {
  const user = auth.currentUser;
  if (!user) throw new Error('Please sign in to add tracking tags.');

  const normalizedValue =
    input.type === 'ga4' || input.type === 'gtm' || input.type === 'google_ads'
      ? input.value.trim().toUpperCase()
      : input.value.trim();

  const validationError = validateSiteTagInput({
    label: input.label,
    type: input.type,
    value: normalizedValue,
    metaName: input.metaName,
  });
  if (validationError) throw new Error(validationError);

  const id = makeTagId();
  const payload: Record<string, unknown> = {
    id,
    label: input.label.trim().slice(0, 80),
    type: input.type,
    value: normalizedValue.slice(0, 200),
    placement: 'head',
    enabled: input.enabled ?? true,
    recordedBy: user.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (input.type === 'custom_meta') {
    payload.metaName = (input.metaName || '').trim().slice(0, 64);
  }

  try {
    await setDoc(doc(db, SITE_TAGS_COLLECTION, id), payload);
    notifySiteTagsUpdated();
    return {
      id,
      label: payload.label as string,
      type: input.type,
      value: payload.value as string,
      metaName: payload.metaName as string | undefined,
      placement: 'head',
      enabled: payload.enabled as boolean,
      recordedBy: user.uid,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `${SITE_TAGS_COLLECTION}/${id}`);
    throw error;
  }
}

export async function updateSiteTag(
  tagId: string,
  updates: Partial<Pick<SiteTag, 'label' | 'type' | 'value' | 'metaName' | 'enabled'>> & {
    type: SiteTagType;
    label: string;
    value: string;
  }
): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error('Please sign in to update tracking tags.');

  const normalizedValue =
    updates.type === 'ga4' || updates.type === 'gtm' || updates.type === 'google_ads'
      ? updates.value.trim().toUpperCase()
      : updates.value.trim();

  const validationError = validateSiteTagInput({
    label: updates.label,
    type: updates.type,
    value: normalizedValue,
    metaName: updates.metaName,
  });
  if (validationError) throw new Error(validationError);

  const payload: Record<string, unknown> = {
    label: updates.label.trim().slice(0, 80),
    type: updates.type,
    value: normalizedValue.slice(0, 200),
    placement: 'head',
    enabled: updates.enabled ?? true,
    recordedBy: user.uid,
    updatedAt: serverTimestamp(),
  };
  if (updates.type === 'custom_meta') {
    payload.metaName = (updates.metaName || '').trim().slice(0, 64);
  }

  try {
    await updateDoc(doc(db, SITE_TAGS_COLLECTION, tagId), payload);
    notifySiteTagsUpdated();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `${SITE_TAGS_COLLECTION}/${tagId}`);
    throw error;
  }
}

export async function deleteSiteTag(tagId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, SITE_TAGS_COLLECTION, tagId));
    notifySiteTagsUpdated();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `${SITE_TAGS_COLLECTION}/${tagId}`);
    throw error;
  }
}
