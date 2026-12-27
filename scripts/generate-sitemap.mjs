import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const configPath = path.join(rootDir, 'firebase-applet-config.json');
const outPath = path.join(rootDir, 'public', 'sitemap.xml');

const DEFAULT_BASE_URL = (process.env.SITE_URL || 'https://softlifepicks.com').replace(/\/+$/, '');

function escapeXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function slugify(value) {
  return String(value || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function ensureUniqueSlug(baseSlug, used) {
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

function toSafeAbsoluteUrl(raw, baseUrl) {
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

async function fetchPublicCollection(firebaseConfig, collectionName, onlyPublishedArticles = false) {
  const keyParam = firebaseConfig.apiKey
    ? `?key=${encodeURIComponent(firebaseConfig.apiKey)}`
    : '';
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    firebaseConfig.projectId
  )}/databases/${encodeURIComponent(firebaseConfig.firestoreDatabaseId)}/documents:runQuery${keyParam}`;

  const structuredQuery = {
    from: [{ collectionId: collectionName }],
    limit: onlyPublishedArticles ? 1000 : 200,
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
    signal: AbortSignal.timeout(8000),
  });

  if (!resp.ok) {
    throw new Error(`Firestore query failed for ${collectionName}: HTTP ${resp.status}`);
  }

  const rows = await resp.json();
  if (!Array.isArray(rows)) return [];
  return rows.map((r) => r.document).filter(Boolean);
}

async function main() {
  if (!fs.existsSync(configPath)) {
    console.warn('[sitemap] firebase-applet-config.json not found; skipping sitemap refresh.');
    return;
  }

  const firebaseConfig = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
  if (!firebaseConfig.projectId || !firebaseConfig.firestoreDatabaseId) {
    console.warn('[sitemap] Missing Firebase projectId/firestoreDatabaseId; skipping sitemap refresh.');
    return;
  }

  let articles = [];
  let categories = [];
  let products = [];
  let authors = [];

  try {
    [articles, categories, products, authors] = await Promise.all([
      fetchPublicCollection(firebaseConfig, 'articles', true),
      fetchPublicCollection(firebaseConfig, 'categories'),
      fetchPublicCollection(firebaseConfig, 'products'),
      fetchPublicCollection(firebaseConfig, 'publicAuthors'),
    ]);
  } catch (err) {
    if (fs.existsSync(outPath)) {
      console.warn(`[sitemap] Keeping existing public/sitemap.xml (${err.message}).`);
      return;
    }
    throw err;
  }

  const staticPaths = [
    { path: '/', priority: '1.0', changefreq: 'daily' },
    { path: '/reviews', priority: '0.9', changefreq: 'daily' },
    { path: '/blog', priority: '0.9', changefreq: 'daily' },
    { path: '/authors', priority: '0.7', changefreq: 'weekly' },
    { path: '/about', priority: '0.6', changefreq: 'monthly' },
    { path: '/contact', priority: '0.6', changefreq: 'monthly' },
    { path: '/privacy-policy', priority: '0.3', changefreq: 'yearly' },
    { path: '/terms-and-conditions', priority: '0.3', changefreq: 'yearly' },
  ];

  const seenLocs = new Set();
  const urls = [];

  const pushUrl = (loc, priority, changefreq, lastmod, imageUrl, imageTitle) => {
    if (loc.replace(/\/+$/, '').toLowerCase().endsWith('/affiliate-disclosure')) return;
    if (seenLocs.has(loc)) return;
    seenLocs.add(loc);
    urls.push({ loc, priority, changefreq, lastmod, imageUrl, imageTitle });
  };

  for (const s of staticPaths) {
    pushUrl(`${DEFAULT_BASE_URL}${s.path}`, s.priority, s.changefreq);
  }

  const activeCategoryKeys = new Set();
  const activeSubcategoryKeys = new Set();
  const usedAuthorSlugs = new Set();

  for (const art of articles) {
    const status = art.fields?.status?.stringValue;
    const slug = art.fields?.slug?.stringValue;
    const categorySlug = art.fields?.categorySlug?.stringValue;
    const subcategorySlug = art.fields?.subcategorySlug?.stringValue;
    const noIndex = art.fields?.noIndex?.booleanValue;
    const title = art.fields?.title?.stringValue || '';
    const rawImg =
      art.fields?.ogImage?.stringValue || art.fields?.featuredImage?.stringValue || '';
    const imageUrl = toSafeAbsoluteUrl(rawImg, DEFAULT_BASE_URL);
    if (status === 'published' && slug && !noIndex) {
      if (categorySlug) activeCategoryKeys.add(categorySlug);
      if (categorySlug && subcategorySlug) {
        activeSubcategoryKeys.add(`${categorySlug}/${subcategorySlug}`);
      }
      const articlePath =
        categorySlug && subcategorySlug
          ? `/${categorySlug}/${subcategorySlug}/${slug}`
          : `/reviews/${slug}`;
      const rawMod =
        art.updateTime?.slice(0, 10) || art.fields?.publishedAt?.stringValue?.slice(0, 10);
      pushUrl(
        `${DEFAULT_BASE_URL}${articlePath}`,
        '0.9',
        'weekly',
        rawMod,
        imageUrl || undefined,
        title || undefined
      );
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

  for (const cat of categories) {
    const slug = cat.fields?.slug?.stringValue;
    const parentSlug = cat.fields?.parentSlug?.stringValue;
    const rawBanner = cat.fields?.bannerImage?.stringValue || '';
    const bannerUrl = toSafeAbsoluteUrl(rawBanner, DEFAULT_BASE_URL);
    if (!slug) continue;
    if (!parentSlug && activeCategoryKeys.has(slug)) {
      pushUrl(
        `${DEFAULT_BASE_URL}/${slug}`,
        '0.8',
        'weekly',
        cat.updateTime?.slice(0, 10),
        bannerUrl || undefined,
        cat.fields?.name?.stringValue || undefined
      );
    } else if (parentSlug && activeSubcategoryKeys.has(`${parentSlug}/${slug}`)) {
      pushUrl(
        `${DEFAULT_BASE_URL}/${parentSlug}/${slug}`,
        '0.7',
        'weekly',
        cat.updateTime?.slice(0, 10),
        bannerUrl || undefined,
        cat.fields?.name?.stringValue || undefined
      );
    }
  }

  for (const author of authors) {
    const displayName = (author.fields?.displayName?.stringValue || '').trim();
    const id =
      author.fields?.id?.stringValue || (author.name ? path.basename(author.name) : '');
    if (!displayName) continue;
    const baseSlug = slugify(displayName) || slugify(id) || 'author';
    const authorSlug = ensureUniqueSlug(baseSlug, usedAuthorSlugs);
    pushUrl(
      `${DEFAULT_BASE_URL}/authors/${encodeURIComponent(authorSlug)}`,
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

  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n${xmlItems}\n</urlset>\n`;

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, xml, 'utf-8');
  console.log(`[sitemap] Wrote ${urls.length} URLs to public/sitemap.xml`);
}

main().catch((err) => {
  console.error('[sitemap] Failed to generate sitemap.xml:', err);
  process.exit(1);
});
