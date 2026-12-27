import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Download,
  ExternalLink,
  FileCode2,
  ShieldCheck,
  Star,
  XCircle,
} from 'lucide-react';
import { validateArticleSchema } from '../../lib/seoAdvancedTools';
import type { Article, GlobalSettingsData, Product } from '../../types/cms';

interface SeoSchemaValidatorCardProps {
  articles: Article[];
  products: Product[];
  globalSettings: GlobalSettingsData;
}

interface CustomValidationIssue {
  severity: 'error' | 'warn';
  message: string;
}

function validateCustomJsonLd(raw: string): {
  validSyntax: boolean;
  types: string[];
  issues: CustomValidationIssue[];
} {
  const trimmed = raw
    .trim()
    .replace(/^<script[^>]*>/i, '')
    .replace(/<\/script>\s*$/i, '')
    .trim();

  if (!trimmed) {
    return { validSyntax: false, types: [], issues: [] };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch (err) {
    return {
      validSyntax: false,
      types: [],
      issues: [
        {
          severity: 'error',
          message: `Invalid JSON syntax: ${err instanceof Error ? err.message : 'parse error'}`,
        },
      ],
    };
  }

  const issues: CustomValidationIssue[] = [];
  const typesSet = new Set<string>();
  const root = parsed as Record<string, unknown>;

  if (!root || typeof root !== 'object') {
    return {
      validSyntax: false,
      types: [],
      issues: [{ severity: 'error', message: 'Root JSON-LD value must be an object or array.' }],
    };
  }

  if (!Array.isArray(parsed)) {
    const ctx = String(root['@context'] || '');
    if (!ctx.toLowerCase().includes('schema.org')) {
      issues.push({
        severity: 'error',
        message: 'Missing "@context": "https://schema.org".',
      });
    }
  }

  const walk = (node: unknown) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      node.forEach(walk);
      return;
    }
    const obj = node as Record<string, unknown>;
    const rawType = obj['@type'];
    const nodeTypes = Array.isArray(rawType)
      ? rawType.map(String)
      : rawType
      ? [String(rawType)]
      : [];

    for (const t of nodeTypes) typesSet.add(t);

    if (nodeTypes.includes('Product')) {
      if (!obj.name) {
        issues.push({ severity: 'error', message: 'Product node is missing required "name".' });
      }
      if (!obj.offers && !obj.review && !obj.aggregateRating) {
        issues.push({
          severity: 'error',
          message:
            'Product node must include at least one of "offers", "review", or "aggregateRating" (Google Search Console critical error).',
        });
      }
    }

    if (nodeTypes.includes('Review')) {
      if (!obj.author) {
        issues.push({ severity: 'warn', message: 'Review node is missing "author".' });
      }
      if (!obj.reviewRating) {
        issues.push({
          severity: 'warn',
          message: 'Review node is missing "reviewRating" (needed for star snippets).',
        });
      }
    }

    if (nodeTypes.includes('FAQPage') && !Array.isArray(obj.mainEntity)) {
      issues.push({ severity: 'error', message: 'FAQPage node is missing "mainEntity" array.' });
    }

    if (nodeTypes.includes('Article') || nodeTypes.includes('BlogPosting')) {
      if (!obj.headline) {
        issues.push({ severity: 'error', message: 'Article/BlogPosting is missing "headline".' });
      }
      if (!obj.image) {
        issues.push({ severity: 'warn', message: 'Article/BlogPosting is missing recommended "image".' });
      }
    }

    for (const val of Object.values(obj)) {
      if (val && typeof val === 'object') walk(val);
    }
  };

  walk(parsed);

  if (typesSet.size === 0) {
    issues.push({ severity: 'error', message: 'No "@type" properties found in JSON-LD.' });
  }

  return {
    validSyntax: true,
    types: [...typesSet],
    issues,
  };
}

