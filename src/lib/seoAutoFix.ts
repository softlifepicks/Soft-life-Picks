import { auth } from './firebase';
import { saveArticle, saveCategory, saveProduct, saveSiteSetting } from './cmsService';
import { resolveFeaturedImageAlt } from './seo';
import { isProductReviewArticle } from './articleKind';
import type {
  Article,
  Category,
  GlobalSettingsData,
  Product,
} from '../types/cms';

export type SeoFixKind = 'meta_description' | 'alt_text';
export type SeoFixTargetField =
  | 'global_meta_description'
  | 'article_meta_description'
  | 'article_featured_alt'
  | 'article_inline_alt'
  | 'product_image_alt'
  | 'category_banner_alt'
  | 'category_seo_description';

export interface SeoAutoFixTarget {
  id: string;
  kind: SeoFixKind;
  field: SeoFixTargetField;
  entityType: 'global' | 'article' | 'product' | 'category';
  entityId: string;
  entityLabel: string;
  title: string;
  context: string;
  imageHint?: string;
  inlineImgIndex?: number;
  inlineImgSrc?: string;
}

export interface SeoAutoFixProposal {
  target: SeoAutoFixTarget;
  suggestedText: string;
  selected: boolean;
}

const BATCH_SIZE = 15;

function stripHtmlForContext(html: string): string {
  if (!html || !html.trim()) return '';
  if (typeof DOMParser !== 'undefined') {
    return (new DOMParser().parseFromString(html, 'text/html').body.textContent || '')
      .replace(/\s+/g, ' ')
      .trim();
  }
  return html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

function extractImageFilenameHint(src: string): string {
  if (!src) return '';
  try {
    const clean = src.split('?')[0].split('#')[0];
    const parts = clean.split('/');
    const last = parts[parts.length - 1] || '';
    return decodeURIComponent(last)
      .replace(/^\d+-[a-f0-9]+-/i, '')
      .replace(/\.[a-z0-9]{2,5}$/i, '')
      .replace(/[-_]+/g, ' ')
      .trim()
      .slice(0, 180);
  } catch {
    return src.slice(0, 120);
  }
}

export function collectSeoAutoFixTargets(input: {
  globalSettings: GlobalSettingsData;
  articles: Article[];
  categories: Category[];
  products: Product[];
  canEditGlobal: boolean;
}): SeoAutoFixTarget[] {
  const { globalSettings, articles, categories, products, canEditGlobal } = input;
  const targets: SeoAutoFixTarget[] = [];

  if (canEditGlobal && !(globalSettings.seoDefaultDescription || '').trim()) {
    targets.push({
      id: 'global:meta-desc',
      kind: 'meta_description',
      field: 'global_meta_description',
      entityType: 'global',
      entityId: 'global',
      entityLabel: 'Global SEO Settings',
      title: globalSettings.seoDefaultTitle || globalSettings.brandName || 'SoftLifePicks',
      context:
        globalSettings.tagline ||
        'Feminine lifestyle product reviews, curated beauty, fashion, and calm home decor recommendations.',
    });
  }

  const publishedArticles = articles.filter((a) => a.status === 'published');
  publishedArticles.forEach((art) => {
    const label = art.title || art.slug || art.id;
    const plainBody = stripHtmlForContext(art.content || '');
    const contextSummary = [
      art.shortDescription,
      art.summary,
      art.productOverview,
      art.finalVerdict,
      plainBody,
    ]
      .filter((s): s is string => Boolean(s && s.trim()))
      .join(' ')
      .slice(0, 850);

    const effectiveDesc = (
      art.metaDescription ||
      art.shortDescription ||
      art.summary ||
      ''
    ).trim();

    if (!art.noIndex && !effectiveDesc) {
      targets.push({
        id: `article:${art.id}:meta-desc`,
        kind: 'meta_description',
        field: 'article_meta_description',
        entityType: 'article',
        entityId: art.id,
        entityLabel: label,
        title: art.seoTitle || label,
        context: contextSummary || `Editorial article in category ${art.categorySlug || 'lifestyle'}.`,
      });
    }

    if (
      (art.featuredImage || '').trim() &&
      !resolveFeaturedImageAlt(art.featuredImageAlt, art.featuredImage)
    ) {
      targets.push({
        id: `article:${art.id}:featured-alt`,
        kind: 'alt_text',
        field: 'article_featured_alt',
        entityType: 'article',
        entityId: art.id,
        entityLabel: label,
        title: label,
        context: (art.shortDescription || art.summary || plainBody).slice(0, 400),
        imageHint: extractImageFilenameHint(art.featuredImage || ''),
      });
    }

    if ((art.content || '').trim() && typeof DOMParser !== 'undefined') {
      const doc = new DOMParser().parseFromString(art.content || '', 'text/html');
      const imgs = Array.from(doc.querySelectorAll('img'));
      imgs.forEach((img, idx) => {
        const src = (img.getAttribute('src') || '').trim();
        const alt = (img.getAttribute('alt') || '').trim();
        if (!src || alt) return;
        const prevText = (img.closest('figure,p,div')?.textContent || '').replace(/\s+/g, ' ').trim();
        targets.push({
          id: `article:${art.id}:inline-alt:${idx}`,
          kind: 'alt_text',
          field: 'article_inline_alt',
          entityType: 'article',
          entityId: art.id,
          entityLabel: `${label} (inline #${idx + 1})`,
          title: label,
          context: (prevText || art.shortDescription || plainBody).slice(0, 350),
          imageHint: extractImageFilenameHint(src),
          inlineImgIndex: idx,
          inlineImgSrc: src,
        });
      });
    }
  });

  products.forEach((prod) => {
    if ((prod.image || '').trim() && !(prod.imageAlt || '').trim()) {
      const label = prod.name || prod.id;
      targets.push({
        id: `product:${prod.id}:image-alt`,
        kind: 'alt_text',
        field: 'product_image_alt',
        entityType: 'product',
        entityId: prod.id,
        entityLabel: label,
        title: `${prod.brand ? `${prod.brand} ` : ''}${label}`,
        context: (prod.description || `Product in ${prod.categorySlug || 'lifestyle'}`).slice(0, 400),
        imageHint: extractImageFilenameHint(prod.image || ''),
      });
    }
  });

  categories.forEach((cat) => {
    const label = cat.name || cat.slug || cat.id;
    if ((cat.bannerImage || '').trim() && !(cat.bannerAlt || '').trim()) {
      targets.push({
        id: `category:${cat.id}:banner-alt`,
        kind: 'alt_text',
        field: 'category_banner_alt',
        entityType: 'category',
        entityId: cat.id,
        entityLabel: label,
        title: `${label} category banner`,
        context: (cat.description || cat.seoDescription || `Curated ${label} picks and reviews.`).slice(0, 350),
        imageHint: extractImageFilenameHint(cat.bannerImage || ''),
      });
    }

    if (!(cat.seoDescription || cat.description || '').trim()) {
      targets.push({
        id: `category:${cat.id}:seo-desc`,
        kind: 'meta_description',
        field: 'category_seo_description',
        entityType: 'category',
        entityId: cat.id,
        entityLabel: label,
        title: `${label} — SoftLifePicks`,
        context: `Category archive page for ${label} (/${cat.slug}) on SoftLifePicks.`,
      });
    }
  });

  return targets;
}

export async function requestSeoAutoFixProposals(
  targets: SeoAutoFixTarget[],
  onProgress?: (done: number, total: number) => void
): Promise<SeoAutoFixProposal[]> {
  if (targets.length === 0) return [];
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Please sign in again to run AI SEO Auto-Fix.');
  }

  const idToken = await currentUser.getIdToken();
  const textById = new Map<string, string>();
  let done = 0;

  for (let i = 0; i < targets.length; i += BATCH_SIZE) {
    const chunk = targets.slice(i, i + BATCH_SIZE);
    const resp = await fetch('/api/seo/auto-fix', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        items: chunk.map((t) => ({
          id: t.id,
          kind: t.kind,
          title: t.title,
          context: t.context,
          imageHint: t.imageHint || '',
        })),
      }),
    });

    if (!resp.ok) {
      let message = `AI SEO Auto-Fix failed (HTTP ${resp.status}).`;
      try {
        const errJson = (await resp.json()) as { error?: string };
        if (errJson?.error) message = errJson.error;
      } catch {
        // Keep default status error
      }
      throw new Error(message);
    }

    const data = (await resp.json()) as {
      suggestions?: Array<{ id: string; text: string }>;
    };
    (data.suggestions || []).forEach((s) => {
      if (s?.id && s?.text) textById.set(s.id, s.text);
    });

    done += chunk.length;
    onProgress?.(done, targets.length);
  }

  return targets
    .filter((t) => textById.has(t.id))
    .map((t) => ({
      target: t,
      suggestedText: textById.get(t.id) || '',
      selected: true,
    }));
}

