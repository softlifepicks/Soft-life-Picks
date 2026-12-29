import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  ChevronDown,
  ChevronUp,
  Eye,
  Heart,
  Home,
  RotateCcw,
  ShoppingBag,
  Sparkles,
  Star,
  Clock,
  Wallet,
} from 'lucide-react';
import { useSiteData } from '../context/SiteDataContext';
import { useWishlist } from '../context/WishlistContext';
import { useQuickView } from '../context/QuickViewContext';
import { trackAffiliateClick } from '../lib/cmsService';
import { isProductReviewArticle } from '../lib/articleKind';
import { getArticleUrl, getReadingTimeMinutes, isSafeHttpUrl } from '../lib/seo';
import type { Article, Product } from '../types/cms';
import { EditorialImage } from './EditorialImage';
import { RatingStars } from './RatingStars';

type FocusOption = 'beauty' | 'fashion' | 'home-decor' | 'all';
type BudgetOption = 'under35' | 'mid' | 'luxe' | 'any';
type PriorityOption = 'rating' | 'favorite' | 'quick' | 'value';

interface QuizAnswerState {
  focus: FocusOption | null;
  budget: BudgetOption | null;
  priority: PriorityOption | null;
}

interface QuizCandidate {
  id: string;
  title: string;
  subtitle: string;
  image: string;
  imageAlt: string;
  categorySlug: string;
  priceLabel: string;
  priceNumber: number | null;
  rating: number;
  ratingVerified: boolean;
  isFeatured: boolean;
  readingMinutes: number | null;
  reviewUrl: string;
  shopUrl: string;
  product?: Product;
  article?: Article;
}

interface ScoredMatch {
  candidate: QuizCandidate;
  score: number;
  reasons: string[];
}

const CATEGORY_LABELS: Record<string, string> = {
  beauty: 'Beauty',
  fashion: 'Fashion',
  'home-decor': 'Home Decor',
};

const FOCUS_OPTIONS: Array<{
  id: FocusOption;
  label: string;
  hint: string;
  icon: typeof Sparkles;
}> = [
  { id: 'beauty', label: 'Beauty & Skincare', hint: 'Glow, calm & daily rituals', icon: Sparkles },
  { id: 'fashion', label: 'Fashion & Wardrobe', hint: 'Soft layers & timeless staples', icon: ShoppingBag },
  { id: 'home-decor', label: 'Home & Serenity', hint: 'Cozy rooms & tactile accents', icon: Home },
  { id: 'all', label: 'Surprise Me', hint: 'Mix from every category', icon: Heart },
];

const BUDGET_OPTIONS: Array<{ id: BudgetOption; label: string; hint: string }> = [
  { id: 'under35', label: 'Under $35', hint: 'Small everyday treats' },
  { id: 'mid', label: '$35 – $85', hint: 'Thoughtful mid-range picks' },
  { id: 'luxe', label: '$85+', hint: 'Lasting investment pieces' },
  { id: 'any', label: 'Any Budget', hint: 'Focus on fit over price' },
];

const PRIORITY_OPTIONS: Array<{
  id: PriorityOption;
  label: string;
  hint: string;
  icon: typeof Star;
}> = [
  { id: 'rating', label: 'Top Rated', hint: 'Highest reader & test scores', icon: Star },
  { id: 'favorite', label: "Editor's Favorite", hint: 'Our most-loved daily staples', icon: Heart },
  { id: 'quick', label: 'Quick 3-Min Read', hint: 'Fast honest verdict & pros', icon: Clock },
  { id: 'value', label: 'Best Everyday Value', hint: 'Lowest price-to-quality ratio', icon: Wallet },
];

function parseNumericPrice(priceText?: string): number | null {
  if (!priceText) return null;
  const cleaned = priceText.replace(/,/g, '');
  const match = cleaned.match(/(\d+(?:\.\d{1,2})?)/);
  if (!match) return null;
  const num = Number.parseFloat(match[1]);
  return Number.isFinite(num) && num > 0 ? num : null;
}

function matchesBudget(price: number | null, budget: BudgetOption): boolean {
  if (budget === 'any' || price === null) return false;
  if (budget === 'under35') return price < 35;
  if (budget === 'mid') return price >= 35 && price <= 85;
  return price > 85;
}

