export interface SeoMetaOptions {
  title: string;
  description: string;
  canonicalUrl?: string;
  ogImage?: string;
  ogType?: 'website' | 'article' | 'profile';
  noIndex?: boolean;
  siteName?: string;
  publishedTime?: string;
  modifiedTime?: string;
  authorName?: string;
  profileFirstName?: string;
  profileLastName?: string;
  profileUsername?: string;
  section?: string;
  tags?: string[];
  pinterestRichPin?: boolean;
  googleSiteVerification?: string;
  structuredData?: Record<string, unknown> | Array<Record<string, unknown>>;
}

export function resolveAbsoluteUrl(raw: string | undefined, origin: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (trimmed.startsWith('/')) return `${origin}${trimmed}`;
  return `${origin}/${trimmed}`;
}

function setMetaTag(attr: 'name' | 'property', key: string, content: string) {
  let el = document.querySelector(`meta[${attr}="${key}"]`);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function removeMetaTag(attr: 'name' | 'property', key: string) {
  document.querySelectorAll(`meta[${attr}="${key}"]`).forEach((el) => el.remove());
}

export function normalizeCanonicalUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return trimmed;
  try {
    const parsed = new URL(trimmed);
    const cleanPath = parsed.pathname.length > 1 ? parsed.pathname.replace(/\/+$/, '') : '/';
    return `${parsed.origin}${cleanPath}`;
  } catch {
    return trimmed;
  }
}

