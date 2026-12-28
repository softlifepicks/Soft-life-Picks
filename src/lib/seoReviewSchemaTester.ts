import { auth } from './firebase';
import { getArticleUrl } from './seo';
import type { Article, GlobalSettingsData, Product } from '../types/cms';

export type TesterSeverity = 'pass' | 'warn' | 'error';

export type EligibilityStatus = 'eligible' | 'partial' | 'missing' | 'error';

export type AiSchemaGenerationMode = 'complete-missing' | 'full-regenerate';

export interface AiSchemaGenerationResult {
  jsonLdString: string;
  filledFields: string[];
  notes: string[];
}

export type QuickFixId =
  | 'add-context'
  | 'add-rating-range'
  | 'add-date-modified'
  | 'add-pros-cons'
  | 'add-faq-block'
  | 'prettify';

export interface SchemaFieldCheck {
  id: string;
  nodeType: string;
  path: string;
  label: string;
  severity: TesterSeverity;
  detail: string;
  fixId?: QuickFixId;
  fixLabel?: string;
}

export interface RichResultEligibility {
  id: 'product' | 'review-stars' | 'pros-cons' | 'faq' | 'article' | 'breadcrumb';
  label: string;
  status: EligibilityStatus;
  summary: string;
}

export interface ReviewSnippetPreview {
  url: string;
  breadcrumbs: string[];
  headline: string;
  description: string;
  imageUrl: string;
  productName: string;
  brandName: string;
  authorName: string;
  publisherName: string;
  datePublished: string;
  ratingValue: number | null;
  bestRating: number;
  worstRating: number;
  priceText: string;
  availabilityText: string;
  pros: string[];
  cons: string[];
  faqs: Array<{ question: string; answer: string }>;
}

export interface ReviewSchemaTestReport {
  validSyntax: boolean;
  syntaxError: string | null;
  syntaxLine: number | null;
  syntaxColumn: number | null;
  nodeCount: number;
  schemaTypes: string[];
  parsedRoot: Record<string, unknown> | Array<unknown> | null;
  score: number;
  passCount: number;
  warnCount: number;
  errorCount: number;
  checks: SchemaFieldCheck[];
  eligibility: RichResultEligibility[];
  preview: ReviewSnippetPreview | null;
}

