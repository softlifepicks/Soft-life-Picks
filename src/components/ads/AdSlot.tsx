import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ArrowUpRight } from 'lucide-react';
import { useAds } from '../../context/AdContext';
import { getCampaignCreativeUrl } from '../../lib/adService';
import { buildResponsiveImageAttrs } from '../../lib/responsiveImages';
import type {
  AdCampaign,
  AdDeviceTargeting,
  AdFormat,
  AdPlacementId,
} from '../../types/ads';

interface AdCreativePreviewProps {
  campaign: Partial<AdCampaign>;
  format?: AdFormat;
  device?: Exclude<AdDeviceTargeting, 'all'>;
  defaultBadgeLabel?: string;
  openInNewTab?: boolean;
  relAttribute?: string;
  onClick?: () => void;
  interactive?: boolean;
  preferVertical?: boolean;
  className?: string;
}

function isInternalPath(url: string): boolean {
  return url.startsWith('/') && !url.startsWith('//');
}

function safeHref(url?: string): string {
  const trimmed = (url || '').trim();
  if (!trimmed) return '#';
  if (isInternalPath(trimmed)) return trimmed;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (trimmed.startsWith('//')) return `https:${trimmed}`;
  if (/^[a-z0-9][a-z0-9.-]*\.[a-z]{2,}(\/.*)?$/i.test(trimmed)) {
    return `https://${trimmed}`;
  }
  return '#';
}

function isRunningInIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export function AdCreativeRenderer({
  campaign,
  format: formatOverride,
  device = 'desktop',
  defaultBadgeLabel = 'Sponsored',
  openInNewTab = true,
  relAttribute = 'nofollow sponsored',
  onClick,
  interactive = true,
  preferVertical = false,
  className = '',
}: AdCreativePreviewProps) {
  const format: AdFormat = formatOverride || campaign.format || 'banner';
  const badge = (campaign.badgeLabel || defaultBadgeLabel || 'Sponsored').trim();
  const href = safeHref(campaign.destinationUrl);
  const internal = isInternalPath(href);
  const rawImageUrl = campaign.desktopImageUrl || campaign.mobileImageUrl
    ? getCampaignCreativeUrl(
        {
          desktopImageUrl: campaign.desktopImageUrl || '',
          mobileImageUrl: campaign.mobileImageUrl || '',
        } as AdCampaign,
        device
      )
    : '';
  const [failedImageUrl, setFailedImageUrl] = useState<string | null>(null);
  const imageUrl = rawImageUrl && failedImageUrl !== rawImageUrl ? rawImageUrl : '';
  const alt = (campaign.imageAlt || campaign.headline || campaign.advertiserName || 'Sponsored advertisement').trim();
  const headline = (campaign.headline || '').trim();
  const description = (campaign.description || '').trim();
  const ctaText = (campaign.ctaText || 'Learn More').trim();
  const handleImageError = () => {
    if (rawImageUrl) setFailedImageUrl(rawImageUrl);
  };

  if (!imageUrl && !headline && !description) {
    return null;
  }

  const shouldOpenNewTab = openInNewTab || isRunningInIframe();
  const normalizedRel = relAttribute === 'sponsored'
    ? 'sponsored'
    : 'sponsored nofollow';

  const handleLinkClick = () => {
    try {
      onClick?.();
    } catch {
      // Never let analytics tracking interrupt ad navigation
    }
  };

  const renderLinkWrapper = (content: React.ReactNode, wrapperClass: string) => {
    if (!interactive || href === '#') {
      return <div className={wrapperClass}>{content}</div>;
    }
    if (internal) {
      return (
        <Link
          to={href}
          onClick={handleLinkClick}
          className={`relative z-10 cursor-pointer ${wrapperClass}`}
        >
          {content}
        </Link>
      );
    }
    return (
      <a
        href={href}
        onClick={handleLinkClick}
        target={shouldOpenNewTab ? '_blank' : undefined}
        rel={shouldOpenNewTab ? `noopener noreferrer ${normalizedRel}` : normalizedRel}
        className={`relative z-10 cursor-pointer ${wrapperClass}`}
      >
        {content}
      </a>
    );
  };

  if (format === 'banner') {
    return (
      <div className={`w-full ${className}`}>
        <div className="flex items-center justify-between gap-2 mb-1.5 px-1">
          <span className="text-[10px] uppercase tracking-[0.2em] font-medium text-[#8A8078]">
            {badge}
          </span>
          {campaign.advertiserName && (
            <span className="text-[10px] text-[#9A9088] truncate">{campaign.advertiserName}</span>
          )}
        </div>
        {renderLinkWrapper(
          imageUrl && !headline && !description ? (
            (() => {
              const imgAttrs = buildResponsiveImageAttrs(imageUrl, '(max-width: 640px) 100vw, 1152px');
              return (
                <img
                  src={imgAttrs.src}
                  srcSet={imgAttrs.srcSet}
                  sizes={imgAttrs.sizes}
                  alt={alt}
                  loading="lazy"
                  decoding="async"
                  fetchPriority="low"
                  referrerPolicy="no-referrer"
                  onError={handleImageError}
                  className="w-full h-auto max-h-[240px] object-cover block"
                />
              );
            })()
          ) : (
            <div
              className={`flex flex-col ${
                preferVertical ? 'items-stretch gap-3 p-4' : 'sm:flex-row items-stretch sm:items-center gap-4 sm:gap-6 p-4 sm:p-5'
              }`}
            >
              {imageUrl && (
                <div
                  className={`${
                    preferVertical ? 'w-full aspect-[16/10]' : 'sm:w-52 shrink-0 aspect-[16/7] sm:aspect-[16/9]'
                  } rounded-xl overflow-hidden bg-[#F2EAE2]`}
                >
                  {(() => {
                    const imgAttrs = buildResponsiveImageAttrs(
                      imageUrl,
                      preferVertical ? '(max-width: 640px) 100vw, 340px' : '(max-width: 640px) 100vw, 208px'
                    );
                    return (
                      <img
                        src={imgAttrs.src}
                        srcSet={imgAttrs.srcSet}
                        sizes={imgAttrs.sizes}
                        alt={alt}
                        loading="lazy"
                        decoding="async"
                        fetchPriority="low"
                        referrerPolicy="no-referrer"
                        onError={handleImageError}
                        className="w-full h-full object-cover"
                      />
                    );
                  })()}
                </div>
              )}
              <div className="min-w-0 flex-1 space-y-1">
                {headline && (
                  <p className="font-serif text-lg sm:text-xl font-semibold text-[#34312F] leading-snug group-hover:text-[#A56572] transition-colors">
                    {headline}
                  </p>
                )}
                {description && (
                  <p className="text-xs sm:text-sm text-[#5E5751] line-clamp-2 leading-relaxed">
                    {description}
                  </p>
                )}
              </div>
              <span
                className={`inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-full bg-[#34312F] group-hover:bg-[#A56572] text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0 self-start ${
                  preferVertical ? '' : 'sm:self-center'
                }`}
              >
                <span>{ctaText}</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </span>
            </div>
          ),
          'group block w-full bg-[#FFFDFA] border border-[#EAE1D6] hover:border-[#C9A98F] rounded-2xl overflow-hidden matte-shadow-xs transition-all duration-200'
        )}
      </div>
    );
  }

  if (format === 'sidebar') {
    return (
      <div className={`w-full ${className}`}>
        <div className="flex items-center justify-between gap-2 mb-1.5 px-1">
          <span className="text-[10px] uppercase tracking-[0.2em] font-medium text-[#8A8078]">
            {badge}
          </span>
          {campaign.advertiserName && (
            <span className="text-[10px] text-[#9A9088] truncate">{campaign.advertiserName}</span>
          )}
        </div>
        {renderLinkWrapper(
          <div className="flex flex-col">
            {imageUrl && (
              <div
                className={`w-full ${
                  device === 'desktop' ? 'aspect-[4/5]' : 'aspect-[16/10]'
                } bg-[#F2EAE2] overflow-hidden`}
              >
                {(() => {
                  const imgAttrs = buildResponsiveImageAttrs(imageUrl, '(max-width: 1024px) 100vw, 340px');
                  return (
                    <img
                      src={imgAttrs.src}
                      srcSet={imgAttrs.srcSet}
                      sizes={imgAttrs.sizes}
                      alt={alt}
                      loading="lazy"
                      decoding="async"
                      fetchPriority="low"
                      referrerPolicy="no-referrer"
                      onError={handleImageError}
                      className="w-full h-full object-cover matte-img-zoom"
                    />
                  );
                })()}
              </div>
            )}
            {(headline || description || !imageUrl) && (
              <div className="p-4 space-y-2">
                {headline && (
                  <p className="font-serif text-lg font-semibold text-[#34312F] leading-snug group-hover:text-[#A56572] transition-colors">
                    {headline}
                  </p>
                )}
                {description && (
                  <p className="text-xs text-[#5E5751] leading-relaxed line-clamp-3">
                    {description}
                  </p>
                )}
                <span className="inline-flex items-center gap-1 text-xs font-medium text-[#A56572] group-hover:text-[#7D4652] pt-0.5">
                  <span>{ctaText}</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </span>
              </div>
            )}
          </div>,
          'group block bg-[#FFFDFA] border border-[#EAE1D6] hover:border-[#C9A98F] rounded-2xl overflow-hidden matte-shadow-xs transition-all duration-200'
        )}
      </div>
    );
  }

  if (format === 'in-content') {
    return (
      <div className={`w-full my-2 ${className}`}>
        <div className="flex items-center justify-between gap-2 mb-1.5 px-1">
          <span className="text-[10px] uppercase tracking-[0.2em] font-medium text-[#8A8078]">
            {badge}
          </span>
          {campaign.advertiserName && (
            <span className="text-[10px] text-[#9A9088] truncate">{campaign.advertiserName}</span>
          )}
        </div>
        {renderLinkWrapper(
          imageUrl && !headline && !description ? (
            (() => {
              const imgAttrs = buildResponsiveImageAttrs(imageUrl, '(max-width: 640px) 100vw, 760px');
              return (
                <img
                  src={imgAttrs.src}
                  srcSet={imgAttrs.srcSet}
                  sizes={imgAttrs.sizes}
                  alt={alt}
                  loading="lazy"
                  decoding="async"
                  fetchPriority="low"
                  referrerPolicy="no-referrer"
                  onError={handleImageError}
                  className="w-full h-auto max-h-[280px] object-cover block"
                />
              );
            })()
          ) : (
            <div
              className={`flex flex-col ${
                preferVertical ? 'items-stretch gap-3 p-4' : 'sm:flex-row items-stretch sm:items-center gap-4 p-4 sm:p-5'
              }`}
            >
              {imageUrl && (
                <div
                  className={`${
                    preferVertical ? 'w-full' : 'sm:w-44 shrink-0'
                  } aspect-[16/10] rounded-xl overflow-hidden bg-[#F2EAE2]`}
                >
                  {(() => {
                    const imgAttrs = buildResponsiveImageAttrs(
                      imageUrl,
                      preferVertical ? '(max-width: 640px) 100vw, 340px' : '(max-width: 640px) 100vw, 176px'
                    );
                    return (
                      <img
                        src={imgAttrs.src}
                        srcSet={imgAttrs.srcSet}
                        sizes={imgAttrs.sizes}
                        alt={alt}
                        loading="lazy"
                        decoding="async"
                        fetchPriority="low"
                        referrerPolicy="no-referrer"
                        onError={handleImageError}
                        className="w-full h-full object-cover matte-img-zoom"
                      />
                    );
                  })()}
                </div>
              )}
              <div className="min-w-0 flex-1 space-y-1.5">
                {headline && (
                  <p className="font-serif text-lg sm:text-xl font-semibold text-[#34312F] leading-snug group-hover:text-[#A56572] transition-colors">
                    {headline}
                  </p>
                )}
                {description && (
                  <p className="text-xs sm:text-sm text-[#5E5751] leading-relaxed line-clamp-2">
                    {description}
                  </p>
                )}
                <span className="inline-flex items-center gap-1 text-xs font-medium text-[#A56572] group-hover:text-[#7D4652] pt-0.5">
                  <span>{ctaText}</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </span>
              </div>
            </div>
          ),
          'group block bg-[#FAF6F1] border border-[#E6DCD1] hover:border-[#C9A98F] rounded-2xl overflow-hidden transition-all duration-200'
        )}
      </div>
    );
  }

  if (format === 'rectangle') {
    return (
      <div className={`w-full max-w-md mx-auto ${className}`}>
        <div className="flex items-center justify-between gap-2 mb-1.5 px-1">
          <span className="text-[10px] uppercase tracking-[0.2em] font-medium text-[#8A8078]">
            {badge}
          </span>
          {campaign.advertiserName && (
            <span className="text-[10px] text-[#9A9088] truncate">{campaign.advertiserName}</span>
          )}
        </div>
        {renderLinkWrapper(
          <div className="flex flex-col">
            {imageUrl && (
              <div className="w-full aspect-[6/5] bg-[#F2EAE2] overflow-hidden">
                {(() => {
                  const imgAttrs = buildResponsiveImageAttrs(imageUrl, '(max-width: 640px) 100vw, 448px');
                  return (
                    <img
                      src={imgAttrs.src}
                      srcSet={imgAttrs.srcSet}
                      sizes={imgAttrs.sizes}
                      alt={alt}
                      loading="lazy"
                      decoding="async"
                      fetchPriority="low"
                      referrerPolicy="no-referrer"
                      onError={handleImageError}
                      className="w-full h-full object-cover matte-img-zoom"
                    />
                  );
                })()}
              </div>
            )}
            {(headline || description || !imageUrl) && (
              <div className="p-5 space-y-2 text-center">
                {headline && (
                  <p className="font-serif text-xl font-semibold text-[#34312F] leading-snug group-hover:text-[#A56572] transition-colors">
                    {headline}
                  </p>
                )}
                {description && (
                  <p className="text-xs sm:text-sm text-[#5E5751] leading-relaxed line-clamp-2">
                    {description}
                  </p>
                )}
                <span className="inline-flex items-center gap-1.5 px-4 py-2 mt-1 rounded-full bg-[#34312F] group-hover:bg-[#A56572] text-white text-xs font-medium transition-colors">
                  <span>{ctaText}</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </span>
              </div>
            )}
          </div>,
          'group block bg-[#FFFDFA] border border-[#EAE1D6] hover:border-[#C9A98F] rounded-2xl overflow-hidden matte-shadow-xs transition-all duration-200'
        )}
      </div>
    );
  }

  // 'native' and 'responsive' share the editorial magazine promo aesthetic
  return (
    <div className={`w-full ${className}`}>
      <div className="flex items-center justify-between gap-2 mb-1.5 px-1">
        <span className="text-[10px] uppercase tracking-[0.2em] font-medium text-[#8A8078]">
          {badge}
        </span>
        {campaign.advertiserName && (
          <span className="text-[10px] text-[#9A9088] truncate">{campaign.advertiserName}</span>
        )}
      </div>
      {renderLinkWrapper(
        <div className={`grid grid-cols-1 ${preferVertical ? '' : 'md:grid-cols-12'} items-center`}>
          {imageUrl && (
            <div
              className={`${
                preferVertical
                  ? ''
                  : headline || description
                  ? 'md:col-span-5'
                  : 'md:col-span-12'
              } aspect-[16/10] ${
                preferVertical
                  ? ''
                  : !(headline || description)
                  ? format === 'native'
                    ? 'md:aspect-[16/6]'
                    : 'md:aspect-[3/1]'
                  : 'md:aspect-auto md:min-h-[220px] md:h-full'
              } bg-[#F2EAE2] overflow-hidden`}
            >
              {(() => {
                const imgAttrs = buildResponsiveImageAttrs(
                  imageUrl,
                  preferVertical
                    ? '(max-width: 640px) 100vw, 380px'
                    : headline || description
                      ? '(max-width: 768px) 100vw, 480px'
                      : '(max-width: 768px) 100vw, 1152px'
                );
                return (
                  <img
                    src={imgAttrs.src}
                    srcSet={imgAttrs.srcSet}
                    sizes={imgAttrs.sizes}
                    alt={alt}
                    loading="lazy"
                    decoding="async"
                    fetchPriority="low"
                    referrerPolicy="no-referrer"
                    onError={handleImageError}
                    className="w-full h-full object-cover matte-img-zoom"
                  />
                );
              })()}
            </div>
          )}
          {(headline || description || !imageUrl) && (
            <div
              className={`${
                preferVertical
                  ? 'p-5 space-y-2.5'
                  : `${imageUrl ? 'md:col-span-7' : 'md:col-span-12'} p-6 sm:p-8 space-y-3`
              }`}
            >
              {campaign.advertiserName && (
                <p className="text-[11px] uppercase tracking-[0.18em] font-medium text-[#A56572]">
                  {campaign.advertiserName}
                </p>
              )}
              {headline && (
                <p
                  className={`font-serif ${
                    preferVertical ? 'text-xl' : 'text-2xl sm:text-3xl'
                  } font-semibold text-[#34312F] leading-tight group-hover:text-[#A56572] transition-colors`}
                >
                  {headline}
                </p>
              )}
              {description && (
                <p className="text-sm text-[#5E5751] leading-relaxed line-clamp-3">
                  {description}
                </p>
              )}
              <span className="inline-flex items-center gap-1.5 px-5 py-2.5 mt-1 rounded-full bg-[#34312F] group-hover:bg-[#A56572] text-white text-xs font-medium transition-colors">
                <span>{ctaText}</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </span>
            </div>
          )}
        </div>,
        'group block bg-[#FFFDFA] border border-[#EAE1D6] hover:border-[#C9A98F] rounded-3xl overflow-hidden matte-shadow-xs transition-all duration-200'
      )}
    </div>
  );
}

