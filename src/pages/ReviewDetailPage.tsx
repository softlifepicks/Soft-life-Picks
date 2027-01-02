import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Bookmark, Check, Link2, Maximize2, MessageCircle, Star, Store } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useSiteData } from '../context/SiteDataContext';
import { useWishlist } from '../context/WishlistContext';
import { useAds } from '../context/AdContext';
import { AdSlot } from '../components/ads/AdSlot';
import { fetchArticleBySlugForAdmin, recordArticleView, trackAffiliateClick } from '../lib/cmsService';
import {
  applySeoMeta,
  buildArticleFaqs,
  buildFaqPageSchema,
  formatReadingDurationIso,
  getArticleUrl,
  getReadingTimeMinutes,
  getReadingTimeStats,
  isSafeHttpUrl,
  resolveAbsoluteUrl,
  resolveFeaturedImageAlt,
  slugify,
} from '../lib/seo';
import { sanitizeEditorialHtml } from '../lib/sanitizeHtml';
import { isProductReviewArticle } from '../lib/articleKind';
import {
  buildPublicAuthorsDirectory,
  getAuthorProfileUrl,
  resolveArticleDirectoryAuthor,
} from '../lib/authors';
import {
  HIGHLIGHTS_CHANGED_EVENT,
  addHighlight,
  clearArticleHighlights,
  getHighlightsForArticle,
  removeHighlight,
  updateHighlight,
  type HighlightColor,
  type SavedPassage,
  type SavedPassagePatch,
} from '../lib/passageHighlights';
import type { Article, FaqItem } from '../types/cms';
import {
  READING_PACE_CHANGED_EVENT,
  READING_PACE_OPTIONS,
  calculateReadingMinutes,
  formatRemainingLabel,
  loadReadingPace,
  saveReadingPace,
  type ReadingPaceId,
} from '../lib/readingPace';
import { PublicLayout } from '../components/PublicLayout';
import {
  ReadingProgressBar,
  type ReadingProgressState,
} from '../components/ReadingProgressBar';
import { ReadingTimeBadge } from '../components/ReadingTimeBadge';
import { ReviewFaqAccordion } from '../components/ReviewFaqAccordion';
import { ReviewStickyBuyBar } from '../components/ReviewStickyBuyBar';
import { EditorialImage } from '../components/EditorialImage';
import { AffiliateButton } from '../components/AffiliateButton';
import { AuthorBioBox } from '../components/AuthorBioBox';
import { YouMayAlsoLikeSection } from '../components/YouMayAlsoLikeSection';
import {
  RelatedBlogGuidesSection,
  selectRelatedBlogGuides,
} from '../components/RelatedBlogGuidesSection';
import { ProductCard } from '../components/ProductCard';
import { NewsletterSection } from '../components/NewsletterSection';
import type { QaSummarySnapshot } from '../components/ArticleCommentsSection';
import {
  ArticleHighlighterOverlay,
  SavedPassagesRailCard,
} from '../components/ArticleHighlighter';
import type { CitationHighlightContext } from '../lib/highlightCitation';

const ArticleCommentsSection = lazy(() =>
  import('../components/ArticleCommentsSection').then((m) => ({
    default: m.ArticleCommentsSection,
  }))
);
const HighlightCitationModal = lazy(() =>
  import('../components/HighlightCitationModal').then((m) => ({
    default: m.HighlightCitationModal,
  }))
);
const ReaderModeOverlay = lazy(() =>
  import('../components/ReaderModeOverlay').then((m) => ({
    default: m.ReaderModeOverlay,
  }))
);

const CATEGORY_LABELS: Record<string, string> = {
  beauty: 'Beauty',
  fashion: 'Fashion',
  'home-decor': 'Home Decor',
};

function formatDateIso(val: unknown): string {
  if (!val) return '';
  if (typeof val === 'string') return val.slice(0, 10);
  if (typeof val === 'object' && typeof (val as { toDate?: () => Date }).toDate === 'function') {
    return (val as { toDate: () => Date }).toDate().toISOString().slice(0, 10);
  }
  return '';
}

function formatSlugLabel(slug?: string): string {
  if (!slug) return '';
  return slug
    .split('-')
    .map((part) => (part ? part.charAt(0).toUpperCase() + part.slice(1) : ''))
    .join(' ');
}

function splitEditorialHtmlForMidAd(html: string): { before: string; after: string } {
  if (!html || typeof DOMParser === 'undefined') {
    return { before: html, after: '' };
  }
  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(html, 'text/html');
    const nodes = Array.from(doc.body.childNodes).filter(
      (n) => n.nodeType === 1 || (n.nodeType === 3 && (n.textContent || '').trim().length > 0)
    );
    const elementCount = nodes.filter((n) => n.nodeType === 1).length;
    if (elementCount < 4) {
      return { before: html, after: '' };
    }
    const isHeading = (node: Node | undefined) =>
      Boolean(node && node.nodeType === 1 && /^H[1-6]$/i.test((node as Element).tagName));

    let splitIdx = Math.floor(nodes.length / 2);
    // Avoid stranding a heading directly above the ad without its paragraph.
    while (splitIdx > 1 && isHeading(nodes[splitIdx - 1])) {
      splitIdx -= 1;
    }
    if (splitIdx < 2 || splitIdx >= nodes.length - 1) {
      return { before: html, after: '' };
    }

    const escapeText = (value: string) =>
      value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const serializeNode = (node: Node) =>
      node.nodeType === 1
        ? (node as Element).outerHTML
        : `<p>${escapeText(node.textContent || '')}</p>`;

    const before = nodes.slice(0, splitIdx).map(serializeNode).join('');
    const after = nodes.slice(splitIdx).map(serializeNode).join('');

    if (!before.trim() || !after.trim()) {
      return { before: html, after: '' };
    }
    return { before, after };
  } catch {
    return { before: html, after: '' };
  }
}