export function stripScriptWrapper(raw: string): string {
  return raw
    .trim()
    .replace(/^<script[^>]*type=["']?application\/ld\+json["']?[^>]*>/i, '')
    .replace(/^<script[^>]*>/i, '')
    .replace(/<\/script>\s*$/i, '')
    .trim();
}

function parseErrorLocation(
  message: string,
  source: string
): { line: number | null; column: number | null } {
  const posMatch = message.match(/position\s+(\d+)/i);
  if (posMatch) {
    const pos = Math.max(0, Math.min(source.length, Number(posMatch[1])));
    const before = source.slice(0, pos);
    const lines = before.split('\n');
    return { line: lines.length, column: lines[lines.length - 1].length + 1 };
  }
  const lineColMatch = message.match(/line\s+(\d+)\s+column\s+(\d+)/i);
  if (lineColMatch) {
    return { line: Number(lineColMatch[1]), column: Number(lineColMatch[2]) };
  }
  return { line: null, column: null };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function getTypes(node: Record<string, unknown>): string[] {
  const raw = node['@type'];
  if (Array.isArray(raw)) return raw.map(String).filter(Boolean);
  if (typeof raw === 'string' && raw.trim()) return [raw.trim()];
  return [];
}

function extractItemListNames(value: unknown): string[] {
  if (!isObject(value)) return [];
  const items = value.itemListElement;
  if (!Array.isArray(items)) return [];
  return items
    .map((item) => {
      if (typeof item === 'string') return item.trim();
      if (isObject(item)) return String(item.name || item.text || '').trim();
      return '';
    })
    .filter(Boolean);
}

function extractTextField(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (isObject(value)) {
    if (typeof value.name === 'string') return value.name.trim();
    if (typeof value.url === 'string') return value.url.trim();
  }
  return '';
}

function extractImageUrl(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (Array.isArray(value) && value.length > 0) return extractImageUrl(value[0]);
  if (isObject(value) && typeof value.url === 'string') return value.url.trim();
  return '';
}

function formatAvailability(raw: string): string {
  if (!raw) return '';
  const tail = raw.split('/').pop() || raw;
  return tail
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim();
}

function isValidIsoDate(val: string): boolean {
  if (!val || val.trim().length < 8) return false;
  const parsed = new Date(val);
  return !Number.isNaN(parsed.getTime());
}

export function inspectJsonLdForReview(rawInput: string): ReviewSchemaTestReport {
  const cleaned = stripScriptWrapper(rawInput);

  if (!cleaned) {
    return {
      validSyntax: false,
      syntaxError: null,
      syntaxLine: null,
      syntaxColumn: null,
      nodeCount: 0,
      schemaTypes: [],
      parsedRoot: null,
      score: 0,
      passCount: 0,
      warnCount: 0,
      errorCount: 0,
      checks: [],
      eligibility: [],
      preview: null,
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to parse JSON.';
    const loc = parseErrorLocation(msg, cleaned);
    return {
      validSyntax: false,
      syntaxError: msg,
      syntaxLine: loc.line,
      syntaxColumn: loc.column,
      nodeCount: 0,
      schemaTypes: [],
      parsedRoot: null,
      score: 0,
      passCount: 0,
      warnCount: 0,
      errorCount: 1,
      checks: [
        {
          id: 'syntax',
          nodeType: 'JSON',
          path: loc.line ? `Line ${loc.line}${loc.column ? `, Col ${loc.column}` : ''}` : 'Root',
          label: 'Valid JSON syntax',
          severity: 'error',
          detail: msg,
        },
      ],
      eligibility: [],
      preview: null,
    };
  }

  if (!isObject(parsed) && !Array.isArray(parsed)) {
    return {
      validSyntax: false,
      syntaxError: 'Root JSON-LD value must be an object or array of objects.',
      syntaxLine: 1,
      syntaxColumn: 1,
      nodeCount: 0,
      schemaTypes: [],
      parsedRoot: null,
      score: 0,
      passCount: 0,
      warnCount: 0,
      errorCount: 1,
      checks: [
        {
          id: 'root-type',
          nodeType: 'JSON',
          path: '$',
          label: 'Root JSON-LD object',
          severity: 'error',
          detail: 'JSON-LD must start with { ... } or [ ... ].',
        },
      ],
      eligibility: [],
      preview: null,
    };
  }

  const allNodes: Array<{ node: Record<string, unknown>; path: string }> = [];
  const typesSet = new Set<string>();

  const walk = (value: unknown, path: string) => {
    if (Array.isArray(value)) {
      value.forEach((item, idx) => walk(item, `${path}[${idx}]`));
      return;
    }
    if (!isObject(value)) return;
    const nodeTypes = getTypes(value);
    if (nodeTypes.length > 0) {
      allNodes.push({ node: value, path });
      nodeTypes.forEach((t) => typesSet.add(t));
    }
    if (Array.isArray(value['@graph'])) {
      value['@graph'].forEach((item, idx) => walk(item, `@graph[${idx}]`));
    }
    for (const [k, v] of Object.entries(value)) {
      if (k === '@graph') continue;
      if (isObject(v) || Array.isArray(v)) {
        walk(v, `${path}.${k}`);
      }
    }
  };

  if (Array.isArray(parsed)) {
    walk(parsed, '$');
  } else {
    walk(parsed, '$');
  }

  const checks: SchemaFieldCheck[] = [];

  // 1) @context check
  if (!Array.isArray(parsed)) {
    const ctx = String(parsed['@context'] || '');
    if (ctx.toLowerCase().includes('schema.org')) {
      checks.push({
        id: 'context',
        nodeType: 'Root',
        path: '@context',
        label: 'Schema.org @context declared',
        severity: 'pass',
        detail: `Using "${ctx}".`,
      });
    } else {
      checks.push({
        id: 'context',
        nodeType: 'Root',
        path: '@context',
        label: 'Missing @context',
        severity: 'error',
        detail: 'Add "@context": "https://schema.org" so search engines parse your entities.',
        fixId: 'add-context',
        fixLabel: 'Add @context',
      });
    }
  } else {
    const hasCtx = parsed.some(
      (item) => isObject(item) && String(item['@context'] || '').toLowerCase().includes('schema.org')
    );
    checks.push({
      id: 'context-array',
      nodeType: 'Root',
      path: '$[*].@context',
      label: 'Schema.org @context declared',
      severity: hasCtx ? 'pass' : 'error',
      detail: hasCtx
        ? 'At least one top-level JSON-LD entry declares schema.org.'
        : 'Include "@context": "https://schema.org" on each top-level entry.',
    });
  }

  // Gather primary nodes
  const articleEntry = allNodes.find((e) =>
    getTypes(e.node).some((t) => t === 'Article' || t === 'BlogPosting' || t === 'NewsArticle')
  );
  const productEntry = allNodes.find((e) => getTypes(e.node).includes('Product'));
  const reviewEntry =
    (productEntry && isObject(productEntry.node.review)
      ? { node: productEntry.node.review, path: `${productEntry.path}.review` }
      : undefined) || allNodes.find((e) => getTypes(e.node).includes('Review'));
  const faqEntry = allNodes.find((e) => getTypes(e.node).includes('FAQPage'));
  const breadcrumbEntry = allNodes.find((e) => getTypes(e.node).includes('BreadcrumbList'));
  const orgEntry = allNodes.find((e) => getTypes(e.node).includes('Organization'));

  // 2) Article / BlogPosting checks
  if (articleEntry) {
    const n = articleEntry.node;
    const headline = String(n.headline || '').trim();
    checks.push({
      id: 'article-headline',
      nodeType: 'Article',
      path: `${articleEntry.path}.headline`,
      label: 'Article headline length',
      severity:
        !headline ? 'error' : headline.length >= 20 && headline.length <= 110 ? 'pass' : 'warn',
      detail: !headline
        ? 'Missing required "headline" field.'
        : headline.length >= 20 && headline.length <= 110
        ? `${headline.length} characters — within Google’s 20–110 guideline.`
        : `${headline.length} characters — aim for 20–110 characters to avoid truncation.`,
    });

    const imgUrl = extractImageUrl(n.image);
    checks.push({
      id: 'article-image',
      nodeType: 'Article',
      path: `${articleEntry.path}.image`,
      label: 'Article primary image',
      severity: imgUrl && /^https?:\/\//i.test(imgUrl) ? 'pass' : imgUrl ? 'warn' : 'error',
      detail: !imgUrl
        ? 'Add an absolute "image" URL for Google Discover and rich card thumbnails.'
        : /^https?:\/\//i.test(imgUrl)
        ? 'Absolute image URL detected.'
        : 'Image URL should be absolute (starting with https://).',
    });

    const datePub = String(n.datePublished || '').trim();
    checks.push({
      id: 'article-date-published',
      nodeType: 'Article',
      path: `${articleEntry.path}.datePublished`,
      label: 'datePublished timestamp',
      severity: datePub && isValidIsoDate(datePub) ? 'pass' : 'warn',
      detail:
        datePub && isValidIsoDate(datePub)
          ? `Valid date (${datePub.slice(0, 10)}).`
          : 'Add an ISO-8601 "datePublished" value for freshness signals.',
    });

    const dateMod = String(n.dateModified || '').trim();
    if (dateMod && isValidIsoDate(dateMod)) {
      checks.push({
        id: 'article-date-modified',
        nodeType: 'Article',
        path: `${articleEntry.path}.dateModified`,
        label: 'dateModified freshness signal',
        severity: 'pass',
        detail: `Valid modified date (${dateMod.slice(0, 10)}).`,
      });
    } else {
      checks.push({
        id: 'article-date-modified',
        nodeType: 'Article',
        path: `${articleEntry.path}.dateModified`,
        label: 'dateModified recommended',
        severity: 'warn',
        detail: 'Google recommends including "dateModified" when articles are updated.',
        fixId: 'add-date-modified',
        fixLabel: 'Add dateModified',
      });
    }

    const authorName = extractTextField(n.author);
    checks.push({
      id: 'article-author',
      nodeType: 'Article',
      path: `${articleEntry.path}.author`,
      label: 'Author attribution',
      severity: authorName ? 'pass' : 'warn',
      detail: authorName
        ? `Attributed to "${authorName}".`
        : 'Include a Person "author" with name and profile URL for E-E-A-T.',
    });
  } else {
    checks.push({
      id: 'article-missing',
      nodeType: 'Article',
      path: '$',
      label: 'Article / BlogPosting node',
      severity: 'warn',
      detail: 'No Article or BlogPosting node found. Editorial reviews usually pair Article + Product.',
    });
  }

  // 3) Product node checks
  if (productEntry) {
    const p = productEntry.node;
    const pName = String(p.name || '').trim();
    checks.push({
      id: 'product-name',
      nodeType: 'Product',
      path: `${productEntry.path}.name`,
      label: 'Product name',
      severity: pName ? 'pass' : 'error',
      detail: pName ? `Product: "${pName}".` : 'Product node is missing required "name".',
    });

    const hasOffers = Boolean(p.offers);
    const hasReview = Boolean(p.review);
    const hasAgg = Boolean(p.aggregateRating);
    checks.push({
      id: 'product-core-req',
      nodeType: 'Product',
      path: productEntry.path,
      label: 'Google Product snippet requirement',
      severity: hasOffers || hasReview || hasAgg ? 'pass' : 'error',
      detail:
        hasOffers || hasReview || hasAgg
          ? `Includes ${[
              hasReview ? 'review' : '',
              hasOffers ? 'offers' : '',
              hasAgg ? 'aggregateRating' : '',
            ]
              .filter(Boolean)
              .join(', ')}.`
          : 'Critical error: Product must define at least one of "review", "offers", or "aggregateRating".',
    });

    const prodImg = extractImageUrl(p.image);
    checks.push({
      id: 'product-image',
      nodeType: 'Product',
      path: `${productEntry.path}.image`,
      label: 'Product image',
      severity: prodImg ? 'pass' : 'warn',
      detail: prodImg
        ? 'Product image present for visual rich snippets.'
        : 'Add "image" on the Product node for stronger snippet display.',
    });

    const brandName = extractTextField(p.brand);
    checks.push({
      id: 'product-brand',
      nodeType: 'Product',
      path: `${productEntry.path}.brand`,
      label: 'Product brand metadata',
      severity: brandName ? 'pass' : 'warn',
      detail: brandName
        ? `Brand: "${brandName}".`
        : 'Optional but helpful: add "brand": { "@type": "Brand", "name": "..." }.',
    });
  } else {
    checks.push({
      id: 'product-missing',
      nodeType: 'Product',
      path: '$',
      label: 'Product node (optional for guides)',
      severity: 'warn',
      detail: 'No Product node found — required only for rated product review rich snippets.',
    });
  }

  // 4) Review & Star Rating checks
  let ratingValue: number | null = null;
  let bestRating = 5;
  let worstRating = 1;
  let pros: string[] = [];
  let cons: string[] = [];

  if (reviewEntry) {
    const r = reviewEntry.node;
    const ratingObj = isObject(r.reviewRating) ? r.reviewRating : null;

    if (ratingObj) {
      const rv = Number(ratingObj.ratingValue);
      const br = ratingObj.bestRating !== undefined ? Number(ratingObj.bestRating) : NaN;
      const wr = ratingObj.worstRating !== undefined ? Number(ratingObj.worstRating) : NaN;
      if (Number.isFinite(rv)) ratingValue = rv;
      if (Number.isFinite(br) && br > 0) bestRating = br;
      if (Number.isFinite(wr)) worstRating = wr;

      const inRange =
        ratingValue !== null &&
        ratingValue >= worstRating &&
        ratingValue <= bestRating &&
        ratingValue > 0;

      checks.push({
        id: 'review-rating-value',
        nodeType: 'Review',
        path: `${reviewEntry.path}.reviewRating.ratingValue`,
        label: 'Star rating value',
        severity: inRange ? 'pass' : 'error',
        detail: inRange
          ? `Valid rating ${ratingValue?.toFixed(1)} within ${worstRating}–${bestRating} scale.`
          : `ratingValue (${String(ratingObj.ratingValue ?? 'missing')}) must be between ${worstRating} and ${bestRating}.`,
      });

      if (Number.isFinite(br) && Number.isFinite(wr)) {
        checks.push({
          id: 'review-rating-bounds',
          nodeType: 'Review',
          path: `${reviewEntry.path}.reviewRating`,
          label: 'Rating scale bounds',
          severity: 'pass',
          detail: `Explicit worstRating (${wr}) and bestRating (${br}).`,
        });
      } else {
        checks.push({
          id: 'review-rating-bounds',
          nodeType: 'Review',
          path: `${reviewEntry.path}.reviewRating`,
          label: 'Explicit rating scale bounds',
          severity: 'warn',
          detail: 'Add explicit "bestRating": 5 and "worstRating": 1 for unambiguous parsing.',
          fixId: 'add-rating-range',
          fixLabel: 'Add scale bounds',
        });
      }
    } else {
      checks.push({
        id: 'review-rating-missing',
        nodeType: 'Review',
        path: `${reviewEntry.path}.reviewRating`,
        label: 'reviewRating required for stars',
        severity: 'error',
        detail: 'Add a Rating object with ratingValue, bestRating, and worstRating for review stars.',
      });
    }

    const rAuthor = extractTextField(r.author);
    checks.push({
      id: 'review-author',
      nodeType: 'Review',
      path: `${reviewEntry.path}.author`,
      label: 'Review author',
      severity: rAuthor ? 'pass' : 'error',
      detail: rAuthor
        ? `Reviewer: "${rAuthor}".`
        : 'Google requires "author" on Review snippets.',
    });

    pros = extractItemListNames(r.positiveNotes);
    cons = extractItemListNames(r.negativeNotes);
    if (pros.length > 0 || cons.length > 0) {
      checks.push({
        id: 'review-pros-cons',
        nodeType: 'Review',
        path: `${reviewEntry.path}.positiveNotes / negativeNotes`,
        label: 'Pros & cons structured snippet',
        severity: pros.length >= 2 || cons.length >= 2 ? 'pass' : 'warn',
        detail: `${pros.length} pro(s), ${cons.length} con(s) detected. Google prefers at least 2 statements total.`,
      });
    } else {
      checks.push({
        id: 'review-pros-cons',
        nodeType: 'Review',
        path: `${reviewEntry.path}.positiveNotes`,
        label: 'Pros & cons rich result eligible',
        severity: 'warn',
        detail: 'Add positiveNotes & negativeNotes ItemLists to unlock Pros/Cons bullets in search.',
        fixId: 'add-pros-cons',
        fixLabel: 'Add Pros & Cons',
      });
    }
  }

  // 5) FAQPage checks
  const faqs: Array<{ question: string; answer: string }> = [];
  if (faqEntry) {
    const entities = Array.isArray(faqEntry.node.mainEntity) ? faqEntry.node.mainEntity : [];
    for (const q of entities) {
      if (!isObject(q)) continue;
      const question = String(q.name || '').trim();
      const accepted = isObject(q.acceptedAnswer) ? String(q.acceptedAnswer.text || '').trim() : '';
      if (question && accepted) faqs.push({ question, answer: accepted });
    }
    checks.push({
      id: 'faq-valid',
      nodeType: 'FAQPage',
      path: `${faqEntry.path}.mainEntity`,
      label: 'FAQPage Q&A pairs',
      severity: faqs.length > 0 ? 'pass' : 'error',
      detail:
        faqs.length > 0
          ? `${faqs.length} valid Question/Answer pair(s) found.`
          : 'FAQPage must contain at least one Question with acceptedAnswer.text.',
    });
  } else {
    checks.push({
      id: 'faq-missing',
      nodeType: 'FAQPage',
      path: '@graph',
      label: 'FAQPage markup (optional)',
      severity: 'warn',
      detail: 'Add an FAQPage node to structure common buyer questions.',
      fixId: 'add-faq-block',
      fixLabel: 'Add FAQ block',
    });
  }

  // 6) BreadcrumbList check
  let breadcrumbs: string[] = [];
  if (breadcrumbEntry) {
    const rawItems = Array.isArray(breadcrumbEntry.node.itemListElement)
      ? breadcrumbEntry.node.itemListElement
      : [];
    breadcrumbs = rawItems
      .map((item) => (isObject(item) ? String(item.name || '').trim() : ''))
      .filter(Boolean);
    checks.push({
      id: 'breadcrumb',
      nodeType: 'BreadcrumbList',
      path: `${breadcrumbEntry.path}.itemListElement`,
      label: 'BreadcrumbList navigation',
      severity: breadcrumbs.length >= 2 ? 'pass' : 'warn',
      detail:
        breadcrumbs.length >= 2
          ? `${breadcrumbs.length} breadcrumb levels: ${breadcrumbs.join(' › ')}.`
          : 'Include at least 2 ListItem entries in BreadcrumbList.',
    });
  } else {
    checks.push({
      id: 'breadcrumb-missing',
      nodeType: 'BreadcrumbList',
      path: '@graph',
      label: 'BreadcrumbList navigation',
      severity: 'warn',
      detail: 'Add a BreadcrumbList so Google displays category paths under the URL.',
    });
  }

  // Score calculation
  const passCount = checks.filter((c) => c.severity === 'pass').length;
  const warnCount = checks.filter((c) => c.severity === 'warn').length;
  const errorCount = checks.filter((c) => c.severity === 'error').length;
  const weighted = checks.reduce((sum, c) => {
    if (c.severity === 'pass') return sum + 1;
    if (c.severity === 'warn') return sum + 0.55;
    return sum;
  }, 0);
  const score = checks.length > 0 ? Math.round((weighted / checks.length) * 100) : 0;

  // Rich Result Eligibility badges
  const hasProductError = checks.some(
    (c) => c.nodeType === 'Product' && c.severity === 'error'
  );
  const hasReviewError = checks.some(
    (c) => c.nodeType === 'Review' && c.severity === 'error'
  );
  const hasArticleError = checks.some(
    (c) => c.nodeType === 'Article' && c.severity === 'error'
  );

  const eligibility: RichResultEligibility[] = [
    {
      id: 'product',
      label: 'Product Snippet',
      status: !productEntry ? 'missing' : hasProductError ? 'error' : 'eligible',
      summary: !productEntry
        ? 'No Product node'
        : hasProductError
        ? 'Fix Product errors'
        : 'Valid for Google',
    },
    {
      id: 'review-stars',
      label: 'Review Stars',
      status: !reviewEntry
        ? 'missing'
        : hasReviewError || ratingValue === null
        ? 'error'
        : 'eligible',
      summary: !reviewEntry
        ? 'No Review node'
        : ratingValue !== null && !hasReviewError
        ? `${ratingValue.toFixed(1)}/${bestRating} stars`
        : 'Needs valid rating',
    },
    {
      id: 'pros-cons',
      label: 'Pros & Cons',
      status:
        pros.length + cons.length >= 2
          ? 'eligible'
          : pros.length + cons.length === 1
          ? 'partial'
          : 'missing',
      summary:
        pros.length + cons.length >= 2
          ? `${pros.length} pros · ${cons.length} cons`
          : pros.length + cons.length === 1
          ? 'Add 1 more item'
          : 'Not added',
    },
    {
      id: 'article',
      label: 'Article Card',
      status: !articleEntry ? 'missing' : hasArticleError ? 'error' : 'eligible',
      summary: !articleEntry
        ? 'No Article node'
        : hasArticleError
        ? 'Missing required field'
        : 'Headline & image set',
    },
    {
      id: 'faq',
      label: 'FAQPage',
      status: !faqEntry ? 'missing' : faqs.length > 0 ? 'eligible' : 'error',
      summary: !faqEntry
        ? 'Optional — not set'
        : faqs.length > 0
        ? `${faqs.length} Q&A pair${faqs.length === 1 ? '' : 's'}`
        : 'Empty mainEntity',
    },
    {
      id: 'breadcrumb',
      label: 'Breadcrumbs',
      status:
        !breadcrumbEntry
          ? 'missing'
          : breadcrumbs.length >= 2
          ? 'eligible'
          : 'partial',
      summary: !breadcrumbEntry
        ? 'Not added'
        : breadcrumbs.length >= 2
        ? `${breadcrumbs.length} levels`
        : 'Needs 2+ levels',
    },
  ];

  // Live Snippet Preview extraction
  let priceText = '';
  let availabilityText = '';
  if (productEntry && isObject(productEntry.node.offers)) {
    const offer = productEntry.node.offers;
    const price = offer.price !== undefined ? String(offer.price).trim() : '';
    const currency = offer.priceCurrency ? String(offer.priceCurrency).trim() : 'USD';
    if (price) {
      priceText = currency === 'USD' ? `$${price}` : `${price} ${currency}`;
    }
    if (typeof offer.availability === 'string') {
      availabilityText = formatAvailability(offer.availability);
    }
  }

  const preview: ReviewSnippetPreview = {
    url:
      String(articleEntry?.node.url || reviewEntry?.node.url || '').trim() ||
      'https://softlifepicks.com',
    breadcrumbs,
    headline: String(
      articleEntry?.node.headline ||
        reviewEntry?.node.name ||
        productEntry?.node.name ||
        'Untitled Review Preview'
    ).trim(),
    description: String(
      articleEntry?.node.description ||
        reviewEntry?.node.reviewBody ||
        productEntry?.node.description ||
        ''
    ).trim(),
    imageUrl: extractImageUrl(articleEntry?.node.image || productEntry?.node.image),
    productName: String(productEntry?.node.name || '').trim(),
    brandName: extractTextField(productEntry?.node.brand),
    authorName: extractTextField(reviewEntry?.node.author || articleEntry?.node.author),
    publisherName: extractTextField(orgEntry?.node.name) || 'SoftLifePicks',
    datePublished: String(
      articleEntry?.node.datePublished || reviewEntry?.node.datePublished || ''
    )
      .trim()
      .slice(0, 10),
    ratingValue,
    bestRating,
    worstRating,
    priceText,
    availabilityText,
    pros,
    cons,
    faqs,
  };

  return {
    validSyntax: true,
    syntaxError: null,
    syntaxLine: null,
    syntaxColumn: null,
    nodeCount: allNodes.length,
    schemaTypes: [...typesSet],
    parsedRoot: parsed as Record<string, unknown> | Array<unknown>,
    score,
    passCount,
    warnCount,
    errorCount,
    checks,
    eligibility,
    preview,
  };
}

export function applyQuickFixToJsonLd(rawInput: string, fixId: QuickFixId): string {
  const cleaned = stripScriptWrapper(rawInput);
  if (!cleaned) return rawInput;

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    return rawInput;
  }

  if (fixId === 'prettify') {
    return JSON.stringify(parsed, null, 2);
  }

  const today = new Date().toISOString().slice(0, 10);

  if (isObject(parsed)) {
    let rootObj: Record<string, unknown> = parsed;
    if (fixId === 'add-context') {
      rootObj = { '@context': 'https://schema.org', ...rootObj };
    }

    const graph: unknown[] | null = Array.isArray(rootObj['@graph']) ? rootObj['@graph'] : null;
    const targets: Array<Record<string, unknown>> = graph
      ? graph.filter(isObject)
      : [rootObj];

    if (fixId === 'add-date-modified') {
      const art = targets.find((n) =>
        getTypes(n).some((t) => t === 'Article' || t === 'BlogPosting')
      );
      if (art && !art.dateModified) art.dateModified = today;
    }

    if (fixId === 'add-rating-range') {
      for (const n of targets) {
        const rev = isObject(n.review)
          ? n.review
          : getTypes(n).includes('Review')
          ? n
          : null;
        if (rev && isObject(rev.reviewRating)) {
          if (rev.reviewRating.bestRating === undefined) rev.reviewRating.bestRating = 5;
          if (rev.reviewRating.worstRating === undefined) rev.reviewRating.worstRating = 1;
        }
      }
    }

    if (fixId === 'add-pros-cons') {
      for (const n of targets) {
        const rev = isObject(n.review)
          ? n.review
          : getTypes(n).includes('Review')
          ? n
          : null;
        if (rev) {
          if (!rev.positiveNotes) {
            rev.positiveNotes = {
              '@type': 'ItemList',
              itemListElement: [
                { '@type': 'ListItem', position: 1, name: 'Add verified strength #1' },
                { '@type': 'ListItem', position: 2, name: 'Add verified strength #2' },
              ],
            };
          }
          if (!rev.negativeNotes) {
            rev.negativeNotes = {
              '@type': 'ItemList',
              itemListElement: [
                { '@type': 'ListItem', position: 1, name: 'Add honest tradeoff #1' },
              ],
            };
          }
        }
      }
    }

    if (fixId === 'add-faq-block') {
      const faqNode = {
        '@type': 'FAQPage',
        mainEntity: [
          {
            '@type': 'Question',
            name: 'Is this product worth the price?',
            acceptedAnswer: {
              '@type': 'Answer',
              text: 'Replace with your concise, tested buyer takeaway.',
            },
          },
        ],
      };
      if (graph) {
        if (!graph.some((n: unknown) => isObject(n) && getTypes(n).includes('FAQPage'))) {
          graph.push(faqNode);
        }
      } else {
        rootObj = {
          '@context': 'https://schema.org',
          '@graph': [rootObj, faqNode],
        };
      }
    }

    return JSON.stringify(rootObj, null, 2);
  }

  return JSON.stringify(parsed, null, 2);
}

export type ReviewSchemaPresetKind = 'product-review-full' | 'review-with-offers' | 'minimal';

export function buildReviewSchemaPreset(kind: ReviewSchemaPresetKind): string {
  const today = new Date().toISOString().slice(0, 10);

  if (kind === 'minimal') {
    return JSON.stringify(
      {
        '@context': 'https://schema.org',
        '@type': 'Product',
        name: 'Product Name',
        brand: { '@type': 'Brand', name: 'Brand Name' },
        review: {
          '@type': 'Review',
          author: { '@type': 'Person', name: 'Editorial Reviewer' },
          datePublished: today,
          reviewRating: {
            '@type': 'Rating',
            ratingValue: 4.5,
            bestRating: 5,
            worstRating: 1,
          },
          reviewBody: 'Summarize your tested hands-on verdict here.',
        },
      },
      null,
      2
    );
  }

  const offersBlock =
    kind === 'review-with-offers'
      ? {
          offers: {
            '@type': 'Offer',
            url: 'https://softlifepicks.com/reviews/example-product',
            priceCurrency: 'USD',
            price: '48.00',
            availability: 'https://schema.org/InStock',
          },
        }
      : {};

  return JSON.stringify(
    {
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'Organization',
          '@id': 'https://softlifepicks.com/#organization',
          name: 'SoftLifePicks',
          url: 'https://softlifepicks.com',
        },
        {
          '@type': ['Article', 'BlogPosting'],
          '@id': 'https://softlifepicks.com/reviews/example-product#article',
          headline: 'Example Silk Pillowcase Review: Worth It After 60 Nights?',
          description:
            'Our hands-on 60-night review covering softness, wash durability, cooling feel, and value.',
          image: 'https://softlifepicks.com/images/example-review.jpg',
          url: 'https://softlifepicks.com/reviews/example-product',
          datePublished: today,
          dateModified: today,
          author: {
            '@type': 'Person',
            name: 'Editorial Team',
            url: 'https://softlifepicks.com/authors',
          },
          publisher: { '@id': 'https://softlifepicks.com/#organization' },
        },
        {
          '@type': 'Product',
          '@id': 'https://softlifepicks.com/reviews/example-product#product',
          name: 'Example Mulberry Silk Pillowcase',
          description: '22-momme Grade 6A mulberry silk pillowcase with hidden zipper.',
          image: 'https://softlifepicks.com/images/example-review.jpg',
          brand: { '@type': 'Brand', name: 'Example Brand' },
          ...offersBlock,
          review: {
            '@type': 'Review',
            name: 'Example Silk Pillowcase Review',
            reviewBody: 'Soft drape, noticeable friction reduction, and clean stitching.',
            datePublished: today,
            author: { '@type': 'Person', name: 'Editorial Team' },
            reviewRating: {
              '@type': 'Rating',
              ratingValue: 4.7,
              bestRating: 5,
              worstRating: 1,
            },
            positiveNotes: {
              '@type': 'ItemList',
              itemListElement: [
                { '@type': 'ListItem', position: 1, name: 'Smooth 22-momme finish' },
                { '@type': 'ListItem', position: 2, name: 'Holds sheen after delicate wash' },
              ],
            },
            negativeNotes: {
              '@type': 'ItemList',
              itemListElement: [
                { '@type': 'ListItem', position: 1, name: 'Needs gentle air drying' },
              ],
            },
          },
        },
        {
          '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'Home', item: 'https://softlifepicks.com' },
            {
              '@type': 'ListItem',
              position: 2,
              name: 'Sleep & Home',
              item: 'https://softlifepicks.com/sleep-home',
            },
            {
              '@type': 'ListItem',
              position: 3,
              name: 'Example Silk Pillowcase Review',
              item: 'https://softlifepicks.com/reviews/example-product',
            },
          ],
        },
        {
          '@type': 'FAQPage',
          mainEntity: [
            {
              '@type': 'Question',
              name: 'Does it help reduce morning hair frizz?',
              acceptedAnswer: {
                '@type': 'Answer',
                text: 'Yes—in our 60-night test, smooth mulberry silk noticeably reduced friction.',
              },
            },
          ],
        },
      ],
    },
    null,
    2
  );
}

