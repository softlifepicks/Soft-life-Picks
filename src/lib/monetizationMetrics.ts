import { isProductReviewArticle } from './articleKind';
import {
  getPlacementMeta,
  type AdCampaign,
  type AdPlacementGroup,
  type AdPlacementStat,
  type AdStat,
} from '../types/ads';
import type { AffiliateClick, AffiliateLink, Article, ArticleStat, Product } from '../types/cms';

export interface NetworkClickRow {
  id: string;
  name: string;
  type: 'affiliate' | 'direct_ad';
  itemsCount: number; // affiliate links/products OR ad campaigns
  impressions: number; // populated for direct ads
  clicks: number;
  ctrPct: number; // only meaningful when impressions > 0
  sharePct: number;
}

export interface NamedCount {
  name: string;
  clicks: number;
}

export interface ArticleClickRow {
  key: string;
  articleId: string;
  slug: string;
  title: string;
  categorySlug: string;
  isReview: boolean;
  hasArticleRecord: boolean;
  views: number;
  affiliateClicks: number;
  ctrPct: number;
  topNetworks: NamedCount[];
  topProducts: NamedCount[];
  topSources: NamedCount[];
}

export interface AdSurfaceRow {
  group: AdPlacementGroup;
  activeSlots: number;
  impressions: number;
  clicks: number;
  ctrPct: number;
  sharePct: number;
}

export interface UnifiedMonetizationSummary {
  totalOutboundClicks: number;
  affiliateClicks: number;
  adClicks: number;
  adImpressions: number;
  adCtrPct: number;
  affiliateSharePct: number;
  adSharePct: number;
  trackedLinksCount: number;
  activeCampaignsCount: number;
  topNetwork: NetworkClickRow | null;
  topArticle: ArticleClickRow | null;
}

const KNOWN_NETWORK_NAMES: Record<string, string> = {
  amazon: 'Amazon',
  amzn: 'Amazon',
  sephora: 'Sephora',
  target: 'Target',
  ulta: 'Ulta',
  nordstrom: 'Nordstrom',
  shopstyle: 'ShopStyle',
  shopltk: 'LTK',
  liketk: 'LTK',
  ltk: 'LTK',
  walmart: 'Walmart',
  etsy: 'Etsy',
  wayfair: 'Wayfair',
  revolve: 'Revolve',
  anthropologie: 'Anthropologie',
  freepeople: 'Free People',
  apple: 'Apple',
  rakuten: 'Rakuten',
  cj: 'CJ Affiliate',
  shareasale: 'ShareASale',
  impact: 'Impact',
  awin: 'Awin',
  glossier: 'Glossier',
  meritbeauty: 'Merit',
  rhodeskin: 'Rhode',
  aritzia: 'Aritzia',
  abercrombie: 'Abercrombie',
  zara: 'Zara',
  hm: 'H&M',
  crateandbarrel: 'Crate & Barrel',
  westelm: 'West Elm',
  potterybarn: 'Pottery Barn',
};

const PLACEMENT_GROUP_ORDER: AdPlacementGroup[] = [
  'Product Reviews',
  'Blog',
  'Categories',
  'Homepage',
  'Authors & Global',
];

function normalizeCompareUrl(url?: string): string {
  return (url || '').trim().toLowerCase().replace(/\/+$/, '');
}

function normalizeExplicitNetwork(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const lower = trimmed.toLowerCase();
  if (lower === 'ltk' || lower === 'rewardstyle' || lower === 'liketoknow.it' || lower === 'liketk.it') {
    return 'LTK';
  }
  if (lower === 'cj' || lower === 'cj affiliate' || lower === 'commission junction') {
    return 'CJ Affiliate';
  }
  if (lower.includes('amazon')) return 'Amazon';
  if (KNOWN_NETWORK_NAMES[lower]) return KNOWN_NETWORK_NAMES[lower];
  return trimmed;
}

/**
 * Resolves a human-friendly affiliate network / retailer name from an explicit
 * product network label or destination URL hostname.
 */
