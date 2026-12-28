import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Code2,
  FileSearch,
  Globe,
  RefreshCw,
  Target,
} from 'lucide-react';
import { validateArticleSchema } from '../../lib/seoAdvancedTools';
import { analyzeKeywordDensity } from '../../lib/seoKeywordDensity';
import type { Article, Category, GlobalSettingsData, Product, PublicAuthor } from '../../types/cms';
import type { SeoHealthSnapshot } from '../../lib/seoDropAlerts';
import { validateArticleMeta } from './SeoMetaValidatorCard';

type TargetSeoTab = 'meta-validator' | 'schema' | 'keywords' | 'overview';

interface SeoOverallHealthGaugeCardProps {
  globalSettings: GlobalSettingsData;
  articles: Article[];
  categories?: Category[];
  products?: Product[];
  authors?: PublicAuthor[];
  healthAlertThreshold?: number;
  healthAlertEnabled?: boolean;
  onHealthSnapshotChange?: (snapshot: SeoHealthSnapshot) => void;
  onJumpToAlerts?: () => void;
  onNavigateTab: (tab: TargetSeoTab) => void;
  onJumpToDensity?: () => void;
}

interface PillarResult {
  id: 'keywords' | 'sitemap' | 'meta' | 'schema';
  label: string;
  score: number; // 0-100
  statusLabel: string;
  summary: string;
  detail: string;
  icon: React.ComponentType<{ className?: string }>;
  actionLabel: string;
  onAction: () => void;
}

type SitemapProbeState = 'checking' | 'ok' | 'html-error' | 'offline';

function getGrade(score: number): { grade: string; label: string; color: string; bg: string; border: string } {
  if (score >= 90) {
    return {
      grade: score >= 96 ? 'A+' : 'A',
      label: 'Excellent Health',
      color: '#2D5F36',
      bg: '#F4F8F4',
      border: '#D4E4D4',
    };
  }
  if (score >= 80) {
    return {
      grade: 'A-',
      label: 'Strong Health',
      color: '#2D5F36',
      bg: '#F4F8F4',
      border: '#D4E4D4',
    };
  }
  if (score >= 70) {
    return {
      grade: 'B',
      label: 'Good — Minor Gaps',
      color: '#B38746',
      bg: '#FFFBF2',
      border: '#EAD7B1',
    };
  }
  if (score >= 55) {
    return {
      grade: 'C',
      label: 'Needs Optimization',
      color: '#A56572',
      bg: '#F6EDF0',
      border: '#E4CBD3',
    };
  }
  return {
    grade: score >= 40 ? 'D' : 'F',
    label: 'Action Required',
    color: '#9E3535',
    bg: '#FDF2F2',
    border: '#F1D5D5',
  };
}

function getBarColor(score: number): string {
  if (score >= 80) return '#2D5F36';
  if (score >= 65) return '#B38746';
  if (score >= 45) return '#A56572';
  return '#9E3535';
}

