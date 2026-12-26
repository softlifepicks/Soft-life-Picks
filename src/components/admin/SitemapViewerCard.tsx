import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Download,
  ExternalLink,
  Image as ImageIcon,
  RefreshCw,
  Search,
  Table2,
} from 'lucide-react';
import { getArticleUrl } from '../../lib/seo';
import type { Article } from '../../types/cms';

interface SitemapViewerCardProps {
  articles: Article[];
}

type SitemapUrlType = 'article' | 'category' | 'author' | 'core';

interface ParsedSitemapEntry {
  loc: string;
  path: string;
  type: SitemapUrlType;
  priority: string;
  changefreq: string;
  lastmod: string;
  imageLoc: string;
  imageTitle: string;
}

const CORE_STATIC_PATHS = new Set([
  '/',
  '/reviews',
  '/blog',
  '/authors',
  '/about',
  '/contact',
  '/privacy-policy',
  '/terms-and-conditions',
]);

function isSafeHttpUrl(url: string): boolean {
  return /^https?:\/\//i.test((url || '').trim());
}

function classifySitemapPath(
  pathname: string,
  articlePaths: Set<string>
): SitemapUrlType {
  const clean = pathname.length > 1 ? pathname.replace(/\/+$/, '') : '/';
  if (CORE_STATIC_PATHS.has(clean)) return 'core';
  if (clean.startsWith('/authors/')) return 'author';
  if (articlePaths.has(clean)) return 'article';
  const parts = clean.split('/').filter(Boolean);
  if (parts.length >= 3 || clean.startsWith('/reviews/')) return 'article';
  return 'category';
}

function parseSitemapXml(
  xmlText: string,
  articlePaths: Set<string>
): { entries: ParsedSitemapEntry[]; parseError: string | null } {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, 'application/xml');
  const errNode = doc.querySelector('parsererror');
  if (errNode) {
    return { entries: [], parseError: 'The sitemap XML could not be parsed.' };
  }

  const urlNodes = Array.from(doc.getElementsByTagName('url'));
  const entries: ParsedSitemapEntry[] = [];

  for (const node of urlNodes) {
    const loc = (node.getElementsByTagName('loc')[0]?.textContent || '').trim();
    if (!loc) continue;
    let pathname = loc;
    try {
      const parsed = new URL(loc);
      pathname = parsed.pathname.length > 1 ? parsed.pathname.replace(/\/+$/, '') : '/';
    } catch {
      pathname = loc;
    }

    const lastmod = (node.getElementsByTagName('lastmod')[0]?.textContent || '').trim();
    const changefreq = (node.getElementsByTagName('changefreq')[0]?.textContent || '').trim();
    const priority = (node.getElementsByTagName('priority')[0]?.textContent || '').trim();

    const imageLoc = (
      node.getElementsByTagName('image:loc')[0]?.textContent ||
      node.getElementsByTagNameNS(
        'http://www.google.com/schemas/sitemap-image/1.1',
        'loc'
      )[0]?.textContent ||
      ''
    ).trim();

    const imageTitle = (
      node.getElementsByTagName('image:title')[0]?.textContent ||
      node.getElementsByTagNameNS(
        'http://www.google.com/schemas/sitemap-image/1.1',
        'title'
      )[0]?.textContent ||
      ''
    ).trim();

    entries.push({
      loc,
      path: pathname,
      type: classifySitemapPath(pathname, articlePaths),
      priority,
      changefreq,
      lastmod,
      imageLoc,
      imageTitle,
    });
  }

  return { entries, parseError: null };
}

function getTypeLabel(type: SitemapUrlType): string {
  if (type === 'article') return 'Review / Post';
  if (type === 'category') return 'Category';
  if (type === 'author') return 'Author';
  return 'Core Page';
}