export function formatSlugLabel(slug: string): string {
  return slug
    .split('-')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

const GENERIC_IMAGE_BASENAMES = new Set([
  'image',
  'img',
  'photo',
  'picture',
  'pic',
  'unnamed',
  'untitled',
  'download',
  'screenshot',
  'file',
]);

/**
 * Derives a clean, human-readable alt text description from an image URL or filename.
 * Strips query strings, upload timestamp/hash prefixes, and file extensions.
 */
export function deriveImageAltFromUrl(rawUrl?: string | null, fallback = ''): string {
  const input = (rawUrl || '').trim();
  if (!input) return (fallback || '').trim();

  let basename = '';
  try {
    const clean = input.split('?')[0].split('#')[0];
    const last = clean.split('/').filter(Boolean).pop() || '';
    basename = decodeURIComponent(last);
  } catch {
    basename = input.split('/').pop() || '';
  }

  const stripped = basename
    .replace(/\.[a-z0-9]{2,5}$/i, '')
    .replace(/^\d{10,}-[a-f0-9]{4,16}-/i, '')
    .replace(/^\d{10,}-/i, '')
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (
    !stripped ||
    stripped.length < 2 ||
    /^\d+$/.test(stripped) ||
    GENERIC_IMAGE_BASENAMES.has(stripped.toLowerCase())
  ) {
    return (fallback || '').trim();
  }

  const formatted = stripped
    .split(' ')
    .filter(Boolean)
    .map((word) => {
      if (word.length <= 2 && word === word.toUpperCase()) return word;
      return word.charAt(0).toUpperCase() + word.slice(1);
    })
    .join(' ');

  return formatted.slice(0, 300);
}

/**
 * Returns explicit featuredImageAlt when present, otherwise automatically derives
 * a readable name from featuredImage URL/filename (falling back to post title).
 */
export function resolveFeaturedImageAlt(
  explicitAlt?: string | null,
  imageUrl?: string | null,
  fallbackTitle = ''
): string {
  const trimmedAlt = (explicitAlt || '').trim();
  if (trimmedAlt) return trimmedAlt;
  return deriveImageAltFromUrl(imageUrl, fallbackTitle);
}

export function applySeoMeta(opts: SeoMetaOptions) {
  document.title = opts.title;
  const cleanDescription = (opts.description || '').replace(/\s+/g, ' ').trim();
  setMetaTag('name', 'description', cleanDescription);
  setMetaTag('property', 'og:locale', 'en_US');
  setMetaTag('property', 'og:title', opts.title);
  setMetaTag('property', 'og:description', cleanDescription);
  setMetaTag('property', 'og:type', opts.ogType || 'website');
  setMetaTag('property', 'og:site_name', opts.siteName || 'SoftLifePicks');
  setMetaTag('name', 'twitter:card', 'summary_large_image');
  setMetaTag('name', 'twitter:title', opts.title);
  setMetaTag('name', 'twitter:description', cleanDescription);

  if (opts.ogImage && opts.ogImage.trim()) {
    const trimmedImg = opts.ogImage.trim();
    const absImage = /^https?:\/\//i.test(trimmedImg)
      ? trimmedImg
      : `${window.location.origin}${trimmedImg.startsWith('/') ? '' : '/'}${trimmedImg}`;
    setMetaTag('property', 'og:image', absImage);
    setMetaTag('name', 'twitter:image', absImage);
    setMetaTag('name', 'twitter:image:alt', opts.title);
  } else {
    removeMetaTag('property', 'og:image');
    removeMetaTag('name', 'twitter:image');
    removeMetaTag('name', 'twitter:image:alt');
  }

  const rawCanonical =
    opts.canonicalUrl && opts.canonicalUrl.trim()
      ? opts.canonicalUrl.trim()
      : `${window.location.origin}${window.location.pathname}`;
  const canonical = normalizeCanonicalUrl(rawCanonical);

  let link = document.querySelector('link[rel="canonical"]');
  if (!link) {
    link = document.createElement('link');
    link.setAttribute('rel', 'canonical');
    document.head.appendChild(link);
  }
  link.setAttribute('href', canonical);
  setMetaTag('property', 'og:url', canonical);

  setMetaTag(
    'name',
    'robots',
    opts.noIndex
      ? 'noindex, nofollow'
      : 'index, follow, max-image-preview:large, max-snippet:-1'
  );

  // Google Search Console verification tag
  if (opts.googleSiteVerification && opts.googleSiteVerification.trim()) {
    setMetaTag('name', 'google-site-verification', opts.googleSiteVerification.trim());
  } else {
    removeMetaTag('name', 'google-site-verification');
  }

  // Remove previous article:tag meta tags before updating
  removeMetaTag('property', 'article:tag');

  // Open Graph Article & Pinterest Rich Pin metadata
  if (opts.ogType === 'article') {
    if (opts.publishedTime) {
      setMetaTag('property', 'article:published_time', opts.publishedTime);
    } else {
      removeMetaTag('property', 'article:published_time');
    }
    if (opts.modifiedTime) {
      setMetaTag('property', 'article:modified_time', opts.modifiedTime);
    } else {
      removeMetaTag('property', 'article:modified_time');
    }
    if (opts.authorName) {
      setMetaTag('property', 'article:author', opts.authorName);
    } else {
      removeMetaTag('property', 'article:author');
    }
    if (opts.section) {
      setMetaTag('property', 'article:section', opts.section);
    } else {
      removeMetaTag('property', 'article:section');
    }
    if (opts.tags && opts.tags.length > 0) {
      for (const rawTag of opts.tags.slice(0, 8)) {
        const tag = rawTag.trim();
        if (!tag) continue;
        const meta = document.createElement('meta');
        meta.setAttribute('property', 'article:tag');
        meta.setAttribute('content', tag);
        document.head.appendChild(meta);
      }
    }
    if (opts.pinterestRichPin !== false) {
      setMetaTag('name', 'pinterest-rich-pin', 'true');
    }
  } else {
    removeMetaTag('property', 'article:published_time');
    removeMetaTag('property', 'article:modified_time');
    removeMetaTag('property', 'article:author');
    removeMetaTag('property', 'article:section');
    removeMetaTag('name', 'pinterest-rich-pin');
  }

  // Open Graph Profile metadata for author pages
  if (opts.ogType === 'profile') {
    if (opts.profileFirstName) {
      setMetaTag('property', 'profile:first_name', opts.profileFirstName);
    } else {
      removeMetaTag('property', 'profile:first_name');
    }
    if (opts.profileLastName) {
      setMetaTag('property', 'profile:last_name', opts.profileLastName);
    } else {
      removeMetaTag('property', 'profile:last_name');
    }
    if (opts.profileUsername) {
      setMetaTag('property', 'profile:username', opts.profileUsername);
    } else {
      removeMetaTag('property', 'profile:username');
    }
  } else {
    removeMetaTag('property', 'profile:first_name');
    removeMetaTag('property', 'profile:last_name');
    removeMetaTag('property', 'profile:username');
  }

  const existingJsonLd = document.getElementById('softlife-jsonld');
  if (existingJsonLd) existingJsonLd.remove();
  if (opts.structuredData) {
    const script = document.createElement('script');
    script.id = 'softlife-jsonld';
    script.type = 'application/ld+json';
    script.textContent = JSON.stringify(opts.structuredData).replace(/</g, '\\u003c');
    document.head.appendChild(script);
  }
}

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 140);
}

export function isSafeHttpUrl(url?: string): boolean {
  if (!url) return false;
  if (url.startsWith('/') && !url.startsWith('//')) return true;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function getArticleUrl(article: {
  slug: string;
  categorySlug?: string;
  subcategorySlug?: string;
}): string {
  if (article.categorySlug && article.subcategorySlug) {
    return `/${article.categorySlug}/${article.subcategorySlug}/${article.slug}`;
  }
  return `/reviews/${article.slug}`;
}

export interface ReadingTimeInput {
  title?: string;
  shortDescription?: string;
  summary?: string;
  content?: string;
  productOverview?: string;
  designQuality?: string;
  performanceExperience?: string;
  whoShouldBuy?: string;
  whoMightSkip?: string;
  finalVerdict?: string;
  pros?: string[];
  cons?: string[];
  specs?: Array<{ label: string; value: string }>;
  faqs?: Array<{ question: string; answer: string }>;
}

export interface ReadingTimeStats {
  minutes: number;
  wordCount: number;
}

const WORDS_PER_MINUTE = 200;

function stripHtmlAndEntities(raw: string): string {
  return raw
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/(p|div|li|h[1-6]|blockquote|tr|td|th)>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, code) => {
      const n = Number(code);
      return Number.isFinite(n) ? String.fromCharCode(n) : ' ';
    });
}