interface AdSlotProps {
  placement: AdPlacementId;
  slotId?: string;
  subcategoryKey?: string;
  className?: string;
  containerClassName?: string;
}

export function AdSlot({
  placement,
  slotId,
  subcategoryKey,
  className = '',
  containerClassName = '',
}: AdSlotProps) {
  const { pickCampaign, recordRender, recordImpression, recordClick, device, settings, campaigns } = useAds();
  const location = useLocation();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const renderRecordedRef = useRef<string | null>(null);
  const impressionRecordedRef = useRef<string | null>(null);

  const resolvedSlotKey = slotId || placement;
  const pageKey = `${location.pathname}${location.search}`;

  const campaign = useMemo(
    () => pickCampaign(placement, resolvedSlotKey, pageKey, subcategoryKey),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [placement, resolvedSlotKey, pageKey, subcategoryKey, pickCampaign, campaigns, settings, device]
  );

  // Track rendered ad slot for true viewability rate (viewable / rendered)
  useEffect(() => {
    if (!campaign) return;
    const key = `${campaign.id}:${placement}:${pageKey}`;
    if (renderRecordedRef.current === key) return;
    renderRecordedRef.current = key;
    recordRender(campaign.id, placement);
  }, [campaign, placement, pageKey, recordRender]);

  // Valid impression tracking: requires >=25% visibility for at least 750ms
  useEffect(() => {
    if (!campaign || !containerRef.current) return;
    const key = `${campaign.id}:${placement}:${pageKey}`;
    if (impressionRecordedRef.current === key) return;

    const el = containerRef.current;
    let timer: number | null = null;

    if (typeof IntersectionObserver === 'undefined') {
      impressionRecordedRef.current = key;
      recordImpression(campaign.id, placement);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        if (entry.isIntersecting && entry.intersectionRatio >= 0.25) {
          if (timer === null) {
            timer = window.setTimeout(() => {
              impressionRecordedRef.current = key;
              recordImpression(campaign.id, placement);
              observer.disconnect();
            }, 750);
          }
        } else if (timer !== null) {
          window.clearTimeout(timer);
          timer = null;
        }
      },
      { threshold: [0.25] }
    );

    observer.observe(el);
    return () => {
      if (timer !== null) window.clearTimeout(timer);
      observer.disconnect();
    };
  }, [campaign, placement, pageKey, recordImpression]);

  if (!campaign) return null;

  const preferVertical =
    device === 'desktop' &&
    (placement === 'blog-article-sidebar' || placement === 'product-details-sidebar');

  const content = (
    <div
      ref={containerRef}
      data-ad-placement={placement}
      data-ad-campaign={campaign.id}
      className={className}
    >
      <AdCreativeRenderer
        campaign={campaign}
        device={device}
        defaultBadgeLabel={settings.defaultBadgeLabel}
        openInNewTab={settings.openLinksInNewTab}
        relAttribute={settings.relAttribute}
        preferVertical={preferVertical}
        onClick={() => recordClick(campaign.id, placement)}
      />
    </div>
  );

  if (containerClassName) {
    return <div className={containerClassName}>{content}</div>;
  }

  return content;
}
