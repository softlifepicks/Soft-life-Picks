import express from 'express';
import type { Request, Response } from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import multer from 'multer';

interface FirebaseAppletConfig {
  projectId: string;
  apiKey: string;
  firestoreDatabaseId: string;
}

function loadFirebaseConfig(): FirebaseAppletConfig {
  const candidates = [
    path.resolve(process.cwd(), 'firebase-applet-config.json'),
    ...(import.meta.dirname ? [path.resolve(import.meta.dirname, 'firebase-applet-config.json')] : []),
  ];
  for (const configPath of candidates) {
    try {
      if (fs.existsSync(configPath)) {
        return JSON.parse(fs.readFileSync(configPath, 'utf-8')) as FirebaseAppletConfig;
      }
    } catch {
      // Try next candidate
    }
  }
  return { projectId: '', apiKey: '', firestoreDatabaseId: '' };
}

const firebaseConfig = loadFirebaseConfig();

function resolveUploadsDir(): string {
  const preferred = path.resolve(process.cwd(), 'uploads');
  try {
    if (!fs.existsSync(preferred)) {
      fs.mkdirSync(preferred, { recursive: true });
    }
    return preferred;
  } catch {
    const fallback = path.resolve(os.tmpdir(), 'softlifepicks-uploads');
    fs.mkdirSync(fallback, { recursive: true });
    return fallback;
  }
}

const uploadsDir = resolveUploadsDir();

const allowedMimeToInfo: Record<string, { ext: string; canonicalMime: string }> = {
  'image/jpeg': { ext: '.jpg', canonicalMime: 'image/jpeg' },
  'image/jpg': { ext: '.jpg', canonicalMime: 'image/jpeg' },
  'image/pjpeg': { ext: '.jpg', canonicalMime: 'image/jpeg' },
  'image/png': { ext: '.png', canonicalMime: 'image/png' },
  'image/x-png': { ext: '.png', canonicalMime: 'image/png' },
  'image/webp': { ext: '.webp', canonicalMime: 'image/webp' },
  'image/gif': { ext: '.gif', canonicalMime: 'image/gif' },
  'image/svg+xml': { ext: '.svg', canonicalMime: 'image/svg+xml' },
  'image/avif': { ext: '.avif', canonicalMime: 'image/avif' },
  'image/bmp': { ext: '.bmp', canonicalMime: 'image/bmp' },
  'image/x-ms-bmp': { ext: '.bmp', canonicalMime: 'image/bmp' },
  'image/x-icon': { ext: '.ico', canonicalMime: 'image/x-icon' },
  'image/vnd.microsoft.icon': { ext: '.ico', canonicalMime: 'image/vnd.microsoft.icon' },
  'image/ico': { ext: '.ico', canonicalMime: 'image/x-icon' },
  'image/tiff': { ext: '.tiff', canonicalMime: 'image/tiff' },
  'image/x-tiff': { ext: '.tiff', canonicalMime: 'image/tiff' },
  'image/apng': { ext: '.apng', canonicalMime: 'image/apng' },
  'image/heic': { ext: '.heic', canonicalMime: 'image/heic' },
  'image/heif': { ext: '.heif', canonicalMime: 'image/heif' },
  'image/jxl': { ext: '.jxl', canonicalMime: 'image/jxl' },
};

const allowedExtToInfo: Record<string, { ext: string; canonicalMime: string }> = {
  '.jpg': { ext: '.jpg', canonicalMime: 'image/jpeg' },
  '.jpeg': { ext: '.jpg', canonicalMime: 'image/jpeg' },
  '.jfif': { ext: '.jpg', canonicalMime: 'image/jpeg' },
  '.pjpeg': { ext: '.jpg', canonicalMime: 'image/jpeg' },
  '.png': { ext: '.png', canonicalMime: 'image/png' },
  '.webp': { ext: '.webp', canonicalMime: 'image/webp' },
  '.gif': { ext: '.gif', canonicalMime: 'image/gif' },
  '.svg': { ext: '.svg', canonicalMime: 'image/svg+xml' },
  '.avif': { ext: '.avif', canonicalMime: 'image/avif' },
  '.bmp': { ext: '.bmp', canonicalMime: 'image/bmp' },
  '.ico': { ext: '.ico', canonicalMime: 'image/x-icon' },
  '.tif': { ext: '.tiff', canonicalMime: 'image/tiff' },
  '.tiff': { ext: '.tiff', canonicalMime: 'image/tiff' },
  '.apng': { ext: '.apng', canonicalMime: 'image/apng' },
  '.heic': { ext: '.heic', canonicalMime: 'image/heic' },
  '.heif': { ext: '.heif', canonicalMime: 'image/heif' },
  '.jxl': { ext: '.jxl', canonicalMime: 'image/jxl' },
};

function resolveUploadImageInfo(
  mimetype: string,
  originalname: string
): { ext: string; canonicalMime: string } | null {
  const cleanMime = (mimetype || '').split(';')[0].trim().toLowerCase();
  if (cleanMime && allowedMimeToInfo[cleanMime]) {
    return allowedMimeToInfo[cleanMime];
  }
  if (!cleanMime || cleanMime === 'application/octet-stream' || cleanMime === 'binary/octet-stream') {
    const rawExt = path.extname(originalname || '').toLowerCase();
    if (rawExt && allowedExtToInfo[rawExt]) {
      return allowedExtToInfo[rawExt];
    }
  }
  return null;
}

function sanitizeSvgBuffer(buf: Buffer): Buffer | null {
  const raw = buf.toString('utf-8').replace(/^\uFEFF/, '');
  if (!/<svg[\s>]/i.test(raw)) {
    return null;
  }
  const cleaned = raw
    .replace(/<\s*(script|foreignObject|iframe|object|embed)\b[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
    .replace(/<\s*(script|foreignObject|iframe|object|embed|meta|base)\b[^>]*\/?>/gi, '')
    .replace(/\s+on[a-z0-9_-]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(
      /\s+(?:href|xlink:href|src|action|formaction)\s*=\s*(?:"\s*(?:javascript|vbscript|data:(?!image\/(?:png|jpeg|jpg|webp|gif|avif|bmp|x-icon|tiff)))[^"]*"|'\s*(?:javascript|vbscript|data:(?!image\/(?:png|jpeg|jpg|webp|gif|avif|bmp|x-icon|tiff)))[^']*')/gi,
      ''
    );
  return Buffer.from(cleaned, 'utf-8');
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 10 * 1024 * 1024, // 10 MB
  },
  fileFilter: (_req, file, cb) => {
    if (resolveUploadImageInfo(file.mimetype, file.originalname)) {
      cb(null, true);
    } else {
      cb(
        new Error(
          'Unsupported image format. Please upload JPG, JPEG, PNG, WebP, GIF, SVG, AVIF, BMP, ICO, TIFF, APNG, HEIC, or JXL.'
        )
      );
    }
  },
});

async function verifyFirebaseBearerToken(req: Request): Promise<{ uid: string; email: string } | null> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  const idToken = authHeader.slice('Bearer '.length).trim();
  if (!idToken) return null;

  try {
    const resp = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseConfig.apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      }
    );
    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      users?: Array<{ localId?: string; email?: string; emailVerified?: boolean }>;
    };
    const user = data.users?.[0];
    if (!user?.localId || !user?.email || !user?.emailVerified) {
      return null;
    }
    return { uid: user.localId, email: user.email };
  } catch {
    return null;
  }
}

interface FirestoreField {
  stringValue?: string;
  booleanValue?: boolean;
  integerValue?: string;
  doubleValue?: number;
  arrayValue?: { values?: FirestoreField[] };
  mapValue?: { fields?: Record<string, FirestoreField> };
}