export function SeoSchemaValidatorCard({
  articles,
  products,
  globalSettings,
}: SeoSchemaValidatorCardProps) {
  const published = useMemo(
    () => articles.filter((a) => a.status === 'published'),
    [articles]
  );
  const [selectedId, setSelectedId] = useState<string>(published[0]?.id || articles[0]?.id || '');
  const [mode, setMode] = useState<'page' | 'site-audit' | 'sandbox'>('page');
  const [copiedMode, setCopiedMode] = useState<'json' | 'script' | null>(null);
  const [customJson, setCustomJson] = useState('');
  const [robotsText, setRobotsText] = useState('');
  const [loadingRobots, setLoadingRobots] = useState(false);

  const selectedArticle = useMemo(
    () => articles.find((a) => a.id === selectedId) || published[0] || articles[0] || null,
    [articles, published, selectedId]
  );

  const linkedProduct = useMemo(() => {
    if (!selectedArticle) return undefined;
    return products.find(
      (p) => p.id === selectedArticle.productId || p.relatedArticleSlug === selectedArticle.slug
    );
  }, [products, selectedArticle]);

  const result = useMemo(() => {
    if (!selectedArticle) return null;
    return validateArticleSchema(selectedArticle, linkedProduct, globalSettings);
  }, [selectedArticle, linkedProduct, globalSettings]);

  const siteAuditRows = useMemo(() => {
    return published.map((art) => {
      const prod = products.find(
        (p) => p.id === art.productId || p.relatedArticleSlug === art.slug
      );
      return {
        article: art,
        validation: validateArticleSchema(art, prod, globalSettings),
      };
    });
  }, [published, products, globalSettings]);

  const siteStats = useMemo(() => {
    const fails = siteAuditRows.filter((r) => r.validation.failCount > 0).length;
    const warns = siteAuditRows.filter(
      (r) => r.validation.failCount === 0 && r.validation.warnCount > 0
    ).length;
    const clean = siteAuditRows.length - fails - warns;
    const productNodes = siteAuditRows.filter((r) =>
      r.validation.schemaTypes.includes('Product')
    ).length;
    return { total: siteAuditRows.length, clean, warns, fails, productNodes };
  }, [siteAuditRows]);

  const jsonPretty = useMemo(
    () => (result ? JSON.stringify(result.jsonLd, null, 2) : ''),
    [result]
  );

  const customValidation = useMemo(() => validateCustomJsonLd(customJson), [customJson]);

  useEffect(() => {
    let active = true;
    setLoadingRobots(true);
    fetch('/robots.txt')
      .then((r) => (r.ok ? r.text() : ''))
      .then((txt) => {
        if (active) setRobotsText(txt);
      })
      .catch(() => {
        if (active) setRobotsText('');
      })
      .finally(() => {
        if (active) setLoadingRobots(false);
      });
    return () => {
      active = false;
    };
  }, [globalSettings.robotsAllowIndexing]);

  const copyPayload = async (kind: 'json' | 'script') => {
    if (!jsonPretty) return;
    const text =
      kind === 'script'
        ? `<script type="application/ld+json">\n${jsonPretty}\n</script>`
        : jsonPretty;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedMode(kind);
      setTimeout(() => setCopiedMode(null), 1800);
    } catch {
      setCopiedMode(null);
    }
  };

  const downloadJsonLd = () => {
    if (!jsonPretty || !selectedArticle) return;
    const blob = new Blob([jsonPretty], { type: 'application/ld+json;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${selectedArticle.slug || 'schema'}-jsonld.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const ratingValue = Number(selectedArticle?.productRating || linkedProduct?.rating || 0);
  const hasProductSchema = result?.schemaTypes.includes('Product') || false;

  return (
    <div className="space-y-6">
      {/* Main Card */}
      <section className="bg-white border border-[#EAE1D8] rounded-xl p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-[#A56572]" />
              <h2 className="font-serif text-xl font-semibold text-[#34312F]">
                JSON-LD Schema Validator &amp; Preview
              </h2>
            </div>
            <p className="text-xs text-[#7B736C] mt-0.5">
              Validate live structured data across your posts, preview Google rich snippets, and test custom JSON-LD markup.
            </p>
          </div>

          <div className="inline-flex items-center rounded-lg border border-[#DFD5CA] bg-[#FAF7F4] p-0.5 shrink-0 self-start">
            <button
              type="button"
              onClick={() => setMode('page')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                mode === 'page'
                  ? 'bg-white text-[#34312F] shadow-xs'
                  : 'text-[#6B645E] hover:text-[#34312F]'
              }`}
            >
              Page Inspector
            </button>
            <button
              type="button"
              onClick={() => setMode('site-audit')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                mode === 'site-audit'
                  ? 'bg-white text-[#34312F] shadow-xs'
                  : 'text-[#6B645E] hover:text-[#34312F]'
              }`}
            >
              Site Audit ({siteStats.total})
            </button>
            <button
              type="button"
              onClick={() => setMode('sandbox')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                mode === 'sandbox'
                  ? 'bg-white text-[#34312F] shadow-xs'
                  : 'text-[#6B645E] hover:text-[#34312F]'
              }`}
            >
              Custom Test
            </button>
          </div>
        </div>

        {/* MODE 1: Single Page Inspector & Visual Rich Result Preview */}
        {mode === 'page' && (
          <div className="space-y-5">
            <div className="flex flex-col sm:flex-row gap-3">
              <select
                value={selectedArticle?.id || ''}
                onChange={(e) => setSelectedId(e.target.value)}
                aria-label="Select article to inspect schema"
                className="flex-1 px-3.5 py-2 bg-[#FAF7F4] border border-[#DFD5CA] rounded-lg text-xs text-[#34312F]"
              >
                {articles.map((art) => (
                  <option key={art.id} value={art.id}>
                    [{art.status}] {art.title}
                  </option>
                ))}
              </select>
              {result && (
                <a
                  href={`https://search.google.com/test/rich-results?url=${encodeURIComponent(result.canonicalUrl)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 border border-[#DFD5CA] rounded-lg text-xs font-medium text-[#34312F] hover:bg-[#FAF7F4] shrink-0"
                >
                  <span>Test on Google</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
            </div>

            {result && selectedArticle && (
              <>
                {/* Visual Rich Result Snippet Preview */}
                <div className="rounded-xl border border-[#E5E7EB] bg-[#FAFAFA] p-5 space-y-2.5">
                  <p className="text-[10px] uppercase tracking-wider font-semibold text-[#7B736C]">
                    Google Rich Result Preview
                  </p>
                  <div className="bg-white border border-[#E5E7EB] rounded-lg p-4 space-y-1.5 max-w-2xl">
                    <p className="text-[11px] text-[#4D5156] truncate">
                      https://softlifepicks.com
                      {selectedArticle.categorySlug ? ` › ${selectedArticle.categorySlug}` : ''}
                      {selectedArticle.subcategorySlug ? ` › ${selectedArticle.subcategorySlug}` : ''}
                    </p>
                    <p className="text-[18px] leading-snug text-[#1A0DAB] font-normal line-clamp-1">
                      {selectedArticle.seoTitle || selectedArticle.title}
                    </p>
                    {hasProductSchema && ratingValue > 0 && (
                      <div className="flex items-center gap-1.5 text-xs text-[#4D5156]">
                        <div className="flex items-center text-[#E37400]">
                          {[1, 2, 3, 4, 5].map((star) => (
                            <Star
                              key={star}
                              className={`w-3.5 h-3.5 ${
                                star <= Math.round(ratingValue) ? 'fill-current' : 'text-[#DADCE0]'
                              }`}
                            />
                          ))}
                        </div>
                        <span>Rating: {ratingValue.toFixed(1)}/5</span>
                        <span>· Editorial Review</span>
                      </div>
                    )}
                    <p className="text-xs leading-relaxed text-[#4D5156] line-clamp-2">
                      {selectedArticle.metaDescription || selectedArticle.shortDescription}
                    </p>
                    {(selectedArticle.faqs || []).length > 0 && (
                      <div className="pt-2 mt-2 border-t border-[#EFE8E1] space-y-1">
                        {(selectedArticle.faqs || []).slice(0, 2).map((faq, i) => (
                          <p key={i} className="text-[11px] text-[#3C4043] truncate">
                            <strong className="font-medium">Q:</strong> {faq.question}
                          </p>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* Schema Type Chips */}
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="text-[#7B736C]">Detected schema types:</span>
                  {result.schemaTypes.map((t, idx) => (
                    <span
                      key={`${t}-${idx}`}
                      className="px-2 py-0.5 rounded-md bg-[#FAF7F4] border border-[#EAE1D8] font-mono text-[11px] text-[#34312F]"
                    >
                      {t}
                    </span>
                  ))}
                </div>

                {/* Validation Checks */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {result.checks.map((check) => (
                    <div
                      key={check.label}
                      className={`rounded-xl border p-3.5 flex items-start gap-2.5 ${
                        check.status === 'pass'
                          ? 'bg-[#F4F8F4] border-[#D4E4D4]'
                          : check.status === 'warn'
                          ? 'bg-[#FFFBF2] border-[#EAD7B1]'
                          : 'bg-[#FDF2F2] border-[#F1D5D5]'
                      }`}
                    >
                      {check.status === 'pass' ? (
                        <CheckCircle2 className="w-4 h-4 text-[#2D5F36] shrink-0 mt-0.5" />
                      ) : check.status === 'warn' ? (
                        <AlertTriangle className="w-4 h-4 text-[#6B4F1D] shrink-0 mt-0.5" />
                      ) : (
                        <XCircle className="w-4 h-4 text-[#9E3535] shrink-0 mt-0.5" />
                      )}
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[#34312F]">{check.label}</p>
                        <p className="text-[11px] text-[#5E5751] mt-0.5">{check.detail}</p>
                      </div>
                    </div>
                  ))}
                </div>

                {/* JSON-LD Code Viewer */}
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#5E5751]">
                      <Code2 className="w-3.5 h-3.5 text-[#A56572]" />
                      <span>Generated JSON-LD Payload</span>
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => copyPayload('json')}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-[#DFD5CA] rounded-lg text-xs text-[#34312F] hover:bg-[#FAF7F4] cursor-pointer"
                      >
                        {copiedMode === 'json' ? (
                          <Check className="w-3.5 h-3.5 text-[#2D5F36]" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        <span>{copiedMode === 'json' ? 'Copied JSON' : 'Copy JSON'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => copyPayload('script')}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-[#DFD5CA] rounded-lg text-xs text-[#34312F] hover:bg-[#FAF7F4] cursor-pointer"
                      >
                        {copiedMode === 'script' ? (
                          <Check className="w-3.5 h-3.5 text-[#2D5F36]" />
                        ) : (
                          <Code2 className="w-3.5 h-3.5" />
                        )}
                        <span>{copiedMode === 'script' ? 'Copied Tag' : 'Copy Script Tag'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={downloadJsonLd}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-[#DFD5CA] rounded-lg text-xs text-[#34312F] hover:bg-[#FAF7F4] cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Download</span>
                      </button>
                    </div>
                  </div>
                  <pre className="max-h-80 overflow-auto rounded-xl bg-[#262220] text-[#F5EFE9] p-4 text-[11px] leading-relaxed font-mono">
                    {jsonPretty}
                  </pre>
                </div>
              </>
            )}
          </div>
        )}

        {/* MODE 2: Site-Wide Schema Audit */}
        {mode === 'site-audit' && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="rounded-xl bg-[#F4F8F4] border border-[#D4E4D4] p-4">
                <p className="text-[10px] uppercase tracking-wider text-[#4C6B50]">Clean Pages</p>
                <p className="font-serif text-2xl font-semibold text-[#2D5F36] tabular-nums mt-0.5">
                  {siteStats.clean}
                </p>
              </div>
              <div className="rounded-xl bg-[#FFFBF2] border border-[#EAD7B1] p-4">
                <p className="text-[10px] uppercase tracking-wider text-[#6B4F1D]">Warnings</p>
                <p className="font-serif text-2xl font-semibold text-[#6B4F1D] tabular-nums mt-0.5">
                  {siteStats.warns}
                </p>
              </div>
              <div className="rounded-xl bg-[#FDF2F2] border border-[#F1D5D5] p-4">
                <p className="text-[10px] uppercase tracking-wider text-[#9E3535]">Critical Errors</p>
                <p className="font-serif text-2xl font-semibold text-[#9E3535] tabular-nums mt-0.5">
                  {siteStats.fails}
                </p>
              </div>
              <div className="rounded-xl bg-[#FAF7F4] border border-[#EAE1D8] p-4">
                <p className="text-[10px] uppercase tracking-wider text-[#7B736C]">Product Snippets</p>
                <p className="font-serif text-2xl font-semibold text-[#34312F] tabular-nums mt-0.5">
                  {siteStats.productNodes}
                </p>
              </div>
            </div>

            <div className="border border-[#EAE1D8] rounded-xl overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-[#FAF7F4] border-b border-[#EAE1D8] uppercase tracking-wider text-[#7B736C]">
                  <tr>
                    <th className="text-left px-4 py-2.5 font-medium">Published Post</th>
                    <th className="text-left px-3 py-2.5 font-medium">Schema Types</th>
                    <th className="text-left px-3 py-2.5 font-medium">Status</th>
                    <th className="text-right px-4 py-2.5 font-medium">Inspect</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F3ECE6]">
                  {siteAuditRows.map(({ article, validation }) => (
                    <tr key={article.id} className="hover:bg-[#FAF7F4]/60">
                      <td className="px-4 py-2.5 font-medium text-[#34312F] max-w-xs truncate">
                        {article.title}
                      </td>
                      <td className="px-3 py-2.5 text-[#5E5751]">
                        {validation.schemaTypes
                          .filter((t) => t !== 'Organization')
                          .join(', ')}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        {validation.failCount > 0 ? (
                          <span className="text-[#9E3535] font-semibold">
                            {validation.failCount} error(s)
                          </span>
                        ) : validation.warnCount > 0 ? (
                          <span className="text-[#6B4F1D] font-medium">
                            {validation.warnCount} warning(s)
                          </span>
                        ) : (
                          <span className="text-[#2D5F36] font-medium">Passing</span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedId(article.id);
                            setMode('page');
                          }}
                          className="text-[#A56572] font-medium hover:underline cursor-pointer"
                        >
                          View
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* MODE 3: Custom JSON-LD Paste & Validate Sandbox */}
        {mode === 'sandbox' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-[#6B645E]">
                Paste any raw JSON-LD or full <code className="font-mono text-[11px]">&lt;script type=&quot;application/ld+json&quot;&gt;</code> block to verify syntax and Google snippet rules.
              </p>
              {jsonPretty && (
                <button
                  type="button"
                  onClick={() => setCustomJson(jsonPretty)}
                  className="text-xs font-medium text-[#8C6A50] hover:underline cursor-pointer"
                >
                  Load current article JSON-LD
                </button>
              )}
            </div>

            <textarea
              rows={9}
              value={customJson}
              onChange={(e) => setCustomJson(e.target.value)}
              placeholder={`{\n  "@context": "https://schema.org",\n  "@type": "Product",\n  "name": "Example Product"\n}`}
              className="w-full rounded-xl bg-[#262220] text-[#F5EFE9] p-4 text-xs font-mono leading-relaxed focus:outline-none focus:ring-2 focus:ring-[#A56572]"
            />

            {customJson.trim() && (
              <div className="space-y-2.5">
                <div
                  className={`rounded-xl border p-3.5 flex items-center gap-2 text-xs font-medium ${
                    customValidation.validSyntax &&
                    !customValidation.issues.some((i) => i.severity === 'error')
                      ? 'bg-[#F4F8F4] border-[#D4E4D4] text-[#2D5F36]'
                      : 'bg-[#FDF2F2] border-[#F1D5D5] text-[#9E3535]'
                  }`}
                >
                  {customValidation.validSyntax &&
                  !customValidation.issues.some((i) => i.severity === 'error') ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                  ) : (
                    <XCircle className="w-4 h-4 shrink-0" />
                  )}
                  <span>
                    {customValidation.validSyntax
                      ? `Valid JSON syntax · Detected types: ${
                          customValidation.types.join(', ') || 'None'
                        }`
                      : 'Syntax error detected — fix the JSON below.'}
                  </span>
                </div>

                {customValidation.issues.map((issue, i) => (
                  <div
                    key={i}
                    className={`rounded-lg border px-3.5 py-2.5 text-xs flex items-start gap-2 ${
                      issue.severity === 'error'
                        ? 'bg-[#FDF2F2] border-[#F1D5D5] text-[#9E3535]'
                        : 'bg-[#FFFBF2] border-[#EAD7B1] text-[#6B4F1D]'
                    }`}
                  >
                    {issue.severity === 'error' ? (
                      <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    )}
                    <span>{issue.message}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Robots.txt Inspector */}
      <section className="bg-white border border-[#EAE1D8] rounded-xl p-6 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <FileCode2 className="w-4 h-4 text-[#A56572]" />
            <h3 className="font-serif text-lg font-semibold text-[#34312F]">
              Live robots.txt Inspector
            </h3>
          </div>
          <a
            href="/robots.txt"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-xs font-medium text-[#8C6A50] hover:underline"
          >
            <span>Open raw</span>
            <ExternalLink className="w-3 h-3" />
          </a>
        </div>
        <pre className="rounded-xl bg-[#FAF7F4] border border-[#EAE1D8] p-4 text-xs font-mono text-[#34312F] overflow-x-auto">
          {loadingRobots ? 'Loading robots.txt...' : robotsText || 'Unable to load robots.txt.'}
        </pre>
      </section>
    </div>
  );
}
