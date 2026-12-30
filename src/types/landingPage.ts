export type LandingPageStatus = 'draft' | 'published';

export type LandingFontStyle = 'editorial' | 'modern' | 'minimal';
export type LandingContainerWidth = 'narrow' | 'standard' | 'wide';
export type LandingButtonStyle = 'pill' | 'rounded' | 'square';

export interface LandingPageTheme {
  bgColor: string;
  surfaceColor: string;
  textColor: string;
  mutedTextColor: string;
  accentColor: string;
  accentTextColor: string;
  fontStyle: LandingFontStyle;
  containerWidth: LandingContainerWidth;
  buttonStyle: LandingButtonStyle;
}

export interface LandingCtaButton {
  text: string;
  url: string;
  affiliateLinkId?: string;
  isAffiliate?: boolean;
  openInNewTab?: boolean;
}

export interface LandingHeroBlock {
  id: string;
  type: 'hero';
  layout: 'centered' | 'split-left' | 'split-right' | 'cover';
  eyebrow: string;
  headline: string;
  subheadline: string;
  imageUrl: string;
  imageAlt: string;
  primaryCta: LandingCtaButton;
  secondaryCta?: LandingCtaButton;
}

export interface LandingTextBlock {
  id: string;
  type: 'text';
  align: 'left' | 'center';
  heading: string;
  body: string;
  imageUrl?: string;
  imageAlt?: string;
}

export interface LandingArticleBodyBlock {
  id: string;
  type: 'article-body';
  heading: string;
  content: string;
  width: 'narrow' | 'standard' | 'wide';
}

export interface LandingImageBlock {
  id: string;
  type: 'image';
  width: 'contained' | 'full';
  imageUrl: string;
  imageAlt: string;
  caption: string;
  linkUrl?: string;
  affiliateLinkId?: string;
  isAffiliate?: boolean;
}

export interface LandingProductCardItem {
  id: string;
  title: string;
  description: string;
  imageUrl: string;
  imageAlt: string;
  price: string;
  badge: string;
  buttonText: string;
  url: string;
  affiliateLinkId?: string;
  isAffiliate?: boolean;
  productId?: string;
}

export interface LandingProductGridBlock {
  id: string;
  type: 'product-grid';
  heading: string;
  subheading: string;
  columns: 2 | 3;
  items: LandingProductCardItem[];
}

export interface LandingFeatureItem {
  id: string;
  title: string;
  description: string;
  imageUrl?: string;
  imageAlt?: string;
}

export interface LandingFeaturesBlock {
  id: string;
  type: 'features';
  heading: string;
  subheading: string;
  items: LandingFeatureItem[];
}

export interface LandingTestimonialBlock {
  id: string;
  type: 'testimonial';
  quote: string;
  author: string;
  role: string;
  avatarUrl?: string;
}

export interface LandingFaqItem {
  id: string;
  question: string;
  answer: string;
}

export interface LandingFaqBlock {
  id: string;
  type: 'faq';
  heading: string;
  items: LandingFaqItem[];
}

export interface LandingCtaBlock {
  id: string;
  type: 'cta';
  style: 'accent' | 'dark' | 'soft';
  heading: string;
  body: string;
  button: LandingCtaButton;
  imageUrl?: string;
  imageAlt?: string;
  imageLayout?: 'top' | 'background';
  fullWidthButton?: boolean;
}

export interface LandingDividerBlock {
  id: string;
  type: 'divider';
  variant: 'space' | 'line';
}

export type LandingPageBlock =
  | LandingHeroBlock
  | LandingTextBlock
  | LandingArticleBodyBlock
  | LandingImageBlock
  | LandingProductGridBlock
  | LandingFeaturesBlock
  | LandingTestimonialBlock
  | LandingFaqBlock
  | LandingCtaBlock
  | LandingDividerBlock;

export type LandingBlockType = LandingPageBlock['type'];

export type LandingVariantKey = 'A' | 'B';
export type LandingAbStatus = 'running' | 'paused' | 'winner_a' | 'winner_b';

export interface LandingPageAbTest {
  enabled: boolean;
  status: LandingAbStatus;
  /** Integer percentage (10–90) of visitors routed to Variation B. */
  splitPercentB: number;
  labelA: string;
  labelB: string;
  goalLabel: string;
  themeB: LandingPageTheme;
  blocksB: LandingPageBlock[];
  startedAt?: string;
}

export interface LandingPageAbStat {
  id: string;
  slug: string;
  viewsA: number;
  conversionsA: number;
  viewsB: number;
  conversionsB: number;
  updatedAt?: unknown;
}

export interface LandingPageAbDailyStat {
  id: string;
  slug: string;
  /** UTC date key in YYYY-MM-DD format. */
  dateKey: string;
  viewsA: number;
  conversionsA: number;
  viewsB: number;
  conversionsB: number;
  updatedAt?: unknown;
}

export type LandingDateRangePreset = 'all' | '7d' | '14d' | '30d' | '90d' | 'custom';