function stripHtmlText(html: string): string {
  return String(html || '')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function toAbsoluteUrl(urlOrPath: string): string {
  const trimmed = String(urlOrPath || '').trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (trimmed.startsWith('/')) return `https://softlifepicks.com${trimmed}`;
  return '';
}

function buildArticleSchemaContext(
  article: Article | null,
  product: Product | undefined,
  globalSettings: GlobalSettingsData
) {
  if (!article) return null;

  const excerptParts = [
    article.summary,
    article.productOverview,
    article.designQuality,
    article.performanceExperience,
    article.whoShouldBuy,
    article.whoMightSkip,
    stripHtmlText(article.content),
  ]
    .map((s) => String(s || '').trim())
    .filter(Boolean);

  const rating = Number(article.productRating || product?.rating || 0);
  const pros =
    article.pros && article.pros.length > 0 ? article.pros : product?.pros || [];
  const cons =
    article.cons && article.cons.length > 0 ? article.cons : product?.cons || [];

  const canonical =
    article.canonicalUrl && /^https?:\/\//i.test(article.canonicalUrl)
      ? article.canonicalUrl.trim()
      : `https://softlifepicks.com${getArticleUrl(article)}`;

  const publishedRaw = String(article.publishedAt || '').trim();
  const datePublished = publishedRaw ? publishedRaw.slice(0, 10) : '';

  const categoryName = (article.categorySlug || '')
    .split('-')
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');

  return {
    title: article.title || '',
    seoTitle: article.seoTitle || '',
    url: canonical,
    categoryName,
    metaDescription: article.metaDescription || '',
    shortDescription: article.shortDescription || '',
    excerpt: excerptParts.join(' ').slice(0, 3200),
    verdict: stripHtmlText(article.finalVerdict || '').slice(0, 700),
    featuredImage: toAbsoluteUrl(article.featuredImage || product?.image || globalSettings.seoOgImage || ''),
    authorName: article.authorName || '',
    publisherName: globalSettings.brandName || 'SoftLifePicks',
    datePublished,
    dateModified: '',
    productName: article.productName || product?.name || '',
    productBrand: product?.brand || '',
    productPrice: product?.price || '',
    productRating: Number.isFinite(rating) && rating > 0 && rating <= 5 ? rating : null,
    pros: pros.slice(0, 10),
    cons: cons.slice(0, 10),
    faqs: (article.faqs || []).slice(0, 8),
  };
}

export interface GenerateAiReviewSchemaParams {
  currentJsonLd: string;
  article: Article | null;
  product?: Product;
  globalSettings: GlobalSettingsData;
  missingChecks: SchemaFieldCheck[];
  mode: AiSchemaGenerationMode;
}

export async function generateAiReviewSchema(
  params: GenerateAiReviewSchemaParams
): Promise<AiSchemaGenerationResult> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Please sign in again to use the AI schema generator.');
  }

  const idToken = await currentUser.getIdToken();
  const articleContext = buildArticleSchemaContext(
    params.article,
    params.product,
    params.globalSettings
  );

  const response = await fetch('/api/seo/schema/generate', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      mode: params.mode,
      currentJsonLd: stripScriptWrapper(params.currentJsonLd),
      articleContext,
      missingChecks: params.missingChecks
        .filter((c) => c.severity !== 'pass')
        .map((c) => ({
          path: c.path,
          label: c.label,
          severity: c.severity,
          detail: c.detail,
        })),
    }),
  });

  if (!response.ok) {
    let message = `AI schema generator failed (HTTP ${response.status}).`;
    try {
      const errJson = (await response.json()) as { error?: string };
      if (errJson?.error) message = errJson.error;
    } catch {
      // Keep default status error
    }
    throw new Error(message);
  }

  const data = (await response.json()) as {
    jsonLdString?: string;
    filledFields?: string[];
    notes?: string[];
  };

  if (!data?.jsonLdString) {
    throw new Error('AI returned empty schema data. Please try again.');
  }

  return {
    jsonLdString: data.jsonLdString,
    filledFields: Array.isArray(data.filledFields) ? data.filledFields : [],
    notes: Array.isArray(data.notes) ? data.notes : [],
  };
}