export async function applySeoAutoFixProposals(input: {
  proposals: SeoAutoFixProposal[];
  globalSettings: GlobalSettingsData;
  articles: Article[];
  products: Product[];
  categories: Category[];
  canEditGlobal: boolean;
}): Promise<{ appliedMeta: number; appliedAlt: number; updatedDocs: number }> {
  const { proposals, globalSettings, articles, products, categories, canEditGlobal } = input;
  const active = proposals.filter((p) => p.selected && p.suggestedText.trim().length > 0);
  if (active.length === 0) {
    return { appliedMeta: 0, appliedAlt: 0, updatedDocs: 0 };
  }

  let appliedMeta = 0;
  let appliedAlt = 0;
  let updatedDocs = 0;

  // Group mutations by entity so each Firestore document is written at most once
  const articleUpdates = new Map<string, SeoAutoFixProposal[]>();
  const productUpdates = new Map<string, SeoAutoFixProposal[]>();
  const categoryUpdates = new Map<string, SeoAutoFixProposal[]>();
  let globalMetaDescProposal: SeoAutoFixProposal | null = null;

  active.forEach((p) => {
    const { entityType, entityId } = p.target;
    if (entityType === 'global') {
      globalMetaDescProposal = p;
    } else if (entityType === 'article') {
      const list = articleUpdates.get(entityId) || [];
      list.push(p);
      articleUpdates.set(entityId, list);
    } else if (entityType === 'product') {
      const list = productUpdates.get(entityId) || [];
      list.push(p);
      productUpdates.set(entityId, list);
    } else if (entityType === 'category') {
      const list = categoryUpdates.get(entityId) || [];
      list.push(p);
      categoryUpdates.set(entityId, list);
    }
  });

  if (globalMetaDescProposal && canEditGlobal) {
    const desc = (globalMetaDescProposal as SeoAutoFixProposal).suggestedText.trim().slice(0, 500);
    await saveSiteSetting('global', {
      ...globalSettings,
      seoDefaultDescription: desc,
    });
    appliedMeta += 1;
    updatedDocs += 1;
  }

  for (const [articleId, list] of articleUpdates.entries()) {
    const existing = articles.find((a) => a.id === articleId);
    if (!existing) continue;
    const next: Article = { ...existing };
    let changed = false;

    const inlinePatches: Array<{ idx: number; alt: string }> = [];
    list.forEach((p) => {
      const val = p.suggestedText.trim();
      if (p.target.field === 'article_meta_description') {
        next.metaDescription = val.slice(0, 500);
        appliedMeta += 1;
        changed = true;
      } else if (p.target.field === 'article_featured_alt') {
        next.featuredImageAlt = val.slice(0, 400);
        appliedAlt += 1;
        changed = true;
      } else if (p.target.field === 'article_inline_alt' && typeof p.target.inlineImgIndex === 'number') {
        inlinePatches.push({ idx: p.target.inlineImgIndex, alt: val.slice(0, 300) });
      }
    });

    if (inlinePatches.length > 0 && (existing.content || '').trim() && typeof DOMParser !== 'undefined') {
      const parser = new DOMParser();
      const doc = parser.parseFromString(existing.content || '', 'text/html');
      const imgs = Array.from(doc.querySelectorAll('img'));
      let inlineChanged = false;
      inlinePatches.forEach(({ idx, alt }) => {
        const el = imgs[idx];
        if (!el) return;
        if (!(el.getAttribute('alt') || '').trim()) {
          el.setAttribute('alt', alt);
          appliedAlt += 1;
          inlineChanged = true;
        }
      });
      if (inlineChanged) {
        next.content = doc.body.innerHTML;
        changed = true;
      }
    }

    if (changed) {
      await saveArticle(next, false, { skipRevision: true });
      updatedDocs += 1;
    }
  }

  for (const [productId, list] of productUpdates.entries()) {
    const existing = products.find((p) => p.id === productId);
    if (!existing) continue;
    const next: Product = { ...existing };
    let changed = false;
    list.forEach((p) => {
      if (p.target.field === 'product_image_alt') {
        next.imageAlt = p.suggestedText.trim().slice(0, 300);
        appliedAlt += 1;
        changed = true;
      }
    });
    if (changed) {
      await saveProduct(next, false);
      updatedDocs += 1;
    }
  }

  for (const [categoryId, list] of categoryUpdates.entries()) {
    const existing = categories.find((c) => c.id === categoryId);
    if (!existing) continue;
    const next: Category = { ...existing };
    let changed = false;
    list.forEach((p) => {
      const val = p.suggestedText.trim();
      if (p.target.field === 'category_banner_alt') {
        next.bannerAlt = val.slice(0, 300);
        appliedAlt += 1;
        changed = true;
      } else if (p.target.field === 'category_seo_description') {
        next.seoDescription = val.slice(0, 500);
        appliedMeta += 1;
        changed = true;
      }
    });
    if (changed) {
      await saveCategory(next, false);
      updatedDocs += 1;
    }
  }

  return { appliedMeta, appliedAlt, updatedDocs };
}

