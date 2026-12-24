import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Bookmark, Check, Minus, Store, X } from 'lucide-react';
import { useQuickView } from '../context/QuickViewContext';
import { useSiteData } from '../context/SiteDataContext';
import { useWishlist } from '../context/WishlistContext';
import { trackAffiliateClick } from '../lib/cmsService';
import { getArticleUrl, isSafeHttpUrl } from '../lib/seo';
import { EditorialImage } from './EditorialImage';
import { AffiliateButton } from './AffiliateButton';

const CATEGORY_LABELS: Record<string, string> = {
  beauty: 'Beauty',
  fashion: 'Fashion',
  'home-decor': 'Home Decor',
};

function formatSlug(slug?: string): string {
  if (!slug) return '';
  return slug
    .split('-')
    .map((p) => (p ? p.charAt(0).toUpperCase() + p.slice(1) : ''))
    .join(' ');
}

export function ProductQuickViewModal() {
  const { activeProduct, closeQuickView } = useQuickView();
  const { articles, categories } = useSiteData();
  const { isProductSaved, toggleProductWishlist, trackRecentlyViewedProduct, openDrawer } =
    useWishlist();
  const [activePhotoIdx, setActivePhotoIdx] = useState(0);
  const [closing, setClosing] = useState(false);

  const product = activeProduct;

  useEffect(() => {
    if (!product) return;
    setClosing(false);
    setActivePhotoIdx(0);
    trackRecentlyViewedProduct(product);
  }, [product, trackRecentlyViewedProduct]);

  const handleClose = () => {
    if (closing) return;
    setClosing(true);
    window.setTimeout(() => {
      closeQuickView();
      setClosing(false);
    }, 180);
  };

  useEffect(() => {
    if (!product) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        handleClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  });

  const linkedArticle = useMemo(() => {
    if (!product) return undefined;
    return articles.find(
      (a) => a.slug === product.relatedArticleSlug || a.productId === product.id
    );
  }, [articles, product]);

  const galleryImages = useMemo(() => {
    if (!product) return [];
    const list = [
      product.image,
      ...(product.morePhotos || []),
      linkedArticle?.featuredImage,
    ].filter((u): u is string => Boolean(u && u.trim()));
    return Array.from(new Set(list));
  }, [product, linkedArticle?.featuredImage]);

  if (!product) return null;

  const categoryObj = categories.find((c) => c.slug === product.categorySlug && !c.parentSlug);
  const subObj = product.subcategorySlug
    ? categories.find(
        (c) => c.slug === product.subcategorySlug && c.parentSlug === product.categorySlug
      )
    : undefined;
  const categoryLabel =
    categoryObj?.name || CATEGORY_LABELS[product.categorySlug] || formatSlug(product.categorySlug);
  const subLabel = subObj?.name || formatSlug(product.subcategorySlug);

  const reviewPath = linkedArticle
    ? getArticleUrl(linkedArticle)
    : product.relatedArticleSlug
    ? `/reviews/${product.relatedArticleSlug}`
    : '';
  const hasReviewLink = Boolean(linkedArticle || product.relatedArticleSlug);

  const pros =
    product.pros && product.pros.length > 0
      ? product.pros
      : linkedArticle?.pros || [];
  const cons =
    product.cons && product.cons.length > 0
      ? product.cons
      : linkedArticle?.cons || [];
  const specs = (linkedArticle?.specs || [])
    .filter((s) => s.label?.trim() && s.value?.trim())
    .slice(0, 4);

  const primaryImage = galleryImages[activePhotoIdx] || galleryImages[0] || product.image;
  const saved = isProductSaved(product.id);
  const hasAmazonUrl = isSafeHttpUrl(product.amazonUrl);
  const hasStorefrontUrl = isSafeHttpUrl(product.brandStorefrontUrl);

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center p-4 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="quick-view-product-title"
    >
      {/* Backdrop */}
      <button
        type="button"
        aria-label="Close product quick view"
        onClick={handleClose}
        className={`fixed inset-0 bg-[#34312F]/45 backdrop-blur-[2px] cursor-pointer ${
          closing ? 'modal-backdrop-exit' : 'modal-backdrop-transition'
        }`}
      />

      {/* Modal Panel */}
      <div
        className={`relative z-10 w-full max-w-4xl max-h-[90vh] overflow-y-auto overscroll-contain bg-[#FFFDFA] border border-[#EAE1D6] rounded-3xl matte-shadow-sm ${
          closing ? 'modal-backdrop-exit' : 'panel-transition'
        }`}
      >
        <button
          type="button"
          onClick={handleClose}
          aria-label="Close quick view"
          className="absolute top-4 right-4 z-20 w-9 h-9 rounded-full bg-[#FCF9F4] border border-[#EAE1D6] text-[#4A4643] hover:text-[#34312F] hover:border-[#C9A98F] flex items-center justify-center transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" strokeWidth={1.8} />
        </button>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-6 sm:gap-8 p-5 sm:p-8">
          {/* Gallery */}
          <div className="md:col-span-6 space-y-3">
            <div className="aspect-[4/3] rounded-2xl overflow-hidden border border-[#EAE1D6] bg-[#F2EAE2]">
              <EditorialImage
                src={primaryImage}
                alt={product.imageAlt || product.name}
                eager
                fallbackTitle={product.name}
                className="w-full h-full object-cover"
              />
            </div>

            {galleryImages.length > 1 && (
              <div className="grid grid-cols-5 gap-2">
                {galleryImages.slice(0, 5).map((photo, idx) => {
                  const isSelected = idx === activePhotoIdx;
                  return (
                    <button
                      key={`${photo}-${idx}`}
                      type="button"
                      onClick={() => setActivePhotoIdx(idx)}
                      aria-label={`View photo ${idx + 1}`}
                      aria-pressed={isSelected}
                      className={`aspect-square rounded-xl overflow-hidden border bg-[#F8F4F0] transition-all cursor-pointer ${
                        isSelected
                          ? 'border-[#A56572] ring-2 ring-[#A56572]/35'
                          : 'border-[#E7DFD7] hover:border-[#C9A98F]'
                      }`}
                    >
                      <EditorialImage
                        src={photo}
                        alt={`${product.name} photo ${idx + 1}`}
                        className="w-full h-full object-cover"
                      />
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Details */}
          <div className="md:col-span-6 flex flex-col justify-between gap-5 pr-2">
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2 text-xs text-[#7B736C] pr-8">
                <span className="uppercase tracking-widest font-medium text-[#A56572]">
                  {categoryLabel}
                  {subLabel ? ` · ${subLabel}` : ''}
                </span>
                {product.editorsFavorite && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-medium text-[#8C715B]">Editor&apos;s Favorite</span>
                  </>
                )}
              </div>

              <h2
                id="quick-view-product-title"
                className="font-serif text-2xl sm:text-3xl font-semibold text-[#34312F] leading-snug"
              >
                {product.name}
              </h2>

              <div className="flex flex-wrap items-center gap-3 text-xs text-[#7B736C]">
                {product.brand && (
                  <span>
                    By{' '}
                    {hasStorefrontUrl ? (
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
                            source: 'quickview-brand',
                          })
                        }
                        className="text-[#34312F] underline underline-offset-2 hover:text-[#A56572]"
                      >
                        {product.brand}
                      </a>
                    ) : (
                      <span className="text-[#34312F] font-medium">{product.brand}</span>
                    )}
                  </span>
                )}
              </div>

              <p className="text-sm text-[#5E5751] leading-relaxed">
                {product.description}
              </p>

              {(pros.length > 0 || cons.length > 0) && (
                <div className="pt-3 border-t border-[#EFE8E1] grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {pros.length > 0 && (
                    <div>
                      <p className="text-[11px] uppercase tracking-wider font-medium text-[#7B736C] mb-2">
                        Highlights
                      </p>
                      <ul className="space-y-1.5 text-xs text-[#4A4643]">
                        {pros.slice(0, 3).map((pro, i) => (
                          <li key={i} className="flex items-start gap-2">
                            <Check className="w-3.5 h-3.5 text-[#A56572] shrink-0 mt-0.5" strokeWidth={2} />
                            <span>{pro}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {cons.length > 0 && (
                    <div>
                      <p className="text-[11px] uppercase tracking-wider font-medium text-[#7B736C] mb-2">
                        Good to Know
                      </p>
                      <ul className="space-y-1.5 text-xs text-[#5E5751]">
                        {cons.slice(0, 3).map((con, i) => (
                          <li key={i} className="flex items-start gap-2">
                            <Minus className="w-3.5 h-3.5 text-[#9B9188] shrink-0 mt-0.5" strokeWidth={2} />
                            <span>{con}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}

              {specs.length > 0 && (
                <dl className="pt-3 border-t border-[#EFE8E1] grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
                  {specs.map((spec, i) => (
                    <div key={`${spec.label}-${i}`}>
                      <dt className="text-[#8A8078]">{spec.label}</dt>
                      <dd className="text-[#34312F] font-medium">{spec.value}</dd>
                    </div>
                  ))}
                </dl>
              )}
            </div>

            <div className="pt-4 border-t border-[#EFE8E1] space-y-3">
              <div className="flex flex-wrap items-center gap-2.5">
                {hasAmazonUrl ? (
                  <AffiliateButton
                    url={product.amazonUrl}
                    affiliateLinkId={product.affiliateLinkId}
                    productId={product.id}
                    productName={product.name}
                    articleId={linkedArticle?.id}
                    articleSlug={product.relatedArticleSlug}
                    source="quickview-cta"
                    label="Check Price"
                  />
                ) : hasStorefrontUrl ? (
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
                        source: 'quickview-store',
                      })
                    }
                    className="inline-flex items-center gap-2 px-5 py-3 rounded-full bg-[#A56572] hover:bg-[#925562] text-white text-sm font-medium transition-colors"
                  >
                    <Store className="w-4 h-4" strokeWidth={1.75} />
                    <span>Visit Store</span>
                  </a>
                ) : null}

                <button
                  type="button"
                  onClick={() => toggleProductWishlist(product)}
                  aria-pressed={saved}
                  className={`inline-flex items-center gap-2 px-4 py-3 rounded-full border text-sm font-medium transition-colors cursor-pointer ${
                    saved
                      ? 'bg-[#F4E8E5] border-[#E2C9C2] text-[#7D4652] hover:bg-[#ECD9D4]'
                      : 'bg-[#FCF9F4] border-[#DFD5CA] text-[#34312F] hover:border-[#A56572] hover:text-[#A56572]'
                  }`}
                >
                  <Bookmark
                    className={`w-4 h-4 ${saved ? 'fill-current text-[#A56572]' : ''}`}
                    strokeWidth={1.75}
                  />
                  <span>{saved ? 'Saved' : 'Save Pick'}</span>
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
                {hasReviewLink ? (
                  <Link
                    to={reviewPath}
                    onClick={handleClose}
                    className="group inline-flex items-center gap-1.5 font-medium text-[#34312F] hover:text-[#A56572] transition-colors"
                  >
                    <span>Read Full Review</span>
                    <ArrowRight className="w-3.5 h-3.5 transition-transform duration-200 group-hover:translate-x-0.5" />
                  </Link>
                ) : (
                  <span />
                )}

                {saved && (
                  <button
                    type="button"
                    onClick={() => {
                      handleClose();
                      openDrawer();
                    }}
                    className="font-medium text-[#A56572] hover:text-[#7D4652] underline underline-offset-4 cursor-pointer"
                  >
                    View Wishlist
                  </button>
                )}
              </div>

              {(hasAmazonUrl || hasStorefrontUrl) && (
                <p className="text-[11px] text-[#7B736C] leading-relaxed">
                  Affiliate link: SoftLifePicks may earn a commission on qualifying purchases at no extra cost to you.
                </p>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
