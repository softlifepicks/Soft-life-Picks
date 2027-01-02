import { useRef, useState } from 'react';
import { ArrowRight, ChevronDown, ExternalLink, Quote, Sparkles } from 'lucide-react';
import { trackAffiliateClick } from '../../lib/cmsService';
import { sanitizeLandingUrl } from '../../lib/landingPageService';
import { sanitizeEditorialHtml } from '../../lib/sanitizeHtml';
import { buildResponsiveImageAttrs } from '../../lib/responsiveImages';
import {
  emitLandingCtaGtagEvent,
  formatAttributedClickSource,
  type UtmParams,
} from '../../lib/utmTracking';
import { LandingPageHeatmapCanvas } from './LandingPageHeatmapCanvas';
import type {
  LandingButtonStyle,
  LandingContainerWidth,
  LandingCtaButton,
  LandingFontStyle,
  LandingHeatmapOverlayConfig,
  LandingPage,
  LandingPageBlock,
} from '../../types/landingPage';
import { DEFAULT_LANDING_DISCLOSURE } from '../../types/landingPage';

function ResponsiveLandingImg({
  src,
  alt,
  sizes,
  className,
  loading,
  decoding,
  fetchPriority,
}: {
  src: string;
  alt: string;
  sizes: string;
  className?: string;
  loading?: 'lazy' | 'eager';
  decoding?: 'sync' | 'async';
  fetchPriority?: 'high' | 'low' | 'auto';
}) {
  const attrs = buildResponsiveImageAttrs(src, sizes);
  return (
    <img
      src={attrs.src}
      srcSet={attrs.srcSet}
      sizes={attrs.sizes}
      alt={alt}
      loading={loading}
      decoding={decoding}
      fetchPriority={fetchPriority}
      className={className}
    />
  );
}

interface LandingPageRendererProps {
  page: LandingPage;
  previewMode?: boolean;
  forceCompact?: boolean;
  variantTag?: 'A' | 'B';
  utmParams?: UtmParams;
  onConversionClick?: () => void;
  heatmapOverlay?: LandingHeatmapOverlayConfig;
}

function getContainerClass(width: LandingContainerWidth, forceCompact?: boolean): string {
  if (forceCompact) return 'max-w-full px-5';
  if (width === 'narrow') return 'max-w-3xl mx-auto px-5 sm:px-8';
  if (width === 'wide') return 'max-w-6xl mx-auto px-5 sm:px-8';
  return 'max-w-5xl mx-auto px-5 sm:px-8';
}

function getButtonRadiusClass(style: LandingButtonStyle): string {
  if (style === 'square') return 'rounded-none';
  if (style === 'rounded') return 'rounded-lg';
  return 'rounded-full';
}

function getHeadingFontClass(fontStyle: LandingFontStyle): string {
  if (fontStyle === 'modern') return 'font-sans font-bold tracking-tight';
  if (fontStyle === 'minimal') return 'font-sans font-light tracking-tight';
  return 'font-serif font-semibold tracking-tight';
}

function getBodyFontClass(fontStyle: LandingFontStyle): string {
  if (fontStyle === 'minimal') return 'font-sans font-light';
  return 'font-sans';
}

function resolveButtonHref(url?: string): { href: string; isHash: boolean; isExternal: boolean } {
  const raw = (url || '').trim();
  if (!raw) return { href: '', isHash: false, isExternal: false };
  if (raw.startsWith('#')) return { href: raw, isHash: true, isExternal: false };
  const safe = sanitizeLandingUrl(raw);
  if (!safe) return { href: '', isHash: false, isExternal: false };
  return {
    href: safe,
    isHash: false,
    isExternal: /^https?:\/\//i.test(safe),
  };
}