export type FlaggedReviewIssueReason =
  | 'missing_meta'
  | 'short_meta'
  | 'long_meta'
  | 'missing_featured_alt'
  | 'missing_inline_alt';

export interface FlaggedReviewTarget extends SeoAutoFixTarget {
  article: Article;
  reason: FlaggedReviewIssueReason;
  currentValue: string;
  previewImageUrl?: string;
}

export interface CollectFlaggedReviewsOptions {
  reviewsOnly?: boolean;
  includeLengthWarnings?: boolean;
  includeDrafts?: boolean;
}

export function collectFlaggedReviewTargets(
  articles: Article[],
  options: CollectFlaggedReviewsOptions = {}
): {
  targets: FlaggedReviewTarget[];
  flaggedArticleIds: Set<string>;
  counts: {
    articles: number;
    metaMissing: number;
    metaLength: number;
    featuredAlt: number;
    inlineAlt: number;
  };
} {
  const {
    reviewsOnly = true,
    includeLengthWarnings = true,
    includeDrafts = false,
  } = options;

  const targets: FlaggedReviewTarget[] = [];
  const flaggedArticleIds = new Set<string>();
  let metaMissing = 0;
  let metaLength = 0;
  let featuredAlt = 0;
  let inlineAlt = 0;

  for (const art of articles) {
    if (!includeDrafts && art.status !== 'published') continue;
    if (reviewsOnly && !isProductReviewArticle(art)) continue;

    const label = art.title || art.slug || art.id;
    const plainBody = stripHtmlForContext(art.content || '');
    const contextSummary = [
      art.productName ? `Product: ${art.productName}.` : '',
      art.shortDescription,
      art.summary,
      art.productOverview,
      art.finalVerdict,
      plainBody,
    ]
      .filter((s): s is string => Boolean(s && s.trim()))
      .join(' ')
      .slice(0, 850);

    const rawMeta = (art.metaDescription || '').trim();
    if (!art.noIndex) {
      if (!rawMeta) {
        targets.push({
          id: `article:${art.id}:meta-desc`,
          kind: 'meta_description',
          field: 'article_meta_description',
          entityType: 'article',
          entityId: art.id,
          entityLabel: label,
          title: art.seoTitle || label,
          context:
            contextSummary ||
            `Product review article in category ${art.categorySlug || 'lifestyle'} on SoftLifePicks.`,
          article: art,
          reason: 'missing_meta',
          currentValue: '',
          previewImageUrl: (art.featuredImage || '').trim() || undefined,
        });
        flaggedArticleIds.add(art.id);
        metaMissing += 1;
      } else if (includeLengthWarnings && rawMeta.length < 110) {
        targets.push({
          id: `article:${art.id}:meta-desc`,
          kind: 'meta_description',
          field: 'article_meta_description',
          entityType: 'article',
          entityId: art.id,
          entityLabel: label,
          title: art.seoTitle || label,
          context:
            contextSummary ||
            `Current meta description (${rawMeta.length} chars): "${rawMeta}".`,
          article: art,
          reason: 'short_meta',
          currentValue: rawMeta,
          previewImageUrl: (art.featuredImage || '').trim() || undefined,
        });
        flaggedArticleIds.add(art.id);
        metaLength += 1;
      } else if (includeLengthWarnings && rawMeta.length > 160) {
        targets.push({
          id: `article:${art.id}:meta-desc`,
          kind: 'meta_description',
          field: 'article_meta_description',
          entityType: 'article',
          entityId: art.id,
          entityLabel: label,
          title: art.seoTitle || label,
          context:
            contextSummary ||
            `Current meta description (${rawMeta.length} chars): "${rawMeta}".`,
          article: art,
          reason: 'long_meta',
          currentValue: rawMeta,
          previewImageUrl: (art.featuredImage || '').trim() || undefined,
        });
        flaggedArticleIds.add(art.id);
        metaLength += 1;
      }
    }

    const explicitFeaturedAlt = (art.featuredImageAlt || '').trim();
    const featuredSrc = (art.featuredImage || '').trim();
    if (featuredSrc && !explicitFeaturedAlt) {
      targets.push({
        id: `article:${art.id}:featured-alt`,
        kind: 'alt_text',
        field: 'article_featured_alt',
        entityType: 'article',
        entityId: art.id,
        entityLabel: label,
        title: art.productName ? `${art.productName} — ${label}` : label,
        context: (art.shortDescription || art.summary || plainBody).slice(0, 420),
        imageHint: extractImageFilenameHint(featuredSrc),
        article: art,
        reason: 'missing_featured_alt',
        currentValue: '',
        previewImageUrl: featuredSrc,
      });
      flaggedArticleIds.add(art.id);
      featuredAlt += 1;
    }

    if ((art.content || '').trim() && typeof DOMParser !== 'undefined') {
      const doc = new DOMParser().parseFromString(art.content || '', 'text/html');
      const imgs = Array.from(doc.querySelectorAll('img'));
      imgs.forEach((img, idx) => {
        const src = (img.getAttribute('src') || '').trim();
        const alt = (img.getAttribute('alt') || '').trim();
        if (!src || alt) return;
        const nearbyText = (img.closest('figure,p,div')?.textContent || '')
          .replace(/\s+/g, ' ')
          .trim();
        targets.push({
          id: `article:${art.id}:inline-alt:${idx}`,
          kind: 'alt_text',
          field: 'article_inline_alt',
          entityType: 'article',
          entityId: art.id,
          entityLabel: `${label} (inline #${idx + 1})`,
          title: art.productName ? `${art.productName} — ${label}` : label,
          context: (nearbyText || art.shortDescription || plainBody).slice(0, 360),
          imageHint: extractImageFilenameHint(src),
          inlineImgIndex: idx,
          inlineImgSrc: src,
          article: art,
          reason: 'missing_inline_alt',
          currentValue: '',
          previewImageUrl: src,
        });
        flaggedArticleIds.add(art.id);
        inlineAlt += 1;
      });
    }
  }

  return {
    targets,
    flaggedArticleIds,
    counts: {
      articles: flaggedArticleIds.size,
      metaMissing,
      metaLength,
      featuredAlt,
      inlineAlt,
    },
  };
}