export function SeoOverallHealthGaugeCard({
  globalSettings,
  articles,
  categories = [],
  products = [],
  authors = [],
  healthAlertThreshold = 85,
  healthAlertEnabled = true,
  onHealthSnapshotChange,
  onJumpToAlerts,
  onNavigateTab,
  onJumpToDensity,
}: SeoOverallHealthGaugeCardProps) {
  const [sitemapProbe, setSitemapProbe] = useState<SitemapProbeState>('checking');
  const [probeNonce, setProbeNonce] = useState(0);

  // Live non-blocking probe verifying /sitemap.xml actually returns XML (not an HTML SPA fallback)
  useEffect(() => {
    let cancelled = false;
    setSitemapProbe('checking');
    fetch('/sitemap.xml', { method: 'GET', cache: 'no-store' })
      .then(async (resp) => {
        if (cancelled) return;
        const ct = (resp.headers.get('content-type') || '').toLowerCase();
        const body = await resp.text();
        const looksXml =
          ct.includes('xml') || body.trimStart().startsWith('<?xml') || body.includes('<urlset');
        const looksHtml = ct.includes('text/html') || /^\s*<!doctype html/i.test(body);
        if (resp.ok && looksXml && !looksHtml) {
          setSitemapProbe('ok');
        } else {
          setSitemapProbe('html-error');
        }
      })
      .catch(() => {
        if (!cancelled) setSitemapProbe('offline');
      });
    return () => {
      cancelled = true;
    };
  }, [probeNonce]);

  const published = useMemo(
    () => articles.filter((a) => a.status === 'published'),
    [articles]
  );

  // 1. Keyword Density Pillar
  const keywordPillar = useMemo(() => {
    const reviewReport = analyzeKeywordDensity(articles, { reviewsOnly: true });
    const report =
      reviewReport.rows.length > 0
        ? reviewReport
        : analyzeKeywordDensity(articles, { reviewsOnly: false });
    const scopeLabel = reviewReport.rows.length > 0 ? 'reviews' : 'posts';

    const score = report.rows.length > 0 ? report.avgDensityScore : 0;
    return {
      score,
      summary: `${report.optimalCount}/${report.rows.length} ${scopeLabel} optimal`,
      detail: `Avg. density ${report.avgDensity.toFixed(2)}% (ideal 0.8–2.5%)`,
      statusLabel: score >= 80 ? 'Optimal' : score >= 60 ? 'Fair' : 'Needs work',
    };
  }, [articles]);

  // 2. Sitemaps Pillar
  const sitemapPillar = useMemo(() => {
    const indexablePosts = published.filter((a) => !a.noIndex && Boolean(a.slug?.trim()));
    const validSlugRatio =
      published.length > 0 ? indexablePosts.length / published.length : 1;
    const estTotalUrls =
      8 + indexablePosts.length + categories.filter((c) => c.slug).length + authors.length;

    let score = 0;
    if (globalSettings.robotsAllowIndexing) score += 35;
    score += Math.round(validSlugRatio * 25);
    if (indexablePosts.length > 0) score += 10;
    if (sitemapProbe === 'ok') score += 30;
    else if (sitemapProbe === 'checking' || sitemapProbe === 'offline') score += 15;
    // 'html-error' gets 0 out of 30

    score = Math.max(0, Math.min(100, score));

    let summary = `${estTotalUrls} URLs ready`;
    let detail = globalSettings.robotsAllowIndexing
      ? sitemapProbe === 'ok'
        ? 'sitemap.xml serving valid XML'
        : sitemapProbe === 'html-error'
        ? 'sitemap.xml returned HTML — rebuild'
        : 'Checking live XML response...'
      : 'Indexing paused in robots settings';

    if (sitemapProbe === 'html-error') {
      summary = 'XML format error';
    }

    return {
      score,
      summary,
      detail,
      statusLabel:
        sitemapProbe === 'html-error'
          ? 'Error'
          : score >= 80
          ? 'Healthy'
          : score >= 60
          ? 'Fair'
          : 'Needs work',
    };
  }, [published, categories, authors.length, globalSettings.robotsAllowIndexing, sitemapProbe]);

  // 3. Meta Tags Pillar
  const metaPillar = useMemo(() => {
    if (published.length === 0) {
      return {
        score: 0,
        summary: 'No published posts',
        detail: 'Publish content to score meta tags',
        statusLabel: 'Pending',
      };
    }

    const descCounts = new Map<string, number>();
    for (const art of published) {
      const d = (art.metaDescription || '').trim().toLowerCase();
      if (d) descCounts.set(d, (descCounts.get(d) || 0) + 1);
    }
    const dups = new Set([...descCounts.entries()].filter(([, c]) => c > 1).map(([k]) => k));

    let passingMeta = 0;
    let goodTitles = 0;
    let missingDesc = 0;
    for (const art of published) {
      const res = validateArticleMeta(art, dups);
      if (res.isPassing) passingMeta += 1;
      if (res.lengthStatus === 'missing') missingDesc += 1;
      const tLen = (art.seoTitle || art.title || '').trim().length;
      if (tLen >= 25 && tLen <= 65) goodTitles += 1;
    }

    const metaRatio = passingMeta / published.length;
    const titleRatio = goodTitles / published.length;
    const dupPenalty = Math.min(20, dups.size * 5);
    const score = Math.max(0, Math.min(100, Math.round(metaRatio * 65 + titleRatio * 35 - dupPenalty)));

    return {
      score,
      summary: `${passingMeta}/${published.length} passing meta`,
      detail:
        missingDesc > 0
          ? `${missingDesc} missing · ${dups.size} duplicate(s)`
          : `${goodTitles}/${published.length} ideal SEO titles`,
      statusLabel: score >= 80 ? 'Strong' : score >= 60 ? 'Fair' : 'Needs work',
    };
  }, [published]);

  // 4. Schema Validation Pillar
  const schemaPillar = useMemo(() => {
    if (published.length === 0) {
      return {
        score: 0,
        summary: 'No published posts',
        detail: 'Publish content to validate JSON-LD',
        statusLabel: 'Pending',
      };
    }

    const productById = new Map(products.map((p) => [p.id, p]));
    let totalChecks = 0;
    let passChecks = 0;
    let errorArticles = 0;

    for (const art of published) {
      const res = validateArticleSchema(
        art,
        art.productId ? productById.get(art.productId) : undefined,
        globalSettings
      );
      totalChecks += res.checks.length;
      passChecks += res.passCount;
      if (res.failCount > 0) errorArticles += 1;
    }

    const checkRatio = totalChecks > 0 ? passChecks / totalChecks : 0;
    const failPenalty = Math.min(35, errorArticles * 8);
    const score = Math.max(0, Math.min(100, Math.round(checkRatio * 100 - failPenalty)));

    return {
      score,
      summary:
        errorArticles === 0
          ? `${published.length}/${published.length} valid JSON-LD`
          : `${errorArticles} post(s) with schema error`,
      detail: `${Math.round(checkRatio * 100)}% schema checks passing`,
      statusLabel: errorArticles > 0 ? 'Fix Errors' : score >= 80 ? 'Valid' : 'Fair',
    };
  }, [published, products, globalSettings]);

  const pillars: PillarResult[] = useMemo(
    () => [
      {
        id: 'keywords',
        label: 'Keyword Density',
        score: keywordPillar.score,
        statusLabel: keywordPillar.statusLabel,
        summary: keywordPillar.summary,
        detail: keywordPillar.detail,
        icon: Target,
        actionLabel: 'Inspect Density',
        onAction: () => {
          if (onJumpToDensity) onJumpToDensity();
          else onNavigateTab('keywords');
        },
      },
      {
        id: 'sitemap',
        label: 'Sitemaps & Indexing',
        score: sitemapPillar.score,
        statusLabel: sitemapPillar.statusLabel,
        summary: sitemapPillar.summary,
        detail: sitemapPillar.detail,
        icon: Globe,
        actionLabel: 'Open Sitemap Tool',
        onAction: () => onNavigateTab('schema'),
      },
      {
        id: 'meta',
        label: 'Meta Tags',
        score: metaPillar.score,
        statusLabel: metaPillar.statusLabel,
        summary: metaPillar.summary,
        detail: metaPillar.detail,
        icon: FileSearch,
        actionLabel: 'Validate Meta',
        onAction: () => onNavigateTab('meta-validator'),
      },
      {
        id: 'schema',
        label: 'Schema Validation',
        score: schemaPillar.score,
        statusLabel: schemaPillar.statusLabel,
        summary: schemaPillar.summary,
        detail: schemaPillar.detail,
        icon: Code2,
        actionLabel: 'Validate Schema',
        onAction: () => onNavigateTab('schema'),
      },
    ],
    [keywordPillar, sitemapPillar, metaPillar, schemaPillar, onNavigateTab, onJumpToDensity]
  );

  const overallScore = useMemo(() => {
    if (pillars.length === 0) return 0;
    return Math.round(pillars.reduce((acc, p) => acc + p.score, 0) / pillars.length);
  }, [pillars]);

  const gradeInfo = getGrade(overallScore);

  const lowestPillar = useMemo(() => {
    return [...pillars].sort((a, b) => a.score - b.score)[0];
  }, [pillars]);

  const lastEmittedSnapshotKeyRef = useRef<string>('');

  const healthSnapshotPayload = useMemo<SeoHealthSnapshot>(
    () => ({
      overallScore,
      pillars: [
        {
          label: 'Keyword Density',
          score: keywordPillar.score,
          summary: keywordPillar.summary,
          detail: keywordPillar.detail,
        },
        {
          label: 'Sitemaps & Indexing',
          score: sitemapPillar.score,
          summary: sitemapPillar.summary,
          detail: sitemapPillar.detail,
        },
        {
          label: 'Meta Tags',
          score: metaPillar.score,
          summary: metaPillar.summary,
          detail: metaPillar.detail,
        },
        {
          label: 'Schema Validation',
          score: schemaPillar.score,
          summary: schemaPillar.summary,
          detail: schemaPillar.detail,
        },
      ],
      lowestPillar: lowestPillar
        ? {
            label: lowestPillar.label,
            score: lowestPillar.score,
            summary: lowestPillar.summary,
            detail: lowestPillar.detail,
          }
        : null,
      isReady: sitemapProbe !== 'checking',
    }),
    [overallScore, keywordPillar, sitemapPillar, metaPillar, schemaPillar, lowestPillar, sitemapProbe]
  );

  const healthSnapshotKey = useMemo(
    () => JSON.stringify(healthSnapshotPayload),
    [healthSnapshotPayload]
  );

  useEffect(() => {
    if (!onHealthSnapshotChange) return;
    if (lastEmittedSnapshotKeyRef.current === healthSnapshotKey) return;
    lastEmittedSnapshotKeyRef.current = healthSnapshotKey;
    onHealthSnapshotChange(healthSnapshotPayload);
  }, [onHealthSnapshotChange, healthSnapshotKey, healthSnapshotPayload]);

  const isBelowThreshold = overallScore < healthAlertThreshold;

  // SVG semicircular arc math (radius = 86, circumference of half-circle = PI * r)
  const radius = 86;
  const semiCircumference = Math.PI * radius;
  const dashOffset = semiCircumference * (1 - Math.max(0, Math.min(100, overallScore)) / 100);

  return (
    <section className="bg-white border border-[#EAE1D8] rounded-xl p-6 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="font-serif text-xl font-semibold text-[#34312F]">
            Overall SEO Health Score
          </h2>
          <p className="text-xs text-[#7B736C] mt-0.5">
            Automated composite score weighting keyword density, sitemaps, meta tags, and JSON-LD schema validation equally (25% each).
          </p>
        </div>
        <button
          type="button"
          onClick={() => setProbeNonce((n) => n + 1)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-[#DFD5CA] hover:bg-[#FAF7F4] rounded-lg text-xs font-medium text-[#34312F] cursor-pointer shrink-0 self-start sm:self-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${sitemapProbe === 'checking' ? 'animate-spin' : ''}`} />
          <span>Recheck Live Sitemap</span>
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
        {/* Left: SVG Semi-Circular Gauge */}
        <div className="lg:col-span-4 flex flex-col items-center justify-center bg-[#FAF7F4]/70 border border-[#EAE1D8] rounded-xl py-5 px-4">
          <div className="relative w-[220px] h-[126px]">
            <svg viewBox="0 0 220 126" className="w-full h-full overflow-visible" role="img" aria-label={`Overall SEO health score ${overallScore} out of 100`}>
              {/* Background Track */}
              <path
                d="M 24 112 A 86 86 0 0 1 196 112"
                fill="none"
                stroke="#EAE1D8"
                strokeWidth="16"
                strokeLinecap="round"
              />
              {/* Active Score Arc */}
              <path
                d="M 24 112 A 86 86 0 0 1 196 112"
                fill="none"
                stroke={gradeInfo.color}
                strokeWidth="16"
                strokeLinecap="round"
                strokeDasharray={semiCircumference}
                strokeDashoffset={dashOffset}
                style={{ transition: 'stroke-dashoffset 600ms ease, stroke 300ms ease' }}
              />
            </svg>

            <div className="absolute inset-x-0 bottom-1 flex flex-col items-center">
              <span className="font-serif text-4xl font-semibold text-[#34312F] leading-none tabular-nums">
                {overallScore}
              </span>
              <span className="text-[11px] text-[#7B736C] mt-1 tabular-nums">out of 100</span>
            </div>
          </div>

          <div
            className="mt-3 px-3 py-1 rounded-lg border text-xs font-semibold flex items-center gap-1.5"
            style={{
              backgroundColor: gradeInfo.bg,
              borderColor: gradeInfo.border,
              color: gradeInfo.color,
            }}
          >
            <span>Grade {gradeInfo.grade}</span>
            <span aria-hidden="true">·</span>
            <span className="font-medium">{gradeInfo.label}</span>
          </div>
          <p className="text-[11px] text-[#8A8078] mt-2 text-center">
            Evaluated across {published.length} published post{published.length === 1 ? '' : 's'}
          </p>
          <button
            type="button"
            onClick={() => {
              if (onJumpToAlerts) onJumpToAlerts();
            }}
            className={`mt-2 px-2.5 py-1 rounded-md border text-[10px] font-semibold transition-opacity hover:opacity-85 ${
              onJumpToAlerts ? 'cursor-pointer' : 'cursor-default'
            } ${
              isBelowThreshold
                ? 'bg-[#FDF2F2] border-[#F1D5D5] text-[#9E3535]'
                : 'bg-[#F4F8F4] border-[#D4E4D4] text-[#2D5F36]'
            }`}
          >
            {isBelowThreshold
              ? `Below ${healthAlertThreshold} Threshold${healthAlertEnabled ? ' · Alert Active' : ''}`
              : `Above ${healthAlertThreshold} Threshold${healthAlertEnabled ? ' · Monitoring On' : ''}`}
          </button>
        </div>

        {/* Right: 4 Pillar Breakdown Cards */}
        <div className="lg:col-span-8 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          {pillars.map((pillar) => {
            const Icon = pillar.icon;
            const barColor = getBarColor(pillar.score);
            return (
              <div
                key={pillar.id}
                className="bg-[#FAF7F4]/60 border border-[#EAE1D8] rounded-xl p-4 flex flex-col justify-between gap-3"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-[#34312F]">
                      <Icon className="w-4 h-4 text-[#A56572]" />
                      <span className="text-xs font-semibold">{pillar.label}</span>
                    </div>
                    <span
                      className="text-sm font-semibold tabular-nums"
                      style={{ color: barColor }}
                    >
                      {pillar.score}/100
                    </span>
                  </div>

                  {/* Horizontal Meter */}
                  <div className="h-2 w-full rounded-full bg-[#EAE1D8] overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-500"
                      style={{ width: `${pillar.score}%`, backgroundColor: barColor }}
                    />
                  </div>

                  <div>
                    <p className="text-xs font-medium text-[#34312F]">{pillar.summary}</p>
                    <p className="text-[11px] text-[#7B736C] mt-0.5">{pillar.detail}</p>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-1 border-t border-[#EAE1D8]/80">
                  <span className="text-[11px] font-medium" style={{ color: barColor }}>
                    {pillar.statusLabel}
                  </span>
                  <button
                    type="button"
                    onClick={pillar.onAction}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[#34312F] hover:text-[#A56572] cursor-pointer"
                  >
                    <span>{pillar.actionLabel}</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Lowest-Scoring Priority Hint */}
      {lowestPillar && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 bg-[#FAF7F4] border border-[#EAE1D8] rounded-xl px-4 py-3 text-xs">
          <div className="flex items-center gap-2 text-[#34312F]">
            <CheckCircle2
              className="w-4 h-4 shrink-0"
              style={{ color: overallScore >= 85 ? '#2D5F36' : '#A56572' }}
            />
            {lowestPillar.score >= 90 ? (
              <span>
                All four SEO pillars are performing strongly. Keep monitoring monthly trends and drop alerts.
              </span>
            ) : (
              <span>
                Highest-impact quick win: improve <strong>{lowestPillar.label}</strong> (currently{' '}
                <strong className="tabular-nums">{lowestPillar.score}/100</strong> — {lowestPillar.detail}).
              </span>
            )}
          </div>
          {lowestPillar.score < 90 && (
            <button
              type="button"
              onClick={lowestPillar.onAction}
              className="inline-flex items-center gap-1 px-3 py-1.5 bg-[#34312F] hover:bg-[#4B4643] text-white rounded-lg font-medium shrink-0 cursor-pointer self-start sm:self-auto"
            >
              <span>{lowestPillar.actionLabel}</span>
              <ArrowRight className="w-3 h-3" />
            </button>
          )}
        </div>
      )}
    </section>
  );
}
