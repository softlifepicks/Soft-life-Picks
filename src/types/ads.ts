export type AdFormat =
  | 'banner'
  | 'native'
  | 'rectangle'
  | 'sidebar'
  | 'in-content'
  | 'responsive';

export type AdDeviceTargeting = 'all' | 'desktop' | 'mobile' | 'tablet';

export type AdCampaignStatus = 'draft' | 'active' | 'paused' | 'archived';

export type AdRotationMode = 'fair' | 'weighted' | 'priority';

export type AdPlacementId =
  | 'home-top'
  | 'home-mid'
  | 'beauty-top'
  | 'beauty-mid'
  | 'fashion-top'
  | 'fashion-mid'
  | 'home-decor-top'
  | 'home-decor-mid'
  | 'reviews-top'
  | 'product-details-top'
  | 'product-details-in-content'
  | 'product-details-sidebar'
  | 'product-details-bottom'
  | 'blog-home-top'
  | 'blog-home-mid'
  | 'blog-article-in-content'
  | 'blog-article-sidebar'
  | 'blog-article-bottom'
  | 'author-page-banner'
  | 'global-footer';

export type AdPlacementGroup =
  | 'Homepage'
  | 'Categories'
  | 'Product Reviews'
  | 'Blog'
  | 'Authors & Global';

export interface AdFormatMeta {
  id: AdFormat;
  label: string;
  description: string;
  recommendedDesktop: string;
  recommendedMobile: string;
  aspectClass: string;
}

export interface AdPlacementMeta {
  id: AdPlacementId;
  label: string;
  group: AdPlacementGroup;
  description: string;
  defaultFormat: AdFormat;
  recommendedSize: string;
  pageLabel: string;
}

