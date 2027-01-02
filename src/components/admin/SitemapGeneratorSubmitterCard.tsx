import { useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Globe,
  Loader2,
  RefreshCw,
  Send,
} from 'lucide-react';
import { auth } from '../../lib/firebase';
import { getAuthorSlugFromNameOrId } from '../../lib/authors';
import { getArticleUrl } from '../../lib/seo';
import type { Article, Category, Product, PublicAuthor } from '../../types/cms';

interface SitemapGeneratorSubmitterCardProps {
  articles: Article[];
  categories: Category[];
  products: Product[];
  authors: PublicAuthor[];
}

interface SitemapLog {
  lastGeneratedAt: string | null;
  lastUrlCount: number | null;
  lastSubmittedAt: string | null;
  lastSubmittedStatus: string | null;
}

const LOG_STORAGE_KEY = 'slp_seo_sitemap_tool_log';
const LIVE_SITE_ORIGIN = 'https://softlifepicks.com';

function escapeXml(str: string): string {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function toAbs(raw: string | undefined, baseUrl: string): string {
  const t = (raw || '').trim();
  if (!t) return '';
  if (t.startsWith('/') && !t.startsWith('//')) return `${baseUrl}${t}`;
  return /^https?:\/\//i.test(t) ? t : '';
}

function loadLog(): SitemapLog {
  try {
    const raw = localStorage.getItem(LOG_STORAGE_KEY);
    if (!raw) {
      return {
        lastGeneratedAt: null,
        lastUrlCount: null,
        lastSubmittedAt: null,
        lastSubmittedStatus: null,
      };
    }
    return JSON.parse(raw) as SitemapLog;
  } catch {
    return {
      lastGeneratedAt: null,
      lastUrlCount: null,
      lastSubmittedAt: null,
      lastSubmittedStatus: null,
    };
  }
}

function saveLog(next: SitemapLog): void {
  try {
    localStorage.setItem(LOG_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
}

export function SitemapGeneratorSubmitterCard({
  articles,
  categories,
  products,
  authors,
}: SitemapGeneratorSubmitterCardProps) {
  const [log, setLog] = useState<SitemapLog>(loadLog);
  const [regenerating, setRegenerating] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [copiedXml, setCopiedXml] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const builtSitemap = useMemo(() => {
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

    const seen = new Set<string>();
    const urls: Array<{
      loc: string;
      priority: string;
      changefreq: string;
      lastmod?: string;
      imageUrl?: string;
      imageTitle?: string;
      type: 'core' | 'article' | 'category' | 'author';
    }> = [];

    const push = (
      loc: string,
      type: 'core' | 'article' | 'category' | 'author',
      priority: string,
      changefreq: string,
      lastmod?: string,
      imageUrl?: string,
      imageTitle?: string
    ) => {
      if (loc.replace(/\/+$/, '').toLowerCase().endsWith('/affiliate-disclosure')) return;
      if (seen.has(loc)) return;
      seen.add(loc);
      urls.push({ loc, type, priority, changefreq, lastmod, imageUrl, imageTitle });
    };

    for (const s of staticPaths) {
      push(`${LIVE_SITE_ORIGIN}${s.path}`, 'core', s.priority, s.changefreq);
    }

    const activeCats = new Set<string>();
    const activeSubs = new Set<string>();
    const articleUrls: string[] = [];

    for (const art of articles) {
      if (art.status !== 'published' || !art.slug?.trim() || art.noIndex) continue;
      if (art.categorySlug) activeCats.add(art.categorySlug);
      if (art.categorySlug && art.subcategorySlug) {
        activeSubs.add(`${art.categorySlug}/${art.subcategorySlug}`);
      }
      const loc = `${LIVE_SITE_ORIGIN}${getArticleUrl(art)}`;
      articleUrls.push(loc);
      const lastmod = (art.publishedAt || '').slice(0, 10) || undefined;
      const imageUrl = toAbs(art.ogImage || art.featuredImage, LIVE_SITE_ORIGIN) || undefined;
      push(loc, 'article', '0.9', 'weekly', lastmod, imageUrl, art.title);
    }

    for (const prod of products) {
      if (prod.categorySlug) activeCats.add(prod.categorySlug);
      if (prod.categorySlug && prod.subcategorySlug) {
        activeSubs.add(`${prod.categorySlug}/${prod.subcategorySlug}`);
      }
    }

    for (const cat of categories) {
      if (!cat.slug) continue;
      const bannerUrl = toAbs(cat.bannerImage, LIVE_SITE_ORIGIN) || undefined;
      if (!cat.parentSlug && activeCats.has(cat.slug)) {
        push(`${LIVE_SITE_ORIGIN}/${cat.slug}`, 'category', '0.8', 'weekly', undefined, bannerUrl, cat.name);
      } else if (cat.parentSlug && activeSubs.has(`${cat.parentSlug}/${cat.slug}`)) {
        push(
          `${LIVE_SITE_ORIGIN}/${cat.parentSlug}/${cat.slug}`,
          'category',
          '0.7',
          'weekly',
          undefined,
          bannerUrl,
          cat.name
        );
      }
    }

    const usedAuthorSlugs = new Set<string>();
    for (const author of authors) {
      const name = (author.displayName || '').trim();
      if (!name) continue;
      const baseSlug = getAuthorSlugFromNameOrId(name, author.id) || 'author';
      let slug = baseSlug;
      let i = 2;
      while (usedAuthorSlugs.has(slug)) {
        slug = `${baseSlug}-${i}`;
        i += 1;
      }
      usedAuthorSlugs.add(slug);
      push(`${LIVE_SITE_ORIGIN}/authors/${encodeURIComponent(slug)}`, 'author', '0.6', 'weekly');
    }

    const xmlItems = urls
      .map((u) => {
        const normalizedImgUrl = u.imageUrl
          ? u.imageUrl.replace(/(\/src\/assets\/images\/[^"?#]+)\.jpg(?=$|[?#])/i, '$1.webp')
          : '';
        const imgBlock = normalizedImgUrl
          ? `\n    <image:image>\n      <image:loc>${escapeXml(normalizedImgUrl)}</image:loc>${
              u.imageTitle ? `\n      <image:title>${escapeXml(u.imageTitle)}</image:title>` : ''
            }\n    </image:image>`
          : '';
        return `  <url>\n    <loc>${escapeXml(u.loc)}</loc>${
          u.lastmod ? `\n    <lastmod>${escapeXml(u.lastmod)}</lastmod>` : ''
        }\n    <changefreq>${u.changefreq}</changefreq>\n    <priority>${u.priority}</priority>${imgBlock}\n  </url>`;
      })
      .join('\n');

    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n${xmlItems}\n</urlset>\n`;

    return {
      xml,
      urls,
      articleUrls,
      counts: {
        core: urls.filter((u) => u.type === 'core').length,
        article: urls.filter((u) => u.type === 'article').length,
        category: urls.filter((u) => u.type === 'category').length,
        author: urls.filter((u) => u.type === 'author').length,
      },
    };
  }, [articles, categories, products, authors]);

  const handleRegenerate = async () => {
    setRegenerating(true);
    setNotice(null);
    setError(null);
    try {
      const token = await auth.currentUser?.getIdToken();
      let serverSaved = false;
      let count = builtSitemap.urls.length;

      if (token) {
        const resp = await fetch('/api/seo/sitemap/regenerate', {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
        }).catch(() => null);

        if (resp && resp.ok && (resp.headers.get('content-type') || '').includes('application/json')) {
          const data = (await resp.json()) as { urlCount?: number; savedToDisk?: boolean };
          serverSaved = Boolean(data.savedToDisk);
          if (typeof data.urlCount === 'number') count = data.urlCount;
        }
      }

      const nextLog: SitemapLog = {
        ...log,
        lastGeneratedAt: new Date().toLocaleString(),
        lastUrlCount: count,
      };
      setLog(nextLog);
      saveLog(nextLog);
      setNotice(
        serverSaved
          ? `Regenerated and saved sitemap.xml with ${count} URLs. Republish when ready to update Firebase Hosting.`
          : `Fresh sitemap.xml generated with ${count} URLs. Click Download XML to save locally or republish to update live hosting automatically.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to regenerate sitemap.');
    } finally {
      setRegenerating(false);
    }
  };

  const handleSubmitIndexNow = async () => {
    setSubmitting(true);
    setNotice(null);
    setError(null);
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) {
        throw new Error('Sign in as an authorized editor or admin to push via IndexNow.');
      }

      const resp = await fetch('/api/seo/sitemap/submit-indexnow', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          urls: [`${LIVE_SITE_ORIGIN}/`, ...builtSitemap.articleUrls],
        }),
      });

      const contentType = resp.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        throw new Error(
          'IndexNow server route is unavailable on static hosting. Submit your sitemap directly using the Google Search Console or Bing Webmaster Tools buttons below.'
        );
      }

      const data = (await resp.json()) as { submittedCount?: number; error?: string };
      if (!resp.ok) {
        throw new Error(data.error || `IndexNow submission returned HTTP ${resp.status}.`);
      }

      const nextLog: SitemapLog = {
        ...log,
        lastSubmittedAt: new Date().toLocaleString(),
        lastSubmittedStatus: `IndexNow pushed ${data.submittedCount || 0} URLs`,
      };
      setLog(nextLog);
      saveLog(nextLog);
      setNotice(
        `Successfully notified IndexNow (Bing, DuckDuckGo, Yandex, Naver) for ${
          data.submittedCount || 0
        } live review and homepage URLs.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit to IndexNow.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDownloadXml = () => {
    const blob = new Blob([builtSitemap.xml], { type: 'application/xml;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'sitemap.xml';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleCopy = async (kind: 'url' | 'xml') => {
    try {
      await navigator.clipboard.writeText(
        kind === 'url' ? `${LIVE_SITE_ORIGIN}/sitemap.xml` : builtSitemap.xml
      );
      if (kind === 'url') {
        setCopiedUrl(true);
        setTimeout(() => setCopiedUrl(false), 1600);
      } else {
        setCopiedXml(true);
        setTimeout(() => setCopiedXml(false), 1600);
      }
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <section className="bg-white border border-[#EAE1D8] rounded-xl p-6 space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Globe className="w-5 h-5 text-[#A56572]" />
            <h2 className="font-serif text-xl font-semibold text-[#34312F]">
              Automated XML Sitemap Generator &amp; Submitter
            </h2>
          </div>
          <p className="text-xs text-[#7B736C] mt-0.5">
            Rebuild your XML sitemap from live published posts, categories, and authors, then notify search engines immediately.
          </p>
        </div>

        <button
          type="button"
          onClick={handleRegenerate}
          disabled={regenerating}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-[#34312F] hover:bg-[#4B4643] text-white text-xs font-medium rounded-lg disabled:opacity-60 shrink-0 cursor-pointer"
        >
          {regenerating ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <RefreshCw className="w-3.5 h-3.5" />
          )}
          <span>{regenerating ? 'Regenerating...' : 'Regenerate sitemap.xml'}</span>
        </button>
      </div>

      {/* Breakdown Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        <div className="rounded-xl bg-[#FAF7F4] border border-[#EAE1D8] p-3.5">
          <p className="text-[10px] uppercase tracking-wider text-[#7B736C]">Total URLs</p>
          <p className="font-serif text-xl font-semibold text-[#34312F] tabular-nums mt-0.5">
            {builtSitemap.urls.length}
          </p>
        </div>
        <div className="rounded-xl bg-[#FAF7F4] border border-[#EAE1D8] p-3.5">
          <p className="text-[10px] uppercase tracking-wider text-[#7B736C]">Reviews &amp; Posts</p>
          <p className="font-serif text-xl font-semibold text-[#A56572] tabular-nums mt-0.5">
            {builtSitemap.counts.article}
          </p>
        </div>
        <div className="rounded-xl bg-[#FAF7F4] border border-[#EAE1D8] p-3.5">
          <p className="text-[10px] uppercase tracking-wider text-[#7B736C]">Categories</p>
          <p className="font-serif text-xl font-semibold text-[#34312F] tabular-nums mt-0.5">
            {builtSitemap.counts.category}
          </p>
        </div>
        <div className="rounded-xl bg-[#FAF7F4] border border-[#EAE1D8] p-3.5">
          <p className="text-[10px] uppercase tracking-wider text-[#7B736C]">Authors</p>
          <p className="font-serif text-xl font-semibold text-[#34312F] tabular-nums mt-0.5">
            {builtSitemap.counts.author}
          </p>
        </div>
        <div className="rounded-xl bg-[#FAF7F4] border border-[#EAE1D8] p-3.5">
          <p className="text-[10px] uppercase tracking-wider text-[#7B736C]">Core Pages</p>
          <p className="font-serif text-xl font-semibold text-[#34312F] tabular-nums mt-0.5">
            {builtSitemap.counts.core}
          </p>
        </div>
      </div>

      {/* Feedback */}
      {notice && (
        <div className="p-3 bg-[#F4F8F4] border border-[#D4E4D4] rounded-lg text-xs text-[#2D5F36] flex items-start gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{notice}</span>
        </div>
      )}
      {error && (
        <div className="p-3 bg-[#FDF2F2] border border-[#F1D5D5] rounded-lg text-xs text-[#9E3535]">
          {error}
        </div>
      )}

      {/* Actions Row */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="rounded-xl border border-[#EAE1D8] bg-[#FAF7F4]/60 p-4 space-y-3">
          <p className="text-xs font-semibold text-[#34312F]">Sitemap File Actions</p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadXml}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-[#DFD5CA] hover:bg-[#F3ECE6] rounded-lg text-xs text-[#34312F] cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download XML</span>
            </button>
            <button
              type="button"
              onClick={() => handleCopy('xml')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-[#DFD5CA] hover:bg-[#F3ECE6] rounded-lg text-xs text-[#34312F] cursor-pointer"
            >
              {copiedXml ? <Check className="w-3.5 h-3.5 text-[#2D5F36]" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedXml ? 'Copied XML' : 'Copy XML'}</span>
            </button>
            <button
              type="button"
              onClick={() => handleCopy('url')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-[#DFD5CA] hover:bg-[#F3ECE6] rounded-lg text-xs text-[#34312F] cursor-pointer"
            >
              {copiedUrl ? <Check className="w-3.5 h-3.5 text-[#2D5F36]" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedUrl ? 'Copied URL' : 'Copy Sitemap URL'}</span>
            </button>
          </div>
          {log.lastGeneratedAt && (
            <p className="text-[11px] text-[#7B736C]">
              Last generated: {log.lastGeneratedAt} ({log.lastUrlCount ?? builtSitemap.urls.length} URLs)
            </p>
          )}
        </div>

        <div className="rounded-xl border border-[#EAE1D8] bg-[#FAF7F4]/60 p-4 space-y-3">
          <p className="text-xs font-semibold text-[#34312F]">Search Engine Submission</p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleSubmitIndexNow}
              disabled={submitting}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#A56572] hover:bg-[#925562] text-white rounded-lg text-xs font-medium disabled:opacity-60 cursor-pointer"
            >
              {submitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
              <span>{submitting ? 'Pushing...' : 'Push via IndexNow'}</span>
            </button>
            <a
              href={`https://search.google.com/search-console/sitemaps?resource_id=${encodeURIComponent(
                `${LIVE_SITE_ORIGIN}/`
              )}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-[#DFD5CA] hover:bg-[#F3ECE6] rounded-lg text-xs text-[#34312F]"
            >
              <span>Google Search Console</span>
              <ExternalLink className="w-3 h-3" />
            </a>
            <a
              href="https://www.bing.com/webmasters/sitemaps"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-[#DFD5CA] hover:bg-[#F3ECE6] rounded-lg text-xs text-[#34312F]"
            >
              <span>Bing Webmasters</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>
          <p className="text-[11px] text-[#7B736C]">
            {log.lastSubmittedAt
              ? `Last push: ${log.lastSubmittedAt} (${log.lastSubmittedStatus})`
              : 'Google retired its old ping URL — submit once in Search Console, and use IndexNow for instant Bing/DuckDuckGo/Yandex updates.'}
          </p>
        </div>
      </div>
    </section>
  );
}
