import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  AlertTriangle,
  BookOpen,
  Check,
  CheckCircle2,
  Download,
  FileText,
  Filter,
  Image as ImageIcon,
  Link2,
  Link2Off,
  Loader2,
  Pencil,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Wand2,
  X,
  XCircle,
} from 'lucide-react';
import {
  exportArticleMetricsCsv,
  exportSeoAuditCsv,
  runSeoHealthAudit,
  scanPublishedReviewInternalLinks,
  type InternalLinkScanReport,
  type KeywordDensityStatus,
  type ReadabilityLabel,
  type SeoIssueCategory,
  type SeoIssueSeverity,
  type SeoLetterGrade,
} from '../../lib/seoHealthAudit';
import {
  applySeoAutoFixProposals,
  collectSeoAutoFixTargets,
  requestSeoAutoFixProposals,
  type SeoAutoFixProposal,
  type SeoAutoFixTarget,
} from '../../lib/seoAutoFix';
import { isProductReviewArticle } from '../../lib/articleKind';
import { useAuth } from '../../context/AuthContext';
import {
  fetchSeoAuditSnapshots,
  saveSeoAuditSnapshot,
  type SeoAuditSnapshot,
  type SeoSnapshotSource,
} from '../../lib/seoGradeHistory';
import { SeoEmailDigestCard } from './SeoEmailDigestCard';
import { SeoGradeTrendChart } from './SeoGradeTrendChart';
import { SeoLinkAutoFixPanel } from './SeoLinkAutoFixPanel';
import {
  buildLinkFixPlan,
  type LinkFixApplyResult,
  type LinkFixCandidate,
  type LinkFixPlan,
} from '../../lib/seoLinkAutoFix';
import type {
  Article,
  Category,
  GlobalSettingsData,
  Product,
  PublicAuthor,
  RedirectRule,
} from '../../types/cms';

interface SeoHealthAuditCardProps {
  globalSettings: GlobalSettingsData;
  articles: Article[];
  categories: Category[];
  products: Product[];
  authors: PublicAuthor[];
  redirects: RedirectRule[];
  canEditGlobal?: boolean;
  onEditArticle: (articleId?: string) => void;
  onRefresh?: () => Promise<void>;
}

function getScoreTone(score: number): {
  text: string;
  bar: string;
  label: string;
} {
  if (score >= 85) {
    return { text: 'text-[#2D5F36]', bar: 'bg-[#2D5F36]', label: 'Healthy' };
  }
  if (score >= 60) {
    return { text: 'text-[#6B4F1D]', bar: 'bg-[#C9A98F]', label: 'Needs Polish' };
  }
  return { text: 'text-[#9E3535]', bar: 'bg-[#9E3535]', label: 'Action Needed' };
}

function getCategoryLabel(cat: SeoIssueCategory): string {
  if (cat === 'meta') return 'Meta Tags';
  if (cat === 'alt') return 'Alt Text';
  return 'Internal Link';
}

function getReadabilityTone(label: ReadabilityLabel): { badge: string; bar: string } {
  if (label === 'Easy' || label === 'Standard') {
    return {
      badge: 'bg-[#F4F8F4] border-[#D4E4D4] text-[#2D5F36]',
      bar: 'bg-[#2D5F36]',
    };
  }
  if (label === 'Moderate') {
    return {
      badge: 'bg-[#FFFBF2] border-[#EAD7B1] text-[#6B4F1D]',
      bar: 'bg-[#C9A98F]',
    };
  }
  return {
    badge: 'bg-[#FDF2F2] border-[#F1D5D5] text-[#9E3535]',
    bar: 'bg-[#9E3535]',
  };
}

function getDensityBadge(status: KeywordDensityStatus): { cls: string; label: string } {
  if (status === 'optimal') {
    return { cls: 'bg-[#F4F8F4] border-[#D4E4D4] text-[#2D5F36]', label: 'Optimal' };
  }
  if (status === 'low') {
    return { cls: 'bg-[#FFFBF2] border-[#EAD7B1] text-[#6B4F1D]', label: 'Low' };
  }
  if (status === 'high') {
    return { cls: 'bg-[#FDF2F2] border-[#F1D5D5] text-[#9E3535]', label: 'High' };
  }
  if (status === 'missing') {
    return { cls: 'bg-[#FDF2F2] border-[#F1D5D5] text-[#9E3535]', label: 'Missing' };
  }
  return { cls: 'bg-[#FAF7F4] border-[#EAE1D8] text-[#6B645E]', label: 'Auto' };
}

function getGradeTone(grade: SeoLetterGrade): {
  surface: string;
  badge: string;
  text: string;
  bar: string;
} {
  if (grade.startsWith('A')) {
    return {
      surface: 'bg-[#F4F8F4] border-[#D4E4D4]',
      badge: 'bg-[#2D5F36] text-white',
      text: 'text-[#2D5F36]',
      bar: 'bg-[#2D5F36]',
    };
  }
  if (grade.startsWith('B')) {
    return {
      surface: 'bg-[#FAF7F4] border-[#E5DBD1]',
      badge: 'bg-[#34312F] text-white',
      text: 'text-[#34312F]',
      bar: 'bg-[#8C715B]',
    };
  }
  if (grade.startsWith('C')) {
    return {
      surface: 'bg-[#FFFBF2] border-[#EAD7B1]',
      badge: 'bg-[#6B4F1D] text-white',
      text: 'text-[#6B4F1D]',
      bar: 'bg-[#C9A98F]',
    };
  }
  return {
    surface: 'bg-[#FDF2F2] border-[#F1D5D5]',
    badge: 'bg-[#9E3535] text-white',
    text: 'text-[#9E3535]',
    bar: 'bg-[#9E3535]',
  };
}

function getPillarBarTone(score: number): string {
  if (score >= 85) return 'bg-[#2D5F36]';
  if (score >= 65) return 'bg-[#C9A98F]';
  return 'bg-[#9E3535]';
}

