import { auth } from './firebase';
import { extractFileExtension, normalizeImageMimeType } from './imageFormats';
import type { Article, MediaItem, Product } from '../types/cms';

export type ImageAuditSource = 'media' | 'article' | 'product';
export type ImageAuditSeverity = 'critical' | 'warning' | 'optimal';

export interface ImageHeaderProbeResult {
  url: string;
  contentType: string;
  contentLength: number | null;
  status: 'ok' | 'blocked' | 'error';
  httpStatus: number | null;
}

export interface ImageAuditItem {
  id: string;
  url: string;
  filename: string;
  source: ImageAuditSource;
  sourceLabel: string;
  mediaItem?: MediaItem;
  format: string;
  mimeType: string;
  sizeBytes: number | null;
  isUncompressedJpeg: boolean;
  isLegacyFormat: boolean;
  isOversized: boolean;
  isModernFormat: boolean;
  severity: ImageAuditSeverity;
  estimatedWebpBytes: number | null;
  estimatedSavingsBytes: number | null;
  estimatedSavingsPct: number;
  suggestion: string;
  suggestedWebpUrl: string | null;
  canConvertInBrowser: boolean;
}

export interface ImageSizeAuditReport {
  items: ImageAuditItem[];
  summary: {
    totalImages: number;
    uncompressedJpegCount: number;
    needsWebpCount: number;
    oversizedCount: number;
    modernFormatCount: number;
    totalMeasuredBytes: number;
    estimatedTotalSavingsBytes: number;
  };
}

export const OVERSIZED_IMAGE_BYTES = 250 * 1024;
export const UNCOMPRESSED_JPEG_BYTES = 180 * 1024;
const LEGACY_MIMES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/bmp', 'image/tiff']);
const MODERN_MIMES = new Set(['image/webp', 'image/avif', 'image/svg+xml']);

function formatLabelFromMime(mime: string, url: string, hasLiveProbe = false): string {
  const lower = url.toLowerCase();
  const ext = extractFileExtension(url);

  // If we don't have a live HTTP Content-Type probe yet, trust explicit modern URL formats
  // so stale database mimeType values don't keep already-converted WebP images in the queue.
  if (!hasLiveProbe) {
    if (lower.includes('fm=webp') || ext === '.webp') return 'WebP';
    if (lower.includes('fm=avif') || ext === '.avif') return 'AVIF';
    if (ext === '.svg') return 'SVG';
  }

  const norm = normalizeImageMimeType(mime);
  if (norm === 'image/jpeg' || norm === 'image/jpg') return 'JPEG';
  if (norm === 'image/png') return 'PNG';
  if (norm === 'image/webp') return 'WebP';
  if (norm === 'image/avif') return 'AVIF';
  if (norm === 'image/gif') return 'GIF';
  if (norm === 'image/svg+xml') return 'SVG';
  if (norm === 'image/bmp') return 'BMP';
  if (norm === 'image/tiff') return 'TIFF';

  if (lower.includes('fm=webp')) return 'WebP';
  if (lower.includes('fm=avif')) return 'AVIF';
  if (lower.includes('fm=jpg') || lower.includes('fm=jpeg')) return 'JPEG';
  if (lower.includes('fm=png')) return 'PNG';

  if (ext === '.jpg' || ext === '.jpeg' || ext === '.jfif') return 'JPEG';
  if (ext === '.png') return 'PNG';
  if (ext === '.webp') return 'WebP';
  if (ext === '.avif') return 'AVIF';
  if (ext === '.gif') return 'GIF';
  if (ext === '.svg') return 'SVG';
  if (ext === '.bmp') return 'BMP';
  if (ext === '.tif' || ext === '.tiff') return 'TIFF';
  if (lower.includes('images.unsplash.com')) {
    return lower.includes('auto=format') ? 'WebP' : 'JPEG';
  }
  return 'UNKNOWN';
}

function mimeFromFormat(format: string): string {
  switch (format) {
    case 'JPEG':
      return 'image/jpeg';
    case 'PNG':
      return 'image/png';
    case 'WebP':
      return 'image/webp';
    case 'AVIF':
      return 'image/avif';
    case 'GIF':
      return 'image/gif';
    case 'SVG':
      return 'image/svg+xml';
    case 'BMP':
      return 'image/bmp';
    case 'TIFF':
      return 'image/tiff';
    default:
      return '';
  }
}

function buildSuggestedWebpUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.hostname.includes('images.unsplash.com')) {
      const fm = (parsed.searchParams.get('fm') || '').toLowerCase();
      if (fm === 'webp') return null;
      parsed.searchParams.set('auto', 'format');
      parsed.searchParams.set('fm', 'webp');
      if (!parsed.searchParams.get('q')) parsed.searchParams.set('q', '80');
      if (!parsed.searchParams.get('w')) parsed.searchParams.set('w', '1200');
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function extractFilenameFromUrl(rawUrl: string): string {
  const clean = (rawUrl || '').split(/[?#]/)[0];
  const parts = clean.split('/').filter(Boolean);
  return parts[parts.length - 1] || 'image';
}

function extractInlineImgSrcs(html: string): string[] {
  if (!html) return [];
  const results: string[] = [];
  const re = /<img\b[^>]*\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(html)) !== null) {
    const src = (match[1] ?? match[2] ?? match[3] ?? '').trim();
    if (src && !src.startsWith('data:')) {
      results.push(src);
    }
  }
  return results;
}

function estimateSavings(format: string, sizeBytes: number | null): {
  webpBytes: number | null;
  savingsBytes: number | null;
  savingsPct: number;
} {
  if (!sizeBytes || sizeBytes <= 0) {
    if (format === 'JPEG') return { webpBytes: null, savingsBytes: null, savingsPct: 35 };
    if (format === 'PNG') return { webpBytes: null, savingsBytes: null, savingsPct: 50 };
    if (format === 'BMP' || format === 'TIFF') return { webpBytes: null, savingsBytes: null, savingsPct: 75 };
    return { webpBytes: null, savingsBytes: null, savingsPct: 0 };
  }

  let ratio = 0;
  if (format === 'JPEG') ratio = sizeBytes >= UNCOMPRESSED_JPEG_BYTES ? 0.42 : 0.25;
  else if (format === 'PNG') ratio = sizeBytes >= 150 * 1024 ? 0.55 : 0.35;
  else if (format === 'BMP' || format === 'TIFF') ratio = 0.78;
  else if (format === 'WebP' && sizeBytes > OVERSIZED_IMAGE_BYTES) ratio = 0.22;
  else ratio = 0;

  if (ratio === 0) return { webpBytes: sizeBytes, savingsBytes: 0, savingsPct: 0 };
  const savingsBytes = Math.round(sizeBytes * ratio);
  return {
    webpBytes: Math.max(1024, sizeBytes - savingsBytes),
    savingsBytes,
    savingsPct: Math.round(ratio * 100),
  };
}

export function runImageSizeFormatAudit(input: {
  mediaItems: MediaItem[];
  articles: Article[];
  products: Product[];
  headerProbes: Record<string, ImageHeaderProbeResult>;
}): ImageSizeAuditReport {
  const { mediaItems, articles, products, headerProbes } = input;
  const seenUrls = new Map<string, { url: string; filename: string; source: ImageAuditSource; sourceLabel: string; mediaItem?: MediaItem }>();

  for (const item of mediaItems) {
    const cleanUrl = (item.url || '').trim();
    if (!cleanUrl || cleanUrl.startsWith('data:')) continue;
    seenUrls.set(cleanUrl, {
      url: cleanUrl,
      filename: item.filename || extractFilenameFromUrl(cleanUrl),
      source: 'media',
      sourceLabel: 'Media Library',
      mediaItem: item,
    });
  }

  for (const art of articles) {
    const srcs: string[] = [];
    if (art.featuredImage && art.featuredImage.trim()) srcs.push(art.featuredImage.trim());
    srcs.push(...extractInlineImgSrcs(art.content || ''));
    srcs.push(...extractInlineImgSrcs(art.productOverview || ''));
    srcs.push(...extractInlineImgSrcs(art.designQuality || ''));
    srcs.push(...extractInlineImgSrcs(art.performanceExperience || ''));
    srcs.push(...extractInlineImgSrcs(art.finalVerdict || ''));

    for (const src of srcs) {
      if (!src || src.startsWith('data:') || seenUrls.has(src)) continue;
      seenUrls.set(src, {
        url: src,
        filename: extractFilenameFromUrl(src),
        source: 'article',
        sourceLabel: art.title || art.slug || 'Article',
      });
    }
  }

  for (const prod of products) {
    const src = (prod.image || '').trim();
    if (!src || src.startsWith('data:') || seenUrls.has(src)) continue;
    seenUrls.set(src, {
      url: src,
      filename: extractFilenameFromUrl(src),
      source: 'product',
      sourceLabel: prod.name || 'Product',
    });
  }

  const items: ImageAuditItem[] = [];

  for (const entry of seenUrls.values()) {
    const probe = headerProbes[entry.url];
    const hasLiveProbe = Boolean(probe && probe.status === 'ok' && probe.contentType);
    const detectedMime =
      normalizeImageMimeType(probe?.contentType) ||
      normalizeImageMimeType(entry.mediaItem?.mimeType) ||
      '';
    const format = formatLabelFromMime(detectedMime, entry.url, hasLiveProbe);
    const mimeType = hasLiveProbe ? detectedMime || mimeFromFormat(format) : mimeFromFormat(format) || detectedMime;

    const probedSize = probe?.contentLength && probe.contentLength > 0 ? probe.contentLength : null;
    const mediaSize = entry.mediaItem?.sizeBytes && entry.mediaItem.sizeBytes > 0 ? entry.mediaItem.sizeBytes : null;
    const sizeBytes = probedSize ?? mediaSize;

    const isModernFormat = MODERN_MIMES.has(mimeType) || format === 'WebP' || format === 'AVIF' || format === 'SVG';
    const isLegacyFormat = LEGACY_MIMES.has(mimeType) || format === 'JPEG' || format === 'PNG' || format === 'BMP' || format === 'TIFF';
    const isOversized = sizeBytes !== null && sizeBytes > OVERSIZED_IMAGE_BYTES;
    const isUncompressedJpeg =
      format === 'JPEG' && (sizeBytes === null || sizeBytes >= UNCOMPRESSED_JPEG_BYTES);

    const { webpBytes, savingsBytes, savingsPct } = estimateSavings(format, sizeBytes);
    const suggestedWebpUrl = isLegacyFormat ? buildSuggestedWebpUrl(entry.url) : null;

    let severity: ImageAuditSeverity = 'optimal';
    let suggestion = 'Optimized modern format & size.';

    if (format === 'BMP' || format === 'TIFF') {
      severity = 'critical';
      suggestion = `Uncompressed ${format} format — convert immediately to WebP (saves ~${savingsPct}%).`;
    } else if (format === 'JPEG' && isOversized) {
      severity = 'critical';
      suggestion = `Large JPEG (${Math.round((sizeBytes || 0) / 1024)} KB) — convert to WebP at 80–85% quality (est. -${savingsPct}%).`;
    } else if (format === 'JPEG') {
      severity = 'warning';
      suggestion =
        sizeBytes !== null
          ? `Convert JPEG to WebP for faster LCP (est. -${savingsPct}%).`
          : 'Unchecked JPEG — run Live Size Check and consider converting to WebP.';
    } else if (format === 'PNG' && isOversized) {
      severity = 'critical';
      suggestion = `Heavy PNG (${Math.round((sizeBytes || 0) / 1024)} KB) — convert to WebP (est. -${savingsPct}%).`;
    } else if (format === 'PNG') {
      severity = 'warning';
      suggestion = 'Convert PNG to WebP to reduce payload unless lossless graphics are required.';
    } else if (isOversized) {
      severity = 'warning';
      suggestion = `Large ${format} (${Math.round((sizeBytes || 0) / 1024)} KB) — resize to max 1600px wide or lower quality.`;
    } else if (format === 'GIF') {
      severity = 'warning';
      suggestion = 'Convert static GIFs to WebP or animated WebP/MP4.';
    }

    const canConvertInBrowser =
      Boolean(entry.mediaItem) &&
      isLegacyFormat &&
      (entry.url.startsWith('/uploads/') ||
        entry.url.startsWith('/src/assets/images/') ||
        entry.url.startsWith('/assets/') ||
        /^https:\/\//i.test(entry.url));

    items.push({
      id: entry.mediaItem?.id || entry.url,
      url: entry.url,
      filename: entry.filename,
      source: entry.source,
      sourceLabel: entry.sourceLabel,
      mediaItem: entry.mediaItem,
      format,
      mimeType,
      sizeBytes,
      isUncompressedJpeg,
      isLegacyFormat,
      isOversized,
      isModernFormat,
      severity,
      estimatedWebpBytes: webpBytes,
      estimatedSavingsBytes: savingsBytes,
      estimatedSavingsPct: savingsPct,
      suggestion,
      suggestedWebpUrl,
      canConvertInBrowser,
    });
  }

  const sevRank: Record<ImageAuditSeverity, number> = { critical: 0, warning: 1, optimal: 2 };
  items.sort((a, b) => {
    if (sevRank[a.severity] !== sevRank[b.severity]) {
      return sevRank[a.severity] - sevRank[b.severity];
    }
    return (b.sizeBytes || 0) - (a.sizeBytes || 0);
  });

  const summary = {
    totalImages: items.length,
    uncompressedJpegCount: items.filter((i) => i.isUncompressedJpeg).length,
    needsWebpCount: items.filter((i) => i.isLegacyFormat).length,
    oversizedCount: items.filter((i) => i.isOversized).length,
    modernFormatCount: items.filter((i) => i.isModernFormat).length,
    totalMeasuredBytes: items.reduce((sum, i) => sum + (i.sizeBytes || 0), 0),
    estimatedTotalSavingsBytes: items.reduce((sum, i) => sum + (i.estimatedSavingsBytes || 0), 0),
  };

  return { items, summary };
}

export async function probeImageHeadersOnServer(
  urls: string[],
  onProgress?: (done: number, total: number) => void
): Promise<Record<string, ImageHeaderProbeResult>> {
  const token = await auth.currentUser?.getIdToken().catch(() => null);
  if (!token) {
    throw new Error('Sign in as an editor or admin to run the live image size check.');
  }

  const unique = Array.from(new Set(urls.filter((u) => u.startsWith('/uploads/') || /^https?:\/\//i.test(u))));
  const out: Record<string, ImageHeaderProbeResult> = {};
  const batchSize = 35;

  for (let i = 0; i < unique.length; i += batchSize) {
    const batch = unique.slice(i, i + batchSize);
    const resp = await fetch('/api/media/audit-headers', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ urls: batch }),
    });

    const data = (await resp.json().catch(() => ({}))) as {
      error?: string;
      results?: ImageHeaderProbeResult[];
    };

    if (!resp.ok) {
      throw new Error(data.error || `Image header check failed (HTTP ${resp.status}).`);
    }

    if (Array.isArray(data.results)) {
      for (const r of data.results) {
        out[r.url] = r;
      }
    }

    onProgress?.(Math.min(i + batch.length, unique.length), unique.length);
  }

  return out;
}

async function fetchSourceImageBlob(url: string): Promise<Blob> {
  const isSameOrigin =
    url.startsWith('/uploads/') ||
    url.startsWith('/src/assets/images/') ||
    url.startsWith('/assets/');
  const makeTimeoutSignal = () =>
    typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
      ? AbortSignal.timeout(15000)
      : undefined;

  if (isSameOrigin) {
    try {
      const directResp = await fetch(url, { signal: makeTimeoutSignal() });
      if (directResp.ok) {
        const contentType = (directResp.headers.get('content-type') || '').toLowerCase();
        const blob = await directResp.blob();
        if (blob.size > 0 && contentType.startsWith('image/')) {
          return blob;
        }
      }
    } catch {
      // Fall through to authenticated server proxy
    }
  }

  const token = await auth.currentUser?.getIdToken().catch(() => null);
  if (!token) {
    throw new Error('Sign in as an editor or admin to convert images.');
  }

  const proxyResp = await fetch(`/api/media/fetch-for-conversion?url=${encodeURIComponent(url)}`, {
    headers: { Authorization: `Bearer ${token}` },
    signal: makeTimeoutSignal(),
  });

  if (!proxyResp.ok) {
    const errPayload = (await proxyResp.json().catch(() => ({}))) as { error?: string };
    throw new Error(
      errPayload.error || `Unable to download image for conversion (HTTP ${proxyResp.status}).`
    );
  }

  const proxyType = (proxyResp.headers.get('content-type') || '').toLowerCase();
  if (!proxyType.startsWith('image/')) {
    throw new Error('Server proxy did not return a valid raster image.');
  }

  const blob = await proxyResp.blob();
  if (!blob || blob.size === 0) {
    throw new Error('Downloaded source image was empty.');
  }
  return blob;
}

export async function convertImageUrlToWebpResult(
  url: string,
  filename: string,
  quality = 0.84,
  maxDim = 1600
): Promise<{ file: File; sourceBytes: number }> {
  const sourceBlob = await fetchSourceImageBlob(url);
  let bitmap: ImageBitmap | null = null;
  let objectUrl: string | null = null;
  try {
    let sourceDrawable: CanvasImageSource;
    let naturalWidth = 0;
    let naturalHeight = 0;

    if (typeof createImageBitmap === 'function') {
      try {
        bitmap = await createImageBitmap(sourceBlob, { imageOrientation: 'from-image' });
        sourceDrawable = bitmap;
        naturalWidth = bitmap.width;
        naturalHeight = bitmap.height;
      } catch {
        bitmap = null;
      }
    }

    if (!bitmap) {
      objectUrl = URL.createObjectURL(sourceBlob);
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        const timer = window.setTimeout(() => {
          reject(new Error('Image decoding timed out.'));
        }, 12000);
        el.onload = () => {
          window.clearTimeout(timer);
          resolve(el);
        };
        el.onerror = () => {
          window.clearTimeout(timer);
          reject(new Error('Browser could not decode this image for WebP conversion.'));
        };
        el.src = objectUrl!;
      });
      sourceDrawable = img;
      naturalWidth = img.naturalWidth || 1;
      naturalHeight = img.naturalHeight || 1;
    }

    if (!naturalWidth || !naturalHeight) {
      throw new Error('Decoded image has invalid dimensions.');
    }

    const scale = Math.min(1, maxDim / Math.max(naturalWidth, naturalHeight));
    const width = Math.max(1, Math.round(naturalWidth * scale));
    const height = Math.max(1, Math.round(naturalHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas conversion is unavailable in this browser.');
    ctx.drawImage(sourceDrawable!, 0, 0, width, height);

    const webpBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/webp', quality)
    );
    if (!webpBlob || webpBlob.size === 0) {
      throw new Error('WebP encoding produced an empty file.');
    }
    if (webpBlob.type !== 'image/webp') {
      throw new Error('This browser does not support WebP encoding.');
    }

    const baseName =
      filename.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9-_]+/g, '-').replace(/^-+|-+$/g, '') ||
      'image';
    return {
      file: new File([webpBlob], `${baseName}.webp`, { type: 'image/webp' }),
      sourceBytes: sourceBlob.size,
    };
  } finally {
    if (bitmap && typeof bitmap.close === 'function') {
      bitmap.close();
    }
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
    }
  }
}