export function resolveAffiliateNetwork(url?: string, explicitNetwork?: string): string {
  const normalizedExplicit = normalizeExplicitNetwork(explicitNetwork || '');
  if (normalizedExplicit) return normalizedExplicit;

  const rawUrl = (url || '').trim();
  if (!rawUrl) return 'Direct / Other';

  try {
    const parsed = rawUrl.startsWith('http://') || rawUrl.startsWith('https://')
      ? new URL(rawUrl)
      : new URL(`https://${rawUrl}`);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');

    if (host.includes('amazon.') || host === 'amzn.to' || host === 'a.co') return 'Amazon';
    if (host === 'liketk.it' || host.includes('shopltk.') || host.includes('rewardstyle.')) return 'LTK';
    if (host.includes('shopstyle.')) return 'ShopStyle';
    if (host.includes('anrdoezrs.') || host.includes('dpbolvw.') || host.includes('tkqlhce.') || host.includes('jdoqocy.')) {
      return 'CJ Affiliate';
    }
    if (host.includes('shareasale.')) return 'ShareASale';
    if (host.includes('rakuten.') || host.includes('linksynergy.')) return 'Rakuten';
    if (host.includes('impact.') || host.includes('sjv.io') || host.includes('pxf.io')) return 'Impact';
    if (host.includes('awin1.') || host.includes('tidd.ly')) return 'Awin';

    const parts = host.split('.').filter(Boolean);
    const base = parts.length >= 2 ? parts[parts.length - 2] : parts[0] || '';
    if (!base) return 'Direct / Other';
    if (KNOWN_NETWORK_NAMES[base]) return KNOWN_NETWORK_NAMES[base];
    return base.charAt(0).toUpperCase() + base.slice(1);
  } catch {
    return 'Direct / Other';
  }
}

function buildLookupMaps(links: AffiliateLink[], products: Product[]) {
  const productById = new Map<string, Product>();
  products.forEach((p) => {
    productById.set(p.id, p);
  });

  const linkById = new Map<string, AffiliateLink>();
  const linkedProductIds = new Set<string>();
  const linkedUrls = new Set<string>();
  const linkedIds = new Set<string>();

  links.forEach((l) => {
    linkById.set(l.id, l);
    linkedIds.add(l.id);
    if (l.productId) linkedProductIds.add(l.productId);
    const norm = normalizeCompareUrl(l.destinationUrl);
    if (norm) linkedUrls.add(norm);
  });

  const unsyncedProducts = products.filter((p) => {
    const dest = (p.amazonUrl || '').trim();
    if (!dest) return false;
    if (linkedProductIds.has(p.id)) return false;
    if (p.affiliateLinkId && linkedIds.has(p.affiliateLinkId)) return false;
    if (linkedUrls.has(normalizeCompareUrl(dest))) return false;
    return true;
  });

  return { productById, linkById, unsyncedProducts };
}

function resolveNetworkForClick(
  click: AffiliateClick,
  linkById: Map<string, AffiliateLink>,
  productById: Map<string, Product>
): string {
  const link = click.affiliateLinkId ? linkById.get(click.affiliateLinkId) : undefined;
  const product =
    (click.productId ? productById.get(click.productId) : undefined) ||
    (link?.productId ? productById.get(link.productId) : undefined);

  if (product) {
    return resolveAffiliateNetwork(link?.destinationUrl || product.amazonUrl, product.network || product.marketplace);
  }
  if (link) {
    return resolveAffiliateNetwork(link.destinationUrl);
  }
  return 'Direct / Other';
}

function sortNamedCounts(map: Map<string, number>, maxItems = 3): NamedCount[] {
  return Array.from(map.entries())
    .map(([name, clicks]) => ({ name, clicks }))
    .sort((a, b) => b.clicks - a.clicks || a.name.localeCompare(b.name))
    .slice(0, maxItems);
}