interface FirestoreDocument {
  name?: string;
  fields?: Record<string, FirestoreField>;
  updateTime?: string;
}

async function fetchPublicFirestoreCollection(
  collectionName: string,
  onlyPublishedArticles = false
): Promise<FirestoreDocument[]> {
  if (!firebaseConfig.projectId || !firebaseConfig.firestoreDatabaseId) return [];
  try {
    const keyParam = firebaseConfig.apiKey ? `?key=${encodeURIComponent(firebaseConfig.apiKey)}` : '';
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseConfig.projectId)}/databases/${encodeURIComponent(firebaseConfig.firestoreDatabaseId)}/documents:runQuery${keyParam}`;
    const structuredQuery: Record<string, unknown> = {
      from: [{ collectionId: collectionName }],
      limit: 200,
    };
    if (onlyPublishedArticles) {
      structuredQuery.where = {
        fieldFilter: {
          field: { fieldPath: 'status' },
          op: 'EQUAL',
          value: { stringValue: 'published' },
        },
      };
    }
    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ structuredQuery }),
      signal: AbortSignal.timeout(4000),
    });
    if (!resp.ok) return [];
    const rows = (await resp.json()) as Array<{ document?: FirestoreDocument }>;
    if (!Array.isArray(rows)) return [];
    return rows.map((r) => r.document).filter((d): d is FirestoreDocument => Boolean(d));
  } catch {
    return [];
  }
}

async function fetchPublicFirestoreDoc(collectionName: string, docId: string): Promise<FirestoreDocument | null> {
  if (!firebaseConfig.projectId || !firebaseConfig.firestoreDatabaseId) return null;
  try {
    const keyParam = firebaseConfig.apiKey ? `?key=${encodeURIComponent(firebaseConfig.apiKey)}` : '';
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseConfig.projectId)}/databases/${encodeURIComponent(firebaseConfig.firestoreDatabaseId)}/documents/${encodeURIComponent(collectionName)}/${encodeURIComponent(docId)}${keyParam}`;
    const resp = await fetch(url, { signal: AbortSignal.timeout(4000) });
    if (!resp.ok) return null;
    return (await resp.json()) as FirestoreDocument;
  } catch {
    return null;
  }
}