export function getReadingTimeStats(article: ReadingTimeInput): ReadingTimeStats {
  const htmlStripped = stripHtmlAndEntities(article.content || '');
  const prosText = (article.pros || []).filter(Boolean).join(' ');
  const consText = (article.cons || []).filter(Boolean).join(' ');
  const specsText = (article.specs || [])
    .map((s) => `${s.label || ''} ${s.value || ''}`)
    .join(' ');
  const faqText = (article.faqs || [])
    .map((f) => `${f.question || ''} ${f.answer || ''}`)
    .join(' ');

  const combined = [
    article.title,
    article.shortDescription,
    article.summary,
    article.productOverview,
    article.designQuality,
    article.performanceExperience,
    article.whoShouldBuy,
    article.whoMightSkip,
    article.finalVerdict,
    prosText,
    consText,
    specsText,
    htmlStripped,
    faqText,
  ]
    .filter(Boolean)
    .join(' ')
    .trim();

  if (!combined) return { minutes: 1, wordCount: 0 };
  const wordCount = combined
    .split(/\s+/)
    .filter((token) => /[A-Za-z0-9\u00C0-\u024F]/.test(token)).length;
  return {
    minutes: Math.max(1, Math.ceil(wordCount / WORDS_PER_MINUTE)),
    wordCount,
  };
}

export function getReadingTimeMinutes(article: ReadingTimeInput): number {
  return getReadingTimeStats(article).minutes;
}

export function formatReadingDurationIso(minutes: number): string {
  const safe = Math.max(1, Math.round(minutes));
  return `PT${safe}M`;
}

export interface ArticleFaqEntry {
  question: string;
  answer: string;
}

export interface BuildArticleFaqsInput {
  authoredFaqs?: ArticleFaqEntry[];
  isReview: boolean;
  brandName?: string;
  title: string;
  productName?: string;
  categoryName?: string;
  shortDescription?: string;
  whoShouldBuy?: string;
  finalVerdict?: string;
}

function cleanFaqText(raw: string): string {
  return stripHtmlAndEntities(raw).replace(/\s+/g, ' ').trim();
}

export function buildArticleFaqs(input: BuildArticleFaqsInput): ArticleFaqEntry[] {
  const authored = (input.authoredFaqs || [])
    .map((f) => ({
      question: cleanFaqText(f.question || ''),
      answer: cleanFaqText(f.answer || ''),
    }))
    .filter((f) => f.question.length > 0 && f.answer.length > 0);
  if (authored.length > 0) return authored;

  const brand = (input.brandName || 'SoftLifePicks').trim();
  const itemName = (input.productName || input.title || 'this pick').trim();
  const catLabel = (input.categoryName || 'lifestyle').trim().toLowerCase();
  const cleanSummary = cleanFaqText(input.shortDescription || '');
  const cleanFit = cleanFaqText(input.whoShouldBuy || input.finalVerdict || '');

  if (input.isReview) {
    return [
      {
        question: `How does ${brand} evaluate ${itemName}?`,
        answer: `We test every ${catLabel} pick in calm, real-world daily routines, focusing on tactile materials, everyday ease of use, and long-term value before recommending it.`,
      },
      {
        question: `Is ${itemName} worth choosing for everyday routines?`,
        answer:
          cleanFit ||
          `Yes, if you appreciate thoughtful craftsmanship and understated everyday utility, ${itemName} fits effortlessly into a quiet daily ritual.`,
      },
      {
        question: 'Where can I check current pricing and availability?',
        answer:
          'Availability and current pricing can be checked directly through the verified retailer button in this review. Purchasing via affiliate links supports our independent testing at no extra cost to you.',
      },
    ];
  }

  return [
    {
      question: `What does this ${catLabel} guide cover?`,
      answer:
        cleanSummary ||
        `This guide explores practical ${catLabel} ideas, thoughtful everyday routines, and curated takeaways curated by ${brand}.`,
    },
    {
      question: `How does ${brand} curate its ${catLabel} recommendations?`,
      answer: `Our editorial team evaluates each ${catLabel} recommendation through calm, practical daily use, prioritizing quality, simplicity, and lasting value.`,
    },
    {
      question: 'Who will find this article most helpful?',
      answer:
        cleanFit ||
        `Anyone looking for serene, approachable ${catLabel} inspiration without clutter or trend-chasing will get the most from this guide.`,
    },
  ];
}

export function buildFaqPageSchema(
  faqs: ArticleFaqEntry[],
  pageUrl: string
): Record<string, unknown> | null {
  const valid = faqs
    .map((f) => ({
      question: cleanFaqText(f.question),
      answer: cleanFaqText(f.answer),
    }))
    .filter((f) => f.question.length > 0 && f.answer.length > 0);
  if (valid.length === 0) return null;

  return {
    '@type': 'FAQPage',
    '@id': `${pageUrl}#faq`,
    url: pageUrl,
    inLanguage: 'en-US',
    mainEntity: valid.map((faq) => ({
      '@type': 'Question',
      name: faq.question,
      acceptedAnswer: {
        '@type': 'Answer',
        text: faq.answer,
      },
    })),
  };
}