function humanizeSlug(slug: string): string {
  if (!slug) return 'Untitled Article';
  return slug
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

export function buildNetworkClickBreakdown(params: {
  links: AffiliateLink[];
  products: Product[];
  clicks: AffiliateClick[];
  adCampaigns: AdCampaign[];
  adStats: AdStat[];
}): NetworkClickRow[] {
  const { links, products, clicks, adCampaigns, adStats } = params;
  const { productById, linkById, unsyncedProducts } = buildLookupMaps(links, products);

  const clicksByLinkId = new Map<string, number>();
  const clicksByProductId = new Map<string, number>();
  let orphanedLogClicks = new Map<string, number>();

  clicks.forEach((c) => {
    const matchedLink = c.affiliateLinkId ? linkById.get(c.affiliateLinkId) : undefined;
    const matchedProduct = c.productId ? productById.get(c.productId) : undefined;

    if (matchedLink) {
      clicksByLinkId.set(matchedLink.id, (clicksByLinkId.get(matchedLink.id) || 0) + 1);
      return;
    }
    if (matchedProduct) {
      clicksByProductId.set(matchedProduct.id, (clicksByProductId.get(matchedProduct.id) || 0) + 1);
      return;
    }
    // Preserve click events whose link/product was removed or only recorded article slug
    const fallbackNet = resolveNetworkForClick(c, linkById, productById);
    orphanedLogClicks.set(fallbackNet, (orphanedLogClicks.get(fallbackNet) || 0) + 1);
  });

  const bucket = new Map<string, { itemsCount: number; clicks: number }>();
  const add = (name: string, itemsDelta: number, clicksDelta: number) => {
    const prev = bucket.get(name) || { itemsCount: 0, clicks: 0 };
    bucket.set(name, {
      itemsCount: prev.itemsCount + itemsDelta,
      clicks: prev.clicks + clicksDelta,
    });
  };

  links.forEach((link) => {
    const linkedProduct = link.productId ? productById.get(link.productId) : undefined;
    const network = resolveAffiliateNetwork(
      link.destinationUrl,
      linkedProduct?.network || linkedProduct?.marketplace
    );
    const effectiveClicks = Math.max(link.clicks || 0, clicksByLinkId.get(link.id) || 0);
    add(network, 1, effectiveClicks);
  });

  unsyncedProducts.forEach((product) => {
    const network = resolveAffiliateNetwork(product.amazonUrl, product.network || product.marketplace);
    add(network, 1, clicksByProductId.get(product.id) || 0);
  });

  // Also include clicks logged against a product that *is* synced via a link
  // (where trackAffiliateClick did not attach affiliateLinkId)
  products.forEach((product) => {
    const unlinkedProdClicks = clicksByProductId.get(product.id) || 0;
    if (unlinkedProdClicks <= 0) return;
    const isSynced = !unsyncedProducts.some((p) => p.id === product.id);
    if (!isSynced) return;
    const network = resolveAffiliateNetwork(product.amazonUrl, product.network || product.marketplace);
    add(network, 0, unlinkedProdClicks);
  });

  orphanedLogClicks.forEach((count, net) => {
    if (count > 0) add(net, 0, count);
  });

  const rows: NetworkClickRow[] = Array.from(bucket.entries()).map(([name, val]) => ({
    id: `aff:${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
    name,
    type: 'affiliate',
    itemsCount: val.itemsCount,
    impressions: 0,
    clicks: val.clicks,
    ctrPct: 0,
    sharePct: 0,
  }));

  const adImpressions = adStats.reduce((sum, s) => sum + (s.impressions || 0), 0);
  const adClicks = adStats.reduce((sum, s) => sum + (s.clicks || 0), 0);
  if (adCampaigns.length > 0 || adImpressions > 0 || adClicks > 0) {
    rows.push({
      id: 'direct_ad:direct-ads',
      name: 'Direct Ads',
      type: 'direct_ad',
      itemsCount: adCampaigns.length,
      impressions: adImpressions,
      clicks: adClicks,
      ctrPct: adImpressions > 0 ? (adClicks / adImpressions) * 100 : 0,
      sharePct: 0,
    });
  }

  const totalClicks = rows.reduce((sum, r) => sum + r.clicks, 0);
  return rows
    .map((r) => ({
      ...r,
      sharePct: totalClicks > 0 ? (r.clicks / totalClicks) * 100 : 0,
    }))
    .sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions || a.name.localeCompare(b.name));
}

export function buildArticleClickBreakdown(params: {
  articles: Article[];
  articleStats: ArticleStat[];
  links: AffiliateLink[];
  products: Product[];
  clicks: AffiliateClick[];
}): ArticleClickRow[] {
  const { articles, articleStats, links, products, clicks } = params;
  const { productById, linkById } = buildLookupMaps(links, products);

  const articleById = new Map<string, Article>();
  const articleBySlug = new Map<string, Article>();
  articles.forEach((a) => {
    articleById.set(a.id, a);
    if (a.slug) articleBySlug.set(a.slug, a);
  });

  const viewsByArticleId = new Map<string, number>();
  const viewsBySlug = new Map<string, number>();
  articleStats.forEach((st) => {
    if (st.articleId) {
      viewsByArticleId.set(st.articleId, Math.max(viewsByArticleId.get(st.articleId) || 0, st.views || 0));
    }
    if (st.slug) {
      viewsBySlug.set(st.slug, Math.max(viewsBySlug.get(st.slug) || 0, st.views || 0));
    }
  });

  interface Accumulator {
    key: string;
    article?: Article;
    articleId: string;
    slug: string;
    clicks: number;
    networks: Map<string, number>;
    products: Map<string, number>;
    sources: Map<string, number>;
  }

  const map = new Map<string, Accumulator>();

  const ensureEntry = (key: string, article?: Article, fallbackId = '', fallbackSlug = ''): Accumulator => {
    const existing = map.get(key);
    if (existing) return existing;
    const entry: Accumulator = {
      key,
      article,
      articleId: article?.id || fallbackId,
      slug: article?.slug || fallbackSlug,
      clicks: 0,
      networks: new Map(),
      products: new Map(),
      sources: new Map(),
    };
    map.set(key, entry);
    return entry;
  };

  // Seed articles that have recorded views so owners can spot high-traffic unmonetized pieces
  articles.forEach((article) => {
    const views = viewsByArticleId.get(article.id) ?? (article.slug ? viewsBySlug.get(article.slug) : undefined) ?? 0;
    if (views > 0) {
      ensureEntry(`art:${article.id}`, article, article.id, article.slug);
    }
  });

  clicks.forEach((c) => {
    const matched =
      (c.articleId ? articleById.get(c.articleId) : undefined) ||
      (c.articleSlug ? articleBySlug.get(c.articleSlug) : undefined);

    const hasAttribution = Boolean(matched || c.articleId || c.articleSlug);
    const key = matched
      ? `art:${matched.id}`
      : hasAttribution
        ? `raw:${c.articleId || c.articleSlug}`
        : 'unattributed';

    const entry = ensureEntry(
      key,
      matched,
      matched?.id || c.articleId || '',
      matched?.slug || c.articleSlug || ''
    );
    entry.clicks += 1;

    const net = resolveNetworkForClick(c, linkById, productById);
    entry.networks.set(net, (entry.networks.get(net) || 0) + 1);

    const prodName =
      c.productName?.trim() ||
      (c.productId ? productById.get(c.productId)?.name : '') ||
      (c.affiliateLinkId ? linkById.get(c.affiliateLinkId)?.productName : '') ||
      (c.affiliateLinkId ? linkById.get(c.affiliateLinkId)?.label : '') ||
      '';
    if (prodName) {
      entry.products.set(prodName, (entry.products.get(prodName) || 0) + 1);
    }

    const src = (c.source || 'site').trim();
    entry.sources.set(src, (entry.sources.get(src) || 0) + 1);
  });

  return Array.from(map.values())
    .map((entry): ArticleClickRow => {
      const views = entry.article
        ? (viewsByArticleId.get(entry.article.id) ??
            (entry.article.slug ? viewsBySlug.get(entry.article.slug) : undefined) ??
            0)
        : entry.slug
          ? viewsBySlug.get(entry.slug) || 0
          : 0;

      const isUnattributed = entry.key === 'unattributed';
      return {
        key: entry.key,
        articleId: entry.articleId,
        slug: entry.slug,
        title: isUnattributed
          ? 'Unattributed Site Clicks (Quick View / Category)'
          : entry.article?.title || humanizeSlug(entry.slug || entry.articleId),
        categorySlug: entry.article?.categorySlug || (isUnattributed ? 'site' : ''),
        isReview: entry.article ? isProductReviewArticle(entry.article) : false,
        hasArticleRecord: Boolean(entry.article),
        views,
        affiliateClicks: entry.clicks,
        ctrPct: views > 0 ? (entry.clicks / views) * 100 : 0,
        topNetworks: sortNamedCounts(entry.networks, 3),
        topProducts: sortNamedCounts(entry.products, 2),
        topSources: sortNamedCounts(entry.sources, 2),
      };
    })
    .sort((a, b) => b.affiliateClicks - a.affiliateClicks || b.views - a.views || a.title.localeCompare(b.title));
}

export function buildAdSurfaceBreakdown(params: {
  placementStats: AdPlacementStat[];
  campaigns: AdCampaign[];
}): AdSurfaceRow[] {
  const { placementStats, campaigns } = params;
  const bucket = new Map<
    AdPlacementGroup,
    { activeSlots: Set<string>; impressions: number; clicks: number }
  >();

  PLACEMENT_GROUP_ORDER.forEach((group) => {
    bucket.set(group, { activeSlots: new Set(), impressions: 0, clicks: 0 });
  });

  campaigns.forEach((c) => {
    if (c.status !== 'active') return;
    (c.placements || []).forEach((pid) => {
      const meta = getPlacementMeta(pid);
      if (!meta) return;
      bucket.get(meta.group)?.activeSlots.add(pid);
    });
  });

  placementStats.forEach((ps) => {
    const meta = getPlacementMeta(ps.placement);
    if (!meta) return;
    const entry = bucket.get(meta.group);
    if (!entry) return;
    entry.impressions += ps.impressions || 0;
    entry.clicks += ps.clicks || 0;
  });

  const totalClicks = Array.from(bucket.values()).reduce((sum, e) => sum + e.clicks, 0);

  return PLACEMENT_GROUP_ORDER.map((group) => {
    const entry = bucket.get(group)!;
    return {
      group,
      activeSlots: entry.activeSlots.size,
      impressions: entry.impressions,
      clicks: entry.clicks,
      ctrPct: entry.impressions > 0 ? (entry.clicks / entry.impressions) * 100 : 0,
      sharePct: totalClicks > 0 ? (entry.clicks / totalClicks) * 100 : 0,
    };
  });
}

export function buildUnifiedSummary(params: {
  networks: NetworkClickRow[];
  articles: ArticleClickRow[];
  linksCount: number;
  activeCampaignsCount: number;
}): UnifiedMonetizationSummary {
  const { networks, articles, linksCount, activeCampaignsCount } = params;
  const affiliateClicks = networks
    .filter((n) => n.type === 'affiliate')
    .reduce((sum, n) => sum + n.clicks, 0);
  const adRow = networks.find((n) => n.type === 'direct_ad');
  const adClicks = adRow?.clicks || 0;
  const adImpressions = adRow?.impressions || 0;
  const totalOutboundClicks = affiliateClicks + adClicks;

  const topNetwork = networks.find((n) => n.clicks > 0) || networks[0] || null;
  const topArticle =
    articles.find((a) => a.key !== 'unattributed' && a.affiliateClicks > 0) ||
    articles.find((a) => a.affiliateClicks > 0) ||
    null;

  return {
    totalOutboundClicks,
    affiliateClicks,
    adClicks,
    adImpressions,
    adCtrPct: adImpressions > 0 ? (adClicks / adImpressions) * 100 : 0,
    affiliateSharePct: totalOutboundClicks > 0 ? (affiliateClicks / totalOutboundClicks) * 100 : 0,
    adSharePct: totalOutboundClicks > 0 ? (adClicks / totalOutboundClicks) * 100 : 0,
    trackedLinksCount: linksCount,
    activeCampaignsCount,
    topNetwork,
    topArticle,
  };
}

function escapeCsvCell(value: string | number): string {
  const s = String(value ?? '');
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function exportUnifiedMonetizationCsv(params: {
  networks: NetworkClickRow[];
  articles: ArticleClickRow[];
  adSurfaces: AdSurfaceRow[];
}): void {
  const lines: string[] = [];

  lines.push(['Section', 'Name / Article', 'Type / Category', 'Items / Views', 'Impressions', 'Clicks', 'CTR %', 'Share %', 'Top Networks / Products'].join(','));

  params.networks.forEach((n) => {
    lines.push(
      [
        'Network / Channel',
        n.name,
        n.type === 'direct_ad' ? 'Direct Ad' : 'Affiliate',
        n.itemsCount,
        n.impressions,
        n.clicks,
        n.type === 'direct_ad' ? n.ctrPct.toFixed(2) : '',
        n.sharePct.toFixed(1),
        '',
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  });

  params.articles.forEach((a) => {
    if (a.affiliateClicks === 0 && a.views === 0) return;
    const netSummary = a.topNetworks.map((x) => `${x.name} (${x.clicks})`).join('; ');
    const prodSummary = a.topProducts.map((x) => `${x.name} (${x.clicks})`).join('; ');
    lines.push(
      [
        'Article Breakdown',
        a.title,
        a.isReview ? `Review (${a.categorySlug || 'general'})` : `Guide (${a.categorySlug || 'general'})`,
        a.views,
        '',
        a.affiliateClicks,
        a.views > 0 ? a.ctrPct.toFixed(2) : '0.00',
        '',
        [netSummary, prodSummary].filter(Boolean).join(' | '),
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  });

  params.adSurfaces.forEach((s) => {
    lines.push(
      [
        'Direct Ad Surface',
        s.group,
        'Direct Ad Placement Group',
        s.activeSlots,
        s.impressions,
        s.clicks,
        s.ctrPct.toFixed(2),
        s.sharePct.toFixed(1),
        '',
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  });

  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const stamp = new Date().toISOString().slice(0, 10);
  link.href = url;
  link.download = `softlifepicks-monetization-report-${stamp}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