export async function convertImageUrlToWebpFile(
  url: string,
  filename: string,
  quality = 0.84,
  maxDim = 1600
): Promise<File> {
  const { file } = await convertImageUrlToWebpResult(url, filename, quality, maxDim);
  return file;
}

export function formatAuditBytes(bytes: number | null | undefined): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return '—';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${Math.round(bytes)} B`;
}

export function exportImageAuditCsv(report: ImageSizeAuditReport): void {
  const esc = (v: string | number | null | undefined) =>
    `"${String(v ?? '').replace(/"/g, '""')}"`;

  const lines = [
    ['Filename', 'Source', 'Format', 'Size (KB)', 'Est. WebP (KB)', 'Est. Savings %', 'Severity', 'Recommendation', 'URL', 'Suggested WebP URL'].join(','),
    ...report.items.map((item) =>
      [
        esc(item.filename),
        esc(item.sourceLabel),
        esc(item.format),
        esc(item.sizeBytes ? Math.round(item.sizeBytes / 1024) : ''),
        esc(item.estimatedWebpBytes ? Math.round(item.estimatedWebpBytes / 1024) : ''),
        esc(item.estimatedSavingsPct),
        esc(item.severity),
        esc(item.suggestion),
        esc(item.url),
        esc(item.suggestedWebpUrl || ''),
      ].join(',')
    ),
  ];

  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `image-size-format-audit-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
