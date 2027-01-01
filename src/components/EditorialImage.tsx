import { useEffect, useState } from 'react';
import { Sparkles } from 'lucide-react';

interface EditorialImageProps {
  src?: string;
  alt: string;
  className?: string;
  eager?: boolean;
  fetchPriority?: 'high' | 'low' | 'auto';
  fallbackTitle?: string;
  sizes?: string;
  width?: number;
  height?: number;
}

const BUNDLED_IMAGE_WEBP_MAP: Record<string, { webp: string; srcSet?: string }> = {
  '/src/assets/images/hero_softlife_flatlay_1797396276947.jpg': {
    webp: '/src/assets/images/hero_softlife_flatlay_1797396276947.webp',
    srcSet:
      '/src/assets/images/hero_softlife_flatlay_1797396276947-760w.webp 760w, /src/assets/images/hero_softlife_flatlay_1797396276947.webp 1200w',
  },
  '/src/assets/images/category_beauty_skincare_1797396273850.jpg': {
    webp: '/src/assets/images/category_beauty_skincare_1797396273850.webp',
  },
  '/src/assets/images/category_fashion_accessories_1797396275513.jpg': {
    webp: '/src/assets/images/category_fashion_accessories_1797396275513.webp',
  },
  '/src/assets/images/category_home_decor_1797396274813.jpg': {
    webp: '/src/assets/images/category_home_decor_1797396274813.webp',
  },
  '/src/assets/images/product_ceramic_diffuser_1797396275644.jpg': {
    webp: '/src/assets/images/product_ceramic_diffuser_1797396275644.webp',
  },
  '/src/assets/images/product_silk_pillowcase_1797396275581.jpg': {
    webp: '/src/assets/images/product_silk_pillowcase_1797396275581.webp',
  },
};

function buildResponsiveSrcSet(rawSrc: string): string | undefined {
  if (!rawSrc) return undefined;
  const widths = [400, 640, 960, 1280];
  if (/^https:\/\/images\.unsplash\.com\//i.test(rawSrc)) {
    try {
      return widths
        .map((w) => {
          const u = new URL(rawSrc);
          u.searchParams.set('auto', 'format');
          u.searchParams.set('fit', 'crop');
          u.searchParams.set('w', String(w));
          if (!u.searchParams.has('q')) u.searchParams.set('q', '75');
          return `${u.toString()} ${w}w`;
        })
        .join(', ');
    } catch {
      return undefined;
    }
  }
  if (/^https:\/\/images\.pexels\.com\/photos\//i.test(rawSrc)) {
    try {
      return widths
        .map((w) => {
          const u = new URL(rawSrc);
          u.searchParams.set('auto', 'compress');
          u.searchParams.set('cs', 'tinysrgb');
          u.searchParams.set('w', String(w));
          return `${u.toString()} ${w}w`;
        })
        .join(', ');
    } catch {
      return undefined;
    }
  }
  return undefined;
}

export function EditorialImage({
  src,
  alt,
  className = '',
  eager = false,
  fetchPriority,
  fallbackTitle,
  sizes = '(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw',
  width,
  height,
}: EditorialImageProps) {
  const [failed, setFailed] = useState(false);
  const safeAlt = (alt || fallbackTitle || 'SoftLifePicks editorial photo').trim();
  const resolvedPriority = fetchPriority ?? (eager ? 'high' : 'auto');

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-[#F2EAE2] text-[#6B645E] p-6 text-center ${className}`}
        role="img"
        aria-label={safeAlt}
      >
        <Sparkles className="w-6 h-6 text-[#C9A98F] mb-2" strokeWidth={1.5} aria-hidden="true" />
        <span className="font-serif text-base text-[#34312F] line-clamp-2">
          {fallbackTitle || safeAlt}
        </span>
      </div>
    );
  }

  const webpEntry = BUNDLED_IMAGE_WEBP_MAP[src.split(/[?#]/)[0]];
  const responsiveSrcSet = webpEntry ? undefined : buildResponsiveSrcSet(src);

  const imgEl = (
    <img
      src={src}
      srcSet={responsiveSrcSet}
      sizes={responsiveSrcSet ? sizes : undefined}
      alt={safeAlt}
      width={width}
      height={height}
      loading={eager ? 'eager' : 'lazy'}
      decoding={eager ? 'sync' : 'async'}
      fetchPriority={resolvedPriority}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );

  if (webpEntry) {
    return (
      <picture className="block w-full h-full">
        <source
          type="image/webp"
          srcSet={webpEntry.srcSet || webpEntry.webp}
          sizes={webpEntry.srcSet ? sizes || '(max-width: 1024px) 100vw, 560px' : undefined}
        />
        {imgEl}
      </picture>
    );
  }

  return imgEl;
}
