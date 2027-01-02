export interface BundledWebpEntry {
  /** Primary WebP asset URL */
  webp: string;
  /** Responsive WebP srcset string when multi-width variants exist */
  srcSet?: string;
  /** Original fallback URL for older browsers inside <picture> */
  fallback: string;
}

const BUNDLED_IMAGE_ENTRIES: BundledWebpEntry[] = [
  {
    webp: '/src/assets/images/hero_softlife_flatlay_1797396276947.webp',
    srcSet:
      '/src/assets/images/hero_softlife_flatlay_1797396276947-480w.webp 480w, /src/assets/images/hero_softlife_flatlay_1797396276947-760w.webp 760w, /src/assets/images/hero_softlife_flatlay_1797396276947.webp 1200w',
    fallback: '/src/assets/images/hero_softlife_flatlay_1797396276947.jpg',
  },
  {
    webp: '/src/assets/images/category_beauty_skincare_1797396273850.webp',
    srcSet:
      '/src/assets/images/category_beauty_skincare_1797396273850-420w.webp 420w, /src/assets/images/category_beauty_skincare_1797396273850-640w.webp 640w, /src/assets/images/category_beauty_skincare_1797396273850.webp 840w',
    fallback: '/src/assets/images/category_beauty_skincare_1797396273850.jpg',
  },
  {
    webp: '/src/assets/images/category_fashion_accessories_1797396275513.webp',
    srcSet:
      '/src/assets/images/category_fashion_accessories_1797396275513-420w.webp 420w, /src/assets/images/category_fashion_accessories_1797396275513-640w.webp 640w, /src/assets/images/category_fashion_accessories_1797396275513.webp 840w',
    fallback: '/src/assets/images/category_fashion_accessories_1797396275513.jpg',
  },
  {
    webp: '/src/assets/images/category_home_decor_1797396274813.webp',
    srcSet:
      '/src/assets/images/category_home_decor_1797396274813-420w.webp 420w, /src/assets/images/category_home_decor_1797396274813-640w.webp 640w, /src/assets/images/category_home_decor_1797396274813.webp 840w',
    fallback: '/src/assets/images/category_home_decor_1797396274813.jpg',
  },
  {
    webp: '/src/assets/images/product_ceramic_diffuser_1797396275644.webp',
    srcSet:
      '/src/assets/images/product_ceramic_diffuser_1797396275644-420w.webp 420w, /src/assets/images/product_ceramic_diffuser_1797396275644-640w.webp 640w, /src/assets/images/product_ceramic_diffuser_1797396275644.webp 840w',
    fallback: '/src/assets/images/product_ceramic_diffuser_1797396275644.jpg',
  },
  {
    webp: '/src/assets/images/product_silk_pillowcase_1797396275581.webp',
    srcSet:
      '/src/assets/images/product_silk_pillowcase_1797396275581-420w.webp 420w, /src/assets/images/product_silk_pillowcase_1797396275581-640w.webp 640w, /src/assets/images/product_silk_pillowcase_1797396275581.webp 840w',
    fallback: '/src/assets/images/product_silk_pillowcase_1797396275581.jpg',
  },
  {
    webp: '/assets/aistudio/SITE_FEVICON_85313967.webp',
    fallback: '/assets/aistudio/SITE_FEVICON_85313967.png',
  },
];

const BUNDLED_IMAGE_LOOKUP = new Map<string, BundledWebpEntry>();
for (const entry of BUNDLED_IMAGE_ENTRIES) {
  BUNDLED_IMAGE_LOOKUP.set(entry.webp, entry);
  BUNDLED_IMAGE_LOOKUP.set(entry.fallback, entry);
}

const DEFAULT_WIDTHS = [400, 640, 960, 1280];

export function resolveBundledWebp(rawSrc?: string): BundledWebpEntry | undefined {
  if (!rawSrc) return undefined;
  const clean = rawSrc.split(/[?#]/)[0];
  return BUNDLED_IMAGE_LOOKUP.get(clean);
}

export interface ResponsiveImageAttrs {
  src: string;
  srcSet?: string;
  sizes?: string;
  bundledEntry?: BundledWebpEntry;
}

/**
 * Resolves a raw image URL to a WebP-preferred source and responsive srcset
 * for bundled assets, Unsplash CDN URLs, and Pexels CDN URLs.
 * Leaves arbitrary external URLs, Firebase Storage URLs, and /uploads/* untouched.
 */
export function buildResponsiveImageAttrs(
  rawSrc: string,
  sizes = '(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw',
  widths: number[] = DEFAULT_WIDTHS
): ResponsiveImageAttrs {
  if (!rawSrc) {
    return { src: '' };
  }

  const bundled = resolveBundledWebp(rawSrc);
  if (bundled) {
    return {
      src: bundled.webp,
      srcSet: bundled.srcSet,
      sizes: bundled.srcSet ? sizes : undefined,
      bundledEntry: bundled,
    };
  }

  if (/^https:\/\/images\.unsplash\.com\//i.test(rawSrc)) {
    try {
      const targetWidth = widths.includes(960) ? 960 : widths[widths.length - 1] || 960;
      const base = new URL(rawSrc);
      base.searchParams.set('auto', 'format');
      base.searchParams.set('fm', 'webp');
      base.searchParams.set('fit', 'crop');
      base.searchParams.set('w', String(targetWidth));
      if (!base.searchParams.has('q')) base.searchParams.set('q', '75');

      const srcSet = widths
        .map((w) => {
          const u = new URL(rawSrc);
          u.searchParams.set('auto', 'format');
          u.searchParams.set('fm', 'webp');
          u.searchParams.set('fit', 'crop');
          u.searchParams.set('w', String(w));
          if (!u.searchParams.has('q')) u.searchParams.set('q', '75');
          return `${u.toString()} ${w}w`;
        })
        .join(', ');

      return { src: base.toString(), srcSet, sizes };
    } catch {
      return { src: rawSrc };
    }
  }

  if (/^https:\/\/images\.pexels\.com\/photos\//i.test(rawSrc)) {
    try {
      const srcSet = widths
        .map((w) => {
          const u = new URL(rawSrc);
          u.searchParams.set('auto', 'compress');
          u.searchParams.set('cs', 'tinysrgb');
          u.searchParams.set('w', String(w));
          return `${u.toString()} ${w}w`;
        })
        .join(', ');
      return { src: rawSrc, srcSet, sizes };
    } catch {
      return { src: rawSrc };
    }
  }

  return { src: rawSrc };
}