export function SitemapViewerCard({ articles }: SitemapViewerCardProps) {
  const [rawXml, setRawXml] = useState('');
  const [robotsTxt, setRobotsTxt] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastFetchedAt, setLastFetchedAt] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'table' | 'xml'>('table');
  const [typeFilter, setTypeFilter] = useState<'all' | SitemapUrlType | 'images'>('all');
  const [query, setQuery] = useState('');
  const [copied, setCopied] = useState(false);

  const loadSitemap = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [sitemapResp, robotsResp] = await Promise.all([
        fetch('/sitemap.xml', { cache: 'no-store' }),
        fetch('/robots.txt', { cache: 'no-store' }).catch(() => null),
      ]);
      if (!sitemapResp.ok) {
        throw new Error(`Unable to fetch /sitemap.xml (HTTP ${sitemapResp.status}).`);
      }
      const xml = await sitemapResp.text();
      setRawXml(xml);
      if (robotsResp && robotsResp.ok) {
        setRobotsTxt(await robotsResp.text());
      }
      setLastFetchedAt(new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load live sitemap XML.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSitemap();
  }, [loadSitemap]);

  const publishedIndexableArticles = useMemo(
    () =>
      articles.filter(
        (a) => a.status === 'published' && a.slug?.trim() && !a.noIndex
      ),
    [articles]
  );

  const articlePaths = useMemo(() => {
    const set = new Set<string>();
    publishedIndexableArticles.forEach((a) => {
      set.add(getArticleUrl(a));
    });
    return set;
  }, [publishedIndexableArticles]);

  const { entries, parseError } = useMemo(() => {
    if (!rawXml) return { entries: [], parseError: null };
    return parseSitemapXml(rawXml, articlePaths);
  }, [rawXml, articlePaths]);

  const counts = useMemo(() => {
    let article = 0;
    let category = 0;
    let author = 0;
    let core = 0;
    let images = 0;
    entries.forEach((e) => {
      if (e.type === 'article') article += 1;
      else if (e.type === 'category') category += 1;
      else if (e.type === 'author') author += 1;
      else core += 1;
      if (e.imageLoc) images += 1;
    });
    return { article, category, author, core, images };
  }, [entries]);

  const verification = useMemo(() => {
    const livePaths = new Set(entries.map((e) => e.path));
    const missingArticles = publishedIndexableArticles.filter(
      (a) => !livePaths.has(getArticleUrl(a))
    );
    const hasDisclosureInSitemap = entries.some((e) =>
      e.path.toLowerCase().includes('affiliate-disclosure')
    );
    const hasDisclosureBlockedInRobots = /Disallow:\s*\/affiliate-disclosure/i.test(robotsTxt);
    return {
      missingArticles,
      hasDisclosureInSitemap,
      hasDisclosureBlockedInRobots,
    };
  }, [entries, publishedIndexableArticles, robotsTxt]);

  const filteredEntries = useMemo(() => {
    const q = query.trim().toLowerCase();
    return entries.filter((entry) => {
      if (typeFilter === 'images' && !entry.imageLoc) return false;
      if (typeFilter !== 'all' && typeFilter !== 'images' && entry.type !== typeFilter) {
        return false;
      }
      if (!q) return true;
      return (
        entry.loc.toLowerCase().includes(q) ||
        entry.imageTitle.toLowerCase().includes(q) ||
        entry.lastmod.toLowerCase().includes(q)
      );
    });
  }, [entries, typeFilter, query]);

  const handleCopyXml = async () => {
    if (!rawXml) return;
    try {
      await navigator.clipboard.writeText(rawXml);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard blocked in restricted browser contexts
    }
  };

  const handleDownloadXml = () => {
    if (!rawXml) return;
    const blob = new Blob([rawXml], { type: 'application/xml;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'sitemap.xml';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const xmlLineCount = rawXml ? rawXml.split('\n').length : 0;
  const xmlSizeKb = rawXml ? (new Blob([rawXml]).size / 1024).toFixed(1) : '0.0';

  return (
    <section
      id="sitemap-viewer"
      className="bg-white border border-[#EAE1D8] rounded-xl p-6 space-y-5"
    >
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="font-serif text-xl font-semibold text-[#34312F]">
            Live XML Sitemap Viewer
          </h2>
          <p className="text-xs text-[#7B736C] mt-0.5">
            Preview the exact live <span className="font-medium text-[#34312F]">/sitemap.xml</span>{' '}
            output and verify that newly published reviews and guides are indexed properly.
            {lastFetchedAt ? ` · Fetched ${lastFetchedAt}` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-full border border-[#DFD5CA] bg-[#FAF7F4] p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full font-medium cursor-pointer transition-colors ${
                viewMode === 'table'
                  ? 'bg-[#34312F] text-white'
                  : 'text-[#5E5751] hover:text-[#34312F]'
              }`}
            >
              <Table2 className="w-3.5 h-3.5" />
              <span>URLs ({entries.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('xml')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full font-medium cursor-pointer transition-colors ${
                viewMode === 'xml'
                  ? 'bg-[#34312F] text-white'
                  : 'text-[#5E5751] hover:text-[#34312F]'
              }`}
            >
              <Code2 className="w-3.5 h-3.5" />
              <span>Raw XML</span>
            </button>
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={() => void loadSitemap()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white border border-[#DFD5CA] text-xs font-medium text-[#34312F] hover:border-[#A56572] disabled:opacity-60 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{loading ? 'Refreshing…' : 'Refresh'}</span>
          </button>

          <button
            type="button"
            onClick={() => void handleCopyXml()}
            disabled={!rawXml}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white border border-[#DFD5CA] text-xs font-medium text-[#34312F] hover:border-[#8C715B] disabled:opacity-50 cursor-pointer"
          >
            {copied ? (
              <Check className="w-3.5 h-3.5 text-[#2D5F36]" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
            <span>{copied ? 'Copied' : 'Copy XML'}</span>
          </button>

          <button
            type="button"
            onClick={handleDownloadXml}
            disabled={!rawXml}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white border border-[#DFD5CA] text-xs font-medium text-[#34312F] hover:border-[#8C715B] disabled:opacity-50 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Download</span>
          </button>
        </div>
      </div>

      {/* Verification Status Banner */}
      {!loading && !error && !parseError && (
        <div
          className={`p-3.5 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs ${
            verification.missingArticles.length > 0 || verification.hasDisclosureInSitemap
              ? 'bg-[#FFFBF2] border-[#EAD7B1] text-[#6B4F1D]'
              : 'bg-[#F4F8F4] border-[#D4E4D4] text-[#2D5F36]'
          }`}
        >
          <div className="flex items-start gap-2">
            {verification.missingArticles.length > 0 || verification.hasDisclosureInSitemap ? (
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            ) : (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            )}
            <div>
              {verification.missingArticles.length === 0 && !verification.hasDisclosureInSitemap ? (
                <p className="font-medium">
                  All {publishedIndexableArticles.length} published reviews &amp; posts are listed in{' '}
                  sitemap.xml.
                </p>
              ) : (
                <p className="font-medium">
                  {verification.missingArticles.length > 0 && (
                    <>
                      {verification.missingArticles.length} newly published{' '}
                      {verification.missingArticles.length === 1 ? 'post is' : 'posts are'} waiting
                      to appear (sitemap cache refreshes every 60s):{' '}
                      {verification.missingArticles
                        .slice(0, 3)
                        .map((a) => a.title)
                        .join(', ')}
                      .
                    </>
                  )}
                  {verification.hasDisclosureInSitemap && (
                    <> Warning: /affiliate-disclosure was detected in sitemap.xml.</>
                  )}
                </p>
              )}
              <p className="text-[11px] opacity-90 mt-0.5">
                Affiliate Disclosure:{' '}
                {!verification.hasDisclosureInSitemap ? 'Excluded from sitemap.xml' : 'Included'}{' '}
                ·{' '}
                {verification.hasDisclosureBlockedInRobots
                  ? 'Disallowed in robots.txt'
                  : 'Check robots.txt'}
              </p>
            </div>
          </div>

          <span className="text-[11px] tabular-nums opacity-85 shrink-0">
            {xmlLineCount} lines · {xmlSizeKb} KB
          </span>
        </div>
      )}

      {(error || parseError) && (
        <div className="p-3.5 bg-[#FDF2F2] border border-[#F1D5D5] rounded-lg text-xs text-[#9E3535]">
          {error || parseError}
        </div>
      )}

      {/* Parsed Table View */}
      {viewMode === 'table' && !error && !parseError && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-sm">
              <Search className="w-3.5 h-3.5 text-[#8C715B] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search sitemap URLs or titles..."
                className="w-full pl-9 pr-3 py-2 bg-[#FAF7F4] border border-[#E5DBD1] rounded-lg text-xs text-[#34312F] focus:outline-none focus:border-[#A56572]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              {(
                [
                  { id: 'all', label: `All (${entries.length})` },
                  { id: 'article', label: `Reviews & Posts (${counts.article})` },
                  { id: 'category', label: `Categories (${counts.category})` },
                  { id: 'author', label: `Authors (${counts.author})` },
                  { id: 'core', label: `Core (${counts.core})` },
                  { id: 'images', label: `With Images (${counts.images})` },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setTypeFilter(opt.id)}
                  className={`px-3 py-1.5 rounded-full border font-medium cursor-pointer transition-colors ${
                    typeFilter === opt.id
                      ? 'bg-[#34312F] text-white border-[#34312F]'
                      : 'bg-[#FAF7F4] text-[#5E5751] border-[#E5DBD1] hover:border-[#C9A98F]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left min-w-[680px]">
              <thead>
                <tr className="border-b border-[#EFE8E1] text-[11px] uppercase tracking-wider text-[#7B736C]">
                  <th className="py-2.5 pr-4">URL</th>
                  <th className="py-2.5 pr-4">Type</th>
                  <th className="py-2.5 pr-4">Priority</th>
                  <th className="py-2.5 pr-4">Changefreq</th>
                  <th className="py-2.5 text-right">Last Modified</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F3ECE6]">
                {filteredEntries.map((entry) => (
                  <tr key={entry.loc} className="hover:bg-[#FAF7F4]/70">
                    <td className="py-2.5 pr-4 max-w-[360px]">
                      {isSafeHttpUrl(entry.loc) ? (
                        <a
                          href={entry.loc}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[#34312F] font-medium hover:text-[#A56572] hover:underline truncate max-w-[340px]"
                          title={entry.loc}
                        >
                          <span className="truncate">{entry.loc}</span>
                          <ExternalLink className="w-3 h-3 shrink-0 opacity-60" />
                        </a>
                      ) : (
                        <span className="text-[#34312F] font-medium truncate block">
                          {entry.loc}
                        </span>
                      )}
                      {entry.imageLoc && (
                        <p
                          className="inline-flex items-center gap-1 text-[10px] text-[#7B736C] mt-0.5 truncate max-w-[340px]"
                          title={entry.imageLoc}
                        >
                          <ImageIcon className="w-2.5 h-2.5 shrink-0" />
                          <span className="truncate">
                            {entry.imageTitle || entry.imageLoc}
                          </span>
                        </p>
                      )}
                    </td>
                    <td className="py-2.5 pr-4">
                      <span className="px-2 py-0.5 rounded-full bg-[#FAF7F4] border border-[#EAE1D8] text-[#5E5751] text-[10px] font-medium whitespace-nowrap">
                        {getTypeLabel(entry.type)}
                      </span>
                    </td>
                    <td className="py-2.5 pr-4 tabular-nums text-[#34312F]">
                      {entry.priority || '—'}
                    </td>
                    <td className="py-2.5 pr-4 text-[#6B645E]">
                      {entry.changefreq || '—'}
                    </td>
                    <td className="py-2.5 text-right tabular-nums text-[#6B645E]">
                      {entry.lastmod || '—'}
                    </td>
                  </tr>
                ))}
                {!loading && filteredEntries.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-[#7B736C]">
                      No sitemap entries match your current filter.
                    </td>
                  </tr>
                )}
                {loading && entries.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-[#7B736C]">
                      Loading live sitemap.xml…
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Raw XML Source View */}
      {viewMode === 'xml' && !error && !parseError && (
        <div className="rounded-xl border border-[#E5DBD1] bg-[#FAF7F4] overflow-hidden">
          <div className="px-4 py-2 border-b border-[#EAE1D8] flex items-center justify-between text-[11px] text-[#7B736C]">
            <span>application/xml · live /sitemap.xml output</span>
            <span className="tabular-nums">
              {xmlLineCount} lines · {xmlSizeKb} KB
            </span>
          </div>
          <pre className="p-4 text-[11px] leading-relaxed font-mono text-[#34312F] overflow-x-auto max-h-[460px] overflow-y-auto whitespace-pre">
            {loading && !rawXml ? 'Loading live sitemap.xml…' : rawXml}
          </pre>
        </div>
      )}
    </section>
  );
}