export function SeoHealthAuditCard({
  globalSettings,
  articles,
  categories,
  products,
  authors,
  redirects,
  canEditGlobal = false,
  onEditArticle,
  onRefresh,
}: SeoHealthAuditCardProps) {
  const [auditTick, setAuditTick] = useState(0);
  const [activeTab, setActiveTab] = useState<'issues' | 'content'>('issues');
  const [categoryFilter, setCategoryFilter] = useState<'all' | SeoIssueCategory>('all');
  const [severityFilter, setSeverityFilter] = useState<'all' | SeoIssueSeverity>('all');
  const [densityFilter, setDensityFilter] = useState<'all' | KeywordDensityStatus>('all');
  const [reviewsAltOrBrokenOnly, setReviewsAltOrBrokenOnly] = useState(false);
  const [query, setQuery] = useState('');

  // AI Auto-Fix state
  const [aiGenerating, setAiGenerating] = useState(false);
  const [aiProgress, setAiProgress] = useState<{ done: number; total: number } | null>(null);
  const [aiApplying, setAiApplying] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiNotice, setAiNotice] = useState<string | null>(null);
  const [proposals, setProposals] = useState<SeoAutoFixProposal[]>([]);

  const { authReady, firebaseUser, isAuthorizedTeamMember, role } = useAuth();
  const canSaveSnapshots = role === 'super_admin' || role === 'editor';

  // Automated Link Fixer state
  const [linkFixPlan, setLinkFixPlan] = useState<LinkFixPlan | null>(null);

  // Historical SEO grade snapshots state
  const [snapshots, setSnapshots] = useState<SeoAuditSnapshot[]>([]);
  const [snapshotsLoading, setSnapshotsLoading] = useState(true);
  const [snapshotsSaving, setSnapshotsSaving] = useState(false);
  const [snapshotsError, setSnapshotsError] = useState<string | null>(null);
  const pendingAutoRecordRef = useRef<SeoSnapshotSource | null>(null);

  // Targeted internal links scan (published reviews only)
  const [reviewLinkScan, setReviewLinkScan] = useState<InternalLinkScanReport | null>(null);
  const [scanningLinks, setScanningLinks] = useState(false);

  useEffect(() => {
    if (!authReady || !isAuthorizedTeamMember) {
      setSnapshotsLoading(false);
      return;
    }
    let cancelled = false;
    setSnapshotsLoading(true);
    setSnapshotsError(null);
    fetchSeoAuditSnapshots(60)
      .then((list) => {
        if (!cancelled) setSnapshots(list);
      })
      .catch((err) => {
        if (!cancelled) {
          setSnapshotsError(
            err instanceof Error ? err.message : 'Unable to load historical SEO snapshots.'
          );
        }
      })
      .finally(() => {
        if (!cancelled) setSnapshotsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [authReady, isAuthorizedTeamMember]);

  const handleRescanReviewLinks = () => {
    setScanningLinks(true);
    window.setTimeout(() => {
      try {
        const result = scanPublishedReviewInternalLinks({
          articles,
          categories,
          authors,
          redirects,
        });
        setReviewLinkScan(result);
      } finally {
        setScanningLinks(false);
      }
    }, 60);
  };

  const report = useMemo(
    () =>
      runSeoHealthAudit({
        globalSettings,
        articles,
        categories,
        products,
        authors,
        redirects,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [globalSettings, articles, categories, products, authors, redirects, auditTick]
  );

  const handleSaveSnapshot = useCallback(
    async (source: SeoSnapshotSource = 'manual') => {
      if (!canSaveSnapshots) return;
      setSnapshotsSaving(true);
      setSnapshotsError(null);
      try {
        const saved = await saveSeoAuditSnapshot(report, source);
        setSnapshots((prev) => [...prev, saved].slice(-60));
      } catch (err) {
        setSnapshotsError(
          err instanceof Error ? err.message : 'Unable to save SEO grade snapshot.'
        );
      } finally {
        setSnapshotsSaving(false);
      }
    },
    [canSaveSnapshots, report]
  );

  useEffect(() => {
    const source = pendingAutoRecordRef.current;
    if (!source || !canSaveSnapshots || snapshotsLoading) return;
    pendingAutoRecordRef.current = null;

    const latest = snapshots[snapshots.length - 1];
    const unchanged =
      latest &&
      latest.gradeScore === report.gradeSummary.score &&
      latest.linksScore === report.gradeSummary.breakdown.links.score &&
      latest.metaScore === report.gradeSummary.breakdown.metaDescriptions.score &&
      latest.keywordScore === report.gradeSummary.breakdown.keywordDensity.score &&
      latest.brokenLinks === report.links.brokenLinks &&
      latest.missingMeta === report.gradeSummary.missingMetaDescriptions;

    if (source === 'auto' && unchanged) return;
    void handleSaveSnapshot(source);
  }, [auditTick, report, snapshots, snapshotsLoading, canSaveSnapshots, handleSaveSnapshot]);

  const errorCount = useMemo(
    () => report.issues.filter((i) => i.severity === 'error').length,
    [report.issues]
  );
  const warningCount = useMemo(
    () => report.issues.filter((i) => i.severity === 'warning').length,
    [report.issues]
  );

  const metaCount = useMemo(
    () => report.issues.filter((i) => i.category === 'meta').length,
    [report.issues]
  );
  const altCount = useMemo(
    () => report.issues.filter((i) => i.category === 'alt').length,
    [report.issues]
  );
  const linkCount = useMemo(
    () => report.issues.filter((i) => i.category === 'links').length,
    [report.issues]
  );

  const publishedReviewIdSet = useMemo(() => {
    const set = new Set<string>();
    articles.forEach((art) => {
      if (art.status === 'published' && isProductReviewArticle(art)) {
        set.add(art.id);
      }
    });
    return set;
  }, [articles]);

  const reviewAltOrBrokenStats = useMemo(() => {
    const matchedIssues = report.issues.filter(
      (issue) =>
        issue.entityType === 'article' &&
        Boolean(issue.entityId && publishedReviewIdSet.has(issue.entityId)) &&
        (issue.category === 'alt' || (issue.category === 'links' && issue.severity === 'error'))
    );
    const affectedReviewIds = new Set(matchedIssues.map((i) => i.entityId as string));
    return {
      issueCount: matchedIssues.length,
      reviewCount: affectedReviewIds.size,
    };
  }, [report.issues, publishedReviewIdSet]);

  const filteredIssues = useMemo(() => {
    const q = query.trim().toLowerCase();
    return report.issues.filter((issue) => {
      if (reviewsAltOrBrokenOnly) {
        const isPublishedReview =
          issue.entityType === 'article' &&
          Boolean(issue.entityId && publishedReviewIdSet.has(issue.entityId));
        const isAltOrBrokenLink =
          issue.category === 'alt' || (issue.category === 'links' && issue.severity === 'error');
        if (!isPublishedReview || !isAltOrBrokenLink) return false;
      }
      if (categoryFilter !== 'all' && issue.category !== categoryFilter) return false;
      if (severityFilter !== 'all' && issue.severity !== severityFilter) return false;
      if (!q) return true;
      return (
        issue.entityLabel.toLowerCase().includes(q) ||
        issue.issue.toLowerCase().includes(q) ||
        issue.details.toLowerCase().includes(q) ||
        issue.suggestion.toLowerCase().includes(q)
      );
    });
  }, [
    report.issues,
    reviewsAltOrBrokenOnly,
    publishedReviewIdSet,
    categoryFilter,
    severityFilter,
    query,
  ]);

  const filteredMetrics = useMemo(() => {
    const q = query.trim().toLowerCase();
    return report.articleMetrics.filter((m) => {
      if (densityFilter !== 'all' && m.densityStatus !== densityFilter) return false;
      if (!q) return true;
      return (
        m.title.toLowerCase().includes(q) ||
        m.primaryKeyword.toLowerCase().includes(q) ||
        m.readabilityLabel.toLowerCase().includes(q)
      );
    });
  }, [report.articleMetrics, densityFilter, query]);

  const fixableTargets = useMemo(
    () =>
      collectSeoAutoFixTargets({
        globalSettings,
        articles,
        categories,
        products,
        canEditGlobal,
      }),
    [globalSettings, articles, categories, products, canEditGlobal]
  );

  const targetsByEntityKey = useMemo(() => {
    const map = new Map<string, SeoAutoFixTarget[]>();
    fixableTargets.forEach((t) => {
      const key = `${t.entityType}:${t.entityId}:${t.kind}`;
      const list = map.get(key) || [];
      list.push(t);
      map.set(key, list);
    });
    return map;
  }, [fixableTargets]);

  const selectedProposalCount = useMemo(
    () => proposals.filter((p) => p.selected && p.suggestedText.trim().length > 0).length,
    [proposals]
  );

  const handleGenerateAiFixes = async (subset?: SeoAutoFixTarget[]) => {
    const list = subset && subset.length > 0 ? subset : fixableTargets;
    if (list.length === 0) return;
    setAiGenerating(true);
    setAiError(null);
    setAiNotice(null);
    setAiProgress({ done: 0, total: list.length });
    try {
      const next = await requestSeoAutoFixProposals(list, (done, total) => {
        setAiProgress({ done, total });
      });
      if (next.length === 0) {
        setAiError('AI did not return any suggestions. Please try again.');
        return;
      }
      setProposals((prev) => {
        if (!subset) return next;
        const merged = new Map(prev.map((p) => [p.target.id, p]));
        next.forEach((p) => merged.set(p.target.id, p));
        return Array.from(merged.values());
      });
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Unable to generate AI SEO suggestions.');
    } finally {
      setAiGenerating(false);
      setAiProgress(null);
    }
  };

  const handleApplyAiFixes = async () => {
    if (selectedProposalCount === 0) return;
    setAiApplying(true);
    setAiError(null);
    setAiNotice(null);
    try {
      const result = await applySeoAutoFixProposals({
        proposals,
        globalSettings,
        articles,
        products,
        categories,
        canEditGlobal,
      });
      setProposals([]);
      if (onRefresh) {
        await onRefresh();
      }
      pendingAutoRecordRef.current = 'autofix';
      setAuditTick((n) => n + 1);
      const parts: string[] = [];
      if (result.appliedMeta > 0) {
        parts.push(`${result.appliedMeta} meta ${result.appliedMeta === 1 ? 'description' : 'descriptions'}`);
      }
      if (result.appliedAlt > 0) {
        parts.push(`${result.appliedAlt} alt ${result.appliedAlt === 1 ? 'text' : 'texts'}`);
      }
      setAiNotice(
        `Applied ${parts.join(' and ')} across ${result.updatedDocs} ${result.updatedDocs === 1 ? 'item' : 'items'}. SEO grade refreshed.`
      );
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Failed to save AI SEO fixes to Firestore.');
    } finally {
      setAiApplying(false);
    }
  };

  const handleOpenLinkAutoFix = () => {
    setAiError(null);
    setAiNotice(null);
    const plan = buildLinkFixPlan({
      articles,
      categories,
      products,
      authors,
      redirects,
      role,
      currentUid: firebaseUser?.uid || null,
    });
    setLinkFixPlan(plan);
  };

  const handleUpdateLinkFixItems = (nextItems: LinkFixCandidate[]) => {
    setLinkFixPlan((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        items: nextItems,
      };
    });
  };

  const handleLinkFixesApplied = async (result: LinkFixApplyResult) => {
    if (onRefresh) {
      await onRefresh();
    }
    setReviewLinkScan(null);
    setLinkFixPlan(null);
    pendingAutoRecordRef.current = 'autofix';
    setAuditTick((n) => n + 1);

    const parts: string[] = [];
    if (result.rewrittenLinks > 0) {
      parts.push(
        `rewrote ${result.rewrittenLinks} ${result.rewrittenLinks === 1 ? 'link' : 'links'}`
      );
    }
    if (result.unlinkedLinks > 0) {
      parts.push(
        `unlinked ${result.unlinkedLinks} broken ${result.unlinkedLinks === 1 ? 'link' : 'links'}`
      );
    }
    if (result.updatedArticles > 0) {
      parts.push(
        `${result.updatedArticles} ${result.updatedArticles === 1 ? 'article' : 'articles'} saved`
      );
    }
    if (result.updatedProducts > 0) {
      parts.push(
        `${result.updatedProducts} ${result.updatedProducts === 1 ? 'product' : 'products'} updated`
      );
    }
    if (result.createdRedirects > 0) {
      parts.push(
        `${result.createdRedirects} 301 ${result.createdRedirects === 1 ? 'redirect' : 'redirects'} created`
      );
    }

    if (parts.length > 0) {
      setAiNotice(`Link Auto-Fix complete: ${parts.join(', ')}. SEO grade refreshed.`);
    } else if (result.failed.length === 0) {
      setAiNotice('No links needed updating.');
    }

    if (result.failed.length > 0) {
      setAiError(
        `${result.failed.length} ${result.failed.length === 1 ? 'item' : 'items'} could not be saved: ${result.failed
          .map((f) => `${f.entityLabel} (${f.error})`)
          .join('; ')}`
      );
    }
  };

  const tone = getScoreTone(report.score);
  const avgReadTone = getReadabilityTone(report.readability.avgLabel);
  const gradeSummary = report.gradeSummary;
  const gradeTone = getGradeTone(gradeSummary.grade);

  return (
    <section className="bg-white border border-[#EAE1D8] rounded-xl p-6 space-y-5">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="font-serif text-xl font-semibold text-[#34312F]">
            SEO Health Check Audit
          </h2>
          <p className="text-xs text-[#7B736C] mt-0.5">
            Audits meta tags, duplicate titles, image alt text coverage, broken internal links, plus readability scores and keyword density for every published article.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {fixableTargets.length > 0 && (
            <button
              type="button"
              onClick={() => void handleGenerateAiFixes()}
              disabled={aiGenerating || aiApplying}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#A56572] hover:bg-[#8E535F] text-white text-xs font-medium disabled:opacity-60 cursor-pointer transition-colors"
            >
              {aiGenerating ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              <span>
                {aiGenerating && aiProgress
                  ? `Generating (${aiProgress.done}/${aiProgress.total})...`
                  : `AI Auto-Fix (${fixableTargets.length})`}
              </span>
            </button>
          )}
          <button
            type="button"
            onClick={handleOpenLinkAutoFix}
            disabled={aiGenerating || aiApplying || scanningLinks}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#2D5F36] hover:bg-[#234C2B] text-white text-xs font-medium disabled:opacity-60 cursor-pointer transition-colors"
            title="Automatically detect and fix broken paths, redirects, and moved URLs"
          >
            <Wand2 className="w-3.5 h-3.5" />
            <span>{linkCount > 0 ? `Auto-Fix Links (${linkCount})` : 'Auto-Fix Links'}</span>
          </button>
          <button
            type="button"
            onClick={handleRescanReviewLinks}
            disabled={scanningLinks}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white border border-[#DFD5CA] text-xs font-medium text-[#34312F] hover:border-[#A56572] disabled:opacity-60 cursor-pointer transition-colors"
            title="Re-scan internal links across published reviews only"
          >
            {scanningLinks ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#A56572]" />
            ) : (
              <Link2 className="w-3.5 h-3.5 text-[#8C715B]" />
            )}
            <span>{scanningLinks ? 'Scanning Links...' : 'Re-scan Review Links'}</span>
          </button>
          <button
            type="button"
            onClick={() =>
              activeTab === 'content'
                ? exportArticleMetricsCsv(filteredMetrics)
                : exportSeoAuditCsv(filteredIssues)
            }
            disabled={activeTab === 'content' ? filteredMetrics.length === 0 : filteredIssues.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white border border-[#DFD5CA] text-xs font-medium text-[#34312F] hover:border-[#8C715B] disabled:opacity-50 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>
          <button
            type="button"
            onClick={() => {
              pendingAutoRecordRef.current = 'auto';
              setAuditTick((n) => n + 1);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#34312F] hover:bg-[#4B4643] text-white text-xs font-medium cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Re-run Audit</span>
          </button>
        </div>
      </div>

      {aiError && (
        <div className="p-3.5 rounded-xl bg-[#FDF2F2] border border-[#F1D5D5] flex items-start justify-between gap-3 text-xs text-[#9E3535]">
          <span>{aiError}</span>
          <button
            type="button"
            onClick={() => setAiError(null)}
            className="p-0.5 hover:opacity-70 cursor-pointer shrink-0"
            aria-label="Dismiss error"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {aiNotice && (
        <div className="p-3.5 rounded-xl bg-[#F4F8F4] border border-[#D4E4D4] flex items-start justify-between gap-3 text-xs text-[#2D5F36]">
          <span className="inline-flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            {aiNotice}
          </span>
          <button
            type="button"
            onClick={() => setAiNotice(null)}
            className="p-0.5 hover:opacity-70 cursor-pointer shrink-0"
            aria-label="Dismiss notice"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Quick Review Internal Links Scan Result */}
      {reviewLinkScan && (
        <div
          className={`rounded-2xl border p-4 space-y-3 ${
            reviewLinkScan.brokenLinks > 0
              ? 'bg-[#FDF2F2] border-[#F1D5D5]'
              : reviewLinkScan.redirectedLinks > 0
                ? 'bg-[#FFFBF2] border-[#EAD7B1]'
                : 'bg-[#F4F8F4] border-[#D4E4D4]'
          }`}
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              {reviewLinkScan.brokenLinks > 0 ? (
                <XCircle className="w-4 h-4 text-[#9E3535] mt-0.5 shrink-0" />
              ) : reviewLinkScan.redirectedLinks > 0 ? (
                <AlertTriangle className="w-4 h-4 text-[#6B4F1D] mt-0.5 shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-[#2D5F36] mt-0.5 shrink-0" />
              )}
              <div className="text-xs">
                <p
                  className={`font-semibold ${
                    reviewLinkScan.brokenLinks > 0
                      ? 'text-[#9E3535]'
                      : reviewLinkScan.redirectedLinks > 0
                        ? 'text-[#6B4F1D]'
                        : 'text-[#2D5F36]'
                  }`}
                >
                  Published Reviews Link Scan Complete
                </p>
                <p className="text-[#5E5751] mt-0.5 tabular-nums">
                  Scanned {reviewLinkScan.totalLinksChecked} internal{' '}
                  {reviewLinkScan.totalLinksChecked === 1 ? 'link' : 'links'} across{' '}
                  {reviewLinkScan.reviewedArticlesCount} published{' '}
                  {reviewLinkScan.reviewedArticlesCount === 1 ? 'review' : 'reviews'} ·{' '}
                  <span className="font-medium text-[#2D5F36]">
                    {reviewLinkScan.healthyLinks} healthy
                  </span>
                  {reviewLinkScan.redirectedLinks > 0 && (
                    <>
                      {' · '}
                      <span className="font-medium text-[#6B4F1D]">
                        {reviewLinkScan.redirectedLinks} redirected
                      </span>
                    </>
                  )}
                  {' · '}
                  <span
                    className={`font-medium ${
                      reviewLinkScan.brokenLinks > 0 ? 'text-[#9E3535]' : 'text-[#2D5F36]'
                    }`}
                  >
                    {reviewLinkScan.brokenLinks} broken
                  </span>{' '}
                  <span className="text-[#7B736C]">
                    ({new Date(reviewLinkScan.scannedAt).toLocaleTimeString()})
                  </span>
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {reviewLinkScan.issues.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={handleOpenLinkAutoFix}
                    className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[#2D5F36] hover:bg-[#234C2B] text-white text-[11px] font-medium cursor-pointer transition-colors"
                  >
                    <Wand2 className="w-3 h-3" />
                    <span>Auto-Fix Links</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setReviewsAltOrBrokenOnly(false);
                      setActiveTab('issues');
                      setCategoryFilter('links');
                      setSeverityFilter('all');
                    }}
                    className="px-3 py-1 rounded-full bg-white border border-[#DFD5CA] text-[11px] font-medium text-[#34312F] hover:border-[#8C715B] cursor-pointer"
                  >
                    Filter in Table
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => setReviewLinkScan(null)}
                className="p-1 text-[#7B736C] hover:text-[#34312F] cursor-pointer"
                aria-label="Dismiss link scan result"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {reviewLinkScan.issues.length > 0 && (
            <div className="bg-white/90 border border-[#EAE1D8] rounded-xl overflow-x-auto">
              <table className="w-full text-xs text-left min-w-[560px]">
                <tbody className="divide-y divide-[#F3ECE6]">
                  {reviewLinkScan.issues.map((issue) => (
                    <tr key={issue.id}>
                      <td className="py-2 px-3 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-semibold ${
                            issue.severity === 'error'
                              ? 'bg-[#FDF2F2] border-[#F1D5D5] text-[#9E3535]'
                              : 'bg-[#FFFBF2] border-[#EAD7B1] text-[#6B4F1D]'
                          }`}
                        >
                          {issue.severity === 'error' ? 'Broken' : 'Redirect'}
                        </span>
                      </td>
                      <td className="py-2 px-3 font-medium text-[#34312F] max-w-[200px] truncate" title={issue.entityLabel}>
                        {issue.entityLabel}
                      </td>
                      <td className="py-2 px-3 text-[11px] text-[#5E5751]">{issue.details}</td>
                      <td className="py-2 px-3 text-right whitespace-nowrap">
                        {issue.entityId && (
                          <button
                            type="button"
                            onClick={() => onEditArticle(issue.entityId)}
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-[#8C715B] hover:text-[#34312F] hover:underline cursor-pointer"
                          >
                            <Pencil className="w-3 h-3" />
                            <span>Edit Review</span>
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Automated Link Fixer Panel */}
      {linkFixPlan && (
        <SeoLinkAutoFixPanel
          plan={linkFixPlan}
          articles={articles}
          products={products}
          redirects={redirects}
          canCreateRedirects={canSaveSnapshots}
          onUpdateItems={handleUpdateLinkFixItems}
          onDismiss={() => setLinkFixPlan(null)}
          onApplied={handleLinkFixesApplied}
        />
      )}

      {/* AI Auto-Fix Review & Apply Panel */}
      {proposals.length > 0 && (
        <div className="rounded-2xl border border-[#E2C9C2] bg-[#FAF7F4] p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#A56572]" />
                <h3 className="font-serif text-lg font-semibold text-[#34312F]">
                  Review AI SEO Suggestions ({selectedProposalCount} / {proposals.length} selected)
                </h3>
              </div>
              <p className="text-[11px] text-[#6B645E] mt-0.5">
                Edit any suggestion below, uncheck items you want to skip, then click Apply Selected to save directly to your site.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() =>
                  setProposals((prev) => prev.map((p) => ({ ...p, selected: true })))
                }
                className="px-3 py-1.5 rounded-full bg-white border border-[#DFD5CA] text-[11px] font-medium text-[#5E5751] hover:border-[#8C715B] cursor-pointer"
              >
                Select All
              </button>
              <button
                type="button"
                onClick={() => setProposals([])}
                disabled={aiApplying}
                className="px-3 py-1.5 rounded-full bg-white border border-[#DFD5CA] text-[11px] font-medium text-[#5E5751] hover:border-[#8C715B] disabled:opacity-50 cursor-pointer"
              >
                Dismiss
              </button>
              <button
                type="button"
                onClick={() => void handleApplyAiFixes()}
                disabled={aiApplying || selectedProposalCount === 0}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-[#34312F] hover:bg-[#4B4643] text-white text-xs font-medium disabled:opacity-60 cursor-pointer"
              >
                {aiApplying ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Check className="w-3.5 h-3.5" />
                )}
                <span>
                  {aiApplying ? 'Saving...' : `Apply Selected (${selectedProposalCount})`}
                </span>
              </button>
            </div>
          </div>

          <div className="max-h-96 overflow-y-auto space-y-2.5 pr-1">
            {proposals.map((p) => {
              const isMeta = p.target.kind === 'meta_description';
              const len = p.suggestedText.trim().length;
              const idealLen = isMeta ? len >= 110 && len <= 165 : len >= 20 && len <= 140;
              return (
                <div
                  key={p.target.id}
                  className={`rounded-xl border p-3.5 bg-white transition-opacity ${
                    p.selected ? 'border-[#EAE1D8]' : 'border-[#EAE1D8] opacity-60'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <input
                      type="checkbox"
                      checked={p.selected}
                      onChange={(e) =>
                        setProposals((prev) =>
                          prev.map((item) =>
                            item.target.id === p.target.id
                              ? { ...item, selected: e.target.checked }
                              : item
                          )
                        )
                      }
                      className="mt-1 accent-[#A56572] cursor-pointer"
                      aria-label={`Select suggestion for ${p.target.entityLabel}`}
                    />
                    <div className="flex-1 min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                          <span
                            className={`px-2 py-0.5 rounded-full border text-[10px] font-semibold ${
                              isMeta
                                ? 'bg-[#FFFBF2] border-[#EAD7B1] text-[#6B4F1D]'
                                : 'bg-[#F4F8F4] border-[#D4E4D4] text-[#2D5F36]'
                            }`}
                          >
                            {isMeta ? 'Meta Description' : 'Alt Text'}
                          </span>
                          <span className="text-xs font-medium text-[#34312F] truncate max-w-[340px]">
                            {p.target.entityLabel}
                          </span>
                        </div>
                        <span
                          className={`text-[10px] font-medium tabular-nums ${
                            idealLen ? 'text-[#2D5F36]' : 'text-[#8C715B]'
                          }`}
                        >
                          {len} chars
                        </span>
                      </div>
                      <textarea
                        rows={isMeta ? 2 : 1}
                        value={p.suggestedText}
                        onChange={(e) =>
                          setProposals((prev) =>
                            prev.map((item) =>
                              item.target.id === p.target.id
                                ? { ...item, suggestedText: e.target.value }
                                : item
                            )
                          )
                        }
                        className="w-full px-3 py-1.5 bg-[#FAF7F4] border border-[#E5DBD1] rounded-lg text-xs text-[#34312F] focus:outline-none focus:border-[#A56572] resize-y"
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Overall SEO Grade Summary Card */}
      <div className={`rounded-2xl border p-5 flex flex-col xl:flex-row xl:items-center gap-5 ${gradeTone.surface}`}>
        <div className="flex items-center gap-4 shrink-0 xl:pr-5 xl:border-r xl:border-[#E5DBD1]">
          <div
            className={`w-16 h-16 rounded-2xl flex items-center justify-center font-serif text-3xl font-semibold tracking-tight shrink-0 ${gradeTone.badge}`}
            aria-label={`Overall SEO grade ${gradeSummary.grade}`}
          >
            {gradeSummary.grade}
          </div>
          <div>
            <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider font-medium text-[#7B736C]">
              <Award className="w-3.5 h-3.5 text-[#A56572]" />
              <span>Overall SEO Grade</span>
            </div>
            <p className={`font-serif text-xl font-semibold mt-0.5 tabular-nums ${gradeTone.text}`}>
              {gradeSummary.label} · {gradeSummary.score}/100
            </p>
            <p className="text-[11px] text-[#6B645E] mt-0.5 max-w-[260px]">
              Weighted across broken links, missing meta descriptions, and keyword density.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 flex-1">
          <button
            type="button"
            onClick={() => {
              setReviewsAltOrBrokenOnly(false);
              setActiveTab('issues');
              setCategoryFilter('links');
              setSeverityFilter('all');
            }}
            className="text-left bg-white/80 hover:bg-white border border-[#EAE1D8] rounded-xl p-3.5 transition-colors cursor-pointer"
          >
            <div className="flex items-center justify-between text-[11px] font-medium text-[#7B736C]">
              <span>Broken Links</span>
              <span className="tabular-nums">{gradeSummary.breakdown.links.weight}% weight</span>
            </div>
            <div className="flex items-baseline justify-between mt-1.5">
              <span className="font-serif text-lg font-semibold text-[#34312F] tabular-nums">
                {gradeSummary.breakdown.links.score}/100
              </span>
              <span className="text-[11px] text-[#6B645E] tabular-nums">
                {gradeSummary.breakdown.links.brokenLinks} broken
                {gradeSummary.breakdown.links.redirectedLinks > 0
                  ? ` · ${gradeSummary.breakdown.links.redirectedLinks} redirect`
                  : ''}
              </span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-[#EAE1D8] mt-2 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-300 ${getPillarBarTone(gradeSummary.breakdown.links.score)}`}
                style={{ width: `${gradeSummary.breakdown.links.score}%` }}
              />
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              setReviewsAltOrBrokenOnly(false);
              setActiveTab('issues');
              setCategoryFilter('meta');
              setSeverityFilter('error');
            }}
            className="text-left bg-white/80 hover:bg-white border border-[#EAE1D8] rounded-xl p-3.5 transition-colors cursor-pointer"
          >
            <div className="flex items-center justify-between text-[11px] font-medium text-[#7B736C]">
              <span>Meta Descriptions</span>
              <span className="tabular-nums">{gradeSummary.breakdown.metaDescriptions.weight}% weight</span>
            </div>
            <div className="flex items-baseline justify-between mt-1.5">
              <span className="font-serif text-lg font-semibold text-[#34312F] tabular-nums">
                {gradeSummary.breakdown.metaDescriptions.score}/100
              </span>
              <span className="text-[11px] text-[#6B645E] tabular-nums">
                {gradeSummary.breakdown.metaDescriptions.missingCount} / {gradeSummary.breakdown.metaDescriptions.checkedCount} missing
              </span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-[#EAE1D8] mt-2 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-300 ${getPillarBarTone(gradeSummary.breakdown.metaDescriptions.score)}`}
                style={{ width: `${gradeSummary.breakdown.metaDescriptions.score}%` }}
              />
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab('content');
              setDensityFilter('all');
            }}
            className="text-left bg-white/80 hover:bg-white border border-[#EAE1D8] rounded-xl p-3.5 transition-colors cursor-pointer"
          >
            <div className="flex items-center justify-between text-[11px] font-medium text-[#7B736C]">
              <span>Keyword Density</span>
              <span className="tabular-nums">{gradeSummary.breakdown.keywordDensity.weight}% weight</span>
            </div>
            <div className="flex items-baseline justify-between mt-1.5">
              <span className="font-serif text-lg font-semibold text-[#34312F] tabular-nums">
                {gradeSummary.breakdown.keywordDensity.score}/100
              </span>
              <span className="text-[11px] text-[#6B645E] tabular-nums">
                {gradeSummary.breakdown.keywordDensity.optimalCount} optimal
                {gradeSummary.breakdown.keywordDensity.missingCount + gradeSummary.breakdown.keywordDensity.highCount > 0
                  ? ` · ${gradeSummary.breakdown.keywordDensity.missingCount + gradeSummary.breakdown.keywordDensity.highCount} flagged`
                  : ''}
              </span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-[#EAE1D8] mt-2 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-300 ${getPillarBarTone(gradeSummary.breakdown.keywordDensity.score)}`}
                style={{ width: `${gradeSummary.breakdown.keywordDensity.score}%` }}
              />
            </div>
          </button>
        </div>
      </div>

      {/* Historical SEO Grade Trend Chart */}
      <SeoGradeTrendChart
        report={report}
        snapshots={snapshots}
        loading={snapshotsLoading}
        saving={snapshotsSaving}
        error={snapshotsError}
        onSaveSnapshot={handleSaveSnapshot}
        onSnapshotDeleted={(id) =>
          setSnapshots((prev) => prev.filter((item) => item.id !== id))
        }
      />

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
        <div className="bg-[#FAF7F4] border border-[#E5DBD1] rounded-2xl p-4">
          <div className="flex items-center justify-between text-[11px] uppercase tracking-wider font-medium text-[#7B736C]">
            <span>SEO Score</span>
            <ShieldCheck className="w-3.5 h-3.5 text-[#A56572]" />
          </div>
          <div className="flex items-baseline gap-2 mt-2">
            <p className={`font-serif text-2xl font-semibold tabular-nums ${tone.text}`}>
              {report.score}
            </p>
            <span className="text-xs text-[#7B736C]">/ 100 · {tone.label}</span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-[#EAE1D8] mt-2.5 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-300 ${tone.bar}`}
              style={{ width: `${report.score}%` }}
            />
          </div>
        </div>

        <div className="bg-[#FAF7F4] border border-[#E5DBD1] rounded-2xl p-4">
          <div className="flex items-center justify-between text-[11px] uppercase tracking-wider font-medium text-[#7B736C]">
            <span>Meta Tags</span>
            <FileText className="w-3.5 h-3.5 text-[#8C715B]" />
          </div>
          <p className="font-serif text-2xl font-semibold text-[#34312F] mt-2 tabular-nums">
            {report.meta.passedPages} / {report.meta.checkedPages}
          </p>
          <p className="text-[11px] text-[#7B736C] mt-1">
            {metaCount === 0
              ? 'All meta tags look great'
              : `${report.meta.errors} errors · ${report.meta.warnings} warnings`}
          </p>
        </div>

        <div className="bg-[#FAF7F4] border border-[#E5DBD1] rounded-2xl p-4">
          <div className="flex items-center justify-between text-[11px] uppercase tracking-wider font-medium text-[#7B736C]">
            <span>Alt Text Coverage</span>
            <ImageIcon className="w-3.5 h-3.5 text-[#8C715B]" />
          </div>
          <p className="font-serif text-2xl font-semibold text-[#34312F] mt-2 tabular-nums">
            {report.altText.coveragePct}%
          </p>
          <p className="text-[11px] text-[#7B736C] mt-1">
            {report.altText.withAlt} / {report.altText.totalImages} images described
            {report.altText.missingAlt > 0 ? ` (${report.altText.missingAlt} missing)` : ''}
          </p>
        </div>

        <div className="bg-[#FAF7F4] border border-[#E5DBD1] rounded-2xl p-4">
          <div className="flex items-center justify-between text-[11px] uppercase tracking-wider font-medium text-[#7B736C]">
            <span>Internal Links</span>
            <Link2Off className="w-3.5 h-3.5 text-[#8C715B]" />
          </div>
          <p
            className={`font-serif text-2xl font-semibold mt-2 tabular-nums ${
              report.links.brokenLinks > 0 ? 'text-[#9E3535]' : 'text-[#2D5F36]'
            }`}
          >
            {report.links.brokenLinks} Broken
          </p>
          <p className="text-[11px] text-[#7B736C] mt-1">
            {report.links.totalInternalLinks} scanned
            {report.links.redirectedLinks > 0 ? ` · ${report.links.redirectedLinks} redirected` : ''}
          </p>
        </div>

        <div className="bg-[#FAF7F4] border border-[#E5DBD1] rounded-2xl p-4">
          <div className="flex items-center justify-between text-[11px] uppercase tracking-wider font-medium text-[#7B736C]">
            <span>Avg Readability</span>
            <BookOpen className="w-3.5 h-3.5 text-[#A56572]" />
          </div>
          <div className="flex items-baseline gap-2 mt-2">
            <p className="font-serif text-2xl font-semibold text-[#34312F] tabular-nums">
              {report.readability.checkedArticles > 0 ? report.readability.avgScore : '—'}
            </p>
            {report.readability.checkedArticles > 0 && (
              <span className={`px-2 py-0.5 rounded-full border text-[10px] font-semibold ${avgReadTone.badge}`}>
                {report.readability.avgLabel}
              </span>
            )}
          </div>
          <p className="text-[11px] text-[#7B736C] mt-1">
            {report.readability.optimalDensityCount} optimal keyword density
          </p>
        </div>
      </div>

      {/* View Switcher & Quick-Filter Toggle */}
      <div className="flex flex-wrap items-center gap-2 border-b border-[#EAE1D8] pb-3">
        <button
          type="button"
          onClick={() => setActiveTab('issues')}
          className={`inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-xs font-medium border transition-colors cursor-pointer ${
            activeTab === 'issues'
              ? 'bg-[#34312F] text-white border-[#34312F]'
              : 'bg-white text-[#5E5751] border-[#DFD5CA] hover:border-[#A56572]'
          }`}
        >
          <span>Audit Issues ({report.issues.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('content')}
          className={`inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-xs font-medium border transition-colors cursor-pointer ${
            activeTab === 'content'
              ? 'bg-[#34312F] text-white border-[#34312F]'
              : 'bg-white text-[#5E5751] border-[#DFD5CA] hover:border-[#A56572]'
          }`}
        >
          <BookOpen className="w-3.5 h-3.5" />
          <span>Readability &amp; Keywords ({report.articleMetrics.length})</span>
        </button>

        <button
          type="button"
          role="switch"
          aria-checked={reviewsAltOrBrokenOnly}
          onClick={() => {
            const next = !reviewsAltOrBrokenOnly;
            setReviewsAltOrBrokenOnly(next);
            if (next) {
              setActiveTab('issues');
              setCategoryFilter('all');
              setSeverityFilter('all');
            }
          }}
          className={`sm:ml-auto inline-flex items-center gap-2.5 px-3.5 py-1.5 rounded-full border text-xs font-medium transition-colors cursor-pointer ${
            reviewsAltOrBrokenOnly
              ? 'bg-[#FBF3F5] border-[#A56572] text-[#7D4450]'
              : 'bg-[#FAF7F4] border-[#E5DBD1] text-[#5E5751] hover:border-[#C9A98F]'
          }`}
          title="Isolate only published reviews with missing image alt text or broken internal links"
        >
          <Filter className={`w-3.5 h-3.5 ${reviewsAltOrBrokenOnly ? 'text-[#A56572]' : 'text-[#8C715B]'}`} />
          <span>Reviews: Missing Alt or Broken Links</span>
          <span
            className={`px-1.5 py-0.5 rounded-full text-[10px] font-semibold tabular-nums ${
              reviewsAltOrBrokenOnly
                ? 'bg-[#A56572] text-white'
                : 'bg-[#EAE1D8] text-[#5E5751]'
            }`}
          >
            {reviewAltOrBrokenStats.reviewCount}
          </span>
          <span
            className={`relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors ${
              reviewsAltOrBrokenOnly ? 'bg-[#A56572]' : 'bg-[#D6CBC0]'
            }`}
            aria-hidden="true"
          >
            <span
              className={`inline-block h-3 w-3 rounded-full bg-white shadow-sm transition-transform ${
                reviewsAltOrBrokenOnly ? 'translate-x-3.5' : 'translate-x-0.5'
              }`}
            />
          </span>
        </button>
      </div>

      {/* Tab: Audit Issues */}
      {activeTab === 'issues' && (report.issues.length > 0 ? (
        <>
          {reviewsAltOrBrokenOnly && (
            <div className="px-3.5 py-2.5 rounded-xl bg-[#FBF3F5] border border-[#E6CCD2] flex flex-wrap items-center justify-between gap-2 text-xs text-[#7D4450]">
              <span>
                Showing <strong className="font-semibold tabular-nums">{filteredIssues.length}</strong>{' '}
                {filteredIssues.length === 1 ? 'issue' : 'issues'} across{' '}
                <strong className="font-semibold tabular-nums">{reviewAltOrBrokenStats.reviewCount}</strong>{' '}
                published {reviewAltOrBrokenStats.reviewCount === 1 ? 'review' : 'reviews'} with missing image alt text or broken internal links.
              </span>
              <button
                type="button"
                onClick={() => setReviewsAltOrBrokenOnly(false)}
                className="font-medium underline hover:opacity-80 cursor-pointer"
              >
                Show all issues
              </button>
            </div>
          )}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-sm">
              <Search className="w-3.5 h-3.5 text-[#8C715B] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search issues, pages, or links..."
                className="w-full pl-9 pr-3 py-2 bg-[#FAF7F4] border border-[#E5DBD1] rounded-lg text-xs text-[#34312F] focus:outline-none focus:border-[#A56572]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              {(
                [
                  { id: 'all', label: `All (${report.issues.length})` },
                  { id: 'meta', label: `Meta (${metaCount})` },
                  { id: 'alt', label: `Alt Text (${altCount})` },
                  { id: 'links', label: `Links (${linkCount})` },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setCategoryFilter(opt.id)}
                  className={`px-3 py-1.5 rounded-full border font-medium cursor-pointer transition-colors ${
                    categoryFilter === opt.id
                      ? 'bg-[#34312F] text-white border-[#34312F]'
                      : 'bg-[#FAF7F4] text-[#5E5751] border-[#E5DBD1] hover:border-[#C9A98F]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}

              <span className="w-px h-4 bg-[#EAE1D8] mx-1 hidden sm:inline-block" />

              {(
                [
                  { id: 'all', label: 'Any' },
                  { id: 'error', label: `Errors (${errorCount})` },
                  { id: 'warning', label: `Warnings (${warningCount})` },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setSeverityFilter(opt.id)}
                  className={`px-3 py-1.5 rounded-full border font-medium cursor-pointer transition-colors ${
                    severityFilter === opt.id
                      ? 'bg-[#A56572] text-white border-[#A56572]'
                      : 'bg-white text-[#5E5751] border-[#DFD5CA] hover:border-[#A56572]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Issues Table */}
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left min-w-[700px]">
              <thead>
                <tr className="border-b border-[#EFE8E1] text-[11px] uppercase tracking-wider text-[#7B736C]">
                  <th className="py-2.5 pr-4">Severity</th>
                  <th className="py-2.5 pr-4">Page / Item</th>
                  <th className="py-2.5 pr-4">Issue &amp; Recommendation</th>
                  <th className="py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F3ECE6]">
                {filteredIssues.map((issue) => (
                  <tr key={issue.id} className="hover:bg-[#FAF7F4]/70">
                    <td className="py-3 pr-4 whitespace-nowrap">
                      {issue.severity === 'error' ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#FDF2F2] border border-[#F1D5D5] text-[#9E3535] text-[10px] font-semibold">
                          <XCircle className="w-3 h-3" />
                          <span>Error</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#FFFBF2] border border-[#EAD7B1] text-[#6B4F1D] text-[10px] font-semibold">
                          <AlertTriangle className="w-3 h-3" />
                          <span>Warning</span>
                        </span>
                      )}
                    </td>
                    <td className="py-3 pr-4 max-w-[230px]">
                      <p className="font-medium text-[#34312F] truncate" title={issue.entityLabel}>
                        {issue.entityLabel}
                      </p>
                      <span className="inline-block mt-0.5 px-2 py-0.5 rounded-full bg-[#FAF7F4] border border-[#EAE1D8] text-[#6B645E] text-[10px] font-medium">
                        {getCategoryLabel(issue.category)}
                      </span>
                    </td>
                    <td className="py-3 pr-4 max-w-[360px]">
                      <p className="font-medium text-[#34312F]">{issue.issue}</p>
                      <p className="text-[11px] text-[#6B645E] mt-0.5">{issue.details}</p>
                      <p className="text-[10px] text-[#8C715B] mt-0.5">Fix: {issue.suggestion}</p>
                    </td>
                    <td className="py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center justify-end gap-3">
                        {(() => {
                          const targetKind =
                            issue.category === 'alt'
                              ? 'alt_text'
                              : /missing meta description|category description missing|default meta description is empty/i.test(
                                    issue.issue
                                  )
                                ? 'meta_description'
                                : null;
                          const matchedTargets = targetKind
                            ? targetsByEntityKey.get(
                                `${issue.entityType}:${issue.entityId || 'global'}:${targetKind}`
                              )
                            : undefined;
                          if (!matchedTargets || matchedTargets.length === 0) return null;
                          return (
                            <button
                              type="button"
                              onClick={() => void handleGenerateAiFixes(matchedTargets)}
                              disabled={aiGenerating || aiApplying}
                              className="inline-flex items-center gap-1 text-[11px] font-medium text-[#A56572] hover:text-[#7D4450] hover:underline disabled:opacity-50 cursor-pointer"
                            >
                              <Sparkles className="w-3 h-3" />
                              <span>AI Fix</span>
                            </button>
                          );
                        })()}
                        {issue.entityType === 'article' && issue.entityId ? (
                          <button
                            type="button"
                            onClick={() => onEditArticle(issue.entityId)}
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-[#8C715B] hover:text-[#34312F] hover:underline cursor-pointer"
                          >
                            <Pencil className="w-3 h-3" />
                            <span>Edit SEO</span>
                          </button>
                        ) : (
                          <span className="text-[11px] text-[#7B736C] capitalize">{issue.entityType}</span>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
                {filteredIssues.length === 0 && (
                  <tr>
                    <td colSpan={4} className="py-8 text-center text-[#7B736C]">
                      {reviewsAltOrBrokenOnly
                        ? 'All published reviews have complete image alt text and zero broken internal links.'
                        : 'No SEO issues match your selected filter.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <div className="p-5 rounded-xl bg-[#F4F8F4] border border-[#D4E4D4] flex items-center gap-3 text-xs text-[#2D5F36]">
          <CheckCircle2 className="w-5 h-5 shrink-0" />
          <div>
            <p className="font-semibold">All SEO health checks passed</p>
            <p className="text-[11px] opacity-90 mt-0.5">
              Every checked page has complete meta tags, image alt text coverage is 100%, and zero broken internal links were detected.
            </p>
          </div>
        </div>
      ))}

      {/* Tab: Readability & Keyword Density */}
      {activeTab === 'content' && (
        <div className="space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-sm">
              <Search className="w-3.5 h-3.5 text-[#8C715B] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search articles or keywords..."
                className="w-full pl-9 pr-3 py-2 bg-[#FAF7F4] border border-[#E5DBD1] rounded-lg text-xs text-[#34312F] focus:outline-none focus:border-[#A56572]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              {(
                [
                  { id: 'all', label: `All (${report.articleMetrics.length})` },
                  { id: 'optimal', label: 'Optimal (0.5–2.5%)' },
                  { id: 'low', label: 'Low' },
                  { id: 'high', label: 'High' },
                  { id: 'missing', label: 'Missing' },
                  { id: 'auto', label: 'Auto-detected' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setDensityFilter(opt.id)}
                  className={`px-3 py-1.5 rounded-full border font-medium cursor-pointer transition-colors ${
                    densityFilter === opt.id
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
            <table className="w-full text-xs text-left min-w-[760px]">
              <thead>
                <tr className="border-b border-[#EFE8E1] text-[11px] uppercase tracking-wider text-[#7B736C]">
                  <th className="py-2.5 pr-4">Published Article</th>
                  <th className="py-2.5 pr-4">Words</th>
                  <th className="py-2.5 pr-4">Readability Score</th>
                  <th className="py-2.5 pr-4">Keyword &amp; Density</th>
                  <th className="py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F3ECE6]">
                {filteredMetrics.map((m) => {
                  const rTone = getReadabilityTone(m.readabilityLabel);
                  const dBadge = getDensityBadge(m.densityStatus);
                  return (
                    <tr key={m.articleId} className="hover:bg-[#FAF7F4]/70">
                      <td className="py-3 pr-4 max-w-[260px]">
                        <p className="font-medium text-[#34312F] truncate" title={m.title}>
                          {m.title}
                        </p>
                        <p className="text-[10px] text-[#7B736C] mt-0.5 tabular-nums">
                          {m.sentenceCount} sentences · avg {m.avgWordsPerSentence} words/sentence
                        </p>
                      </td>
                      <td className="py-3 pr-4 tabular-nums font-medium text-[#34312F]">
                        {m.wordCount.toLocaleString()}
                      </td>
                      <td className="py-3 pr-4 min-w-[175px]">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-[#34312F] tabular-nums w-8">
                            {m.wordCount > 0 ? m.readabilityScore : '—'}
                          </span>
                          <span className={`px-2 py-0.5 rounded-full border text-[10px] font-semibold ${rTone.badge}`}>
                            {m.wordCount > 0 ? m.readabilityLabel : 'Empty'}
                          </span>
                        </div>
                        <div className="h-1.5 w-32 rounded-full bg-[#EAE1D8] mt-1.5 overflow-hidden">
                          <div
                            className={`h-full rounded-full ${rTone.bar}`}
                            style={{ width: `${Math.min(100, Math.max(0, m.readabilityScore))}%` }}
                          />
                        </div>
                      </td>
                      <td className="py-3 pr-4 max-w-[240px]">
                        {m.primaryKeyword ? (
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-medium text-[#34312F] truncate max-w-[140px]" title={m.primaryKeyword}>
                                {m.primaryKeyword}
                              </span>
                              <span className={`px-2 py-0.5 rounded-full border text-[10px] font-semibold ${dBadge.cls}`}>
                                {dBadge.label}
                              </span>
                            </div>
                            <p className="text-[10px] text-[#7B736C] tabular-nums">
                              {m.keywordDensityPct}% density ({m.keywordOccurrences} {m.keywordOccurrences === 1 ? 'use' : 'uses'}) ·{' '}
                              {m.keywordSource === 'focus' ? 'Focus keyword' : 'Top body term'}
                            </p>
                          </div>
                        ) : (
                          <span className="text-[11px] text-[#7B736C]">No text to analyze</span>
                        )}
                      </td>
                      <td className="py-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onEditArticle(m.articleId)}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-[#8C715B] hover:text-[#34312F] hover:underline cursor-pointer"
                        >
                          <Pencil className="w-3 h-3" />
                          <span>Edit SEO</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {filteredMetrics.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-[#7B736C]">
                      No published articles match your selected filter.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Weekly Automated SEO Email Summary */}
      <SeoEmailDigestCard />
    </section>
  );
}