function LandingActionButton({
  button,
  variant = 'primary',
  theme,
  pageSlug,
  previewMode,
  variantTag,
  utmParams,
  onConversionClick,
  productId,
  productName,
  className = '',
}: {
  button: LandingCtaButton;
  variant?: 'primary' | 'secondary' | 'inverted';
  theme: LandingPage['theme'];
  pageSlug: string;
  previewMode?: boolean;
  variantTag?: 'A' | 'B';
  utmParams?: UtmParams;
  onConversionClick?: () => void;
  productId?: string;
  productName?: string;
  className?: string;
}) {
  const label = (button.text || '').trim();
  if (!label) return null;

  const { href, isHash, isExternal } = resolveButtonHref(button.url);
  const openNewTab = !isHash && (button.openInNewTab !== false) && isExternal;
  const isAff = Boolean(button.isAffiliate || button.affiliateLinkId);
  const radius = getButtonRadiusClass(theme.buttonStyle);

  const colorStyle =
    variant === 'inverted'
      ? { backgroundColor: theme.surfaceColor, color: theme.textColor }
      : variant === 'secondary'
      ? {
          backgroundColor: 'transparent',
          color: theme.textColor,
          borderColor: `${theme.textColor}33`,
        }
      : { backgroundColor: theme.accentColor, color: theme.accentTextColor };

  const baseClass = `inline-flex items-center justify-center gap-2 min-h-[44px] px-6 py-3 text-sm font-medium transition-opacity hover:opacity-90 ${radius} ${
    variant === 'secondary' ? 'border' : 'shadow-sm'
  } ${className}`;

  const handleClick = () => {
    if (previewMode) return;
    onConversionClick?.();
    emitLandingCtaGtagEvent({
      slug: pageSlug,
      variant: variantTag,
      label,
      isAffiliate: isAff,
      utm: utmParams,
    });
    if (!isAff) return;
    const baseSrc = variantTag ? `lp-ab-${variantTag.toLowerCase()}` : 'landing-page';
    const attributedSource = utmParams
      ? formatAttributedClickSource(baseSrc, utmParams)
      : variantTag
      ? `landing-page-ab-${variantTag.toLowerCase()}`
      : 'landing-page';
    void trackAffiliateClick({
      affiliateLinkId: button.affiliateLinkId || undefined,
      productId: productId || undefined,
      productName: productName || label,
      articleSlug: variantTag ? `lp-${pageSlug}-${variantTag.toLowerCase()}` : `lp-${pageSlug}`,
      source: attributedSource,
    });
  };

  if (!href) {
    return (
      <span
        data-lp-target="cta"
        data-lp-label={label.slice(0, 80)}
        style={colorStyle}
        className={`${baseClass} opacity-80 cursor-default`}
      >
        {label}
        <ArrowRight className="w-4 h-4 shrink-0" />
      </span>
    );
  }

  return (
    <a
      href={href}
      data-lp-target="cta"
      data-lp-label={label.slice(0, 80)}
      target={openNewTab ? '_blank' : undefined}
      rel={
        openNewTab
          ? isAff
            ? 'noopener noreferrer sponsored'
            : 'noopener noreferrer'
          : isAff
          ? 'sponsored'
          : undefined
      }
      onClick={(e) => {
        if (previewMode && isExternal) {
          e.preventDefault();
          return;
        }
        handleClick();
      }}
      style={colorStyle}
      className={baseClass}
    >
      <span>{label}</span>
      {isExternal ? (
        <ExternalLink className="w-3.5 h-3.5 shrink-0 opacity-85" />
      ) : (
        <ArrowRight className="w-4 h-4 shrink-0" />
      )}
    </a>
  );
}

function FaqAccordionItem({
  question,
  answer,
  surfaceColor,
  textColor,
  mutedTextColor,
}: {
  question: string;
  answer: string;
  surfaceColor: string;
  textColor: string;
  mutedTextColor: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div
      className="rounded-2xl border transition-colors"
      style={{
        backgroundColor: surfaceColor,
        borderColor: `${textColor}18`,
      }}
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="w-full px-5 py-4 text-left flex items-center justify-between gap-4 cursor-pointer"
      >
        <span className="text-sm sm:text-base font-medium" style={{ color: textColor }}>
          {question}
        </span>
        <ChevronDown
          className={`w-4 h-4 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`}
          style={{ color: mutedTextColor }}
        />
      </button>
      {open && (
        <div className="px-5 pb-4 text-sm leading-relaxed whitespace-pre-line" style={{ color: mutedTextColor }}>
          {answer}
        </div>
      )}
    </div>
  );
}