function getBaseUrl(req: Request): string {
  if (process.env.APP_URL && process.env.APP_URL.startsWith('http')) {
    return process.env.APP_URL.replace(/\/$/, '');
  }
  const proto = req.headers['x-forwarded-proto'] || req.protocol || 'https';
  const host = req.headers['x-forwarded-host'] || req.headers.host || 'localhost:3000';
  return `${proto}://${host}`;
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function escapeHtmlAttr(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const STATIC_EXT_RE = /\.(?:js|mjs|cjs|ts|tsx|jsx|mts|cts|css|scss|map|json|png|jpe?g|webp|avif|gif|svg|ico|woff2?|ttf|eot|txt|xml|pdf)$/i;

function slugifyServer(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function toSafeAbsoluteUrl(raw: string | undefined, baseUrl: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return `${baseUrl}${trimmed}`;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    return '';
  }
  return '';
}

function formatRssDate(dateStr?: string, fallbackIso?: string): string {
  const candidates = [dateStr, fallbackIso].filter((v): v is string => Boolean(v && v.trim()));
  for (const raw of candidates) {
    const parsed = new Date(raw.trim());
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toUTCString();
    }
  }
  return new Date().toUTCString();
}

function ensureUniqueServerSlug(baseSlug: string, used: Set<string>): string {
  const candidate = baseSlug || 'author';
  if (!used.has(candidate)) {
    used.add(candidate);
    return candidate;
  }
  let suffix = 2;
  while (used.has(`${candidate}-${suffix}`)) {
    suffix += 1;
  }
  const unique = `${candidate}-${suffix}`;
  used.add(unique);
  return unique;
}

async function startServer() {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json({ limit: '2mb' }));

  let redirectCache: { expiresAt: number; rules: Array<{ fromPath: string; toPath: string; statusCode: number }> } = {
    expiresAt: 0,
    rules: [],
  };

  async function getActiveRedirects() {
    const now = Date.now();
    if (redirectCache.expiresAt > now) {
      return redirectCache.rules;
    }
    const docs = await fetchPublicFirestoreCollection('redirects');
    const rules = docs
      .map((d) => ({
        fromPath: d.fields?.fromPath?.stringValue || '',
        toPath: d.fields?.toPath?.stringValue || '',
        statusCode:
          Number(
            (d.fields?.statusCode as { integerValue?: string; doubleValue?: number } | undefined)
              ?.integerValue ??
              (d.fields?.statusCode as { doubleValue?: number } | undefined)?.doubleValue ??
              301
          ) === 302
            ? 302
            : 301,
        active: d.fields?.active?.booleanValue ?? true,
      }))
      .filter((r) => r.active && r.fromPath && r.toPath);
    redirectCache = { expiresAt: now + 60_000, rules };
    return rules;
  }

  app.use(async (req: Request, res: Response, next) => {
    if (
      req.method !== 'GET' ||
      req.path.startsWith('/api/') ||
      req.path.startsWith('/uploads/') ||
      req.path.startsWith('/assets/') ||
      req.path.startsWith('/src/') ||
      req.path.startsWith('/@') ||
      req.path.startsWith('/node_modules/') ||
      req.path.startsWith('/__') ||
      req.path.startsWith('/admin') ||
      STATIC_EXT_RE.test(req.path) ||
      req.path === '/robots.txt' ||
      req.path === '/sitemap.xml' ||
      /^\/authors\/[^/]+\/rss\.xml$/i.test(req.path)
    ) {
      next();
      return;
    }
    try {
      const normalizedReqPath = req.path.replace(/\/+$/, '') || '/';
      const rules = await getActiveRedirects();
      const match = rules.find((r) => {
        const cleanFrom = r.fromPath.replace(/\/+$/, '') || '/';
        return cleanFrom === normalizedReqPath;
      });
      if (match) {
        const safeDest =
          match.toPath.startsWith('/') || /^https?:\/\//i.test(match.toPath) ? match.toPath : '/';
        res.redirect(match.statusCode, safeDest);
        return;
      }
    } catch {
      // Do not block request if Firestore redirect check fails
    }
    next();
  });

  const uploadStaticOptions = {
    setHeaders: (res: Response, filePath: string) => {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      if (filePath.toLowerCase().endsWith('.svg')) {
        res.setHeader(
          'Content-Security-Policy',
          "sandbox; default-src 'none'; style-src 'unsafe-inline'"
        );
      }
    },
  };
  app.use('/uploads', express.static(uploadsDir, uploadStaticOptions));
  const distUploadsDir = path.resolve(process.cwd(), 'dist', 'uploads');
  if (distUploadsDir !== uploadsDir) {
    app.use('/uploads', express.static(distUploadsDir, uploadStaticOptions));
  }

  app.post('/api/media/upload', (req: Request, res: Response) => {
    upload.single('file')(req, res, async (err) => {
      if (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Upload failed' });
        return;
      }

      const verifiedUser = await verifyFirebaseBearerToken(req);
      if (!verifiedUser) {
        res.status(401).json({ error: 'Authentication required to upload media.' });
        return;
      }

      const file = req.file;
      if (!file) {
        res.status(400).json({ error: 'No image file provided.' });
        return;
      }

      const resolved = resolveUploadImageInfo(file.mimetype, file.originalname);
      if (!resolved) {
        res.status(400).json({ error: 'Unsupported file type.' });
        return;
      }

      let outputBuffer = file.buffer;
      if (resolved.ext === '.svg') {
        const sanitized = sanitizeSvgBuffer(file.buffer);
        if (!sanitized) {
          res.status(400).json({ error: 'Invalid SVG image file.' });
          return;
        }
        outputBuffer = sanitized;
      }

      const rawBase = path.basename(file.originalname, path.extname(file.originalname));
      const safeBase =
        rawBase
          .toLowerCase()
          .replace(/[^a-z0-9-_]+/g, '-')
          .replace(/^-+|-+$/g, '')
          .slice(0, 60) || 'image';

      const uniqueName = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}-${safeBase}${resolved.ext}`;
      const targetPath = path.resolve(uploadsDir, uniqueName);
      if (!targetPath.startsWith(uploadsDir + path.sep)) {
        res.status(400).json({ error: 'Invalid file path.' });
        return;
      }

      fs.writeFileSync(targetPath, outputBuffer);
      res.status(201).json({
        filename: uniqueName,
        url: `/uploads/${uniqueName}`,
        mimeType: resolved.canonicalMime,
        sizeBytes: outputBuffer.length,
      });
    });
  });

  app.delete('/api/media/file', async (req: Request, res: Response) => {
    const verifiedUser = await verifyFirebaseBearerToken(req);
    if (!verifiedUser) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    const fileUrl = typeof req.body?.url === 'string' ? req.body.url : '';
    if (!fileUrl.startsWith('/uploads/')) {
      res.json({ deleted: false });
      return;
    }

    const filename = path.basename(fileUrl);
    const targetPath = path.resolve(uploadsDir, filename);
    if (!targetPath.startsWith(uploadsDir + path.sep)) {
      res.status(400).json({ error: 'Invalid file path.' });
      return;
    }

    if (fs.existsSync(targetPath)) {
      fs.unlinkSync(targetPath);
    }
    if (distUploadsDir !== uploadsDir) {
      const distTargetPath = path.resolve(distUploadsDir, filename);
      if (distTargetPath.startsWith(distUploadsDir + path.sep) && fs.existsSync(distTargetPath)) {
        fs.unlinkSync(distTargetPath);
      }
    }
    res.json({ deleted: true });
  });

  let seoDataCache: {
    expiresAt: number;
    articles: FirestoreDocument[];
    categories: FirestoreDocument[];
    products: FirestoreDocument[];
    authors: FirestoreDocument[];
    globalDoc: FirestoreDocument | null;
    homeDoc: FirestoreDocument | null;
  } | null = null;

  async function getCachedSeoSnapshot() {
    const now = Date.now();
    if (seoDataCache && seoDataCache.expiresAt > now) {
      return seoDataCache;
    }
    const [articles, categories, products, authors, globalDoc, homeDoc] = await Promise.all([
      fetchPublicFirestoreCollection('articles', true),
      fetchPublicFirestoreCollection('categories'),
      fetchPublicFirestoreCollection('products'),
      fetchPublicFirestoreCollection('publicAuthors'),
      fetchPublicFirestoreDoc('siteSettings', 'global'),
      fetchPublicFirestoreDoc('siteSettings', 'homepage'),
    ]);
    seoDataCache = {
      expiresAt: now + 60_000,
      articles,
      categories,
      products,
      authors,
      globalDoc,
      homeDoc,
    };
    return seoDataCache;
  }

  app.get('/robots.txt', async (req: Request, res: Response) => {
    const baseUrl = getBaseUrl(req);
    const snapshot = await getCachedSeoSnapshot();
    const allowIndexing =
      snapshot.globalDoc?.fields?.data?.mapValue?.fields?.robotsAllowIndexing?.booleanValue ?? true;

    const lines = allowIndexing
      ? [
          'User-agent: *',
          'Allow: /',
          'Disallow: /admin',
          'Disallow: /admin/',
          'Disallow: /api/',
          'Disallow: /search',
          `Sitemap: ${baseUrl}/sitemap.xml`,
        ]
      : ['User-agent: *', 'Disallow: /'];

    res
      .setHeader('Cache-Control', 'public, max-age=300')
      .setHeader('X-Content-Type-Options', 'nosniff')
      .type('text/plain')
      .send(lines.join('\n') + '\n');
  });

  app.get('/sitemap.xml', async (req: Request, res: Response) => {
    const baseUrl = getBaseUrl(req);
    const staticPaths: Array<{ path: string; priority: string; changefreq: string }> = [
      { path: '/', priority: '1.0', changefreq: 'daily' },
      { path: '/reviews', priority: '0.9', changefreq: 'daily' },
      { path: '/blog', priority: '0.9', changefreq: 'daily' },
      { path: '/authors', priority: '0.7', changefreq: 'weekly' },
      { path: '/about', priority: '0.6', changefreq: 'monthly' },
      { path: '/contact', priority: '0.6', changefreq: 'monthly' },
      { path: '/affiliate-disclosure', priority: '0.3', changefreq: 'yearly' },
      { path: '/privacy-policy', priority: '0.3', changefreq: 'yearly' },
      { path: '/terms-and-conditions', priority: '0.3', changefreq: 'yearly' },
    ];

    const { articles, categories, products, authors } = await getCachedSeoSnapshot();

    const seenLocs = new Set<string>();
    const urls: Array<{
      loc: string;
      lastmod?: string;
      changefreq: string;
      priority: string;
      imageUrl?: string;
      imageTitle?: string;
    }> = [];
    const pushUrl = (
      loc: string,
      priority: string,
      changefreq: string,
      lastmod?: string,
      imageUrl?: string,
      imageTitle?: string
    ) => {
      if (seenLocs.has(loc)) return;
      seenLocs.add(loc);
      urls.push({ loc, priority, changefreq, lastmod, imageUrl, imageTitle });
    };

    for (const s of staticPaths) {
      pushUrl(`${baseUrl}${s.path}`, s.priority, s.changefreq);
    }

    const activeCategoryKeys = new Set<string>();
    const activeSubcategoryKeys = new Set<string>();
    const usedAuthorSlugs = new Set<string>();

    for (const art of articles) {
      const status = art.fields?.status?.stringValue;
      const slug = art.fields?.slug?.stringValue;
      const categorySlug = art.fields?.categorySlug?.stringValue;
      const subcategorySlug = art.fields?.subcategorySlug?.stringValue;
      const noIndex = art.fields?.noIndex?.booleanValue;
      const title = art.fields?.title?.stringValue || '';
      const rawImg = art.fields?.ogImage?.stringValue || art.fields?.featuredImage?.stringValue || '';
      const imageUrl = toSafeAbsoluteUrl(rawImg, baseUrl);
      if (status === 'published' && slug && !noIndex) {
        if (categorySlug) activeCategoryKeys.add(categorySlug);
        if (categorySlug && subcategorySlug) {
          activeSubcategoryKeys.add(`${categorySlug}/${subcategorySlug}`);
        }
        const articlePath =
          categorySlug && subcategorySlug
            ? `/${categorySlug}/${subcategorySlug}/${slug}`
            : `/reviews/${slug}`;
        const rawMod = art.updateTime?.slice(0, 10) || art.fields?.publishedAt?.stringValue?.slice(0, 10);
        pushUrl(`${baseUrl}${articlePath}`, '0.9', 'weekly', rawMod, imageUrl || undefined, title || undefined);
      }
    }

    for (const prod of products) {
      const categorySlug = prod.fields?.categorySlug?.stringValue;
      const subcategorySlug = prod.fields?.subcategorySlug?.stringValue;
      if (categorySlug) activeCategoryKeys.add(categorySlug);
      if (categorySlug && subcategorySlug) {
        activeSubcategoryKeys.add(`${categorySlug}/${subcategorySlug}`);
      }
    }

    // Only include populated categories/subcategories so empty thin pages are omitted from sitemap
    for (const cat of categories) {
      const slug = cat.fields?.slug?.stringValue;
      const parentSlug = cat.fields?.parentSlug?.stringValue;
      const rawBanner = cat.fields?.bannerImage?.stringValue || '';
      const bannerUrl = toSafeAbsoluteUrl(rawBanner, baseUrl);
      if (!slug) continue;
      if (!parentSlug && activeCategoryKeys.has(slug)) {
        pushUrl(
          `${baseUrl}/${slug}`,
          '0.8',
          'weekly',
          cat.updateTime?.slice(0, 10),
          bannerUrl || undefined,
          cat.fields?.name?.stringValue || undefined
        );
      } else if (parentSlug && activeSubcategoryKeys.has(`${parentSlug}/${slug}`)) {
        pushUrl(
          `${baseUrl}/${parentSlug}/${slug}`,
          '0.7',
          'weekly',
          cat.updateTime?.slice(0, 10),
          bannerUrl || undefined,
          cat.fields?.name?.stringValue || undefined
        );
      }
    }

    // Include author profile pages in sitemap
    for (const author of authors) {
      const displayName = (author.fields?.displayName?.stringValue || '').trim();
      const id = author.fields?.id?.stringValue || (author.name ? path.basename(author.name) : '');
      if (!displayName) continue;
      const baseSlug = slugifyServer(displayName) || slugifyServer(id) || 'author';
      const authorSlug = ensureUniqueServerSlug(baseSlug, usedAuthorSlugs);
      pushUrl(
        `${baseUrl}/authors/${encodeURIComponent(authorSlug)}`,
        '0.6',
        'weekly',
        author.updateTime?.slice(0, 10)
      );
    }

    const xmlItems = urls
      .map((u) => {
        const imgBlock = u.imageUrl
          ? `\n    <image:image>\n      <image:loc>${escapeXml(u.imageUrl)}</image:loc>${
              u.imageTitle ? `\n      <image:title>${escapeXml(u.imageTitle)}</image:title>` : ''
            }\n    </image:image>`
          : '';
        return `  <url>\n    <loc>${escapeXml(u.loc)}</loc>${
          u.lastmod ? `\n    <lastmod>${escapeXml(u.lastmod)}</lastmod>` : ''
        }\n    <changefreq>${u.changefreq}</changefreq>\n    <priority>${u.priority}</priority>${imgBlock}\n  </url>`;
      })
      .join('\n');

    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n${xmlItems}\n</urlset>`;
    res
      .setHeader('Cache-Control', 'public, max-age=300')
      .setHeader('X-Content-Type-Options', 'nosniff')
      .type('application/xml')
      .send(xml);
  });

  app.get('/authors/:authorSlug/rss.xml', async (req: Request, res: Response) => {
    const rawParam = typeof req.params.authorSlug === 'string' ? req.params.authorSlug.trim() : '';
    if (!rawParam || rawParam.length > 160 || !/^[a-zA-Z0-9_-]+$/.test(rawParam)) {
      res.status(400).type('text/plain').send('Invalid author feed identifier.');
      return;
    }

    const baseUrl = getBaseUrl(req);
    const [globalDoc, authorDocs, articleDocs] = await Promise.all([
      fetchPublicFirestoreDoc('siteSettings', 'global'),
      fetchPublicFirestoreCollection('publicAuthors'),
      fetchPublicFirestoreCollection('articles', true),
    ]);

    const brandName =
      globalDoc?.fields?.data?.mapValue?.fields?.brandName?.stringValue?.trim() || 'SoftLifePicks';

    interface ServerAuthorEntry {
      id: string;
      slug: string;
      displayName: string;
      bio: string;
      avatarUrl: string;
      articles: FirestoreDocument[];
    }

    const usedSlugs = new Set<string>();
    const byId = new Map<string, ServerAuthorEntry>();
    const byNameLower = new Map<string, ServerAuthorEntry>();

    for (const doc of authorDocs) {
      const f = doc.fields || {};
      const id = f.id?.stringValue || (doc.name ? path.basename(doc.name) : '');
      const displayName = (f.displayName?.stringValue || '').trim();
      if (!displayName) continue;
      const baseSlug = slugifyServer(displayName) || slugifyServer(id) || 'editorial-team';
      const slug = ensureUniqueServerSlug(baseSlug, usedSlugs);
      const entry: ServerAuthorEntry = {
        id,
        slug,
        displayName,
        bio:
          (f.bio?.stringValue || '').trim() ||
          'Testing everyday beauty, wardrobe, and serene home essentials with a calm, practical editorial eye.',
        avatarUrl: toSafeAbsoluteUrl(f.avatarUrl?.stringValue, baseUrl),
        articles: [],
      };
      if (id) byId.set(id, entry);
      byNameLower.set(displayName.toLowerCase(), entry);
    }

    for (const art of articleDocs) {
      const f = art.fields || {};
      if (f.status?.stringValue !== 'published') continue;
      const cleanId = (f.authorId?.stringValue || '').trim();
      const cleanName = (f.authorName?.stringValue || '').trim();
      let target: ServerAuthorEntry | undefined;

      if (cleanId && byId.has(cleanId)) {
        target = byId.get(cleanId);
      } else if (cleanName && byNameLower.has(cleanName.toLowerCase())) {
        target = byNameLower.get(cleanName.toLowerCase());
      } else if (cleanName) {
        const syntheticId = cleanId || `name:${cleanName.toLowerCase()}`;
        const baseSlug = slugifyServer(cleanName) || slugifyServer(cleanId) || 'editorial-team';
        const slug = ensureUniqueServerSlug(baseSlug, usedSlugs);
        target = {
          id: syntheticId,
          slug,
          displayName: cleanName,
          bio:
            (f.authorBio?.stringValue || '').trim() ||
            'Testing everyday beauty, wardrobe, and serene home essentials with a calm, practical editorial eye.',
          avatarUrl: toSafeAbsoluteUrl(f.authorAvatar?.stringValue, baseUrl),
          articles: [],
        };
        byId.set(syntheticId, target);
        byNameLower.set(cleanName.toLowerCase(), target);
      }

      if (!target) continue;
      target.articles.push(art);
    }

    const allAuthors = Array.from(new Set(byId.values()));
    const lowerParam = rawParam.toLowerCase();
    const normalizedParam = slugifyServer(rawParam);
    const author =
      allAuthors.find((a) => a.slug.toLowerCase() === lowerParam) ||
      allAuthors.find((a) => a.id.toLowerCase() === lowerParam) ||
      allAuthors.find((a) => slugifyServer(a.displayName) === normalizedParam);

    if (!author) {
      res.status(404).type('text/plain').send('Author RSS feed not found.');
      return;
    }

    const sortedArticles = [...author.articles]
      .sort((a, b) => {
        const aDate = a.fields?.publishedAt?.stringValue || a.updateTime || '';
        const bDate = b.fields?.publishedAt?.stringValue || b.updateTime || '';
        return bDate.localeCompare(aDate);
      })
      .slice(0, 50);

    const profileUrl = `${baseUrl}/authors/${encodeURIComponent(author.slug)}`;
    const selfFeedUrl = `${baseUrl}/authors/${encodeURIComponent(author.slug)}/rss.xml`;
    const channelBuildDate =
      sortedArticles.length > 0
        ? formatRssDate(
            sortedArticles[0].fields?.publishedAt?.stringValue,
            sortedArticles[0].updateTime
          )
        : new Date().toUTCString();

    const itemsXml = sortedArticles
      .map((art) => {
        const f = art.fields || {};
        const slug = (f.slug?.stringValue || '').trim();
        if (!slug) return '';
        const title = (f.title?.stringValue || 'Untitled Post').trim();
        const categorySlug = (f.categorySlug?.stringValue || '').trim();
        const subcategorySlug = (f.subcategorySlug?.stringValue || '').trim();
        const articlePath =
          categorySlug && subcategorySlug
            ? `/${encodeURIComponent(categorySlug)}/${encodeURIComponent(subcategorySlug)}/${encodeURIComponent(slug)}`
            : `/reviews/${encodeURIComponent(slug)}`;
        const link = `${baseUrl}${articlePath}`;
        const rawSummary =
          (f.shortDescription?.stringValue || '').trim() ||
          (f.summary?.stringValue || '').trim() ||
          title;
        const pubDate = formatRssDate(f.publishedAt?.stringValue, art.updateTime);
        const categoryLabel = categorySlug
          ? categorySlug.replace(/-/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase())
          : '';

        return [
          '    <item>',
          `      <title>${escapeXml(title)}</title>`,
          `      <link>${escapeXml(link)}</link>`,
          `      <guid isPermaLink="true">${escapeXml(link)}</guid>`,
          `      <pubDate>${escapeXml(pubDate)}</pubDate>`,
          `      <dc:creator>${escapeXml(author.displayName)}</dc:creator>`,
          categoryLabel ? `      <category>${escapeXml(categoryLabel)}</category>` : '',
          `      <description>${escapeXml(rawSummary)}</description>`,
          '    </item>',
        ]
          .filter(Boolean)
          .join('\n');
      })
      .filter(Boolean)
      .join('\n');

    const channelImageXml = author.avatarUrl
      ? [
          '    <image>',
          `      <url>${escapeXml(author.avatarUrl)}</url>`,
          `      <title>${escapeXml(`${author.displayName} – ${brandName}`)}</title>`,
          `      <link>${escapeXml(profileUrl)}</link>`,
          '    </image>',
        ].join('\n')
      : '';

    const rssXml = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/elements/1.1/">',
      '  <channel>',
      `    <title>${escapeXml(`${author.displayName} – ${brandName}`)}</title>`,
      `    <link>${escapeXml(profileUrl)}</link>`,
      `    <description>${escapeXml(`Latest blog posts and product reviews by ${author.displayName} on ${brandName}. ${author.bio}`)}</description>`,
      '    <language>en-us</language>',
      `    <lastBuildDate>${escapeXml(channelBuildDate)}</lastBuildDate>`,
      `    <atom:link href="${escapeXml(selfFeedUrl)}" rel="self" type="application/rss+xml" />`,
      channelImageXml,
      itemsXml,
      '  </channel>',
      '</rss>',
    ]
      .filter(Boolean)
      .join('\n');

    res
      .setHeader('Content-Type', 'application/rss+xml; charset=utf-8')
      .setHeader('Cache-Control', 'public, max-age=300')
      .setHeader('X-Content-Type-Options', 'nosniff')
      .send(rssXml);
  });

  const distDir = path.resolve(process.cwd(), 'dist');
  const distIndexPath = path.resolve(distDir, 'index.html');
  const isProd =
    process.env.NODE_ENV === 'production' ||
    (process.env.NODE_ENV !== 'development' &&
      process.env.npm_lifecycle_event !== 'dev' &&
      fs.existsSync(distIndexPath));

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, allowedHosts: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(
      express.static(distDir, {
        index: false,
        maxAge: '1y',
        immutable: true,
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('.html')) {
            res.setHeader('Cache-Control', 'no-cache');
          } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else {
            res.setHeader('Cache-Control', 'public, max-age=86400');
          }
          res.setHeader('X-Content-Type-Options', 'nosniff');
        },
      })
    );

    app.use(async (req: Request, res: Response, next) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        next();
        return;
      }
      if (!fs.existsSync(distIndexPath)) {
        res.status(503).send('Application build not found.');
        return;
      }

      try {
        const htmlTemplate = fs.readFileSync(distIndexPath, 'utf-8');
        const baseUrl = getBaseUrl(req);
        const cleanPath = req.path.length > 1 ? req.path.replace(/\/+$/, '') : '/';

        if (cleanPath.startsWith('/admin') || cleanPath === '/search') {
          const robotsHtml = htmlTemplate
            .replace(
              /<meta\s+name="robots"[^>]*>/i,
              '<meta name="robots" content="noindex, nofollow" />'
            )
            .replace(
              /<!--canonical-placeholder-->|<link\s+rel="canonical"[^>]*>/i,
              `<link rel="canonical" href="${escapeHtmlAttr(`${baseUrl}${cleanPath}`)}" />`
            );
          res.setHeader('Cache-Control', 'no-cache').type('text/html').send(robotsHtml);
          return;
        }

        const snapshot = await getCachedSeoSnapshot();
        const gf = snapshot.globalDoc?.fields?.data?.mapValue?.fields;
        const hf = snapshot.homeDoc?.fields?.data?.mapValue?.fields;
        const brandName = gf?.brandName?.stringValue?.trim() || 'SoftLifePicks';
        const defaultTitle =
          gf?.seoDefaultTitle?.stringValue?.trim() ||
          `${brandName} – Soft, Simple Picks for a Beautiful Life`;
        const defaultDesc =
          gf?.seoDefaultDescription?.stringValue?.trim() ||
          'Discover thoughtfully selected beauty, fashion, and home decor product reviews to make everyday living a little more beautiful.';
        const defaultImg = toSafeAbsoluteUrl(
          gf?.seoOgImage?.stringValue || hf?.heroImage?.stringValue,
          baseUrl
        );
        const allowIndexing = gf?.robotsAllowIndexing?.booleanValue ?? true;

        let title = defaultTitle;
        let description = defaultDesc;
        let ogImage = defaultImg;
        let ogType: 'website' | 'article' | 'profile' = 'website';
        let canonical = `${baseUrl}${cleanPath}`;
        let noIndex = !allowIndexing;
        let profileMetaTags: string[] = [];
        let ssrJsonLd: Record<string, unknown> | null = null;

        const segments = cleanPath.split('/').filter(Boolean);
        if (cleanPath === '/blog') {
          title = `Editorial Blog – ${brandName}`;
          description =
            'Long-form reviews, curated beauty routines, timeless wardrobe notes, and calm home guides tested by our editorial team.';
        } else if (cleanPath === '/reviews') {
          title = `Product Reviews – ${brandName}`;
          description =
            'Browse all thoughtfully tested beauty, fashion, and home decor product reviews from SoftLifePicks.';
        } else if (cleanPath === '/about') {
          title = `About Us – ${brandName}`;
          description =
            'Learn how SoftLifePicks tests, curates, and reviews beauty, fashion, and home essentials for calmer everyday living.';
        } else if (cleanPath === '/contact') {
          title = `Contact – ${brandName}`;
          description =
            'Get in touch with the SoftLifePicks editorial team for product review requests, press inquiries, and reader notes.';
        } else if (cleanPath === '/authors') {
          title = `Authors & Contributors – ${brandName}`;
          description = `Meet the writers, editors, and everyday testers behind ${brandName}'s beauty, fashion, and home decor stories and product reviews.`;
        } else if (cleanPath === '/affiliate-disclosure') {
          title = `Affiliate Disclosure – ${brandName}`;
        } else if (cleanPath === '/privacy-policy') {
          title = `Privacy Policy – ${brandName}`;
        } else if (cleanPath === '/terms-and-conditions') {
          title = `Terms & Conditions – ${brandName}`;
        } else if (segments[0] === 'authors' && segments[1] && segments.length === 2) {
          const targetAuthorSlug = decodeURIComponent(segments[1]).toLowerCase();
          const matchedAuthor = snapshot.authors.find((a) => {
            const dn = (a.fields?.displayName?.stringValue || '').trim();
            const id = a.fields?.id?.stringValue || (a.name ? path.basename(a.name) : '');
            const slug = slugifyServer(dn) || slugifyServer(id);
            return slug === targetAuthorSlug || id.toLowerCase() === targetAuthorSlug;
          });
          if (matchedAuthor) {
            const auf = matchedAuthor.fields || {};
            const authorId = (auf.id?.stringValue || (matchedAuthor.name ? path.basename(matchedAuthor.name) : '')).trim();
            const authorName = (auf.displayName?.stringValue || 'Author').trim();
            const authorSlug = slugifyServer(authorName) || slugifyServer(authorId) || targetAuthorSlug;
            const roleLabel = (auf.roleLabel?.stringValue || 'Editorial Contributor').trim();
            const bio =
              (auf.bio?.stringValue || '').trim() ||
              `Testing everyday beauty, wardrobe, and serene home essentials with a calm, practical editorial eye.`;
            const location = (auf.location?.stringValue || '').trim();
            const expertise = (auf.expertise?.stringValue || '').trim();
            const avatarUrl = toSafeAbsoluteUrl(auf.avatarUrl?.stringValue, baseUrl);
            const coverUrl = toSafeAbsoluteUrl(auf.coverImageUrl?.stringValue, baseUrl);
            const sameAs = Array.from(
              new Set(
                [
                  toSafeAbsoluteUrl(auf.websiteUrl?.stringValue, baseUrl),
                  toSafeAbsoluteUrl(auf.socialInstagram?.stringValue, baseUrl),
                  toSafeAbsoluteUrl(auf.socialPinterest?.stringValue, baseUrl),
                  toSafeAbsoluteUrl(auf.socialLinkedin?.stringValue, baseUrl),
                ].filter(Boolean)
              )
            );
            const brandSocials = [
              toSafeAbsoluteUrl(gf?.socialInstagram?.stringValue, baseUrl),
              toSafeAbsoluteUrl(gf?.socialPinterest?.stringValue, baseUrl),
              toSafeAbsoluteUrl(gf?.socialTiktok?.stringValue, baseUrl),
              toSafeAbsoluteUrl(gf?.socialYoutube?.stringValue, baseUrl),
            ].filter(Boolean);
            const publisherLogoUrl = toSafeAbsoluteUrl(gf?.logoUrl?.stringValue, baseUrl);

            const nameParts = authorName.split(/\s+/).filter(Boolean);
            const firstName = nameParts[0];
            const lastName = nameParts.length > 1 ? nameParts.slice(1).join(' ') : undefined;

            const authorArticles = snapshot.articles
              .filter((art) => {
                if (art.fields?.status?.stringValue !== 'published' || !art.fields?.slug?.stringValue) {
                  return false;
                }
                const artAuthorId = (art.fields?.authorId?.stringValue || '').trim();
                const artAuthorName = (art.fields?.authorName?.stringValue || '').trim().toLowerCase();
                return (
                  (authorId && artAuthorId === authorId) ||
                  artAuthorName === authorName.toLowerCase()
                );
              })
              .sort((a, b) => {
                const aDate = a.fields?.publishedAt?.stringValue || a.updateTime || '';
                const bDate = b.fields?.publishedAt?.stringValue || b.updateTime || '';
                return bDate.localeCompare(aDate);
              });

            const topicSeen = new Set<string>();
            const knowsAbout: string[] = [];
            const pushTopic = (raw: string) => {
              const clean = raw.trim().replace(/\s+/g, ' ');
              if (!clean) return;
              const k = clean.toLowerCase();
              if (topicSeen.has(k)) return;
              topicSeen.add(k);
              knowsAbout.push(clean);
            };
            if (expertise) expertise.split(/[,;|•]+/).forEach(pushTopic);
            authorArticles.forEach((art) => {
              const catSlug = art.fields?.categorySlug?.stringValue || '';
              if (catSlug) {
                pushTopic(catSlug.replace(/-/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase()));
              }
            });

            const canonicalAuthor = `${baseUrl}/authors/${encodeURIComponent(authorSlug)}`;
            canonical = canonicalAuthor;
            title = `${authorName} – ${roleLabel} | ${brandName}`;
            description = bio.replace(/\s+/g, ' ').trim().slice(0, 160);
            ogImage = avatarUrl || coverUrl || defaultImg;
            ogType = 'profile';
            profileMetaTags = [
              ...(firstName
                ? [`<meta property="profile:first_name" content="${escapeHtmlAttr(firstName)}" />`]
                : []),
              ...(lastName
                ? [`<meta property="profile:last_name" content="${escapeHtmlAttr(lastName)}" />`]
                : []),
              `<meta property="profile:username" content="${escapeHtmlAttr(authorSlug)}" />`,
            ];

            const organizationId = `${baseUrl}/#organization`;
            const websiteId = `${baseUrl}/#website`;
            const personId = `${canonicalAuthor}#person`;
            const breadcrumbId = `${canonicalAuthor}#breadcrumb`;
            const articlesListId = `${canonicalAuthor}#articles`;
            const latestMod =
              authorArticles[0]?.fields?.publishedAt?.stringValue ||
              authorArticles[0]?.updateTime ||
              matchedAuthor.updateTime;

            const personNode: Record<string, unknown> = {
              '@type': 'Person',
              '@id': personId,
              identifier: authorSlug,
              name: authorName,
              url: canonicalAuthor,
              mainEntityOfPage: { '@id': canonicalAuthor },
              jobTitle: roleLabel,
              description: bio,
              worksFor: { '@id': organizationId },
              affiliation: { '@id': organizationId },
              publishingPrinciples: `${baseUrl}/about`,
              ...(firstName ? { givenName: firstName } : {}),
              ...(lastName ? { familyName: lastName } : {}),
              ...(avatarUrl
                ? {
                    image: {
                      '@type': 'ImageObject',
                      url: avatarUrl,
                      caption: `${authorName} – ${roleLabel}`,
                    },
                  }
                : {}),
              ...(location ? { homeLocation: { '@type': 'Place', name: location } } : {}),
              ...(knowsAbout.length > 0 ? { knowsAbout } : {}),
              ...(sameAs.length > 0 ? { sameAs } : {}),
            };

            const portfolio = authorArticles.slice(0, 12);
            ssrJsonLd = {
              '@context': 'https://schema.org',
              '@graph': [
                {
                  '@type': 'Organization',
                  '@id': organizationId,
                  name: brandName,
                  url: baseUrl,
                  publishingPrinciples: `${baseUrl}/about`,
                  ...(publisherLogoUrl
                    ? { logo: { '@type': 'ImageObject', url: publisherLogoUrl } }
                    : {}),
                  ...(gf?.contactEmail?.stringValue
                    ? { email: gf.contactEmail.stringValue }
                    : {}),
                  ...(brandSocials.length > 0 ? { sameAs: brandSocials } : {}),
                },
                {
                  '@type': 'WebSite',
                  '@id': websiteId,
                  name: brandName,
                  url: baseUrl,
                  publisher: { '@id': organizationId },
                },
                personNode,
                {
                  '@type': 'ProfilePage',
                  '@id': canonicalAuthor,
                  url: canonicalAuthor,
                  name: title,
                  description,
                  inLanguage: 'en-US',
                  isPartOf: { '@id': websiteId },
                  breadcrumb: { '@id': breadcrumbId },
                  mainEntity: { '@id': personId },
                  relatedLink: `${baseUrl}/authors/${encodeURIComponent(authorSlug)}/rss.xml`,
                  ...(latestMod ? { dateModified: latestMod } : {}),
                  ...(ogImage
                    ? {
                        primaryImageOfPage: {
                          '@type': 'ImageObject',
                          url: ogImage,
                          caption: authorName,
                        },
                      }
                    : {}),
                  ...(portfolio.length > 0 ? { hasPart: { '@id': articlesListId } } : {}),
                },
                ...(portfolio.length > 0
                  ? [
                      {
                        '@type': 'ItemList',
                        '@id': articlesListId,
                        name: `Published Stories & Reviews by ${authorName}`,
                        numberOfItems: authorArticles.length,
                        itemListElement: portfolio.map((art, idx) => {
                          const af = art.fields || {};
                          const aSlug = af.slug?.stringValue || '';
                          const cat = af.categorySlug?.stringValue || '';
                          const sub = af.subcategorySlug?.stringValue || '';
                          const aPath =
                            cat && sub
                              ? `/${encodeURIComponent(cat)}/${encodeURIComponent(sub)}/${encodeURIComponent(aSlug)}`
                              : `/reviews/${encodeURIComponent(aSlug)}`;
                          const aImg = toSafeAbsoluteUrl(
                            af.ogImage?.stringValue || af.featuredImage?.stringValue,
                            baseUrl
                          );
                          const isRev = Boolean(
                            af.productId?.stringValue ||
                              af.productName?.stringValue ||
                              af.amazonUrl?.stringValue
                          );
                          return {
                            '@type': 'ListItem',
                            position: idx + 1,
                            item: {
                              '@type': isRev ? 'Review' : 'BlogPosting',
                              headline: af.title?.stringValue || 'Article',
                              name: af.title?.stringValue || 'Article',
                              url: `${baseUrl}${aPath}`,
                              ...(af.shortDescription?.stringValue
                                ? { description: af.shortDescription.stringValue }
                                : {}),
                              ...(aImg ? { image: aImg } : {}),
                              ...(af.publishedAt?.stringValue
                                ? { datePublished: af.publishedAt.stringValue }
                                : {}),
                              author: { '@id': personId },
                              publisher: { '@id': organizationId },
                            },
                          };
                        }),
                      },
                    ]
                  : []),
                {
                  '@type': 'BreadcrumbList',
                  '@id': breadcrumbId,
                  itemListElement: [
                    { '@type': 'ListItem', position: 1, name: 'Home', item: baseUrl },
                    { '@type': 'ListItem', position: 2, name: 'Authors', item: `${baseUrl}/authors` },
                    { '@type': 'ListItem', position: 3, name: authorName, item: canonicalAuthor },
                  ],
                },
              ],
            };
          }
        } else if (
          (segments[0] === 'reviews' && segments[1]) ||
          segments.length === 3
        ) {
          const matchedArt = snapshot.articles.find((a) => {
            if (a.fields?.status?.stringValue !== 'published') return false;
            if (segments[0] === 'reviews' && segments[1]) {
              return a.fields?.slug?.stringValue === segments[1];
            }
            return (
              a.fields?.slug?.stringValue === segments[2] &&
              a.fields?.categorySlug?.stringValue === segments[0]
            );
          });
          if (matchedArt) {
            const af = matchedArt.fields || {};
            const artTitle = (af.title?.stringValue || 'Article').trim();
            const artShortDesc = (af.shortDescription?.stringValue || '').trim();
            const artMetaDesc = (af.metaDescription?.stringValue || artShortDesc || defaultDesc).trim();
            const artCatSlug = (af.categorySlug?.stringValue || '').trim();
            const artSubSlug = (af.subcategorySlug?.stringValue || '').trim();
            const artProductName = (af.productName?.stringValue || '').trim();
            const artIsReview = Boolean(
              af.productId?.stringValue || artProductName || af.amazonUrl?.stringValue
            );
            const artCatName = artCatSlug
              ? artCatSlug.replace(/-/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase())
              : 'Lifestyle';
            const artSubName = artSubSlug
              ? artSubSlug.replace(/-/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase())
              : '';
            const artRating = Number(
              af.productRating?.doubleValue ?? af.productRating?.integerValue ?? 0
            );
            const artWhoShouldBuy = (af.whoShouldBuy?.stringValue || '').trim();
            const artVerdict = (af.finalVerdict?.stringValue || '').trim();
            const artPubDate = af.publishedAt?.stringValue || matchedArt.updateTime;
            const artModDate = matchedArt.updateTime || af.publishedAt?.stringValue;
            const artAuthorName = (af.authorName?.stringValue || brandName).trim();
            const artAuthorSlug = slugifyServer(artAuthorName) || 'editorial-team';
            const publisherLogoUrl = toSafeAbsoluteUrl(gf?.logoUrl?.stringValue, baseUrl);

            title = af.seoTitle?.stringValue || `${artTitle} – ${brandName}`;
            description = artMetaDesc;
            ogImage =
              toSafeAbsoluteUrl(af.ogImage?.stringValue || af.featuredImage?.stringValue, baseUrl) ||
              defaultImg;
            ogType = 'article';
            if (af.canonicalUrl?.stringValue) canonical = af.canonicalUrl.stringValue;
            if (af.noIndex?.booleanValue) noIndex = true;

            const stripPlain = (s: string) => s.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
            const rawAuthoredFaqs = (af.faqs?.arrayValue?.values || [])
              .map((v) => ({
                question: stripPlain(v.mapValue?.fields?.question?.stringValue || ''),
                answer: stripPlain(v.mapValue?.fields?.answer?.stringValue || ''),
              }))
              .filter((f) => f.question && f.answer);

            const itemLabel = artProductName || artTitle;
            const catLower = artCatName.toLowerCase();
            const effectiveServerFaqs =
              rawAuthoredFaqs.length > 0
                ? rawAuthoredFaqs
                : artIsReview
                  ? [
                      {
                        question: `How does ${brandName} evaluate ${itemLabel}?`,
                        answer: `We test every ${catLower} pick in calm, real-world daily routines, focusing on tactile materials, everyday ease of use, and long-term value before recommending it.`,
                      },
                      {
                        question: `Is ${itemLabel} worth choosing for everyday routines?`,
                        answer:
                          stripPlain(artWhoShouldBuy || artVerdict) ||
                          `Yes, if you appreciate thoughtful craftsmanship and understated everyday utility, ${itemLabel} fits effortlessly into a quiet daily ritual.`,
                      },
                      {
                        question: 'Where can I check current pricing and availability?',
                        answer:
                          'Availability and current pricing can be checked directly through the verified retailer button in this review. Purchasing via affiliate links supports our independent testing at no extra cost to you.',
                      },
                    ]
                  : [
                      {
                        question: `What does this ${catLower} guide cover?`,
                        answer:
                          stripPlain(artShortDesc) ||
                          `This guide explores practical ${catLower} ideas, thoughtful everyday routines, and curated takeaways curated by ${brandName}.`,
                      },
                      {
                        question: `How does ${brandName} curate its ${catLower} recommendations?`,
                        answer: `Our editorial team evaluates each ${catLower} recommendation through calm, practical daily use, prioritizing quality, simplicity, and lasting value.`,
                      },
                      {
                        question: 'Who will find this article most helpful?',
                        answer:
                          stripPlain(artWhoShouldBuy || artVerdict) ||
                          `Anyone looking for serene, approachable ${catLower} inspiration without clutter or trend-chasing will get the most from this guide.`,
                      },
                    ];

            const organizationId = `${baseUrl}/#organization`;
            const breadcrumbItems: Array<Record<string, unknown>> = [
              { '@type': 'ListItem', position: 1, name: 'Home', item: baseUrl },
              ...(artCatSlug
                ? [
                    {
                      '@type': 'ListItem',
                      position: 2,
                      name: artCatName,
                      item: `${baseUrl}/${artCatSlug}`,
                    },
                  ]
                : []),
              ...(artCatSlug && artSubSlug
                ? [
                    {
                      '@type': 'ListItem',
                      position: 3,
                      name: artSubName,
                      item: `${baseUrl}/${artCatSlug}/${artSubSlug}`,
                    },
                  ]
                : []),
            ];
            breadcrumbItems.push({
              '@type': 'ListItem',
              position: breadcrumbItems.length + 1,
              name: artTitle,
              item: canonical,
            });

            const authorRef: Record<string, unknown> = {
              '@type': 'Person',
              '@id': `${baseUrl}/authors/${encodeURIComponent(artAuthorSlug)}#person`,
              name: artAuthorName,
              url: `${baseUrl}/authors/${encodeURIComponent(artAuthorSlug)}`,
            };

            ssrJsonLd = {
              '@context': 'https://schema.org',
              '@graph': [
                {
                  '@type': 'Organization',
                  '@id': organizationId,
                  name: brandName,
                  url: baseUrl,
                  ...(publisherLogoUrl
                    ? { logo: { '@type': 'ImageObject', url: publisherLogoUrl } }
                    : {}),
                },
                {
                  '@type': ['Article', 'BlogPosting'],
                  '@id': `${canonical}#article`,
                  headline: title,
                  description: artMetaDesc,
                  url: canonical,
                  inLanguage: 'en-US',
                  ...(ogImage ? { image: ogImage } : {}),
                  ...(artPubDate ? { datePublished: artPubDate } : {}),
                  ...(artModDate ? { dateModified: artModDate } : {}),
                  mainEntityOfPage: { '@type': 'WebPage', '@id': canonical },
                  author: authorRef,
                  publisher: { '@id': organizationId },
                  articleSection: artCatName,
                },
                ...(artIsReview
                  ? [
                      {
                        '@type': 'Review',
                        '@id': `${canonical}#review`,
                        name: title,
                        reviewBody: artVerdict || artMetaDesc,
                        url: canonical,
                        author: authorRef,
                        publisher: { '@id': organizationId },
                        ...(artPubDate ? { datePublished: artPubDate } : {}),
                        ...(artModDate ? { dateModified: artModDate } : {}),
                        itemReviewed: {
                          '@type': 'Product',
                          name: itemLabel,
                          description: artShortDesc || artMetaDesc,
                          ...(ogImage ? { image: ogImage } : {}),
                        },
                        ...(artRating > 0
                          ? {
                              reviewRating: {
                                '@type': 'Rating',
                                ratingValue: Number(artRating.toFixed(1)),
                                bestRating: 5,
                                worstRating: 1,
                              },
                            }
                          : {}),
                      },
                    ]
                  : []),
                {
                  '@type': 'BreadcrumbList',
                  '@id': `${canonical}#breadcrumb`,
                  itemListElement: breadcrumbItems,
                },
                {
                  '@type': 'FAQPage',
                  '@id': `${canonical}#faq`,
                  url: canonical,
                  inLanguage: 'en-US',
                  mainEntity: effectiveServerFaqs.map((faq) => ({
                    '@type': 'Question',
                    name: faq.question,
                    acceptedAnswer: {
                      '@type': 'Answer',
                      text: faq.answer,
                    },
                  })),
                },
              ],
            };
          }
        } else if (segments.length === 1 || segments.length === 2) {
          const targetSlug = segments[segments.length - 1];
          const matchedCat = snapshot.categories.find(
            (c) =>
              c.fields?.slug?.stringValue === targetSlug &&
              (segments.length === 1
                ? !c.fields?.parentSlug?.stringValue
                : c.fields?.parentSlug?.stringValue === segments[0])
          );
          if (matchedCat) {
            const cf = matchedCat.fields || {};
            title = cf.seoTitle?.stringValue || `${cf.name?.stringValue || targetSlug} Reviews – ${brandName}`;
            description = cf.seoDescription?.stringValue || cf.description?.stringValue || defaultDesc;
            ogImage = toSafeAbsoluteUrl(cf.bannerImage?.stringValue, baseUrl) || defaultImg;
          }
        }

        const safeTitle = escapeHtmlAttr(title);
        const safeDesc = escapeHtmlAttr(description);
        const safeCanonical = escapeHtmlAttr(canonical);
        const safeImg = ogImage ? escapeHtmlAttr(ogImage) : '';

        let outHtml = htmlTemplate
          .replace(/<title>[^<]*<\/title>/i, `<title>${safeTitle}</title>`)
          .replace(
            /<meta\s+name="description"[^>]*>/i,
            `<meta name="description" content="${safeDesc}" />`
          )
          .replace(
            /<meta\s+property="og:title"[^>]*>/i,
            `<meta property="og:title" content="${safeTitle}" />`
          )
          .replace(
            /<meta\s+property="og:description"[^>]*>/i,
            `<meta property="og:description" content="${safeDesc}" />`
          )
          .replace(
            /<meta\s+property="og:type"[^>]*>/i,
            `<meta property="og:type" content="${ogType}" />`
          )
          .replace(
            /<meta\s+name="twitter:title"[^>]*>/i,
            `<meta name="twitter:title" content="${safeTitle}" />`
          )
          .replace(
            /<meta\s+name="twitter:description"[^>]*>/i,
            `<meta name="twitter:description" content="${safeDesc}" />`
          )
          .replace(
            /<!--canonical-placeholder-->|<link\s+rel="canonical"[^>]*>/i,
            `<link rel="canonical" href="${safeCanonical}" />`
          )
          .replace(
            /<meta\s+name="robots"[^>]*>/i,
            `<meta name="robots" content="${
              noIndex ? 'noindex, nofollow' : 'index, follow, max-image-preview:large, max-snippet:-1'
            }" />`
          );

        const extraTags = [
          `<meta property="og:url" content="${safeCanonical}" />`,
          ...profileMetaTags,
          ...(safeImg
            ? [
                `<meta property="og:image" content="${safeImg}" />`,
                `<meta name="twitter:image" content="${safeImg}" />`,
              ]
            : []),
        ].join('\n    ');

        if (ssrJsonLd) {
          const safeJson = JSON.stringify(ssrJsonLd).replace(/</g, '\\u003c');
          outHtml = outHtml.replace(
            /<script\s+id="softlife-jsonld"\s+type="application\/ld\+json">[\s\S]*?<\/script>/i,
            `<script id="softlife-jsonld" type="application/ld+json">${safeJson}</script>`
          );
        }

        outHtml = outHtml.replace('</head>', `    ${extraTags}\n  </head>`);
        res
          .setHeader('Cache-Control', 'no-cache')
          .setHeader('X-Content-Type-Options', 'nosniff')
          .type('text/html')
          .send(outHtml);
      } catch {
        res.sendFile(distIndexPath);
      }
    });
  }

  const readCliArg = (flag: string): string | undefined => {
    const args = process.argv.slice(2);
    for (let i = 0; i < args.length; i += 1) {
      const arg = args[i];
      if (arg === flag && args[i + 1]) return args[i + 1];
      if (arg.startsWith(`${flag}=`)) return arg.slice(flag.length + 1);
    }
    return undefined;
  };

  const cliPort = Number(readCliArg('--port'));
  const port = Number.isFinite(cliPort) && cliPort > 0 ? cliPort : Number(process.env.PORT) || 3000;
  const host = readCliArg('--host') || '0.0.0.0';

  const server = app.listen(port, host, () => {
    console.log(`SoftLifePicks server listening on http://${host}:${port}`);
  });
  server.on('error', (err) => {
    console.error(`Failed to bind SoftLifePicks server on ${host}:${port}:`, err);
    process.exit(1);
  });
}

startServer().catch((err) => {
  console.error('Failed to start SoftLifePicks server:', err);
  process.exit(1);
});