export interface LandingDateRangeFilter {
  preset: LandingDateRangePreset;
  /** Inclusive start date in YYYY-MM-DD format (empty when unbounded). */
  startDate: string;
  /** Inclusive end date in YYYY-MM-DD format (empty when unbounded). */
  endDate: string;
}

export type LandingHeatmapBlockType = LandingBlockType | 'footer' | 'other';
export type LandingHeatmapTargetKind = 'cta' | 'link' | 'image' | 'content';
export type LandingHeatmapDevice = 'desktop' | 'mobile';
export type LandingHeatmapDisplayMode = 'heat' | 'pins' | 'both';

export interface LandingPageHeatmapClick {
  id: string;
  slug: string;
  variant: LandingVariantKey;
  /** Page-relative click position (0–100%). */
  xPct: number;
  /** Page-relative click position (0–100%). */
  yPct: number;
  /** Section block ID where click occurred (empty if outside a block). */
  blockId: string;
  blockType: LandingHeatmapBlockType;
  /** Section-relative horizontal click position (0–100%). */
  blockX: number;
  /** Section-relative vertical click position (0–100%). */
  blockY: number;
  targetKind: LandingHeatmapTargetKind;
  targetLabel?: string;
  device: LandingHeatmapDevice;
  createdAt?: unknown;
}

export interface LandingHeatmapOverlayConfig {
  clicks: LandingPageHeatmapClick[];
  visible: boolean;
  opacity: number;
  mode: LandingHeatmapDisplayMode;
}

export interface LandingPage {
  id: string;
  slug: string;
  title: string;
  campaignLabel: string;
  status: LandingPageStatus;
  metaDescription: string;
  ogImage?: string;
  hideSiteChrome: boolean;
  showDisclosure: boolean;
  disclosureText?: string;
  theme: LandingPageTheme;
  blocks: LandingPageBlock[];
  abTest?: LandingPageAbTest;
  updatedBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface LandingThemePreset {
  id: string;
  name: string;
  description: string;
  theme: LandingPageTheme;
}

export const LANDING_THEME_PRESETS: LandingThemePreset[] = [
  {
    id: 'soft-rose',
    name: 'Soft Rose',
    description: 'Warm blush editorial look with serif headings.',
    theme: {
      bgColor: '#FAF7F4',
      surfaceColor: '#FFFFFF',
      textColor: '#34312F',
      mutedTextColor: '#6E665F',
      accentColor: '#A56572',
      accentTextColor: '#FFFFFF',
      fontStyle: 'editorial',
      containerWidth: 'standard',
      buttonStyle: 'pill',
    },
  },
  {
    id: 'warm-espresso',
    name: 'Warm Editorial',
    description: 'Cream paper palette with deep espresso buttons.',
    theme: {
      bgColor: '#FCF9F4',
      surfaceColor: '#FFFDF9',
      textColor: '#2B2623',
      mutedTextColor: '#6B625B',
      accentColor: '#34312F',
      accentTextColor: '#FAF7F4',
      fontStyle: 'editorial',
      containerWidth: 'standard',
      buttonStyle: 'rounded',
    },
  },
  {
    id: 'crisp-minimal',
    name: 'Crisp Minimal',
    description: 'Clean white gallery layout with modern sans type.',
    theme: {
      bgColor: '#FFFFFF',
      surfaceColor: '#F6F5F3',
      textColor: '#1E1D1B',
      mutedTextColor: '#66635E',
      accentColor: '#1E1D1B',
      accentTextColor: '#FFFFFF',
      fontStyle: 'minimal',
      containerWidth: 'narrow',
      buttonStyle: 'square',
    },
  },
  {
    id: 'botanical-sage',
    name: 'Botanical Sage',
    description: 'Calm wellness aesthetic for skincare and self-care.',
    theme: {
      bgColor: '#F5F7F4',
      surfaceColor: '#FFFFFF',
      textColor: '#243026',
      mutedTextColor: '#58695B',
      accentColor: '#2D5F36',
      accentTextColor: '#FFFFFF',
      fontStyle: 'modern',
      containerWidth: 'standard',
      buttonStyle: 'pill',
    },
  },
  {
    id: 'midnight-luxe',
    name: 'Midnight Luxe',
    description: 'High-contrast dark campaign theme with rose gold accent.',
    theme: {
      bgColor: '#191716',
      surfaceColor: '#24211F',
      textColor: '#F6F2EE',
      mutedTextColor: '#B8ADA4',
      accentColor: '#C98996',
      accentTextColor: '#191716',
      fontStyle: 'editorial',
      containerWidth: 'standard',
      buttonStyle: 'pill',
    },
  },
];

export const DEFAULT_LANDING_DISCLOSURE =
  'Disclosure: Some links on this page are affiliate links. If you purchase through them, we may earn a small commission at no extra cost to you.';

export const CAMPAIGN_CHANNEL_SUGGESTIONS = [
  'Instagram',
  'TikTok',
  'Pinterest',
  'Email Newsletter',
  'Paid Ads',
  'YouTube',
  'Influencer Collab',
  'Seasonal Promo',
];
