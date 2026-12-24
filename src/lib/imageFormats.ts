export const SUPPORTED_IMAGE_MIME_TYPES = [
  'image/jpeg',
  'image/jpg',
  'image/pjpeg',
  'image/png',
  'image/x-png',
  'image/webp',
  'image/gif',
  'image/svg+xml',
  'image/avif',
  'image/bmp',
  'image/x-ms-bmp',
  'image/x-icon',
  'image/vnd.microsoft.icon',
  'image/ico',
  'image/tiff',
  'image/x-tiff',
  'image/apng',
  'image/heic',
  'image/heif',
  'image/jxl',
] as const;

export const SUPPORTED_IMAGE_EXTENSIONS = [
  '.jpg',
  '.jpeg',
  '.jfif',
  '.pjpeg',
  '.png',
  '.webp',
  '.gif',
  '.svg',
  '.avif',
  '.bmp',
  '.ico',
  '.tif',
  '.tiff',
  '.apng',
  '.heic',
  '.heif',
  '.jxl',
] as const;

export const IMAGE_FILE_INPUT_ACCEPT = [
  ...SUPPORTED_IMAGE_EXTENSIONS,
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/svg+xml',
  'image/avif',
  'image/bmp',
  'image/x-icon',
  'image/vnd.microsoft.icon',
  'image/tiff',
  'image/apng',
  'image/heic',
  'image/heif',
  'image/jxl',
].join(',');

export const SUPPORTED_IMAGE_FORMATS_LABEL =
  'JPG, JPEG, PNG, WebP, GIF, SVG, AVIF, BMP, ICO, TIFF, APNG, HEIC, or JXL';

const EXT_TO_MIME: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.jfif': 'image/jpeg',
  '.pjpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.avif': 'image/avif',
  '.bmp': 'image/bmp',
  '.ico': 'image/x-icon',
  '.tif': 'image/tiff',
  '.tiff': 'image/tiff',
  '.apng': 'image/apng',
  '.heic': 'image/heic',
  '.heif': 'image/heif',
  '.jxl': 'image/jxl',
};

const MIME_ALIASES: Record<string, string> = {
  'image/pjpeg': 'image/jpeg',
  'image/x-png': 'image/png',
  'image/x-ms-bmp': 'image/bmp',
  'image/x-tiff': 'image/tiff',
  'image/ico': 'image/x-icon',
};

export function normalizeImageMimeType(mime?: string): string {
  const clean = (mime || '').split(';')[0].trim().toLowerCase();
  if (!clean) return '';
  return MIME_ALIASES[clean] || clean;
}

export function extractFileExtension(filenameOrUrl: string): string {
  const withoutQuery = (filenameOrUrl || '').split(/[?#]/)[0].trim().toLowerCase();
  const dotIdx = withoutQuery.lastIndexOf('.');
  if (dotIdx === -1) return '';
  return withoutQuery.slice(dotIdx);
}

export function inferImageMimeType(filenameOrUrl: string, explicitMime?: string): string {
  const normalized = normalizeImageMimeType(explicitMime);
  if (
    normalized &&
    (SUPPORTED_IMAGE_MIME_TYPES as readonly string[]).includes(normalized)
  ) {
    return normalized;
  }
  const ext = extractFileExtension(filenameOrUrl);
  if (ext && EXT_TO_MIME[ext]) {
    return EXT_TO_MIME[ext];
  }
  return 'image/jpeg';
}

export function isSupportedImageFile(file: File): boolean {
  const normalized = normalizeImageMimeType(file.type);
  if (
    normalized &&
    (SUPPORTED_IMAGE_MIME_TYPES as readonly string[]).includes(normalized)
  ) {
    return true;
  }
  if (!normalized || normalized === 'application/octet-stream' || normalized === 'binary/octet-stream') {
    const ext = extractFileExtension(file.name);
    return Boolean(ext && EXT_TO_MIME[ext]);
  }
  return false;
}

export const MAX_IMAGE_UPLOAD_BYTES = 10 * 1024 * 1024;

export function validateImageFileForUpload(file: File): string | null {
  if (!isSupportedImageFile(file)) {
    return `"${file.name}" is not a supported format. Supported formats: ${SUPPORTED_IMAGE_FORMATS_LABEL}.`;
  }
  if (file.size > MAX_IMAGE_UPLOAD_BYTES) {
    return `"${file.name}" exceeds the 10 MB upload limit.`;
  }
  return null;
}