function formatCategoryLabel(slug: string): string {
  return CATEGORY_LABELS[slug] || slug.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

export function SoftLifeQuizFinder({ variant = 'editorial' }: { variant?: 'editorial' | 'compact' }) {
  const { products, articles } = useSiteData();
  const { isProductSaved, toggleProductWishlist, trackRecentlyViewedProduct } = useWishlist();
  const { openQuickView } = useQuickView();

  const [expanded, setExpanded] = useState(variant === 'editorial');
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [answers, setAnswers] = useState<QuizAnswerState>({
    focus: null,
    budget: null,
    priority: null,
  });

  const candidates = useMemo<QuizCandidate[]>(() => {
    const publishedArticles = articles.filter((a) => a.status === 'published');
    const articleBySlug = new Map<string, Article>();
    const articleByProductId = new Map<string, Article>();

    publishedArticles.forEach((art) => {
      articleBySlug.set(art.slug, art);
      if (art.productId) articleByProductId.set(art.productId, art);
    });

    const list: QuizCandidate[] = [];
    const coveredArticleIds = new Set<string>();

    products.forEach((product) => {
      const linked =
        (product.relatedArticleSlug ? articleBySlug.get(product.relatedArticleSlug) : undefined) ||
        articleByProductId.get(product.id);
      if (linked) coveredArticleIds.add(linked.id);

      const priceNumber = parseNumericPrice(product.price);
      const safeShop = isSafeHttpUrl(product.amazonUrl)
        ? product.amazonUrl
        : isSafeHttpUrl(product.brandStorefrontUrl)
        ? product.brandStorefrontUrl || ''
        : '';

      list.push({
        id: `prod:${product.id}`,
        title: product.name,
        subtitle: product.brand || product.description || '',
        image: product.image || linked?.featuredImage || '',
        imageAlt: product.imageAlt || product.name,
        categorySlug: product.categorySlug || linked?.categorySlug || 'beauty',
        priceLabel: (product.price || '').trim(),
        priceNumber,
        rating: typeof product.rating === 'number' ? product.rating : 0,
        ratingVerified: Boolean(product.ratingVerified),
        isFeatured: Boolean(product.editorsFavorite || product.featured || linked?.bestPick),
        readingMinutes: linked ? getReadingTimeMinutes(linked) : null,
        reviewUrl: linked ? getArticleUrl(linked) : '/reviews',
        shopUrl: safeShop,
        product,
        article: linked,
      });
    });

    publishedArticles.forEach((art) => {
      if (coveredArticleIds.has(art.id)) return;
      if (!isProductReviewArticle(art)) return;
      const safeShop = isSafeHttpUrl(art.amazonUrl) ? art.amazonUrl || '' : '';
      list.push({
        id: `art:${art.id}`,
        title: art.productName?.trim() || art.title,
        subtitle: art.shortDescription || art.summary || '',
        image: art.featuredImage || '',
        imageAlt: art.featuredImageAlt || art.title,
        categorySlug: art.categorySlug || 'beauty',
        priceLabel: '',
        priceNumber: null,
        rating: typeof art.productRating === 'number' ? art.productRating : 0,
        ratingVerified: Boolean(art.ratingVerified),
        isFeatured: Boolean(art.bestPick || art.featured || art.pinned),
        readingMinutes: getReadingTimeMinutes(art),
        reviewUrl: getArticleUrl(art),
        shopUrl: safeShop,
        article: art,
      });
    });

    return list;
  }, [products, articles]);

  const matches = useMemo<ScoredMatch[]>(() => {
    const { focus, budget, priority } = answers;
    if (step !== 4 || !focus || !budget || !priority) return [];

    const scored = candidates.map((candidate) => {
      let score = 0;
      const reasons: string[] = [];

      if (focus === 'all') {
        score += 15;
      } else if (candidate.categorySlug === focus) {
        score += 45;
        reasons.push(formatCategoryLabel(candidate.categorySlug));
      } else {
        score -= 10;
      }

      if (budget !== 'any') {
        if (matchesBudget(candidate.priceNumber, budget)) {
          score += 30;
          reasons.push(
            budget === 'under35' ? 'Under $35' : budget === 'mid' ? '$35–$85' : '$85+'
          );
        } else if (candidate.priceNumber !== null) {
          score -= 8;
        }
      }

      if (priority === 'rating' && candidate.rating > 0) {
        score += Math.round(candidate.rating * 6);
        if (candidate.rating >= 4.5) reasons.push(`${candidate.rating.toFixed(1)}★ Rated`);
      } else if (priority === 'favorite') {
        if (candidate.isFeatured) {
          score += 28;
          reasons.push("Editor's Pick");
        }
      } else if (priority === 'quick') {
        if (candidate.readingMinutes !== null && candidate.readingMinutes <= 4) {
          score += 26;
          reasons.push(`${candidate.readingMinutes} min read`);
        } else if (candidate.readingMinutes !== null) {
          score += Math.max(0, 20 - candidate.readingMinutes * 2);
        }
      } else if (priority === 'value') {
        if (candidate.priceNumber !== null && candidate.priceNumber <= 40) {
          score += 24;
          reasons.push('Everyday Value');
        } else if (candidate.priceNumber !== null && candidate.priceNumber <= 75) {
          score += 12;
        }
      }

      if (candidate.isFeatured && priority !== 'favorite') {
        score += 6;
      }
      if (candidate.image) score += 3;

      if (reasons.length === 0) {
        reasons.push(formatCategoryLabel(candidate.categorySlug));
      }

      return { candidate, score, reasons: reasons.slice(0, 3) };
    });

    return scored
      .sort((a, b) => b.score - a.score || b.candidate.rating - a.candidate.rating)
      .slice(0, 3);
  }, [candidates, step, answers]);

  if (candidates.length === 0) {
    return null;
  }

  const handleReset = () => {
    setAnswers({ focus: null, budget: null, priority: null });
    setStep(1);
  };

  const handleSelectFocus = (focus: FocusOption) => {
    setAnswers((prev) => ({ ...prev, focus }));
    setStep(2);
  };

  const handleSelectBudget = (budget: BudgetOption) => {
    setAnswers((prev) => ({ ...prev, budget }));
    setStep(3);
  };

  const handleSelectPriority = (priority: PriorityOption) => {
    setAnswers((prev) => ({ ...prev, priority }));
    setStep(4);
  };

  const quizContent = (
    <div className="bg-[#FFFDFA] border border-[#E8DDD4] rounded-3xl p-6 sm:p-8 lg:p-10 matte-shadow-xs">
      {/* Header & Progress */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-7">
        <div>
          <p className="inline-flex items-center gap-1.5 text-xs uppercase tracking-widest text-[#A56572] font-medium mb-2">
            <Sparkles className="w-3.5 h-3.5" />
            <span>Interactive Matchmaker</span>
          </p>
          <h2 className="font-serif text-2xl sm:text-3xl font-semibold text-[#34312F]">
            {step === 4 ? 'Your Curated Soft-Life Picks' : 'Find Your Soft-Life Match'}
          </h2>
          <p className="text-sm text-[#6B645E] mt-1">
            {step === 4
              ? 'Matched directly from our tested catalog using your preferences.'
              : 'Answer three quick questions and we will pull the best real picks from our archive.'}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {[1, 2, 3].map((dot) => {
            const done = step > dot;
            const current = step === dot;
            return (
              <span
                key={dot}
                className={`h-1.5 rounded-full transition-all duration-300 ${
                  current
                    ? 'w-8 bg-[#A56572]'
                    : done
                    ? 'w-5 bg-[#34312F]'
                    : 'w-5 bg-[#E6DCD4]'
                }`}
              />
            );
          })}
          <span className="text-[11px] font-medium text-[#7B736C] ml-1.5 tabular-nums">
            {step === 4 ? 'Done' : `${step}/3`}
          </span>
        </div>
      </div>

      {/* Step 1: Focus Area */}
      {step === 1 && (
        <div className="space-y-4">
          <p className="text-xs uppercase tracking-wider font-medium text-[#7B736C]">
            Step 1 — What are you refreshing today?
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            {FOCUS_OPTIONS.map((opt) => {
              const Icon = opt.icon;
              const selected = answers.focus === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleSelectFocus(opt.id)}
                  className={`group text-left p-4 rounded-2xl border transition-all duration-200 cursor-pointer ${
                    selected
                      ? 'bg-[#F8F1F2] border-[#A56572]'
                      : 'bg-[#FAF7F4] border-[#E8DDD4] hover:border-[#A56572] hover:bg-white'
                  }`}
                >
                  <div className="w-9 h-9 rounded-full bg-white border border-[#E8DDD4] flex items-center justify-center mb-3 text-[#A56572] group-hover:scale-105 transition-transform">
                    <Icon className="w-4 h-4" />
                  </div>
                  <p className="font-serif text-lg font-semibold text-[#34312F] leading-snug">
                    {opt.label}
                  </p>
                  <p className="text-xs text-[#6B645E] mt-1">{opt.hint}</p>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Step 2: Budget */}
      {step === 2 && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs uppercase tracking-wider font-medium text-[#7B736C]">
              Step 2 — Pick your comfort budget
            </p>
            <button
              type="button"
              onClick={() => setStep(1)}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#6B645E] hover:text-[#34312F] cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back</span>
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            {BUDGET_OPTIONS.map((opt) => {
              const selected = answers.budget === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleSelectBudget(opt.id)}
                  className={`text-left p-5 rounded-2xl border transition-all duration-200 cursor-pointer ${
                    selected
                      ? 'bg-[#F8F1F2] border-[#A56572]'
                      : 'bg-[#FAF7F4] border-[#E8DDD4] hover:border-[#A56572] hover:bg-white'
                  }`}
                >
                  <p className="font-serif text-xl font-semibold text-[#34312F]">{opt.label}</p>
                  <p className="text-xs text-[#6B645E] mt-1.5">{opt.hint}</p>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Step 3: Priority */}
      {step === 3 && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs uppercase tracking-wider font-medium text-[#7B736C]">
              Step 3 — What matters most to you?
            </p>
            <button
              type="button"
              onClick={() => setStep(2)}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#6B645E] hover:text-[#34312F] cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back</span>
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            {PRIORITY_OPTIONS.map((opt) => {
              const Icon = opt.icon;
              const selected = answers.priority === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleSelectPriority(opt.id)}
                  className={`group text-left p-4 rounded-2xl border transition-all duration-200 cursor-pointer ${
                    selected
                      ? 'bg-[#F8F1F2] border-[#A56572]'
                      : 'bg-[#FAF7F4] border-[#E8DDD4] hover:border-[#A56572] hover:bg-white'
                  }`}
                >
                  <div className="w-9 h-9 rounded-full bg-white border border-[#E8DDD4] flex items-center justify-center mb-3 text-[#A56572] group-hover:scale-105 transition-transform">
                    <Icon className="w-4 h-4" />
                  </div>
                  <p className="font-serif text-lg font-semibold text-[#34312F] leading-snug">
                    {opt.label}
                  </p>
                  <p className="text-xs text-[#6B645E] mt-1">{opt.hint}</p>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Step 4: Matched Results */}
      {step === 4 && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {matches.map(({ candidate, reasons }) => {
              const saved = candidate.product ? isProductSaved(candidate.product.id) : false;
              return (
                <article
                  key={candidate.id}
                  className="group bg-[#FAF7F4] border border-[#E8DDD4] rounded-2xl overflow-hidden flex flex-col"
                >
                  <div className="relative aspect-[4/3] bg-[#F2EAE2] overflow-hidden">
                    <Link
                      to={candidate.reviewUrl}
                      onClick={() => {
                        if (candidate.product) trackRecentlyViewedProduct(candidate.product);
                      }}
                      className="block w-full h-full"
                    >
                      <EditorialImage
                        src={candidate.image}
                        alt={candidate.imageAlt}
                        fallbackTitle={candidate.title}
                        className="w-full h-full object-cover matte-img-zoom"
                      />
                    </Link>
                    {candidate.product && (
                      <div className="absolute top-3 right-3 flex flex-col gap-1.5">
                        <button
                          type="button"
                          onClick={() => toggleProductWishlist(candidate.product!)}
                          aria-label={saved ? 'Remove from wishlist' : 'Save to wishlist'}
                          aria-pressed={saved}
                          className={`w-8 h-8 rounded-full border flex items-center justify-center transition-colors cursor-pointer ${
                            saved
                              ? 'bg-[#A56572] border-[#A56572] text-white'
                              : 'bg-[#FCF9F4] border-[#EAE1D6] text-[#4A4643] hover:text-[#A56572]'
                          }`}
                        >
                          <Bookmark className={`w-3.5 h-3.5 ${saved ? 'fill-current' : ''}`} />
                        </button>
                        <button
                          type="button"
                          onClick={() => openQuickView(candidate.product!)}
                          aria-label={`Quick view ${candidate.title}`}
                          className="w-8 h-8 rounded-full border bg-[#FCF9F4] border-[#EAE1D6] text-[#4A4643] hover:text-[#A56572] flex items-center justify-center transition-colors cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="p-5 flex-1 flex flex-col">
                    <div className="flex flex-wrap items-center gap-1.5 mb-2.5">
                      {reasons.map((reason) => (
                        <span
                          key={reason}
                          className="px-2 py-0.5 rounded-full bg-white border border-[#E5DBD1] text-[10px] font-medium text-[#7D4652]"
                        >
                          {reason}
                        </span>
                      ))}
                    </div>

                    <h3 className="font-serif text-lg font-semibold text-[#34312F] leading-snug mb-1">
                      <Link
                        to={candidate.reviewUrl}
                        onClick={() => {
                          if (candidate.product) trackRecentlyViewedProduct(candidate.product);
                        }}
                        className="hover:text-[#A56572] transition-colors"
                      >
                        {candidate.title}
                      </Link>
                    </h3>

                    {candidate.subtitle && (
                      <p className="text-xs text-[#6B645E] line-clamp-2 mb-3">
                        {candidate.subtitle}
                      </p>
                    )}

                    <div className="flex items-center justify-between gap-2 text-xs mb-4">
                      {candidate.rating > 0 ? (
                        <RatingStars
                          rating={candidate.rating}
                          verified={candidate.ratingVerified}
                          showValue
                        />
                      ) : (
                        <span className="text-[#7B736C]">
                          {candidate.readingMinutes ? `${candidate.readingMinutes} min read` : 'Editorial Pick'}
                        </span>
                      )}
                      {candidate.priceLabel && (
                        <span className="font-medium text-[#34312F] tabular-nums">
                          {candidate.priceLabel}
                        </span>
                      )}
                    </div>

                    <div className="mt-auto flex items-center gap-2 pt-3 border-t border-[#E8DDD4]">
                      <Link
                        to={candidate.reviewUrl}
                        onClick={() => {
                          if (candidate.product) trackRecentlyViewedProduct(candidate.product);
                        }}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-full bg-white border border-[#DFD5CA] hover:border-[#A56572] text-xs font-medium text-[#34312F] transition-colors"
                      >
                        <span>Read Review</span>
                        <ArrowRight className="w-3 h-3" />
                      </Link>
                      {candidate.shopUrl && (
                        <a
                          href={candidate.shopUrl}
                          target="_blank"
                          rel="noopener noreferrer sponsored nofollow"
                          onClick={() =>
                            trackAffiliateClick({
                              affiliateLinkId: candidate.product?.affiliateLinkId || candidate.article?.affiliateLinkId,
                              productId: candidate.product?.id || candidate.article?.productId,
                              productName: candidate.title,
                              articleId: candidate.article?.id,
                              articleSlug: candidate.article?.slug,
                              source: 'quiz_finder',
                            })
                          }
                          className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-full bg-[#34312F] hover:bg-[#4B4643] text-xs font-medium text-white transition-colors"
                        >
                          <span>Shop Pick</span>
                        </a>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#EFE8E1]">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={handleReset}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white border border-[#DFD5CA] hover:border-[#A56572] text-xs font-medium text-[#34312F] cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Retake Quiz</span>
              </button>
              <button
                type="button"
                onClick={() => setStep(3)}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#6B645E] hover:text-[#34312F] cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Adjust Priority</span>
              </button>
            </div>
            <Link
              to="/reviews"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#A56572] hover:text-[#34312F]"
            >
              <span>Explore Full Archive</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>
      )}
    </div>
  );

  if (variant === 'compact') {
    return (
      <div className="mb-8 space-y-3">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          className="w-full flex items-center justify-between gap-4 px-5 py-3.5 rounded-2xl bg-[#FFFDFA] border border-[#E5DBD1] hover:border-[#A56572] transition-colors cursor-pointer text-left"
        >
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-9 h-9 rounded-full bg-[#F8F1F2] text-[#A56572] flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <p className="font-serif text-base font-semibold text-[#34312F] leading-snug">
                Not sure which review to start with?
              </p>
              <p className="text-xs text-[#6B645E] truncate">
                Take our 3-question quiz to match real picks to your budget and routine.
              </p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1 text-xs font-medium text-[#A56572] whitespace-nowrap shrink-0">
            <span>{expanded ? 'Hide Quiz' : 'Take Quiz'}</span>
            {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </span>
        </button>

        {expanded && quizContent}
      </div>
    );
  }

  return (
    <section id="soft-life-quiz" className="cv-auto max-w-6xl mx-auto px-5 sm:px-8 py-14 sm:py-16">
      {quizContent}
    </section>
  );
}