export interface AdCreative {
  id: string;
  title: string;
  advertiserName: string;
  format: AdFormat;
  deviceType: AdDeviceTargeting;
  imageUrl: string;
  altText: string;
  width?: number;
  height?: number;
  mimeType: string;
  sizeBytes: number;
  uploadedBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AdCampaign {
  id: string;
  name: string;
  advertiserName: string;
  status: AdCampaignStatus;
  ownerApproved: boolean;
  format: AdFormat;
  placements: AdPlacementId[];
  targetSubcategories?: string[]; // optional parentSlug/subSlug keys; empty = all subcategories
  destinationUrl: string;
  ctaText?: string;
  headline?: string;
  description?: string;
  badgeLabel?: string;
  desktopCreativeId?: string;
  mobileCreativeId?: string;
  desktopImageUrl: string;
  mobileImageUrl?: string;
  imageAlt: string;
  deviceTargeting: AdDeviceTargeting;
  priority: number; // 1-100 (higher = served first in priority mode)
  rotationWeight: number; // 1-10 (higher = more frequent in weighted mode)
  startDate?: string; // ISO date string YYYY-MM-DD or full ISO
  endDate?: string; // ISO date string YYYY-MM-DD or full ISO
  notes?: string;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AdStat {
  id: string; // equals campaignId
  campaignId: string;
  impressions: number;
  clicks: number;
  rendered?: number;
  desktopImpressions: number;
  mobileImpressions: number;
  tabletImpressions: number;
  desktopClicks: number;
  mobileClicks: number;
  tabletClicks: number;
  updatedAt?: unknown;
}

export interface AdPlacementStat {
  id: string; // `${campaignId}__${placement}`
  campaignId: string;
  placement: AdPlacementId;
  impressions: number;
  clicks: number;
  rendered?: number;
  updatedAt?: unknown;
}

export interface AdDailyStat {
  id: string; // `${campaignId}__${YYYY-MM-DD}`
  campaignId: string;
  date: string; // YYYY-MM-DD
  rendered: number;
  impressions: number;
  clicks: number;
  updatedAt?: unknown;
}

export interface AdSettingsData {
  enabled: boolean;
  rotationMode: AdRotationMode;
  defaultBadgeLabel: string;
  preventAdjacentDuplicates: boolean;
  hideEmptyPlacements: boolean;
  impressionCooldownMinutes: number;
  disabledPlacements: AdPlacementId[];
  openLinksInNewTab: boolean;
  relAttribute: 'sponsored' | 'nofollow sponsored';
}

export const DEFAULT_AD_SETTINGS: AdSettingsData = {
  enabled: true,
  rotationMode: 'fair',
  defaultBadgeLabel: 'Sponsored',
  preventAdjacentDuplicates: true,
  hideEmptyPlacements: true,
  impressionCooldownMinutes: 30,
  disabledPlacements: [],
  openLinksInNewTab: true,
  relAttribute: 'nofollow sponsored',
};

export const AD_FORMATS: AdFormatMeta[] = [
  {
    id: 'banner',
    label: 'Banner',
    description: 'Wide horizontal editorial banner placed above or between page sections.',
    recommendedDesktop: '1200×240 px (5:1)',
    recommendedMobile: '720×240 px (3:1)',
    aspectClass: 'aspect-[5/1]',
  },
  {
    id: 'native',
    label: 'Native',
    description: 'Editorial-style promotional card blending naturally with magazine content.',
    recommendedDesktop: '800×500 px (16:10)',
    recommendedMobile: '800×500 px (16:10)',
    aspectClass: 'aspect-[16/10]',
  },
  {
    id: 'rectangle',
    label: 'Rectangle',
    description: 'Classic balanced medium rectangle block for strong visual presence.',
    recommendedDesktop: '600×500 px (6:5)',
    recommendedMobile: '600×500 px (6:5)',
    aspectClass: 'aspect-[6/5]',
  },
  {
    id: 'sidebar',
    label: 'Sidebar',
    description: 'Compact vertical or square card designed for sticky article and review sidebars.',
    recommendedDesktop: '600×750 px (4:5)',
    recommendedMobile: '640×400 px (16:10)',
    aspectClass: 'aspect-[4/5]',
  },
  {
    id: 'in-content',
    label: 'In-Content',
    description: 'Streamlined horizontal sponsor strip nestled naturally inside articles and reviews.',
    recommendedDesktop: '1000×320 px (~3:1)',
    recommendedMobile: '720×360 px (2:1)',
    aspectClass: 'aspect-[16/5]',
  },
  {
    id: 'responsive',
    label: 'Responsive Promo',
    description: 'Adaptive promo card supporting both headline/copy and optional desktop/mobile imagery.',
    recommendedDesktop: '1200×400 px (3:1)',
    recommendedMobile: '800×500 px (16:10)',
    aspectClass: 'aspect-[3/1]',
  },
];

export const AD_PLACEMENTS: AdPlacementMeta[] = [
  {
    id: 'home-top',
    label: 'Homepage Top Banner',
    group: 'Homepage',
    description: 'Below the hero section on the homepage.',
    defaultFormat: 'banner',
    recommendedSize: '1200×240 px',
    pageLabel: 'Homepage',
  },
  {
    id: 'home-mid',
    label: 'Homepage Mid-Page',
    group: 'Homepage',
    description: 'Between the Latest Reviews and Editor’s Favorites sections.',
    defaultFormat: 'responsive',
    recommendedSize: '1200×400 px',
    pageLabel: 'Homepage',
  },
  {
    id: 'beauty-top',
    label: 'Beauty Top Banner',
    group: 'Categories',
    description: 'Below the Beauty category header.',
    defaultFormat: 'banner',
    recommendedSize: '1200×240 px',
    pageLabel: 'Beauty',
  },
  {
    id: 'beauty-mid',
    label: 'Beauty Mid-Page',
    group: 'Categories',
    description: 'Between Beauty articles and curated product picks.',
    defaultFormat: 'native',
    recommendedSize: '800×500 px',
    pageLabel: 'Beauty',
  },
  {
    id: 'fashion-top',
    label: 'Fashion Top Banner',
    group: 'Categories',
    description: 'Below the Fashion category header.',
    defaultFormat: 'banner',
    recommendedSize: '1200×240 px',
    pageLabel: 'Fashion',
  },
  {
    id: 'fashion-mid',
    label: 'Fashion Mid-Page',
    group: 'Categories',
    description: 'Between Fashion articles and curated product picks.',
    defaultFormat: 'native',
    recommendedSize: '800×500 px',
    pageLabel: 'Fashion',
  },
  {
    id: 'home-decor-top',
    label: 'Home & Decor Top Banner',
    group: 'Categories',
    description: 'Below the Home & Decor category header.',
    defaultFormat: 'banner',
    recommendedSize: '1200×240 px',
    pageLabel: 'Home & Decor',
  },
  {
    id: 'home-decor-mid',
    label: 'Home & Decor Mid-Page',
    group: 'Categories',
    description: 'Between Home & Decor articles and curated product picks.',
    defaultFormat: 'native',
    recommendedSize: '800×500 px',
    pageLabel: 'Home & Decor',
  },
  {
    id: 'reviews-top',
    label: 'Reviews Hub Banner',
    group: 'Product Reviews',
    description: 'Below the hero/filters on the All Reviews page.',
    defaultFormat: 'banner',
    recommendedSize: '1200×240 px',
    pageLabel: 'All Reviews',
  },
  {
    id: 'product-details-top',
    label: 'Product Review Top',
    group: 'Product Reviews',
    description: 'Below the product showcase card on product review pages.',
    defaultFormat: 'banner',
    recommendedSize: '1200×240 px',
    pageLabel: 'Product Details',
  },
  {
    id: 'product-details-in-content',
    label: 'Product Review In-Content',
    group: 'Product Reviews',
    description: 'Inside the body column of a product review page.',
    defaultFormat: 'in-content',
    recommendedSize: '1000×320 px',
    pageLabel: 'Product Details',
  },
  {
    id: 'product-details-sidebar',
    label: 'Product Review Sidebar',
    group: 'Product Reviews',
    description: 'Inside the sticky right rail on product review pages.',
    defaultFormat: 'sidebar',
    recommendedSize: '600×750 px',
    pageLabel: 'Product Details',
  },
  {
    id: 'product-details-bottom',
    label: 'Product Review Bottom',
    group: 'Product Reviews',
    description: 'Below the review article before related recommendations.',
    defaultFormat: 'responsive',
    recommendedSize: '1200×400 px',
    pageLabel: 'Product Details',
  },
  {
    id: 'blog-home-top',
    label: 'Blog Homepage Top',
    group: 'Blog',
    description: 'Below the spotlight header on the Blog hub.',
    defaultFormat: 'banner',
    recommendedSize: '1200×240 px',
    pageLabel: 'Blog Hub',
  },
  {
    id: 'blog-home-mid',
    label: 'Blog Homepage Mid-Page',
    group: 'Blog',
    description: 'Between featured journal stories and the archive feed.',
    defaultFormat: 'native',
    recommendedSize: '800×500 px',
    pageLabel: 'Blog Hub',
  },
  {
    id: 'blog-article-in-content',
    label: 'Blog Article In-Content',
    group: 'Blog',
    description: 'Inside the main reading column of a blog article.',
    defaultFormat: 'in-content',
    recommendedSize: '1000×320 px',
    pageLabel: 'Blog Articles',
  },
  {
    id: 'blog-article-sidebar',
    label: 'Blog Article Sidebar',
    group: 'Blog',
    description: 'Inside the sticky right rail on blog article pages.',
    defaultFormat: 'sidebar',
    recommendedSize: '600×750 px',
    pageLabel: 'Blog Articles',
  },
  {
    id: 'blog-article-bottom',
    label: 'Blog Article Bottom',
    group: 'Blog',
    description: 'Below the blog article before related stories.',
    defaultFormat: 'responsive',
    recommendedSize: '1200×400 px',
    pageLabel: 'Blog Articles',
  },
  {
    id: 'author-page-banner',
    label: 'Author Pages Banner',
    group: 'Authors & Global',
    description: 'Displayed on the Authors directory and individual author profile pages.',
    defaultFormat: 'banner',
    recommendedSize: '1200×240 px',
    pageLabel: 'Author Pages',
  },
  {
    id: 'global-footer',
    label: 'Global Footer Banner',
    group: 'Authors & Global',
    description: 'Subtle horizontal banner directly above the website footer across public pages.',
    defaultFormat: 'banner',
    recommendedSize: '1200×240 px',
    pageLabel: 'Footer',
  },
];

export const ALL_AD_PLACEMENT_IDS: AdPlacementId[] = AD_PLACEMENTS.map((p) => p.id);

export function getPlacementMeta(id: AdPlacementId): AdPlacementMeta | undefined {
  return AD_PLACEMENTS.find((p) => p.id === id);
}

export function getFormatMeta(id: AdFormat): AdFormatMeta | undefined {
  return AD_FORMATS.find((f) => f.id === id);
}
