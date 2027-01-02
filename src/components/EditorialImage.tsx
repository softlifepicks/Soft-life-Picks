import { useEffect, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { buildResponsiveImageAttrs } from '../lib/responsiveImages';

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

  const attrs = buildResponsiveImageAttrs(src, sizes);
  const webpEntry = attrs.bundledEntry;

  const imgEl = (
    <img
      src={webpEntry ? webpEntry.fallback : attrs.src}
      srcSet={webpEntry ? undefined : attrs.srcSet}
      sizes={webpEntry ? undefined : attrs.sizes}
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
          sizes={webpEntry.srcSet ? sizes : undefined}
        />
        {imgEl}
      </picture>
    );
  }

  return imgEl;
}
