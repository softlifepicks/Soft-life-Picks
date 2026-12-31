import { deleteObject, getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { auth, storage } from './firebase';

export interface UploadedImageResult {
  filename: string;
  url: string;
  mimeType: string;
  sizeBytes: number;
  storageBackend: 'firebase-storage' | 'local';
}

const OPTIMIZABLE_MIMES = new Set(['image/jpeg', 'image/jpg', 'image/pjpeg', 'image/png', 'image/x-png', 'image/webp']);
const MAX_DIMENSION = 1600;
const MIN_BYTES_TO_OPTIMIZE = 350 * 1024;
const STORAGE_UPLOAD_TIMEOUT_MS = 12000;

let storageUnavailableUntil = 0;

function sanitizeBaseName(name: string): string {
  const dotIdx = name.lastIndexOf('.');
  const rawBase = dotIdx > 0 ? name.slice(0, dotIdx) : name;
  return (
    rawBase
      .toLowerCase()
      .replace(/[^a-z0-9-_]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'image'
  );
}

function getFileExtension(file: File): string {
  const lower = (file.name || '').toLowerCase();
  const match = lower.match(/(\.[a-z0-9]{2,5})$/);
  if (match) return match[1];
  const mime = (file.type || '').toLowerCase();
  if (mime.includes('png')) return '.png';
  if (mime.includes('webp')) return '.webp';
  if (mime.includes('gif')) return '.gif';
  if (mime.includes('svg')) return '.svg';
  if (mime.includes('avif')) return '.avif';
  return '.jpg';
}

function makeUniqueFilename(file: File): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  const safeBase = sanitizeBaseName(file.name || 'image');
  const ext = getFileExtension(file);
  return `${Date.now()}-${rand}-${safeBase}${ext}`;
}

async function optimizeImageIfLarge(file: File): Promise<File> {
  if (typeof window === 'undefined' || typeof document === 'undefined') return file;
  const mime = (file.type || '').split(';')[0].trim().toLowerCase();
  if (!OPTIMIZABLE_MIMES.has(mime) || file.size < MIN_BYTES_TO_OPTIMIZE) return file;

  try {
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Failed to read image'));
      reader.readAsDataURL(file);
    });

    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Failed to decode image'));
      el.src = dataUrl;
    });

    const { naturalWidth: w, naturalHeight: h } = img;
    if (!w || !h) return file;

    const scale = Math.min(1, MAX_DIMENSION / Math.max(w, h));
    const targetW = Math.max(1, Math.round(w * scale));
    const targetH = Math.max(1, Math.round(h * scale));

    // Skip if already small dimensions and under 600KB
    if (scale === 1 && file.size < 600 * 1024) return file;

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const outMime = 'image/webp';
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), outMime, 0.86)
    );
    if (!blob || blob.size === 0 || blob.size >= file.size) return file;

    const base = sanitizeBaseName(file.name || 'image');
    return new File([blob], `${base}.webp`, { type: outMime });
  } catch {
    return file;
  }
}

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: number | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = window.setTimeout(() => reject(new Error('Storage upload timed out')), ms);
      }),
    ]);
  } finally {
    if (timer !== undefined) window.clearTimeout(timer);
  }
}

async function uploadToFirebaseStorage(file: File): Promise<UploadedImageResult> {
  const filename = makeUniqueFilename(file);
  const storageRef = ref(storage, `uploads/${filename}`);
  const contentType = file.type || 'image/jpeg';
  await withTimeout(
    uploadBytes(storageRef, file, {
      contentType,
      cacheControl: 'public, max-age=31536000, immutable',
    }),
    STORAGE_UPLOAD_TIMEOUT_MS
  );
  const downloadUrl = await withTimeout(getDownloadURL(storageRef), STORAGE_UPLOAD_TIMEOUT_MS);
  return {
    filename,
    url: downloadUrl,
    mimeType: contentType,
    sizeBytes: file.size,
    storageBackend: 'firebase-storage',
  };
}

