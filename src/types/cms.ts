export type UserRole = 'super_admin' | 'editor' | 'author';
export type UserStatus = 'active' | 'disabled';

export interface CmsUser {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  status: UserStatus;
  bio?: string;
  avatarUrl?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface RoleAssignment {
  email: string;
  displayName: string;
  role: UserRole;
  status: UserStatus;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type CategoryScope = 'all' | 'reviews' | 'blog';

export interface Category {
  id: string;
  name: string;
  slug: string;
  description: string;
  bannerImage?: string;
  bannerAlt?: string;
  parentSlug: string; // '' for top-level, or parent category slug
  categoryType?: CategoryScope; // defaults to 'all' for backwards compatibility
  seoTitle?: string;
  seoDescription?: string;
  sortOrder: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Product {
  id: string;
  name: string;
  brand: string;
  image: string;
  imageAlt?: string;
  morePhotos?: string[];
  description: string;
  categorySlug: string;
  subcategorySlug?: string;
  price: string;
  priceNotePrivate?: string;
  rating: number;
  ratingVerified: boolean;
  marketplace?: string;
  asin?: string;
  amazonUrl: string;
  network?: string;
  brandStorefrontUrl?: string;
  pros?: string[];
  cons?: string[];
  affiliateLinkId?: string;
  relatedArticleSlug?: string;
  featured: boolean;
  editorsFavorite: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SpecRow {
  label: string;
  value: string;
}

export interface FaqItem {
  question: string;
  answer: string;
}

export type ArticleStatus = 'published' | 'draft' | 'scheduled' | 'unpublished';

export interface Article {
  id: string;
  title: string;
  slug: string;
  featuredImage?: string;
  featuredImageAlt?: string;
  shortDescription: string;
  content: string;
  summary?: string;
  productOverview?: string;
  designQuality?: string;
  performanceExperience?: string;
  whoShouldBuy?: string;
  whoMightSkip?: string;
  finalVerdict?: string;
  specs?: SpecRow[];
  pros?: string[];
  cons?: string[];
  faqs?: FaqItem[];
  authorId: string;
  authorName: string;
  authorBio?: string;
  authorAvatar?: string;
  categorySlug: string;
  subcategorySlug?: string;
  tags?: string[];
  status: ArticleStatus;
  publishedAt?: string;
  scheduledAt?: string;
  productId?: string;
  productName?: string;
  productRating?: number;
  ratingVerified?: boolean;
  amazonUrl?: string;
  affiliateLinkId?: string;
  seoTitle?: string;
  metaDescription?: string;
  focusKeywords?: string;
  canonicalUrl?: string;
  ogImage?: string;
  noIndex?: boolean;
  bestPick?: boolean;
  featured?: boolean;
  pinned?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface MediaItem {
  id: string;
  filename: string;
  url: string;
  altText: string;
  mimeType: string;
  sizeBytes: number;
  uploadedBy: string;
  createdAt?: unknown;
}

export interface AffiliateLink {
  id: string;
  label: string;
  destinationUrl: string;
  productId?: string;
  productName?: string;
  clicks: number;
  active: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Subscriber {
  id: string;
  email: string;
  status: 'subscribed' | 'unsubscribed';
  source: string;
  consentGiven?: boolean;
  consentText?: string;
  consentTimestamp?: string;
  createdAt?: unknown;
}

export interface ContactMessage {
  id: string;
  name: string;
  email: string;
  subject: string;
  message: string;
  read: boolean;
  createdAt?: unknown;
}

export interface GlobalSettingsData {
  brandName: string;
  tagline: string;
  logoUrl: string;
  faviconUrl: string;
  contactEmail: string;
  contactLocation: string;
  socialInstagram: string;
  socialPinterest: string;
  socialTiktok: string;
  socialYoutube: string;
  footerDescription: string;
  affiliateDisclosureShort: string;
  seoDefaultTitle: string;
  seoDefaultDescription: string;
  seoOgImage: string;
  robotsAllowIndexing: boolean;
  googleSiteVerification?: string;
}

export interface HomepageSettingsData {
  heroHeading: string;
  heroDescription: string;
  heroPrimaryCta: string;
  heroSecondaryCta: string;
  heroImage: string;
  heroImageAlt: string;
  promoBannerEnabled: boolean;
  promoBannerText: string;
  showHero: boolean;
  showFeaturedPicks: boolean;
  showCategories: boolean;
  showLatestReviews: boolean;
  showEditorsFavorites: boolean;
  showNewsletter: boolean;
  newsletterHeading: string;
  newsletterDescription: string;
  featuredTitle: string;
  categoriesTitle: string;
  latestReviewsTitle: string;
  editorsFavoritesTitle: string;
}

export interface ActivityLog {
  id: string;
  actorId: string;
  actorName: string;
  action: string;
  targetType: string;
  targetTitle: string;
  createdAt?: unknown;
}

export interface PublicAuthor {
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
  updatedAt?: unknown;
}

export interface ArticleStat {
  id: string;
  articleId: string;
  slug?: string;
  views: number;
  sourceGoogle: number;
  sourcePinterest: number;
  sourceDirect: number;
  sourceReferral: number;
  updatedAt?: unknown;
}

export interface ArticleRevision {
  id: string;
  articleId: string;
  title: string;
  slug?: string;
  shortDescription?: string;
  summary?: string;
  content: string;
  status: ArticleStatus;
  editorId: string;
  editorName: string;
  createdAt?: unknown;
}

export interface ArticleTemplate {
  id: string;
  name: string;
  description?: string;
  categorySlug?: string;
  summaryTemplate?: string;
  contentTemplate: string;
  specs?: SpecRow[];
  faqs?: FaqItem[];
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface RedirectRule {
  id: string;
  fromPath: string;
  toPath: string;
  statusCode: 301 | 302;
  active: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type ArticleCommentKind = 'thought' | 'question' | 'answer';

export interface ArticleComment {
  id: string;
  articleId: string;
  articleSlug: string;
  authorName: string;
  content: string;
  rating?: number;
  helpful?: boolean;
  kind?: ArticleCommentKind;
  parentId?: string;
  topic?: string;
  isOfficial?: boolean;
  status: 'pending' | 'approved' | 'spam';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AffiliateClick {
  id: string;
  productId?: string;
  productName?: string;
  articleId?: string;
  articleSlug?: string;
  affiliateLinkId?: string;
  source: string;
  createdAt?: unknown;
}
