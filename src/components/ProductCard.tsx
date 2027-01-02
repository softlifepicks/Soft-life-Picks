import { memo } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Bookmark, Eye, Store } from 'lucide-react';
import type { Product } from '../types/cms';
import { EditorialImage } from './EditorialImage';
import { trackAffiliateClick } from '../lib/cmsService';
import { getArticleUrl, isSafeHttpUrl } from '../lib/seo';
import { prefetchRoute } from '../lib/routePrefetch';
import { useSiteData } from '../context/SiteDataContext';
import { useWishlist } from '../context/WishlistContext';
import { useQuickView } from '../context/QuickViewContext';

const CATEGORY_LABELS: Record<string, string> = {
  beauty: 'Beauty',
  fashion: 'Fashion',
  'home-decor': 'Home Decor',
};

export const ProductCard = memo(function ProductCard({ product }: { product: Product }) {
  const { articles } = useSiteData();
  const { isProductSaved, toggleProductWishlist, trackRecentlyViewedProduct } = useWishlist();
  const { openQuickView } = useQuickView();
  const saved = isProductSaved(product.id);
  const linked = articles.find(
    (a) => a.slug === product.relatedArticleSlug || a.productId === product.id
  );
  const reviewPath = linked
    ? getArticleUrl(linked)
    : product.relatedArticleSlug
    ? `/reviews/${product.relatedArticleSlug}`
    : '/reviews';
  const storeUrl = isSafeHttpUrl(product.brandStorefrontUrl)
    ? product.brandStorefrontUrl
    : isSafeHttpUrl(product.amazonUrl)
    ? product.amazonUrl
    : '';

  return (
    <article
      className="group matte-card rounded-2xl overflow-hidden flex flex-col"
      onMouseEnter={() => prefetchRoute(reviewPath)}
      onTouchStart={() => prefetchRoute(reviewPath)}
    >
      <div className="relative aspect-[4/3] overflow-hidden bg-[#F2EAE2]">
        <Link
          to={reviewPath}
          onFocus={() => prefetchRoute(reviewPath)}
          onClick={() => trackRecentlyViewedProduct(product)}
          className="block w-full h-full"
        >
          <EditorialImage
            src={product.image}
            alt={product.imageAlt || `${product.brand ? `${product.brand} ` : ''}${product.name}`}
            fallbackTitle={product.name}
            width={640}
            height={480}
            sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 25vw"
            className="w-full h-full object-cover matte-img-zoom"
          />
        </Link>
        {product.price && (
          <span className="absolute bottom-2.5 left-2.5 z-10 px-2.5 py-1 rounded-full bg-[#34312F]/85 text-white text-[11px] font-medium tabular-nums backdrop-blur-[2px]">
            {product.price}
          </span>
        )}
        <div className="absolute top-2.5 right-2.5 z-10 flex flex-col gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={() => toggleProductWishlist(product)}
            aria-label={
              saved
                ? `Remove ${product.name} from wishlist`
                : `Save ${product.name} to wishlist`
            }
            aria-pressed={saved}
            title={saved ? 'Remove from wishlist' : 'Save product pick to wishlist'}
            className={`w-9 h-9 rounded-full border flex items-center justify-center matte-shadow-xs transition-all duration-200 cursor-pointer ${
              saved
                ? 'bg-[#A56572] border-[#A56572] text-white hover:bg-[#925562]'
                : 'bg-[#FCF9F4]/95 border-[#EAE1D6] text-[#4A4643] hover:bg-[#FFFDFA] hover:text-[#A56572] hover:border-[#D9CBBF]'
            }`}
          >
            <Bookmark
              className={`w-4 h-4 ${saved ? 'fill-current' : ''}`}
              strokeWidth={1.75}
            />
          </button>
          <button
            type="button"
            onClick={() => openQuickView(product)}
            aria-label={`Quick view ${product.name}`}
            title="Quick view"
            className="w-9 h-9 rounded-full border bg-[#FCF9F4]/95 border-[#EAE1D6] text-[#4A4643] hover:bg-[#FFFDFA] hover:text-[#A56572] hover:border-[#D9CBBF] flex items-center justify-center matte-shadow-xs transition-all duration-200 cursor-pointer"
          >
            <Eye className="w-4 h-4" strokeWidth={1.75} />
          </button>
        </div>
      </div>

      <div className="p-4 sm:p-5 flex-1 flex flex-col">
        <div className="flex items-center justify-between gap-2 text-[11px] sm:text-xs text-[#7B736C] mb-1.5 sm:mb-2">
          <Link
            to={`/${product.categorySlug}`}
            className="uppercase tracking-wider font-medium text-[#A56572] hover:underline underline-offset-2"
          >
            {CATEGORY_LABELS[product.categorySlug] || product.categorySlug}
          </Link>
        </div>

        <h3 className="font-serif text-lg sm:text-xl font-semibold text-[#34312F] leading-snug mb-1">
          <Link
            to={reviewPath}
            onClick={() => trackRecentlyViewedProduct(product)}
            className="hover:text-[#A56572] transition-colors"
          >
            {product.name}
          </Link>
        </h3>

        <div className="mb-2.5 flex items-center gap-2 text-xs text-[#7B736C]">
          {isSafeHttpUrl(product.brandStorefrontUrl) ? (
            <a
              href={product.brandStorefrontUrl}
              target="_blank"
              rel="noopener noreferrer sponsored nofollow"
              onClick={() =>
                trackAffiliateClick({
                  affiliateLinkId: product.affiliateLinkId,
                  productId: product.id,
                  productName: product.name,
                  articleSlug: product.relatedArticleSlug,
                  source: 'product-card-brand',
                })
              }
              className="hover:text-[#34312F] underline underline-offset-2"
            >
              {product.brand}
            </a>
          ) : (
            <span>{product.brand}</span>
          )}
        </div>

        <p className="text-sm text-[#5E5751] leading-relaxed line-clamp-2 mb-4 sm:mb-5 flex-1">
          {product.description}
        </p>

        <div className="pt-3.5 sm:pt-4 border-t border-[#F3ECE6] flex items-center justify-between gap-2 flex-nowrap">
          <Link
            to={reviewPath}
            onClick={() => trackRecentlyViewedProduct(product)}
            className="group/link inline-flex items-center gap-1 min-h-[36px] text-[13px] font-medium text-[#34312F] hover:text-[#A56572] transition-colors whitespace-nowrap shrink-0"
          >
            <span>Read Review</span>
            <ArrowRight className="w-3.5 h-3.5 shrink-0 transition-transform duration-200 group-hover/link:translate-x-0.5" />
          </Link>
          {storeUrl && (
            <a
              href={storeUrl}
              target="_blank"
              rel="noopener noreferrer sponsored nofollow"
              onClick={() =>
                trackAffiliateClick({
                  affiliateLinkId: product.affiliateLinkId,
                  productId: product.id,
                  productName: product.name,
                  articleSlug: product.relatedArticleSlug,
                  source: 'product-card-store',
                })
              }
              className="inline-flex items-center gap-1 min-h-[34px] px-2.5 py-1.5 rounded-full bg-[#F4E8E5] hover:bg-[#A56572] text-[#7D4652] hover:text-white text-[11px] font-medium transition-colors whitespace-nowrap shrink-0"
            >
              <Store className="w-3.5 h-3.5 shrink-0" />
              <span>Visit Store</span>
            </a>
          )}
        </div>
      </div>
    </article>
  );
});