async function uploadToLocalServer(file: File): Promise<UploadedImageResult> {
  if (!auth.currentUser) {
    throw new Error('Please sign in first to upload images.');
  }
  const token = await auth.currentUser.getIdToken();
  const formData = new FormData();
  formData.append('file', file);

  const resp = await fetch('/api/media/upload', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: formData,
  });

  const contentType = resp.headers.get('content-type') || '';
  const data = (contentType.includes('application/json') ? await resp.json() : null) as {
    url?: string;
    filename?: string;
    mimeType?: string;
    sizeBytes?: number;
    error?: string;
  } | null;

  if (!resp.ok || !data?.url) {
    throw new Error(
      data?.error ||
        (resp.status === 413
          ? 'Image is too large for upload. Please choose a smaller image.'
          : `Upload failed (${resp.status}). Please try again.`)
    );
  }

  return {
    filename: data.filename || file.name,
    url: data.url,
    mimeType: data.mimeType || file.type || 'image/jpeg',
    sizeBytes: data.sizeBytes ?? file.size,
    storageBackend: 'local',
  };
}

/**
 * Uploads an image permanently to Firebase Storage (CDN-backed, survives all
 * republishes and restarts). If Firebase Storage rules are not yet enabled in
 * the Firebase console, falls back cleanly to the local /api/media/upload
 * endpoint so uploads never break.
 */
export async function uploadImageFile(
  rawFile: File,
  options?: { skipOptimize?: boolean }
): Promise<UploadedImageResult> {
  if (!auth.currentUser) {
    throw new Error('Please sign in first to upload images.');
  }

  const optimized = options?.skipOptimize ? rawFile : await optimizeImageIfLarge(rawFile);

  if (Date.now() >= storageUnavailableUntil) {
    try {
      return await uploadToFirebaseStorage(optimized);
    } catch (err) {
      // Cache unavailability briefly so multi-file uploads don't each wait for failure
      const code =
        typeof err === 'object' && err && 'code' in err ? String((err as { code?: unknown }).code) : '';
      const message = err instanceof Error ? err.message : '';
      if (
        code === 'storage/unauthorized' ||
        code === 'storage/bucket-not-found' ||
        code === 'storage/project-not-found' ||
        code === 'storage/retry-limit-exceeded' ||
        code === 'storage/unknown' ||
        /timed out|cors|network/i.test(message)
      ) {
        storageUnavailableUntil = Date.now() + 60 * 1000;
      }
      console.warn('Firebase Storage upload unavailable, falling back to local upload:', err);
    }
  }

  return uploadToLocalServer(optimized);
}

/**
 * Returns true if the URL points to an image uploaded to this app's own
 * Firebase Storage bucket or local /uploads/ directory.
 */
export function isManagedUploadUrl(url?: string | null): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/uploads/')) return true;
  const bucket = storage.app.options.storageBucket || '';
  if (
    bucket &&
    trimmed.startsWith(`https://firebasestorage.googleapis.com/v0/b/${bucket}/o/`)
  ) {
    return true;
  }
  return false;
}

/**
 * Normalizes a managed upload URL so comparisons ignore query tokens (e.g.,
 * Firebase download tokens) or cache-busting params.
 */
export function normalizeUploadUrlForCompare(url: string): string {
  const trimmed = url.trim();
  const qIdx = trimmed.indexOf('?');
  const hIdx = trimmed.indexOf('#');
  const cutIdx =
    qIdx >= 0 && hIdx >= 0 ? Math.min(qIdx, hIdx) : Math.max(qIdx, hIdx);
  return cutIdx >= 0 ? trimmed.slice(0, cutIdx) : trimmed;
}

/**
 * Extracts all managed upload URLs referenced inside HTML <img src="..."> tags.
 */
export function extractUploadedUrlsFromHtml(html?: string | null): string[] {
  if (!html || typeof html !== 'string') return [];
  const results: string[] = [];
  const imgSrcRe = /<img[^>]+src=["']([^"']+)["']/gi;
  let match: RegExpExecArray | null;
  while ((match = imgSrcRe.exec(html)) !== null) {
    const src = match[1]?.trim();
    if (src && isManagedUploadUrl(src)) {
      results.push(src);
    }
  }
  return results;
}

/**
 * Deletes an uploaded image from Firebase Storage or the local server endpoint.
 */
export async function deleteUploadedImageFile(url: string): Promise<void> {
  if (!isManagedUploadUrl(url)) return;
  const trimmed = url.trim();
  if (trimmed.startsWith('https://firebasestorage.googleapis.com/')) {
    try {
      await deleteObject(ref(storage, trimmed));
    } catch {
      // Ignore missing/unauthorized storage objects on cleanup
    }
    return;
  }
  if (trimmed.startsWith('/uploads/') && auth.currentUser) {
    try {
      const token = await auth.currentUser.getIdToken();
      await fetch('/api/media/file', {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ url: normalizeUploadUrlForCompare(trimmed) }),
      });
    } catch {
      // Ignore cleanup errors
    }
  }
}