export function ReviewDetailPage() {
  const { slug } = useParams<{
    categorySlug?: string;
    subcategorySlug?: string;
    slug: string;
  }>();
  const { isAuthorizedTeamMember } = useAuth();
  const { articles, products, categories, publicAuthors, globalSettings } = useSiteData();
  const { device } = useAds();
  const {
    isSaved,
    isProductSaved,
    toggleWishlist,
    toggleProductWishlist,
    trackRecentlyViewedArticle,
    openDrawer,
  } = useWishlist();
  const [activePhotoIdx, setActivePhotoIdx] = useState(0);
  const [draftPreviewArticle, setDraftPreviewArticle] = useState<Article | null>(null);
  const [loadingDraft, setLoadingDraft] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [highlights, setHighlights] = useState<SavedPassage[]>([]);
  const [citationHighlight, setCitationHighlight] = useState<SavedPassage | null>(null);
  const [readingPace, setReadingPace] = useState<ReadingPaceId>(() => loadReadingPace());
  const [readingProgress, setReadingProgress] = useState<ReadingProgressState>({
    ratio: 0,
    percent: 0,
    activeSectionId: null,
  });
  const [qaSummary, setQaSummary] = useState<QaSummarySnapshot | null>(null);
  const [readerModeOpen, setReaderModeOpen] = useState(false);
  const articleRef = useRef<HTMLElement>(null);
  const showcaseRef = useRef<HTMLElement>(null);
  const readerModeButtonRef = useRef<HTMLButtonElement>(null);

  const handleCloseReaderMode = useCallback(() => {
    setReaderModeOpen(false);
    window.requestAnimationFrame(() => {
      readerModeButtonRef.current?.focus({ preventScroll: true });
    });
  }, []);

  useEffect(() => {
    const syncPace = () => setReadingPace(loadReadingPace());
    syncPace();
    window.addEventListener(READING_PACE_CHANGED_EVENT, syncPace);
    window.addEventListener('storage', syncPace);
    return () => {
      window.removeEventListener(READING_PACE_CHANGED_EVENT, syncPace);
      window.removeEventListener('storage', syncPace);
    };
  }, []);

  useEffect(() => {
    setReadingProgress({ ratio: 0, percent: 0, activeSectionId: null });
    setQaSummary(null);
    setReaderModeOpen(false);
  }, [slug]);

  const publishedArticle = articles.find((a) => a.slug === slug);

  useEffect(() => {
    let active = true;
    if (!publishedArticle && slug && isAuthorizedTeamMember) {
      setLoadingDraft(true);
      fetchArticleBySlugForAdmin(slug)
        .then((found) => {
          if (active) setDraftPreviewArticle(found);
        })
        .finally(() => {
          if (active) setLoadingDraft(false);
        });
    } else {
      setDraftPreviewArticle(null);
      setLoadingDraft(false);
    }
    return () => {
      active = false;
    };
  }, [publishedArticle, slug, isAuthorizedTeamMember]);

  const article = publishedArticle || draftPreviewArticle || undefined;

  useEffect(() => {
    if (!article) {
      setHighlights([]);
      return;
    }
    const sync = () => setHighlights(getHighlightsForArticle(article.id, article.slug));
    sync();
    window.addEventListener(HIGHLIGHTS_CHANGED_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(HIGHLIGHTS_CHANGED_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, [article?.id, article?.slug]);

  const handleAddHighlight = useCallback(
    (input: {
      text: string;
      color: HighlightColor;
      bookmarked?: boolean;
      sectionId?: string;
      sectionLabel?: string;
    }) => {
      if (!article) return;
      const next = addHighlight({
        articleId: article.id,
        articleSlug: article.slug,
        articleTitle: article.title,
        ...input,
      });
      setHighlights(next);
    },
    [article]
  );

  const handleUpdateHighlight = useCallback(
    (id: string, patch: SavedPassagePatch) => {
      if (!article) return;
      setHighlights(updateHighlight(id, article.id, article.slug, patch));
    },
    [article]
  );

  const handleRemoveHighlight = useCallback(
    (id: string) => {
      if (!article) return;
      setHighlights(removeHighlight(id, article.id, article.slug));
    },
    [article]
  );

  const handleClearHighlights = useCallback(() => {
    if (!article) return;
    setHighlights(clearArticleHighlights(article.id, article.slug));
  }, [article]);

  const linkedProduct = article
    ? products.find((p) => p.id === article.productId || p.relatedArticleSlug === article.slug)
    : undefined;

  const categoryObj = article
    ? categories.find((c) => c.slug === article.categorySlug && !c.parentSlug)
    : undefined;
  const subcategoryObj =
    article && article.subcategorySlug
      ? categories.find(
          (c) => c.slug === article.subcategorySlug && c.parentSlug === article.categorySlug
        )
      : undefined;

  const categoryName =
    categoryObj?.name ||
    (article ? CATEGORY_LABELS[article.categorySlug] || formatSlugLabel(article.categorySlug) : '');
  const subcategoryName =
    subcategoryObj?.name || (article?.subcategorySlug ? formatSlugLabel(article.subcategorySlug) : '');

  const galleryImages = useMemo(() => {
    if (!article) return [];
    const raw = [
      article.featuredImage,
      linkedProduct?.image,
      ...(linkedProduct?.morePhotos || []),
    ].filter((u): u is string => Boolean(u && u.trim()));
    return Array.from(new Set(raw));
  }, [article, linkedProduct]);

  const effectiveFaqs = useMemo<FaqItem[]>(() => {
    if (!article) return [];
    return buildArticleFaqs({
      authoredFaqs: article.faqs,
      isReview: isProductReviewArticle(article),
      brandName: globalSettings.brandName,
      title: article.title,
      productName: article.productName || linkedProduct?.name,
      categoryName,
      shortDescription: article.shortDescription,
      whoShouldBuy: article.whoShouldBuy,
      finalVerdict: article.finalVerdict,
    });
  }, [article, linkedProduct?.name, categoryName, globalSettings.brandName]);

  useEffect(() => {
    setActivePhotoIdx(0);
  }, [slug]);

  // Session-deduped view tracking for published articles (skip drafts/previews)
  useEffect(() => {
    if (!publishedArticle) return;
    recordArticleView(publishedArticle);
    trackRecentlyViewedArticle(publishedArticle);
  }, [publishedArticle, trackRecentlyViewedArticle]);

  const authorsDirectory = useMemo(
    () => buildPublicAuthorsDirectory(publicAuthors, articles),
    [publicAuthors, articles]
  );

  const directoryAuthor = useMemo(() => {
    if (!article) return null;
    const matched = resolveArticleDirectoryAuthor(article, authorsDirectory);
    if (matched) return matched;
    const fallbackName = (article.authorName || '').trim() || 'SoftLifePicks Editorial';
    return {
      id: article.authorId || 'editorial-team',
      key: article.authorId || `name:${fallbackName.toLowerCase()}`,
      slug: slugify(fallbackName) || 'editorial-team',
      displayName: fallbackName,
      roleLabel: 'Editorial Contributor',
      location: '',
      expertise: '',
      bio:
        (article.authorBio || '').trim() ||
        'Testing everyday beauty, wardrobe, and serene home essentials with a calm, practical editorial eye.',
      avatarUrl: (article.authorAvatar || '').trim(),
      coverImageUrl: '',
      websiteUrl: '',
      socialInstagram: '',
      socialPinterest: '',
      socialLinkedin: '',
      articles: [article],
      blogCount: isProductReviewArticle(article) ? 0 : 1,
      reviewCount: isProductReviewArticle(article) ? 1 : 0,
      totalCount: 1,
      latestPublishedAt: article.publishedAt || '',
      categories: article.categorySlug ? [article.categorySlug] : [],
      isFromDirectory: false,
    };
  }, [article, authorsDirectory]);

  const authorProfileUrl = useMemo(() => {
    if (directoryAuthor) return `/authors/${encodeURIComponent(directoryAuthor.slug)}`;
    return getAuthorProfileUrl(article?.authorName || 'editorial-team', article?.authorId);
  }, [directoryAuthor, article?.authorName, article?.authorId]);

  const lastUpdatedDate = useMemo(() => {
    if (!article) return '';
    return formatDateIso(article.updatedAt) || article.publishedAt || '';
  }, [article]);

  // Previous / Next article navigation ordered by publishedAt within the same content type
  const { prevArticle, nextArticle } = useMemo(() => {
    if (!article) return { prevArticle: null, nextArticle: null };
    const currentIsReview = isProductReviewArticle(article);
    const sorted = articles
      .filter((a) => isProductReviewArticle(a) === currentIsReview)
      .sort((a, b) => (b.publishedAt || '').localeCompare(a.publishedAt || ''));
    const idx = sorted.findIndex((a) => a.id === article.id || a.slug === article.slug);
    if (idx === -1) return { prevArticle: null, nextArticle: null };
    return {
      prevArticle: idx > 0 ? sorted[idx - 1] : null,
      nextArticle: idx < sorted.length - 1 ? sorted[idx + 1] : null,
    };
  }, [article, articles]);

  // Additional catalog product recommendations
  const relatedProducts = useMemo(() => {
    if (!article) return [];
    return products
      .filter((p) => {
        if (linkedProduct && p.id === linkedProduct.id) return false;
        return p.categorySlug === article.categorySlug;
      })
      .sort((a, b) => {
        const aSub = article.subcategorySlug && a.subcategorySlug === article.subcategorySlug ? 1 : 0;
        const bSub = article.subcategorySlug && b.subcategorySlug === article.subcategorySlug ? 1 : 0;
        return bSub - aSub;
      })
      .slice(0, 3);
  }, [article, products, linkedProduct]);

  // Curated editorial blog guides paired with product review pages
  const relatedBlogGuides = useMemo(() => {
    if (!article || !isProductReviewArticle(article)) {
      return { guides: [] as Article[], hasDirectCategoryMatch: false };
    }
    return selectRelatedBlogGuides(article, articles, {
      productName: linkedProduct?.name,
      brandName: linkedProduct?.brand,
      maxItems: 3,
    });
  }, [article, articles, linkedProduct?.name, linkedProduct?.brand]);

  useEffect(() => {
    if (!article) return;
    const articlePath = getArticleUrl(article);
    const canonical = article.canonicalUrl || `${window.location.origin}${articlePath}`;

    const breadcrumbItems: Array<Record<string, unknown>> = [
      { '@type': 'ListItem', position: 1, name: 'Home', item: window.location.origin },
      {
        '@type': 'ListItem',
        position: 2,
        name: categoryName || article.categorySlug,
        item: `${window.location.origin}/${article.categorySlug}`,
      },
    ];

    if (article.subcategorySlug) {
      breadcrumbItems.push({
        '@type': 'ListItem',
        position: 3,
        name: subcategoryName || article.subcategorySlug,
        item: `${window.location.origin}/${article.categorySlug}/${article.subcategorySlug}`,
      });
    }

    breadcrumbItems.push({
      '@type': 'ListItem',
      position: breadcrumbItems.length + 1,
      name: article.title,
      item: canonical,
    });

    const origin = window.location.origin;
    const organizationId = `${origin}/#organization`;
    const articleId = `${canonical}#article`;
    const breadcrumbId = `${canonical}#breadcrumb`;
    const hasAuthoredFaqs = Boolean(
      article.faqs?.some((f) => (f.question || '').trim() && (f.answer || '').trim())
    );
    const faqSchema = hasAuthoredFaqs ? buildFaqPageSchema(effectiveFaqs, canonical) : null;

    const readingStats = getReadingTimeStats(article);
    const resolvedOgImage = resolveAbsoluteUrl(
      article.ogImage || article.featuredImage || globalSettings.seoOgImage,
      origin
    );
    const isReviewArticle = isProductReviewArticle(article);
    const ratingVal = Number(article.productRating || linkedProduct?.rating || 0);
    const reviewPros = (article.pros && article.pros.length > 0 ? article.pros : linkedProduct?.pros) || [];
    const reviewCons = (article.cons && article.cons.length > 0 ? article.cons : linkedProduct?.cons) || [];
    const publisherLogoUrl = resolveAbsoluteUrl(globalSettings.logoUrl, origin);

    const organizationNode: Record<string, unknown> = {
      '@type': 'Organization',
      '@id': organizationId,
      name: globalSettings.brandName,
      url: origin,
      ...(publisherLogoUrl
        ? {
            logo: {
              '@type': 'ImageObject',
              url: publisherLogoUrl,
            },
          }
        : {}),
    };
    const authorSchema: Record<string, unknown> = {
      '@type': 'Person',
      '@id': `${origin}${authorProfileUrl}#person`,
      name: directoryAuthor?.displayName || article.authorName,
      url: `${origin}${authorProfileUrl}`,
    };

    const graphNodes: Array<Record<string, unknown>> = [
      organizationNode,
      {
        '@type': ['Article', 'BlogPosting'],
        '@id': articleId,
        headline: article.seoTitle || article.title,
        description: article.metaDescription || article.shortDescription,
        ...(resolvedOgImage ? { image: resolvedOgImage } : {}),
        url: canonical,
        inLanguage: 'en-US',
        datePublished: article.publishedAt || lastUpdatedDate,
        dateModified: lastUpdatedDate || article.publishedAt,
        wordCount: readingStats.wordCount,
        timeRequired: formatReadingDurationIso(readingStats.minutes),
        mainEntityOfPage: { '@type': 'WebPage', '@id': canonical },
        author: authorSchema,
        publisher: { '@id': organizationId },
        articleSection: categoryName,
        keywords: (article.tags || []).join(', '),
      },
      ...(isReviewArticle && ratingVal > 0
        ? [
            {
              '@type': 'Product',
              '@id': `${canonical}#product`,
              name: article.productName || linkedProduct?.name || article.title,
              description: article.shortDescription || linkedProduct?.description,
              image: resolvedOgImage || resolveAbsoluteUrl(linkedProduct?.image, origin) || undefined,
              ...(linkedProduct?.brand
                ? {
                    brand: {
                      '@type': 'Brand',
                      name: linkedProduct.brand,
                    },
                  }
                : {}),
              review: {
                '@type': 'Review',
                '@id': `${canonical}#review`,
                name: article.seoTitle || article.title,
                reviewBody: article.finalVerdict || article.metaDescription || article.shortDescription,
                datePublished: article.publishedAt || lastUpdatedDate,
                dateModified: lastUpdatedDate || article.publishedAt,
                author: authorSchema,
                publisher: { '@id': organizationId },
                url: canonical,
                reviewRating: {
                  '@type': 'Rating',
                  ratingValue: Number(ratingVal.toFixed(1)),
                  bestRating: 5,
                  worstRating: 1,
                },
                ...(reviewPros.length > 0
                  ? {
                      positiveNotes: {
                        '@type': 'ItemList',
                        itemListElement: reviewPros.map((note, idx) => ({
                          '@type': 'ListItem',
                          position: idx + 1,
                          name: note,
                        })),
                      },
                    }
                  : {}),
                ...(reviewCons.length > 0
                  ? {
                      negativeNotes: {
                        '@type': 'ItemList',
                        itemListElement: reviewCons.map((note, idx) => ({
                          '@type': 'ListItem',
                          position: idx + 1,
                          name: note,
                        })),
                      },
                    }
                  : {}),
              },
            },
          ]
        : []),
      {
        '@type': 'BreadcrumbList',
        '@id': breadcrumbId,
        itemListElement: breadcrumbItems,
      },
      ...(faqSchema ? [faqSchema] : []),
    ];

    applySeoMeta({
      title: article.seoTitle || `${article.title} – ${globalSettings.brandName}`,
      description: article.metaDescription || article.shortDescription,
      canonicalUrl: canonical,
      ogImage: resolvedOgImage || undefined,
      ogType: 'article',
      noIndex:
        Boolean(article.noIndex) ||
        article.status !== 'published' ||
        !globalSettings.robotsAllowIndexing,
      siteName: globalSettings.brandName,
      publishedTime: article.publishedAt,
      modifiedTime: lastUpdatedDate,
      authorName: directoryAuthor?.displayName || article.authorName,
      section: categoryName,
      tags: article.tags,
      pinterestRichPin: true,
      googleSiteVerification: globalSettings.googleSiteVerification,
      structuredData: {
        '@context': 'https://schema.org',
        '@graph': graphNodes,
      },
    });
  }, [
    article,
    categoryName,
    subcategoryName,
    authorProfileUrl,
    directoryAuthor?.displayName,
    linkedProduct,
    globalSettings.brandName,
    globalSettings.logoUrl,
    globalSettings.seoOgImage,
    globalSettings.robotsAllowIndexing,
    globalSettings.googleSiteVerification,
    effectiveFaqs,
    lastUpdatedDate,
  ]);

  const rawSafeHtml = useMemo(
    () => sanitizeEditorialHtml(article?.content || ''),
    [article?.content]
  );

  // Assign anchor IDs to H2/H3 headings, keeping only H2 titles in the Table of Contents
  const { processedContentHtml, contentHeadings } = useMemo(() => {
    if (!rawSafeHtml || typeof DOMParser === 'undefined') {
      return {
        processedContentHtml: rawSafeHtml,
        contentHeadings: [] as Array<{ id: string; label: string; level: 2 | 3 }>,
      };
    }
    const doc = new DOMParser().parseFromString(rawSafeHtml, 'text/html');
    const headingNodes = Array.from(doc.querySelectorAll('h2, h3'));
    const headings: Array<{ id: string; label: string; level: 2 | 3 }> = [];
    const seenIds = new Set<string>();
    headingNodes.forEach((node, idx) => {
      const label = (node.textContent || '').trim();
      if (!label) return;
      const level = node.tagName === 'H3' ? 3 : 2;
      let id = slugify(label) || `section-${idx + 1}`;
      if (seenIds.has(id)) {
        id = `${id}-${idx + 1}`;
      }
      seenIds.add(id);
      node.setAttribute('id', id);
      if (level === 2) {
        headings.push({ id, label, level });
      }
    });
    // Ensure lazy loading, async decoding, and non-empty alt text on in-article images
    const fallbackAlt = (article?.title || 'Editorial photo').trim();
    doc.querySelectorAll('img').forEach((img) => {
      if (!img.getAttribute('loading')) {
        img.setAttribute('loading', 'lazy');
      }
      if (!img.getAttribute('decoding')) {
        img.setAttribute('decoding', 'async');
      }
      if (!(img.getAttribute('alt') || '').trim()) {
        img.setAttribute('alt', fallbackAlt);
      }
    });
    return {
      processedContentHtml: doc.body.innerHTML,
      contentHeadings: headings,
    };
  }, [rawSafeHtml, article?.title]);

  const handleProgressChange = useCallback((next: ReadingProgressState) => {
    setReadingProgress((prev) =>
      prev.percent === next.percent &&
      prev.activeSectionId === next.activeSectionId &&
      Math.abs(prev.ratio - next.ratio) < 0.001
        ? prev
        : next
    );
  }, []);

  const handleQaSummaryChange = useCallback((next: QaSummarySnapshot) => {
    setQaSummary((prev) =>
      prev &&
      prev.totalQuestions === next.totalQuestions &&
      prev.answeredQuestions === next.answeredQuestions &&
      prev.ratedCount === next.ratedCount &&
      prev.avgRating === next.avgRating &&
      prev.helpfulPct === next.helpfulPct
        ? prev
        : next
    );
  }, []);

  const tocItems = useMemo<Array<{ id: string; label: string; level?: 2 | 3 }>>(() => {
    if (!article) return [];
    return [
      article.productOverview ? { id: 'overview', label: 'Product Overview', level: 2 } : null,
      article.designQuality ? { id: 'design', label: 'Design & Quality', level: 2 } : null,
      article.performanceExperience
        ? { id: 'performance', label: 'Performance & Experience', level: 2 }
        : null,
      ...contentHeadings,
      article.whoShouldBuy || article.whoMightSkip
        ? { id: 'fit', label: 'Who Should Buy or Skip', level: 2 }
        : null,
      article.finalVerdict ? { id: 'verdict', label: 'Final Verdict', level: 2 } : null,
      effectiveFaqs.length > 0
        ? { id: 'faqs', label: 'Frequently Asked Questions', level: 2 }
        : null,
      { id: 'comments', label: 'Reader Q&A & Thoughts', level: 2 },
    ].filter(Boolean) as Array<{ id: string; label: string; level?: 2 | 3 }>;
  }, [article, contentHeadings, effectiveFaqs.length]);

  const contentParts = useMemo(
    () => splitEditorialHtmlForMidAd(processedContentHtml),
    [processedContentHtml]
  );

  if (!article) {
    if (loadingDraft) {
      return (
        <PublicLayout>
          <div className="max-w-3xl mx-auto px-5 py-24 text-center text-sm text-[#6B645E]">
            Loading review preview...
          </div>
        </PublicLayout>
      );
    }
    return (
      <PublicLayout>
        <div className="max-w-3xl mx-auto px-5 py-24 text-center">
          <h1 className="font-serif text-4xl font-semibold text-[#34312F] mb-3">
            Article Not Found
          </h1>
          <p className="text-sm text-[#5E5751] mb-8">
            This editorial story or review may have been moved or unpublished.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <Link
              to="/reviews"
              className="px-6 py-3 bg-[#A56572] hover:bg-[#925562] text-white text-sm font-medium rounded-full transition-colors"
            >
              Browse Reviews
            </Link>
            <Link
              to="/blog"
              className="px-6 py-3 bg-[#FFFDFA] border border-[#DFD5CA] hover:border-[#A56572] text-[#34312F] text-sm font-medium rounded-full transition-colors"
            >
              Visit Blog
            </Link>
          </div>
        </div>
      </PublicLayout>
    );
  }

  const isReview = isProductReviewArticle(article);
  const articleSubcategoryKey = article.categorySlug
    ? article.subcategorySlug
      ? `${article.categorySlug}/${article.subcategorySlug}`
      : article.categorySlug
    : undefined;
  const amazonUrl = article.amazonUrl || linkedProduct?.amazonUrl || '';
  const affiliateLinkId = article.affiliateLinkId || linkedProduct?.affiliateLinkId;
  const effectivePros =
    article.pros && article.pros.length > 0 ? article.pros : linkedProduct?.pros || [];

  const activeMainImage =
    galleryImages[activePhotoIdx] || galleryImages[0] || article.featuredImage;
  const productDisplayName = article.productName || linkedProduct?.name || article.title;
  const brandName = linkedProduct?.brand;
  const brandStorefrontUrl = linkedProduct?.brandStorefrontUrl;

  const safeContentHtml = processedContentHtml;
  const readingStats = getReadingTimeStats(article);
  const pacedReadingMinutes = calculateReadingMinutes(readingStats.wordCount, readingPace);
  const majorSectionCount = tocItems.filter((item) => item.level !== 3).length;
  const activeTocIndex = tocItems.findIndex((item) => item.id === readingProgress.activeSectionId);
  const remainingLabel = formatRemainingLabel(pacedReadingMinutes, readingProgress.ratio);

  const handleRailProgressScrub = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const targetRatio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const el = articleRef.current;
    const docMax = Math.max(document.documentElement.scrollHeight - window.innerHeight, 0);
    let maxScroll = docMax;
    if (el) {
      const articleBottom = window.scrollY + el.getBoundingClientRect().bottom;
      const articleEnd = articleBottom - window.innerHeight;
      if (articleEnd > 0) maxScroll = docMax > 0 ? Math.min(articleEnd, docMax) : articleEnd;
    }
    window.scrollTo({
      top: Math.max(0, Math.round(maxScroll * targetRatio)),
      behavior: 'smooth',
    });
  };

  const tocCard = (
    <div className="bg-white border border-[#EAE1D8] rounded-2xl p-6 space-y-4">
      {/* Mindful Reading Progress Tracker */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="font-serif text-xl font-semibold text-[#34312F]">
            {tocItems.length > 0
              ? isReview
                ? 'In This Review'
                : 'In This Article'
              : 'Reading Progress'}
          </span>
          <span className="text-[11px] font-medium text-[#A56572] tabular-nums whitespace-nowrap">
            {readingProgress.ratio >= 0.985
              ? 'Finished'
              : `${readingProgress.percent}% · ${remainingLabel}`}
          </span>
        </div>

        {/* Clickable Inline Progress Bar */}
        <div
          role="button"
          tabIndex={0}
          onClick={handleRailProgressScrub}
          onKeyDown={(e) => {
            if (e.key === 'ArrowRight') {
              e.preventDefault();
              window.scrollBy({ top: 320, behavior: 'smooth' });
            } else if (e.key === 'ArrowLeft') {
              e.preventDefault();
              window.scrollBy({ top: -320, behavior: 'smooth' });
            }
          }}
          title="Click along the bar to jump through this article"
          aria-label={`Reading progress bar: ${readingProgress.percent}% complete. Click to jump to a position.`}
          className="py-1.5 cursor-pointer group"
        >
          <div className="h-1.5 group-hover:h-2 w-full rounded-full bg-[#EFE8E1] overflow-hidden transition-all duration-150">
            <div
              style={{ transform: `scaleX(${readingProgress.ratio})` }}
              className={`h-full w-full origin-left rounded-full transition-transform duration-150 ${
                readingProgress.ratio >= 0.985
                  ? 'bg-[#56845F]'
                  : 'bg-gradient-to-r from-[#A56572] via-[#D4958A] to-[#C9A98F]'
              }`}
            />
          </div>
        </div>

        {/* Quiet Pace Selector */}
        <div className="flex items-center justify-between gap-2 text-[11px] text-[#7B736C]">
          <span className="tabular-nums">
            {pacedReadingMinutes} min read
            {readingStats.wordCount > 0
              ? ` · ${readingStats.wordCount.toLocaleString()} words`
              : ''}
          </span>
          <div
            className="inline-flex items-center gap-0.5 p-0.5 rounded-full bg-[#F8F4F0] border border-[#EFE8E1]"
            role="group"
            aria-label="Adjust reading pace"
          >
            {READING_PACE_OPTIONS.map((option) => {
              const active = readingPace === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setReadingPace(option.id);
                    saveReadingPace(option.id);
                  }}
                  title={`${option.label} (${option.wpm} wpm)`}
                  className={`px-2 py-0.5 rounded-full text-[10px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#FFFDFA] text-[#34312F] shadow-xs'
                      : 'text-[#6B645E] hover:text-[#34312F]'
                  }`}
                >
                  {option.shortLabel}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {tocItems.length > 0 && (
        <nav
          aria-label="Table of contents"
          className="pt-3 border-t border-[#EFE8E1]"
        >
          <ol className="space-y-1.5 text-sm text-[#5E5751]">
            {tocItems.map((item, idx) => {
              const sectionNumber =
                item.level === 3
                  ? null
                  : tocItems.slice(0, idx + 1).filter((entry) => entry.level !== 3).length;
              const isActive = item.id === readingProgress.activeSectionId;
              const isPassed =
                activeTocIndex >= 0
                  ? idx < activeTocIndex
                  : readingProgress.ratio >= 0.985;
              return (
                <li key={item.id} className={item.level === 3 ? 'pl-5 text-xs' : ''}>
                  <a
                    href={`#${item.id}`}
                    aria-current={isActive ? 'location' : undefined}
                    className={`flex items-center justify-between gap-2 px-2 py-1 -mx-2 rounded-lg transition-colors ${
                      isActive
                        ? 'bg-[#F4E8E5]/75 text-[#7D4652] font-medium'
                        : 'hover:text-[#A56572] hover:bg-[#FAF7F4]'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <span
                        className={`text-xs tabular-nums font-medium shrink-0 ${
                          isPassed ? 'text-[#56845F]' : 'text-[#A56572]'
                        }`}
                      >
                        {sectionNumber === null
                          ? '·'
                          : `${String(sectionNumber).padStart(2, '0')}.`}
                      </span>
                      <span className="leading-snug truncate">{item.label}</span>
                    </span>
                    {isPassed && (
                      <Check
                        className="w-3 h-3 text-[#56845F] shrink-0"
                        strokeWidth={2.2}
                        aria-hidden="true"
                      />
                    )}
                  </a>
                </li>
              );
            })}
          </ol>
        </nav>
      )}
    </div>
  );

  const sidebarProductCard = amazonUrl ? (
    <div className="bg-[#F8F4F0] border border-[#E7DFD7] rounded-2xl p-6 space-y-4">
      <div className="flex items-start gap-3.5">
        <div className="w-16 h-16 rounded-xl overflow-hidden border border-[#E7DFD7] bg-white shrink-0">
          <EditorialImage
            src={linkedProduct?.image || article.featuredImage}
            alt={productDisplayName}
            fallbackTitle={productDisplayName}
            width={160}
            height={160}
            sizes="80px"
            className="w-full h-full object-cover"
          />
        </div>
        <div className="min-w-0">
          {brandName && (
            <p className="text-[11px] uppercase tracking-wider font-medium text-[#8C715B] mb-0.5">
              {isSafeHttpUrl(brandStorefrontUrl) ? (
                <a
                  href={brandStorefrontUrl}
                  target="_blank"
                  rel="noopener noreferrer sponsored nofollow"
                  onClick={() =>
                    trackAffiliateClick({
                      affiliateLinkId,
                      productId: linkedProduct?.id || article.productId,
                      productName: productDisplayName,
                      articleId: article.id,
                      articleSlug: article.slug,
                      source: 'review-sidebar-store',
                    })
                  }
                  className="underline underline-offset-2 hover:text-[#34312F]"
                >
                  {brandName}
                </a>
              ) : (
                brandName
              )}
            </p>
          )}
          <h3 className="font-serif text-lg font-semibold text-[#34312F] leading-snug line-clamp-2">
            {productDisplayName}
          </h3>
        </div>
      </div>

      <AffiliateButton
        url={amazonUrl}
        affiliateLinkId={affiliateLinkId}
        productId={linkedProduct?.id || article.productId}
        productName={productDisplayName}
        articleId={article.id}
        articleSlug={article.slug}
        source="review-sidebar"
        label="Visit Store"
        className="[&>a]:w-full"
      />
    </div>
  ) : null;

  const savedPassagesCard = (
    <SavedPassagesRailCard
      articleRef={articleRef}
      articleTitle={article.title}
      highlights={highlights}
      onUpdateHighlight={handleUpdateHighlight}
      onRemoveHighlight={handleRemoveHighlight}
      onShareHighlight={setCitationHighlight}
      onClearAll={handleClearHighlights}
    />
  );

  return (
    <PublicLayout>
      <ReadingProgressBar
        targetRef={articleRef}
        resetKey={article.slug}
        totalMinutes={pacedReadingMinutes}
        tocItems={tocItems}
        onProgressChange={handleProgressChange}
      />
      <div className="max-w-6xl mx-auto px-5 sm:px-8 pt-8 sm:pt-10 pb-10">
        {/* Full Nested Breadcrumb */}
        <nav
          aria-label="Breadcrumb"
          className="text-xs text-[#7B736C] mb-6 flex flex-wrap items-center gap-2"
        >
          <Link to="/" className="hover:text-[#34312F] transition-colors">
            Home
          </Link>
          <span aria-hidden="true">/</span>
          <Link to={`/${article.categorySlug}`} className="hover:text-[#34312F] transition-colors">
            {categoryName}
          </Link>
          {article.subcategorySlug && (
            <>
              <span aria-hidden="true">/</span>
              <Link
                to={`/${article.categorySlug}/${article.subcategorySlug}`}
                className="hover:text-[#34312F] transition-colors"
              >
                {subcategoryName}
              </Link>
            </>
          )}
          <span aria-hidden="true">/</span>
          <span className="text-[#34312F] font-medium truncate max-w-xs sm:max-w-lg">
            {article.title}
          </span>
        </nav>

        {/* Editorial Header */}
        <header className={`${isReview ? 'max-w-4xl' : 'lg:w-[calc((100%-1.25rem)*2/3)]'} mb-8`}>
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#7B736C] mb-3">
            <span className="uppercase tracking-widest font-medium text-[#A56572]">
              {categoryName}
              {subcategoryName ? ` · ${subcategoryName}` : ''}
            </span>
            {article.publishedAt && (
              <>
                <span aria-hidden="true">·</span>
                <time dateTime={article.publishedAt} className="tabular-nums">
                  Published {article.publishedAt.slice(0, 10)}
                </time>
              </>
            )}
            {lastUpdatedDate && lastUpdatedDate.slice(0, 10) !== (article.publishedAt || '').slice(0, 10) && (
              <>
                <span aria-hidden="true">·</span>
                <time dateTime={lastUpdatedDate} className="tabular-nums">
                  Updated {lastUpdatedDate.slice(0, 10)}
                </time>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span>
              By{' '}
              <Link
                to={authorProfileUrl}
                className="font-medium text-[#34312F] hover:text-[#A56572] underline underline-offset-4 decoration-[#DFD5CA] hover:decoration-[#A56572] transition-colors"
              >
                {directoryAuthor?.displayName || article.authorName}
              </Link>
            </span>
            <span aria-hidden="true">·</span>
            <ReadingTimeBadge
              article={article}
              showWordCount
              interactive
              progressRatio={readingProgress.ratio}
              sectionCount={majorSectionCount}
            />
            <span aria-hidden="true">·</span>
            <button
              ref={readerModeButtonRef}
              type="button"
              onClick={() => setReaderModeOpen(true)}
              aria-haspopup="dialog"
              aria-expanded={readerModeOpen}
              title="Open distraction-free full-screen reader mode"
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-[#EAE1D8] bg-[#FFFDFA] hover:border-[#A56572] text-[11px] font-medium text-[#5E5751] hover:text-[#A56572] transition-colors cursor-pointer whitespace-nowrap"
            >
              <Maximize2 className="w-3 h-3" strokeWidth={1.9} aria-hidden="true" />
              <span>Reader Mode</span>
            </button>
          </div>

          <h1 className="font-serif text-3xl sm:text-5xl font-semibold text-[#34312F] leading-[1.13] text-balance mb-4">
            {article.title}
          </h1>

          <p
            data-slp-highlightable="true"
            data-slp-section-label="Introduction"
            className="text-base sm:text-lg text-[#5E5751] leading-relaxed"
          >
            {article.shortDescription}
          </p>
        </header>

        {/* Product Showcase Buy Box (Reviews) vs. Editorial Hero Image (Blog Stories) */}
        {isReview ? (
        <section
          ref={showcaseRef}
          aria-label="Product showcase"
          className="bg-[#FFFDFA] border border-[#EAE1D6] rounded-3xl p-5 sm:p-8 matte-shadow-xs mb-5"
        >
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            {/* Left: Interactive Gallery */}
            <div className="lg:col-span-6 space-y-3">
              <div className="group aspect-[4/3] rounded-2xl overflow-hidden border border-[#EAE1D6] bg-[#F2EAE2]">
                <div key={activePhotoIdx} className="w-full h-full modal-backdrop-transition">
                  <EditorialImage
                    src={activeMainImage}
                    alt={resolveFeaturedImageAlt(article.featuredImageAlt, activeMainImage, productDisplayName)}
                    eager
                    fetchPriority="high"
                    width={800}
                    height={600}
                    sizes="(max-width: 1024px) 100vw, 540px"
                    fallbackTitle={productDisplayName}
                    className="w-full h-full object-cover matte-img-zoom"
                  />
                </div>
              </div>

              {galleryImages.length > 1 && (
                <div className="grid grid-cols-5 gap-2.5">
                  {galleryImages.map((photo, idx) => {
                    const isSelected = idx === activePhotoIdx;
                    return (
                      <button
                        key={`${photo}-${idx}`}
                        type="button"
                        onClick={() => setActivePhotoIdx(idx)}
                        aria-label={`View product image ${idx + 1}`}
                        aria-pressed={isSelected}
                        className={`aspect-square rounded-xl overflow-hidden border bg-[#F8F4F0] transition-all cursor-pointer ${
                          isSelected
                            ? 'border-[#A56572] ring-2 ring-[#A56572]/35'
                            : 'border-[#E7DFD7] hover:border-[#C9A98F]'
                        }`}
                      >
                        <EditorialImage
                          src={photo}
                          alt={`${productDisplayName} photo ${idx + 1}`}
                          width={160}
                          height={160}
                          sizes="96px"
                          className="w-full h-full object-cover"
                        />
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Right: Quick-Verdict & Buy Box */}
            <div className="lg:col-span-6 flex flex-col justify-between space-y-5">
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs uppercase tracking-widest font-medium text-[#8C715B] flex flex-wrap items-center gap-2.5">
                    {brandName ? (
                      isSafeHttpUrl(brandStorefrontUrl) ? (
                        <>
                          <span>{brandName}</span>
                          <span aria-hidden="true">·</span>
                          <a
                            href={brandStorefrontUrl}
                            target="_blank"
                            rel="noopener noreferrer sponsored nofollow"
                            onClick={() =>
                              trackAffiliateClick({
                                affiliateLinkId,
                                productId: linkedProduct?.id || article.productId,
                                productName: productDisplayName,
                                articleId: article.id,
                                articleSlug: article.slug,
                                source: 'review-showcase-store',
                              })
                            }
                            className="inline-flex items-center gap-1.5 text-[#A56572] hover:text-[#925562] underline underline-offset-4 transition-colors normal-case tracking-normal font-medium"
                          >
                            <Store className="w-3.5 h-3.5 shrink-0" strokeWidth={1.8} />
                            <span>Visit Store</span>
                          </a>
                        </>
                      ) : (
                        <span>{brandName}</span>
                      )
                    ) : (
                      <span>Editor&apos;s Pick</span>
                    )}
                  </div>
                </div>

                <h2 className="font-serif text-2xl sm:text-3xl font-semibold text-[#34312F] leading-snug">
                  {productDisplayName}
                </h2>

                {(() => {
                  const buyBoxDesc =
                    linkedProduct?.description &&
                    linkedProduct.description.trim() !== article.shortDescription.trim()
                      ? linkedProduct.description
                      : article.summary && article.summary.trim() !== article.shortDescription.trim()
                      ? article.summary
                      : '';
                  return buyBoxDesc ? (
                    <p
                      data-slp-highlightable="true"
                      data-slp-section-label="Quick Verdict"
                      className="text-sm sm:text-base text-[#5E5751] leading-relaxed"
                    >
                      {buyBoxDesc}
                    </p>
                  ) : null;
                })()}

                {effectivePros.length > 0 && (
                  <div className="pt-2 border-t border-[#EFE8E1]">
                    <p className="text-xs uppercase tracking-wider font-medium text-[#7B736C] mb-2.5">
                      Standout Highlights
                    </p>
                    <ul className="space-y-2 text-sm text-[#4A4643]">
                      {effectivePros.slice(0, 3).map((pro, idx) => (
                        <li key={idx} className="flex items-start gap-2.5">
                          <Check className="w-4 h-4 text-[#A56572] shrink-0 mt-0.5" strokeWidth={2} />
                          <span>{pro}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              <div className="pt-4 border-t border-[#EFE8E1] space-y-3">
                <div className="flex flex-wrap items-center gap-3">
                  {amazonUrl && (
                    <AffiliateButton
                      url={amazonUrl}
                      affiliateLinkId={affiliateLinkId}
                      productId={linkedProduct?.id || article.productId}
                      productName={productDisplayName}
                      articleId={article.id}
                      articleSlug={article.slug}
                      source="review-showcase"
                      label="Check price"
                    />
                  )}
                  {(() => {
                    const pickSaved = linkedProduct
                      ? isProductSaved(linkedProduct.id)
                      : isSaved(article.id) || isSaved(article.slug);
                    return (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            linkedProduct
                              ? toggleProductWishlist(linkedProduct)
                              : toggleWishlist(article)
                          }
                          aria-pressed={pickSaved}
                          className={`inline-flex items-center gap-2 px-5 py-3 rounded-full border text-sm font-medium transition-colors cursor-pointer ${
                            pickSaved
                              ? 'bg-[#F4E8E5] border-[#E2C9C2] text-[#7D4652] hover:bg-[#ECD9D4]'
                              : 'bg-[#FFFDFA] border-[#DFD5CA] text-[#34312F] hover:border-[#A56572] hover:text-[#A56572]'
                          }`}
                        >
                          <Bookmark
                            className={`w-4 h-4 ${pickSaved ? 'fill-current text-[#A56572]' : ''}`}
                            strokeWidth={1.75}
                          />
                          <span>{pickSaved ? 'Saved' : 'Save Pick'}</span>
                        </button>
                        {pickSaved && (
                          <button
                            type="button"
                            onClick={openDrawer}
                            className="text-xs font-medium text-[#A56572] hover:text-[#7D4652] underline underline-offset-4 transition-colors cursor-pointer"
                          >
                            View Wishlist
                          </button>
                        )}
                      </>
                    );
                  })()}
                </div>
                <a
                  href="#comments"
                  className="inline-flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#5E5751] hover:text-[#A56572] transition-colors"
                >
                  <span className="inline-flex items-center gap-1.5 font-medium text-[#34312F]">
                    <MessageCircle className="w-3.5 h-3.5 text-[#A56572]" strokeWidth={1.8} />
                    {qaSummary && qaSummary.answeredQuestions > 0
                      ? `${qaSummary.answeredQuestions} answered ${
                          qaSummary.answeredQuestions === 1 ? 'Q&A' : 'Q&As'
                        }`
                      : qaSummary && qaSummary.totalQuestions > 0
                      ? `${qaSummary.totalQuestions} reader ${
                          qaSummary.totalQuestions === 1 ? 'question' : 'questions'
                        }`
                      : 'Questions about fit, care, or value? Ask our editors'}
                  </span>
                  {qaSummary && qaSummary.ratedCount > 0 && (
                    <span className="inline-flex items-center gap-1 text-[#7B736C] tabular-nums">
                      <span aria-hidden="true">·</span>
                      <Star className="w-3 h-3 fill-[#A56572] text-[#A56572]" />
                      <span className="font-medium text-[#34312F]">
                        {qaSummary.avgRating.toFixed(1)}
                      </span>
                      <span>({qaSummary.ratedCount})</span>
                    </span>
                  )}
                  {qaSummary && qaSummary.helpfulPct !== null && (
                    <span className="text-[#7B736C] tabular-nums">
                      · {qaSummary.helpfulPct}% helpful
                    </span>
                  )}
                </a>
              </div>
            </div>
          </div>
        </section>
        ) : activeMainImage ? (
          <figure className="mb-12 lg:w-[calc((100%-1.25rem)*2/3)]">
            <div className="rounded-xl overflow-hidden border border-[#EAE1D6] bg-[#F2EAE2] matte-shadow-xs">
              <EditorialImage
                src={activeMainImage}
                alt={resolveFeaturedImageAlt(article.featuredImageAlt, activeMainImage, article.title)}
                eager
                fetchPriority="high"
                width={960}
                height={640}
                sizes="(max-width: 1024px) 100vw, 720px"
                fallbackTitle={article.title}
                className="w-full h-auto block"
              />
            </div>
            {article.featuredImageAlt && (
              <figcaption className="mt-2.5 text-xs text-[#7B736C] text-center">
                {article.featuredImageAlt}
              </figcaption>
            )}
          </figure>
        ) : null}

        {isReview && (
          <nav
            aria-label="Quick review sections"
            className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-[#6B645E] mb-10 px-1"
          >
            <span className="uppercase tracking-[0.16em] text-[10px] font-semibold text-[#8C715B]">
              Jump to
            </span>
            {article.productOverview && (
              <a href="#overview" className="hover:text-[#A56572] transition-colors font-medium">
                Overview
              </a>
            )}
            {article.designQuality && (
              <a href="#design" className="hover:text-[#A56572] transition-colors font-medium">
                Design
              </a>
            )}
            {(article.whoShouldBuy || article.whoMightSkip) && (
              <a href="#fit" className="hover:text-[#A56572] transition-colors font-medium">
                Who It&apos;s For
              </a>
            )}
            {article.finalVerdict && (
              <a href="#verdict" className="hover:text-[#A56572] transition-colors font-medium">
                Final Verdict
              </a>
            )}
            {effectiveFaqs.length > 0 && (
              <a href="#faqs" className="hover:text-[#A56572] transition-colors font-medium">
                FAQs
              </a>
            )}
            <a href="#comments" className="hover:text-[#A56572] transition-colors font-medium">
              Reader Q&amp;A
            </a>
          </nav>
        )}

        {isReview && (
          <AdSlot
            placement="product-details-top"
            subcategoryKey={articleSubcategoryKey}
            className="mb-10"
          />
        )}

        {/* Mobile Table of Contents (placed directly after the product card) */}
        <div className="mb-10 lg:hidden">{tocCard}</div>

        {/* Asymmetric 2-Column Editorial Body + Sticky Rail */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
          {/* Left Main Editorial Article */}
          <article ref={articleRef} className="lg:col-span-8 space-y-11 min-w-0">
            {article.productOverview && (
              <section id="overview">
                <h2 className="font-serif text-3xl font-semibold text-[#34312F] mb-3">
                  Product Overview
                </h2>
                <p className="text-base text-[#4A4643] leading-relaxed">
                  {article.productOverview}
                </p>
              </section>
            )}

            {article.designQuality && (
              <section id="design">
                <h2 className="font-serif text-3xl font-semibold text-[#34312F] mb-3">
                  Design &amp; Quality
                </h2>
                <p className="text-base text-[#4A4643] leading-relaxed">
                  {article.designQuality}
                </p>
              </section>
            )}

            {article.performanceExperience && (
              <section id="performance">
                <h2 className="font-serif text-3xl font-semibold text-[#34312F] mb-3">
                  Performance &amp; Daily Experience
                </h2>
                <p className="text-base text-[#4A4643] leading-relaxed">
                  {article.performanceExperience}
                </p>
              </section>
            )}

            {contentParts.before && (
              <section
                className="editorial-prose pt-1"
                dangerouslySetInnerHTML={{ __html: contentParts.before }}
              />
            )}

            {contentParts.after && (
              <>
                <AdSlot
                  placement={isReview ? 'product-details-in-content' : 'blog-article-in-content'}
                  slotId={isReview ? 'review-in-content' : 'blog-in-content'}
                  subcategoryKey={articleSubcategoryKey}
                />
                <section
                  className="editorial-prose"
                  dangerouslySetInnerHTML={{ __html: contentParts.after }}
                />
              </>
            )}

            {(article.whoShouldBuy || article.whoMightSkip) && (
              <section id="fit" className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                {article.whoShouldBuy && (
                  <div className="border-t border-[#E7DFD7] pt-5">
                    <h3 className="font-serif text-2xl font-semibold text-[#34312F] mb-2">
                      Who Should Buy It
                    </h3>
                    <p className="text-sm sm:text-base text-[#4A4643] leading-relaxed">
                      {article.whoShouldBuy}
                    </p>
                  </div>
                )}
                {article.whoMightSkip && (
                  <div className="border-t border-[#E7DFD7] pt-5">
                    <h3 className="font-serif text-2xl font-semibold text-[#34312F] mb-2">
                      Who Might Skip It
                    </h3>
                    <p className="text-sm sm:text-base text-[#4A4643] leading-relaxed">
                      {article.whoMightSkip}
                    </p>
                  </div>
                )}
              </section>
            )}

            {article.finalVerdict && (
              <section
                id="verdict"
                className="bg-[#F8F4F0] border border-[#E7DFD7] rounded-2xl p-7"
              >
                <div className="flex flex-wrap items-center justify-between gap-4 mb-3">
                  <h2 className="font-serif text-3xl font-semibold text-[#34312F]">
                    Final Verdict
                  </h2>
                </div>
                <p className="text-base text-[#4A4643] leading-relaxed mb-6">
                  {article.finalVerdict}
                </p>
                {amazonUrl && (
                  <AffiliateButton
                    url={amazonUrl}
                    affiliateLinkId={affiliateLinkId}
                    productId={linkedProduct?.id || article.productId}
                    productName={productDisplayName}
                    articleId={article.id}
                    articleSlug={article.slug}
                    source="review-verdict"
                    label="Shop This Pick on Amazon"
                    showDisclosure
                  />
                )}
              </section>
            )}

            {!contentParts.after && (
              <AdSlot
                placement={isReview ? 'product-details-in-content' : 'blog-article-in-content'}
                slotId={isReview ? 'review-in-content' : 'blog-in-content'}
                subcategoryKey={articleSubcategoryKey}
              />
            )}

            <ReviewFaqAccordion faqs={effectiveFaqs} resetKey={article.slug} />

            {/* Mobile Check Price Product Card (placed directly after FAQ) */}
            {sidebarProductCard && <div className="lg:hidden">{sidebarProductCard}</div>}

            {/* Mobile/Tablet fallback for sidebar ad so only one AdSlot instance mounts per page */}
            {device !== 'desktop' && (
              <div className="lg:hidden">
                <AdSlot
                  placement={isReview ? 'product-details-sidebar' : 'blog-article-sidebar'}
                  slotId={isReview ? 'review-sidebar' : 'blog-sidebar'}
                  subcategoryKey={articleSubcategoryKey}
                />
              </div>
            )}

            {/* Mobile Saved Passages (placed directly before Author section) */}
            <div className="lg:hidden">{savedPassagesCard}</div>

            {/* Author Bio Box */}
            {directoryAuthor && (
              <AuthorBioBox
                author={directoryAuthor}
                showDirectoryLink={authorsDirectory.length > 0}
                bioOverride={article.authorBio}
                avatarOverride={article.authorAvatar}
                nameOverride={article.authorName}
                excludeArticleId={article.id}
                excludeArticleSlug={article.slug}
                preferReviews={isReview}
              />
            )}

            {(() => {
              const seen = new Set<string>();
              const uniqueTags = (article.tags || []).filter((raw) => {
                const clean = raw.trim();
                const norm = clean.toLowerCase();
                if (!clean || seen.has(norm)) return false;
                seen.add(norm);
                return true;
              });
              if (uniqueTags.length === 0) return null;
              return (
                <div className="pt-4 border-t border-[#EFE8E1] text-xs text-[#7B736C] flex flex-wrap items-center gap-2">
                  <span className="font-medium text-[#34312F]">Topics:</span>
                  {uniqueTags.map((tag, i) => (
                    <span key={`${tag.toLowerCase()}-${i}`} className="inline-flex items-center gap-2">
                      <Link
                        to={`/blog?tag=${encodeURIComponent(tag)}`}
                        className="hover:text-[#A56572] underline underline-offset-4"
                      >
                        #{tag}
                      </Link>
                      {i < uniqueTags.length - 1 && <span aria-hidden="true">·</span>}
                    </span>
                  ))}
                </div>
              );
            })()}

            {/* Previous & Next Article Navigation */}
            {(prevArticle || nextArticle) && (
              <nav
                aria-label="Article navigation"
                className="pt-6 border-t border-[#EFE8E1] grid grid-cols-1 sm:grid-cols-2 gap-4"
              >
                {prevArticle ? (
                  <Link
                    to={getArticleUrl(prevArticle)}
                    className="group bg-white border border-[#EAE1D8] hover:border-[#C9A98F] rounded-2xl p-4 transition-all"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                      <span className="inline-flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-[#8C715B]">
                        <ArrowLeft className="w-3.5 h-3.5" />
                        <span>Previous Article</span>
                      </span>
                      <ReadingTimeBadge article={prevArticle} size="xs" />
                    </div>
                    <p className="font-serif text-lg font-semibold text-[#34312F] group-hover:text-[#A56572] transition-colors line-clamp-1">
                      {prevArticle.title}
                    </p>
                  </Link>
                ) : (
                  <div />
                )}
                {nextArticle && (
                  <Link
                    to={getArticleUrl(nextArticle)}
                    className="group bg-white border border-[#EAE1D8] hover:border-[#C9A98F] rounded-2xl p-4 text-right transition-all"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                      <ReadingTimeBadge article={nextArticle} size="xs" />
                      <span className="inline-flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-[#8C715B]">
                        <span>Next Article</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </span>
                    </div>
                    <p className="font-serif text-lg font-semibold text-[#34312F] group-hover:text-[#A56572] transition-colors line-clamp-1">
                      {nextArticle.title}
                    </p>
                  </Link>
                )}
              </nav>
            )}

            <Suspense
              fallback={
                <div className="h-48 rounded-3xl bg-[#F8F4F0] border border-[#E7DFD7] animate-pulse" aria-hidden="true" />
              }
            >
              <ArticleCommentsSection
                articleId={article.id}
                articleSlug={article.slug}
                articleTitle={article.title}
                articleAuthorId={article.authorId}
                articleAuthorName={directoryAuthor?.displayName || article.authorName}
                isReview={isProductReviewArticle(article)}
                onSummaryChange={handleQaSummaryChange}
              />
            </Suspense>
          </article>

          {/* Right Sticky Rail */}
          <aside className="lg:col-span-4 lg:sticky lg:top-24 space-y-6">
            <div className="hidden lg:block">{tocCard}</div>

            {/* Share Options */}
            {(() => {
              const shareUrl =
                typeof window !== 'undefined'
                  ? `${window.location.origin}${getArticleUrl(article)}`
                  : getArticleUrl(article);
              const shareTitle = article.title;
              const shareImage = article.featuredImage
                ? article.featuredImage.startsWith('http')
                  ? article.featuredImage
                  : typeof window !== 'undefined'
                  ? `${window.location.origin}${article.featuredImage}`
                  : article.featuredImage
                : '';

              const handleCopyLink = async () => {
                try {
                  await navigator.clipboard.writeText(shareUrl);
                  setCopiedLink(true);
                  setTimeout(() => setCopiedLink(false), 2000);
                } catch {
                  // Ignore clipboard errors in restricted iframes
                }
              };

              return (
                <div className="flex items-center gap-6 px-1 py-1.5">
                  <span className="text-[11px] uppercase tracking-[0.22em] font-medium text-[#5E5751] select-none">
                    Share
                  </span>
                  <div className="flex items-center gap-5">
                    <a
                      href={`https://pinterest.com/pin/create/button/?url=${encodeURIComponent(
                        shareUrl
                      )}&media=${encodeURIComponent(shareImage)}&description=${encodeURIComponent(
                        shareTitle
                      )}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label="Share on Pinterest"
                      title="Share on Pinterest"
                      className="text-[#34312F] hover:text-[#A56572] transition-colors"
                    >
                      <svg
                        viewBox="0 0 24 24"
                        className="w-[18px] h-[18px]"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.65"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <circle cx="12" cy="12" r="9.5" />
                        <path d="M11.2 10.6L8.8 20.9" />
                        <path d="M8.6 13.3c-.8-1.9.3-5.1 3.6-5.3 3-.2 4.6 2 4.1 4.5-.4 2-2.1 3.1-3.7 3.1-1 0-1.7-.5-2-1.3" />
                      </svg>
                    </a>

                    <a
                      href={`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(
                        shareUrl
                      )}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label="Share on Facebook"
                      title="Share on Facebook"
                      className="text-[#34312F] hover:text-[#A56572] transition-colors"
                    >
                      <svg
                        viewBox="0 0 24 24"
                        className="w-[18px] h-[18px]"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.65"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <circle cx="12" cy="12" r="9.5" />
                        <path d="M12.2 21.4V12.5c0-2.1.9-3.1 2.8-3.1h1.1" />
                        <path d="M9.8 13.3h5.2" />
                      </svg>
                    </a>

                    <a
                      href={`https://twitter.com/intent/tweet?url=${encodeURIComponent(
                        shareUrl
                      )}&text=${encodeURIComponent(shareTitle)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label="Share on X"
                      title="Share on X"
                      className="text-[#34312F] hover:text-[#A56572] transition-colors"
                    >
                      <svg
                        viewBox="0 0 24 24"
                        className="w-[17px] h-[17px]"
                        fill="currentColor"
                        aria-hidden="true"
                      >
                        <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
                      </svg>
                    </a>

                    <a
                      href={`https://wa.me/?text=${encodeURIComponent(
                        `${shareTitle}: ${shareUrl}`
                      )}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label="Share on WhatsApp"
                      title="Share on WhatsApp"
                      className="text-[#34312F] hover:text-[#A56572] transition-colors"
                    >
                      <svg
                        viewBox="0 0 24 24"
                        className="w-[18px] h-[18px]"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.65"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
                      </svg>
                    </a>

                    <button
                      type="button"
                      onClick={handleCopyLink}
                      aria-label={copiedLink ? 'Link copied' : 'Copy review link'}
                      title={copiedLink ? 'Link copied' : 'Copy link'}
                      className="inline-flex items-center gap-1.5 text-[#34312F] hover:text-[#A56572] transition-colors cursor-pointer"
                    >
                      {copiedLink ? (
                        <>
                          <Check className="w-[18px] h-[18px] text-[#A56572]" strokeWidth={2} />
                          <span className="text-[11px] font-medium text-[#A56572]">Copied</span>
                        </>
                      ) : (
                        <Link2 className="w-[18px] h-[18px] -rotate-45" strokeWidth={1.7} />
                      )}
                    </button>

                    {(() => {
                      const saved = isSaved(article.id) || isSaved(article.slug);
                      return (
                        <button
                          type="button"
                          onClick={() => toggleWishlist(article)}
                          aria-label={saved ? 'Remove from wishlist' : 'Save to wishlist'}
                          aria-pressed={saved}
                          title={saved ? 'Saved to wishlist' : 'Save to wishlist'}
                          className={`inline-flex items-center gap-1.5 pl-3 border-l border-[#E7DFD7] transition-colors cursor-pointer ${
                            saved
                              ? 'text-[#A56572]'
                              : 'text-[#34312F] hover:text-[#A56572]'
                          }`}
                        >
                          <Bookmark
                            className={`w-[17px] h-[17px] ${saved ? 'fill-current' : ''}`}
                            strokeWidth={1.7}
                          />
                          <span className="text-[11px] font-medium tracking-wide">
                            {saved ? 'Saved' : 'Save'}
                          </span>
                        </button>
                      );
                    })()}
                  </div>
                </div>
              );
            })()}

            <div className="hidden lg:block">{savedPassagesCard}</div>

            {sidebarProductCard && <div className="hidden lg:block">{sidebarProductCard}</div>}

            {device === 'desktop' && (
              <div className="hidden lg:block">
                <AdSlot
                  placement={isReview ? 'product-details-sidebar' : 'blog-article-sidebar'}
                  slotId={isReview ? 'review-sidebar' : 'blog-sidebar'}
                  subcategoryKey={articleSubcategoryKey}
                />
              </div>
            )}
          </aside>
        </div>
      </div>

      <AdSlot
        placement={isReview ? 'product-details-bottom' : 'blog-article-bottom'}
        subcategoryKey={articleSubcategoryKey}
        containerClassName="max-w-6xl mx-auto px-5 sm:px-8 pt-6 pb-2"
      />

      {/* Related Catalog Products (Reviews only) */}
      {isReview && relatedProducts.length > 0 && (
        <section className="cv-auto max-w-6xl mx-auto px-5 sm:px-8 pt-6 pb-4">
          <div className="border-t border-[#EFE8E1] pt-12">
            <h2 className="font-serif text-3xl font-semibold text-[#34312F] mb-8">
              Recommended Products in {categoryName}
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-7">
              {relatedProducts.map((prod) => (
                <ProductCard key={`relprod-${prod.id}`} product={prod} />
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Related Blog Guides (Reviews only) */}
      {isReview && relatedBlogGuides.guides.length > 0 && (
        <RelatedBlogGuidesSection
          currentArticle={article}
          guides={relatedBlogGuides.guides}
          hasDirectCategoryMatch={relatedBlogGuides.hasDirectCategoryMatch}
          categoryName={categoryName}
        />
      )}

      {/* You May Also Like Recommended Articles */}
      <YouMayAlsoLikeSection
        currentArticle={article}
        allArticles={articles}
        categoryName={categoryName}
        excludeIds={[
          prevArticle?.id || '',
          prevArticle?.slug || '',
          nextArticle?.id || '',
          nextArticle?.slug || '',
          ...relatedBlogGuides.guides.flatMap((g) => [g.id, g.slug]),
        ]}
      />

      <NewsletterSection source={`${isReview ? 'review' : 'blog'}-${article.slug}`} />
      <ArticleHighlighterOverlay
        articleRef={articleRef}
        contentKey={`${article.id}:${article.slug}:${safeContentHtml.length}:${effectiveFaqs.length}`}
        highlights={highlights}
        onAddHighlight={handleAddHighlight}
        onUpdateHighlight={handleUpdateHighlight}
        onRemoveHighlight={handleRemoveHighlight}
        onShareHighlight={setCitationHighlight}
      />
      {citationHighlight && (
        <Suspense fallback={null}>
          <HighlightCitationModal
            context={{
              highlight: citationHighlight,
              articleTitle: article.title,
              articleUrl: `${typeof window !== 'undefined' ? window.location.origin : ''}${getArticleUrl(
                article
              )}${
                citationHighlight.sectionId
                  ? `#${encodeURIComponent(citationHighlight.sectionId)}`
                  : ''
              }`,
              brandName: globalSettings.brandName?.trim() || 'SoftLifePicks',
              categoryName,
              authorName:
                directoryAuthor?.displayName ||
                article.authorName?.trim() ||
                `${globalSettings.brandName?.trim() || 'SoftLifePicks'} Editorial`,
              publishedDateIso: article.publishedAt || undefined,
            }}
            onClose={() => setCitationHighlight(null)}
          />
        </Suspense>
      )}
      {readerModeOpen && (
        <Suspense fallback={null}>
          <ReaderModeOverlay
            article={article}
            sanitizedHtml={safeContentHtml}
            categoryName={categoryName}
            subcategoryName={subcategoryName}
            authorName={directoryAuthor?.displayName || article.authorName}
            publishedAt={article.publishedAt}
            updatedAt={lastUpdatedDate}
            readingMinutes={pacedReadingMinutes}
            wordCount={readingStats.wordCount}
            heroImage={activeMainImage}
            heroAlt={resolveFeaturedImageAlt(
              article.featuredImageAlt,
              activeMainImage,
              isReview ? productDisplayName : article.title
            )}
            isReview={isReview}
            onClose={handleCloseReaderMode}
          />
        </Suspense>
      )}
      {isReview && amazonUrl && !readerModeOpen && (
        <ReviewStickyBuyBar
          targetRef={showcaseRef}
          resetKey={article.slug}
          productName={productDisplayName}
          brandName={brandName}
          price={linkedProduct?.price}
          imageUrl={linkedProduct?.image || activeMainImage}
          amazonUrl={amazonUrl}
          affiliateLinkId={affiliateLinkId}
          productId={linkedProduct?.id || article.productId}
          articleId={article.id}
          articleSlug={article.slug}
          hasVerdict={Boolean(article.finalVerdict)}
          isSaved={
            linkedProduct
              ? isProductSaved(linkedProduct.id)
              : isSaved(article.id) || isSaved(article.slug)
          }
          onToggleSave={() =>
            linkedProduct ? toggleProductWishlist(linkedProduct) : toggleWishlist(article)
          }
        />
      )}
    </PublicLayout>
  );
}