export function LandingPageRenderer({
  page,
  previewMode = false,
  forceCompact = false,
  variantTag,
  utmParams,
  onConversionClick,
  heatmapOverlay,
}: LandingPageRendererProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const { theme } = page;
  const containerClass = getContainerClass(theme.containerWidth, forceCompact);
  const headingFont = getHeadingFontClass(theme.fontStyle);
  const bodyFont = getBodyFontClass(theme.fontStyle);
  const cardRadius =
    theme.buttonStyle === 'square' ? 'rounded-none' : theme.buttonStyle === 'rounded' ? 'rounded-xl' : 'rounded-2xl';

  const renderBlock = (block: LandingPageBlock, blockIndex: number) => {
    const isPriorityBlock = blockIndex === 0;
    const primaryImgProps = isPriorityBlock
      ? { fetchPriority: 'high' as const, decoding: 'sync' as const }
      : { loading: 'lazy' as const, decoding: 'async' as const };
    switch (block.type) {
      case 'hero': {
        const hasImage = Boolean(sanitizeLandingUrl(block.imageUrl));
        const imgSrc = sanitizeLandingUrl(block.imageUrl);

        if (block.layout === 'cover') {
          return (
            <section
              key={block.id}
              data-lp-block-id={block.id}
              data-lp-block-type="hero"
              className="relative overflow-hidden py-20 sm:py-28"
              style={{
                backgroundColor: hasImage ? '#1F1B18' : theme.surfaceColor,
              }}
            >
              {hasImage && (
                <>
                  <ResponsiveLandingImg
                    src={imgSrc}
                    alt={block.imageAlt || block.headline}
                    sizes="100vw"
                    {...primaryImgProps}
                    className="absolute inset-0 w-full h-full object-cover"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/45 to-black/30" />
                </>
              )}
              <div className={`${containerClass} relative z-10 text-center max-w-3xl`}>
                {block.eyebrow && (
                  <p
                    className="text-[11px] uppercase tracking-[0.22em] font-semibold mb-4"
                    style={{ color: hasImage ? '#F7EAE6' : theme.accentColor }}
                  >
                    {block.eyebrow}
                  </p>
                )}
                <h1
                  className={`${headingFont} ${forceCompact ? 'text-3xl' : 'text-3xl sm:text-5xl'} leading-[1.1]`}
                  style={{ color: hasImage ? '#FFFFFF' : theme.textColor }}
                >
                  {block.headline}
                </h1>
                {block.subheadline && (
                  <p
                    className="mt-4 text-base sm:text-lg leading-relaxed max-w-2xl mx-auto whitespace-pre-line"
                    style={{ color: hasImage ? '#F0EAE4' : theme.mutedTextColor }}
                  >
                    {block.subheadline}
                  </p>
                )}
                <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
                  <LandingActionButton
                    button={block.primaryCta}
                    theme={theme}
                    pageSlug={page.slug}
                    previewMode={previewMode}
                    variantTag={variantTag}
                    utmParams={utmParams}
                    onConversionClick={onConversionClick}
                  />
                  {block.secondaryCta?.text && (
                    <LandingActionButton
                      button={block.secondaryCta}
                      variant="inverted"
                      theme={theme}
                      pageSlug={page.slug}
                      previewMode={previewMode}
                      variantTag={variantTag}
                      onConversionClick={onConversionClick}
                    />
                  )}
                </div>
              </div>
            </section>
          );
        }

        if (block.layout === 'centered' || !hasImage) {
          return (
            <section
              key={block.id}
              data-lp-block-id={block.id}
              data-lp-block-type="hero"
              className="py-12 sm:py-20"
            >
              <div className={`${containerClass} text-center`}>
                <div className="max-w-3xl mx-auto">
                  {block.eyebrow && (
                    <p
                      className="text-[11px] uppercase tracking-[0.22em] font-semibold mb-3"
                      style={{ color: theme.accentColor }}
                    >
                      {block.eyebrow}
                    </p>
                  )}
                  <h1
                    className={`${headingFont} ${forceCompact ? 'text-3xl' : 'text-3xl sm:text-5xl'} leading-[1.12]`}
                    style={{ color: theme.textColor }}
                  >
                    {block.headline}
                  </h1>
                  {block.subheadline && (
                    <p
                      className="mt-4 text-base sm:text-lg leading-relaxed max-w-2xl mx-auto whitespace-pre-line"
                      style={{ color: theme.mutedTextColor }}
                    >
                      {block.subheadline}
                    </p>
                  )}
                  <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
                    <LandingActionButton
                      button={block.primaryCta}
                      theme={theme}
                      pageSlug={page.slug}
                      previewMode={previewMode}
                      variantTag={variantTag}
                      onConversionClick={onConversionClick}
                    />
                    {block.secondaryCta?.text && (
                      <LandingActionButton
                        button={block.secondaryCta}
                        variant="secondary"
                        theme={theme}
                        pageSlug={page.slug}
                        previewMode={previewMode}
                        variantTag={variantTag}
                        utmParams={utmParams}
                        onConversionClick={onConversionClick}
                      />
                    )}
                  </div>
                </div>
                {hasImage && (
                  <div className={`mt-10 overflow-hidden ${cardRadius} border`} style={{ borderColor: `${theme.textColor}14` }}>
                    <ResponsiveLandingImg
                      src={imgSrc}
                      alt={block.imageAlt || block.headline}
                      sizes="(max-width: 1024px) 100vw, 1152px"
                      {...primaryImgProps}
                      className="w-full max-h-[520px] object-cover"
                    />
                  </div>
                )}
              </div>
            </section>
          );
        }

        const isImageLeft = block.layout === 'split-left';
        return (
          <section
            key={block.id}
            data-lp-block-id={block.id}
            data-lp-block-type="hero"
            className="py-10 sm:py-16"
          >
            <div
              className={`${containerClass} grid ${
                forceCompact ? 'grid-cols-1 gap-7' : 'grid-cols-1 md:grid-cols-12 gap-8 lg:gap-12'
              } items-center`}
            >
              <div
                className={`${
                  forceCompact ? '' : isImageLeft ? 'md:col-span-6 md:order-2' : 'md:col-span-6'
                }`}
              >
                {block.eyebrow && (
                  <p
                    className="text-[11px] uppercase tracking-[0.22em] font-semibold mb-3"
                    style={{ color: theme.accentColor }}
                  >
                    {block.eyebrow}
                  </p>
                )}
                <h1
                  className={`${headingFont} ${forceCompact ? 'text-3xl' : 'text-3xl sm:text-5xl'} leading-[1.12]`}
                  style={{ color: theme.textColor }}
                >
                  {block.headline}
                </h1>
                {block.subheadline && (
                  <p
                    className="mt-4 text-base leading-relaxed whitespace-pre-line"
                    style={{ color: theme.mutedTextColor }}
                  >
                    {block.subheadline}
                  </p>
                )}
                <div className="mt-7 flex flex-wrap items-center gap-3">
                  <LandingActionButton
                    button={block.primaryCta}
                    theme={theme}
                    pageSlug={page.slug}
                    previewMode={previewMode}
                    variantTag={variantTag}
                    onConversionClick={onConversionClick}
                  />
                  {block.secondaryCta?.text && (
                    <LandingActionButton
                      button={block.secondaryCta}
                      variant="secondary"
                      theme={theme}
                      pageSlug={page.slug}
                      previewMode={previewMode}
                      variantTag={variantTag}
                      onConversionClick={onConversionClick}
                    />
                  )}
                </div>
              </div>
              <div
                className={`${
                  forceCompact ? '' : isImageLeft ? 'md:col-span-6 md:order-1' : 'md:col-span-6'
                }`}
              >
                <div
                  className={`overflow-hidden ${cardRadius} border shadow-sm`}
                  style={{ borderColor: `${theme.textColor}14`, backgroundColor: theme.surfaceColor }}
                >
                  <ResponsiveLandingImg
                    src={imgSrc}
                    alt={block.imageAlt || block.headline}
                    sizes="(max-width: 768px) 100vw, 50vw"
                    {...primaryImgProps}
                    className="w-full aspect-[4/3] object-cover"
                  />
                </div>
              </div>
            </div>
          </section>
        );
      }

      case 'text': {
        const textImgSrc = sanitizeLandingUrl(block.imageUrl);
        return (
          <section
            key={block.id}
            data-lp-block-id={block.id}
            data-lp-block-type="text"
            className="py-10 sm:py-14"
          >
            <div
              className={`${containerClass} ${
                block.align === 'center' ? 'text-center max-w-3xl' : 'max-w-3xl'
              }`}
            >
              {block.heading && (
                <h2
                  className={`${headingFont} ${forceCompact ? 'text-2xl' : 'text-2xl sm:text-3xl'} leading-tight`}
                  style={{ color: theme.textColor }}
                >
                  {block.heading}
                </h2>
              )}
              {block.body && (
                <p
                  className="mt-4 text-sm sm:text-base leading-relaxed whitespace-pre-line"
                  style={{ color: theme.mutedTextColor }}
                >
                  {block.body}
                </p>
              )}
              {textImgSrc && (
                <div
                  className={`mt-6 overflow-hidden ${cardRadius} border`}
                  style={{ borderColor: `${theme.textColor}14` }}
                >
                  <ResponsiveLandingImg
                    src={textImgSrc}
                    alt={block.imageAlt || block.heading || page.title}
                    sizes="(max-width: 768px) 100vw, 768px"
                    {...primaryImgProps}
                    className="w-full max-h-[480px] object-cover"
                  />
                </div>
              )}
            </div>
          </section>
        );
      }

      case 'article-body': {
        const safeHtml = sanitizeEditorialHtml(block.content || '');
        if (!block.heading && !safeHtml.trim()) return null;
        const articleWidthClass = forceCompact
          ? 'max-w-full px-5'
          : block.width === 'wide'
            ? 'max-w-6xl mx-auto px-5 sm:px-8'
            : block.width === 'standard'
              ? 'max-w-4xl mx-auto px-5 sm:px-8'
              : 'max-w-3xl mx-auto px-5 sm:px-8';
        return (
          <section
            key={block.id}
            data-lp-block-id={block.id}
            data-lp-block-type="article-body"
            className="py-8 sm:py-12"
          >
            <div className={articleWidthClass}>
              {block.heading && (
                <h2
                  className={`${headingFont} ${forceCompact ? 'text-2xl' : 'text-2xl sm:text-3xl'} leading-tight mb-5`}
                  style={{ color: theme.textColor }}
                >
                  {block.heading}
                </h2>
              )}
              {safeHtml && (
                <div
                  className="editorial-prose"
                  style={{ color: theme.textColor }}
                  dangerouslySetInnerHTML={{ __html: safeHtml }}
                />
              )}
            </div>
          </section>
        );
      }

      case 'image': {
        const src = sanitizeLandingUrl(block.imageUrl);
        if (!src) return null;
        const { href, isExternal } = resolveButtonHref(block.linkUrl);
        const imgEl = (
          <ResponsiveLandingImg
            src={src}
            alt={block.imageAlt || block.caption || page.title}
            sizes={block.width === 'full' ? '100vw' : '(max-width: 1024px) 100vw, 1152px'}
            {...primaryImgProps}
            className={`w-full object-cover ${
              block.width === 'full' ? 'max-h-[600px]' : `max-h-[540px] ${cardRadius}`
            }`}
          />
        );
        return (
          <section
            key={block.id}
            data-lp-block-id={block.id}
            data-lp-block-type="image"
            className="py-6 sm:py-10"
          >
            <figure className={block.width === 'full' ? 'w-full' : containerClass}>
              <div
                className={`overflow-hidden ${block.width === 'full' ? '' : `${cardRadius} border`}`}
                style={{ borderColor: `${theme.textColor}14` }}
              >
                {href ? (
                  <a
                    href={href}
                    data-lp-target="cta"
                    data-lp-label={(block.caption || block.imageAlt || 'Image Link').slice(0, 80)}
                    target={isExternal ? '_blank' : undefined}
                    rel={
                      block.isAffiliate || block.affiliateLinkId
                        ? 'noopener noreferrer sponsored'
                        : 'noopener noreferrer'
                    }
                    onClick={(e) => {
                      if (previewMode && isExternal) {
                        e.preventDefault();
                        return;
                      }
                      if (!previewMode) {
                        onConversionClick?.();
                      }
                      if (block.isAffiliate || block.affiliateLinkId) {
                        void trackAffiliateClick({
                          affiliateLinkId: block.affiliateLinkId || undefined,
                          productName: block.caption || block.imageAlt || page.title,
                          articleSlug: variantTag
                            ? `lp-${page.slug}-${variantTag.toLowerCase()}`
                            : `lp-${page.slug}`,
                          source: variantTag
                            ? `landing-page-ab-${variantTag.toLowerCase()}`
                            : 'landing-page',
                        });
                      }
                    }}
                  >
                    {imgEl}
                  </a>
                ) : (
                  imgEl
                )}
              </div>
              {block.caption && (
                <figcaption
                  className={`mt-2.5 text-xs text-center ${block.width === 'full' ? 'px-5' : ''}`}
                  style={{ color: theme.mutedTextColor }}
                >
                  {block.caption}
                </figcaption>
              )}
            </figure>
          </section>
        );
      }

      case 'product-grid': {
        const colsClass = forceCompact
          ? 'grid-cols-1'
          : block.columns === 2
          ? 'grid-cols-1 sm:grid-cols-2'
          : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3';
        return (
          <section
            key={block.id}
            id="featured-picks"
            data-lp-block-id={block.id}
            data-lp-block-type="product-grid"
            className="py-12 sm:py-16"
          >
            <div className={containerClass}>
              {(block.heading || block.subheading) && (
                <div className="text-center max-w-2xl mx-auto mb-9">
                  {block.heading && (
                    <h2
                      className={`${headingFont} ${forceCompact ? 'text-2xl' : 'text-2xl sm:text-4xl'}`}
                      style={{ color: theme.textColor }}
                    >
                      {block.heading}
                    </h2>
                  )}
                  {block.subheading && (
                    <p className="mt-2.5 text-sm sm:text-base" style={{ color: theme.mutedTextColor }}>
                      {block.subheading}
                    </p>
                  )}
                </div>
              )}

              {block.items.length === 0 ? (
                <div
                  className={`p-8 text-center text-sm border border-dashed ${cardRadius}`}
                  style={{ borderColor: `${theme.textColor}25`, color: theme.mutedTextColor }}
                >
                  Add product cards or import from your CMS catalog in the editor.
                </div>
              ) : (
                <div className={`grid ${colsClass} gap-5 sm:gap-6`}>
                  {block.items.map((item) => {
                    const imgSrc = sanitizeLandingUrl(item.imageUrl);
                    return (
                      <article
                        key={item.id}
                        className={`flex flex-col overflow-hidden border ${cardRadius}`}
                        style={{
                          backgroundColor: theme.surfaceColor,
                          borderColor: `${theme.textColor}16`,
                        }}
                      >
                        {imgSrc && (
                          <div className="relative aspect-[4/3] overflow-hidden bg-black/5">
                            <ResponsiveLandingImg
                              src={imgSrc}
                              alt={item.imageAlt || item.title}
                              sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw"
                              loading="lazy"
                              decoding="async"
                              className="w-full h-full object-cover"
                            />
                            {item.badge && (
                              <span
                                className="absolute top-3 left-3 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider rounded-full"
                                style={{
                                  backgroundColor: theme.accentColor,
                                  color: theme.accentTextColor,
                                }}
                              >
                                {item.badge}
                              </span>
                            )}
                          </div>
                        )}
                        <div className="p-5 flex-1 flex flex-col">
                          <div className="flex items-start justify-between gap-2">
                            <h3 className={`${headingFont} text-lg leading-snug`} style={{ color: theme.textColor }}>
                              {item.title}
                            </h3>
                            {item.price && (
                              <span
                                className="text-sm font-semibold tabular-nums shrink-0"
                                style={{ color: theme.accentColor }}
                              >
                                {item.price}
                              </span>
                            )}
                          </div>
                          {item.description && (
                            <p
                              className="mt-2 text-sm leading-relaxed flex-1"
                              style={{ color: theme.mutedTextColor }}
                            >
                              {item.description}
                            </p>
                          )}
                          <div className="mt-5">
                            <LandingActionButton
                              button={{
                                text: item.buttonText || 'Check Price',
                                url: item.url,
                                affiliateLinkId: item.affiliateLinkId,
                                isAffiliate: item.isAffiliate !== false,
                                openInNewTab: true,
                              }}
                              theme={theme}
                              pageSlug={page.slug}
                              previewMode={previewMode}
                              variantTag={variantTag}
                              onConversionClick={onConversionClick}
                              productId={item.productId}
                              productName={item.title}
                              className="w-full"
                            />
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          </section>
        );
      }

      case 'features':
        return (
          <section
            key={block.id}
            data-lp-block-id={block.id}
            data-lp-block-type="features"
            className="py-12 sm:py-16"
          >
            <div className={containerClass}>
              {(block.heading || block.subheading) && (
                <div className="text-center max-w-2xl mx-auto mb-9">
                  {block.heading && (
                    <h2
                      className={`${headingFont} ${forceCompact ? 'text-2xl' : 'text-2xl sm:text-3xl'}`}
                      style={{ color: theme.textColor }}
                    >
                      {block.heading}
                    </h2>
                  )}
                  {block.subheading && (
                    <p className="mt-2 text-sm sm:text-base" style={{ color: theme.mutedTextColor }}>
                      {block.subheading}
                    </p>
                  )}
                </div>
              )}
              <div
                className={`grid ${
                  forceCompact ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-3'
                } gap-5`}
              >
                {block.items.map((item) => {
                  const featureImg = sanitizeLandingUrl(item.imageUrl);
                  return (
                    <div
                      key={item.id}
                      className={`overflow-hidden border ${cardRadius}`}
                      style={{
                        backgroundColor: theme.surfaceColor,
                        borderColor: `${theme.textColor}16`,
                      }}
                    >
                      {featureImg && (
                        <div className="aspect-[16/10] w-full overflow-hidden bg-black/5">
                          <ResponsiveLandingImg
                            src={featureImg}
                            alt={item.imageAlt || item.title}
                            sizes="(max-width: 640px) 100vw, 33vw"
                            loading="lazy"
                            decoding="async"
                            className="w-full h-full object-cover"
                          />
                        </div>
                      )}
                      <div className="p-6">
                        {!featureImg && (
                          <div
                            className="w-9 h-9 rounded-full flex items-center justify-center mb-4"
                            style={{ backgroundColor: `${theme.accentColor}1A`, color: theme.accentColor }}
                          >
                            <Sparkles className="w-4 h-4" />
                          </div>
                        )}
                        <h3 className="text-base font-semibold" style={{ color: theme.textColor }}>
                          {item.title}
                        </h3>
                        <p className="mt-1.5 text-sm leading-relaxed" style={{ color: theme.mutedTextColor }}>
                          {item.description}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>
        );

      case 'testimonial': {
        const avatar = sanitizeLandingUrl(block.avatarUrl);
        return (
          <section
            key={block.id}
            data-lp-block-id={block.id}
            data-lp-block-type="testimonial"
            className="py-12 sm:py-16"
          >
            <div className={`${containerClass} max-w-3xl`}>
              <div
                className={`p-8 sm:p-10 text-center border ${cardRadius}`}
                style={{
                  backgroundColor: theme.surfaceColor,
                  borderColor: `${theme.textColor}16`,
                }}
              >
                <Quote
                  className="w-8 h-8 mx-auto mb-4 opacity-50"
                  style={{ color: theme.accentColor }}
                />
                <blockquote
                  className={`${headingFont} text-xl sm:text-2xl leading-relaxed`}
                  style={{ color: theme.textColor }}
                >
                  “{block.quote}”
                </blockquote>
                <div className="mt-6 flex items-center justify-center gap-3">
                  {avatar && (
                    <ResponsiveLandingImg
                      src={avatar}
                      alt={block.author}
                      sizes="40px"
                      loading="lazy"
                      decoding="async"
                      className="w-10 h-10 rounded-full object-cover"
                    />
                  )}
                  <div className="text-left">
                    <div className="text-sm font-semibold" style={{ color: theme.textColor }}>
                      {block.author}
                    </div>
                    {block.role && (
                      <div className="text-xs" style={{ color: theme.mutedTextColor }}>
                        {block.role}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </section>
        );
      }

      case 'faq':
        return (
          <section
            key={block.id}
            data-lp-block-id={block.id}
            data-lp-block-type="faq"
            className="py-12 sm:py-16"
          >
            <div className={`${containerClass} max-w-3xl`}>
              {block.heading && (
                <h2
                  className={`${headingFont} text-center ${
                    forceCompact ? 'text-2xl' : 'text-2xl sm:text-3xl'
                  } mb-8`}
                  style={{ color: theme.textColor }}
                >
                  {block.heading}
                </h2>
              )}
              <div className="space-y-3">
                {block.items.map((item) => (
                  <FaqAccordionItem
                    key={item.id}
                    question={item.question}
                    answer={item.answer}
                    surfaceColor={theme.surfaceColor}
                    textColor={theme.textColor}
                    mutedTextColor={theme.mutedTextColor}
                  />
                ))}
              </div>
            </div>
          </section>
        );

      case 'cta': {
        const bg =
          block.style === 'dark'
            ? '#24201E'
            : block.style === 'soft'
            ? theme.surfaceColor
            : theme.accentColor;
        const ctaImg = sanitizeLandingUrl(block.imageUrl);
        const imageLayout = block.imageLayout === 'background' ? 'background' : 'top';
        const isBgImage = Boolean(ctaImg && imageLayout === 'background');
        const isTopImage = Boolean(ctaImg && imageLayout === 'top');
        const useFullWidthBtn = block.fullWidthButton ?? isTopImage;
        const fg = isBgImage
          ? '#FFFFFF'
          : block.style === 'dark'
            ? '#FFFFFF'
            : block.style === 'soft'
              ? theme.textColor
              : theme.accentTextColor;
        const muted = isBgImage
          ? 'rgba(255,255,255,0.88)'
          : block.style === 'soft'
            ? theme.mutedTextColor
            : `${fg}CC`;

        if (isTopImage) {
          const innerImgRadius =
            theme.buttonStyle === 'square'
              ? 'rounded-none'
              : theme.buttonStyle === 'rounded'
                ? 'rounded-lg'
                : 'rounded-2xl';
          return (
            <section
              key={block.id}
              data-lp-block-id={block.id}
              data-lp-block-type="cta"
              className="py-10 sm:py-14"
            >
              <div className={containerClass}>
                <div
                  className={`overflow-hidden p-4 sm:p-5 text-center ${cardRadius} ${
                    block.style === 'soft' ? 'border shadow-sm' : 'shadow-sm'
                  }`}
                  style={{
                    backgroundColor: bg,
                    borderColor: `${theme.textColor}18`,
                  }}
                >
                  <div className={`overflow-hidden ${innerImgRadius} bg-black/5`}>
                    <ResponsiveLandingImg
                      src={ctaImg}
                      alt={block.imageAlt || block.heading}
                      sizes="(max-width: 1024px) 100vw, 1152px"
                      {...primaryImgProps}
                      className="w-full aspect-[16/9] sm:aspect-[16/10] max-h-[520px] object-cover"
                    />
                  </div>
                  <div className="px-2 sm:px-6 pt-5 sm:pt-6 pb-2">
                    <h2
                      className={`${headingFont} ${forceCompact ? 'text-xl' : 'text-2xl sm:text-3xl'} leading-tight`}
                      style={{ color: fg }}
                    >
                      {block.heading}
                    </h2>
                    {block.body && (
                      <p
                        className="mt-2.5 text-sm sm:text-base max-w-2xl mx-auto leading-relaxed whitespace-pre-line"
                        style={{ color: muted }}
                      >
                        {block.body}
                      </p>
                    )}
                    <div className="mt-6">
                      <LandingActionButton
                        button={block.button}
                        variant={block.style === 'soft' ? 'primary' : 'inverted'}
                        theme={theme}
                        pageSlug={page.slug}
                        previewMode={previewMode}
                        variantTag={variantTag}
                        onConversionClick={onConversionClick}
                        className={useFullWidthBtn ? 'w-full py-3.5 text-sm sm:text-base font-semibold' : ''}
                      />
                    </div>
                  </div>
                </div>
              </div>
            </section>
          );
        }

        return (
          <section
            key={block.id}
            data-lp-block-id={block.id}
            data-lp-block-type="cta"
            className="py-10 sm:py-14"
          >
            <div className={containerClass}>
              <div
                className={`relative overflow-hidden px-6 py-12 sm:px-12 sm:py-14 text-center ${cardRadius} ${
                  block.style === 'soft' && !isBgImage ? 'border' : ''
                }`}
                style={{
                  backgroundColor: bg,
                  borderColor: `${theme.textColor}16`,
                }}
              >
                {isBgImage && (
                  <>
                    <ResponsiveLandingImg
                      src={ctaImg}
                      alt={block.imageAlt || block.heading}
                      sizes="(max-width: 1024px) 100vw, 1152px"
                      {...primaryImgProps}
                      className="absolute inset-0 w-full h-full object-cover"
                    />
                    <div className="absolute inset-0 bg-[#1B1715]/60" aria-hidden="true" />
                  </>
                )}
                <div className="relative z-10">
                  <h2
                    className={`${headingFont} ${forceCompact ? 'text-2xl' : 'text-2xl sm:text-4xl'}`}
                    style={{ color: fg }}
                  >
                    {block.heading}
                  </h2>
                  {block.body && (
                    <p
                      className="mt-3 text-sm sm:text-base max-w-xl mx-auto leading-relaxed whitespace-pre-line"
                      style={{ color: muted }}
                    >
                      {block.body}
                    </p>
                  )}
                  <div className="mt-7">
                    <LandingActionButton
                      button={block.button}
                      variant={block.style === 'soft' && !isBgImage ? 'primary' : 'inverted'}
                      theme={theme}
                      pageSlug={page.slug}
                      previewMode={previewMode}
                      variantTag={variantTag}
                      onConversionClick={onConversionClick}
                      className={useFullWidthBtn ? 'w-full py-3.5 text-sm sm:text-base font-semibold' : ''}
                    />
                  </div>
                </div>
              </div>
            </div>
          </section>
        );
      }

      case 'divider':
        return (
          <div
            key={block.id}
            data-lp-block-id={block.id}
            data-lp-block-type="divider"
            className={block.variant === 'space' ? 'py-6 sm:py-8' : 'py-5'}
          >
            {block.variant === 'line' && (
              <div className={containerClass}>
                <hr style={{ borderColor: `${theme.textColor}18` }} />
              </div>
            )}
          </div>
        );
    }
  };

  return (
    <div
      ref={rootRef}
      className={`relative min-h-full ${bodyFont}`}
      style={{
        backgroundColor: theme.bgColor,
        color: theme.textColor,
      }}
    >
      <main>{page.blocks.map(renderBlock)}</main>

      {page.showDisclosure && (
        <footer
          data-lp-block-id="lp-footer"
          data-lp-block-type="footer"
          className="py-10 mt-6 border-t"
          style={{ borderColor: `${theme.textColor}14` }}
        >
          <div className={`${containerClass} text-center`}>
            <p className="text-[11px] leading-relaxed max-w-2xl mx-auto" style={{ color: theme.mutedTextColor }}>
              {page.disclosureText || DEFAULT_LANDING_DISCLOSURE}
            </p>
          </div>
        </footer>
      )}

      {heatmapOverlay && (
        <LandingPageHeatmapCanvas
          containerRef={rootRef}
          clicks={heatmapOverlay.clicks}
          visible={heatmapOverlay.visible}
          opacity={heatmapOverlay.opacity}
          mode={heatmapOverlay.mode}
        />
      )}
    </div>
  );
}
