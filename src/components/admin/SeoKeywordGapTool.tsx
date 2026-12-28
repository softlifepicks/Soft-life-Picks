import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Bookmark,
  BookmarkCheck,
  Check,
  Copy,
  Download,
  Info,
  Loader2,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Trophy,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { saveArticle } from '../../lib/cmsService';
import {
  fetchSeoCompetitorRankings,
  fetchSeoCompetitors,
  type SeoCompetitor,
  type SeoCompetitorRanking,
} from '../../lib/seoCompetitorTracker';
import {
  collectSiteFocusKeywords,
  estimateKeywordMetrics,
} from '../../lib/seoKeywordEstimator';
import {
  deleteSeoKeywordGap,
  exportKeywordGapsCsv,
  extractCompetitorKeywordGaps,
  fetchSeoKeywordGaps,
  runAiKeywordGapScan,
  saveSeoKeywordGap,
  updateSeoKeywordGapStatus,
  type EnrichedKeywordGapCandidate,
  type KeywordGapIntent,
  type KeywordGapPriority,
  type KeywordGapStatus,
  type SeoKeywordGap,
} from '../../lib/seoKeywordGap';
import type { Article, Category } from '../../types/cms';
import { ConfirmDialog } from './ConfirmDialog';

interface SeoKeywordGapToolProps {
  articles: Article[];
  categories?: Category[];
  onRefresh: () => Promise<void>;
  onOpenCompetitorsTab?: () => void;
}

type ViewTab = 'recommendations' | 'backlog';
type SourceFilter = 'all' | 'ai' | 'competitor';

const PILLAR_OPTIONS = [
  'All Pillars',
  'Beauty & Skincare',
  'Fashion & Style',
  'Home Decor & Organization',
  'Wellness & Self-Care',
  'Cozy Living & Lifestyle',
];

const PRIORITY_BADGE: Record<KeywordGapPriority, string> = {
  High: 'bg-[#F4F8F4] text-[#2D5F36] border-[#D4E4D4]',
  Medium: 'bg-[#FFFBF2] text-[#8B6524] border-[#EAD7B1]',
  Low: 'bg-[#F3ECE6] text-[#6B645E] border-[#DFD5CA]',
};

const INTENT_BADGE: Record<KeywordGapIntent, string> = {
  Commercial: 'bg-[#FAF0F2] text-[#7D4652] border-[#E8CFD4]',
  Transactional: 'bg-[#F4F8F4] text-[#2D5F36] border-[#D4E4D4]',
  Informational: 'bg-[#FAF7F4] text-[#5E5751] border-[#DFD5CA]',
};

const STATUS_BADGE: Record<KeywordGapStatus, string> = {
  saved: 'bg-[#FAF7F4] text-[#5E5751] border-[#DFD5CA]',
  planned: 'bg-[#FFFBF2] text-[#8B6524] border-[#EAD7B1]',
  assigned: 'bg-[#F4F8F4] text-[#2D5F36] border-[#D4E4D4]',
  dismissed: 'bg-[#F3ECE6] text-[#8A8078] border-[#DFD5CA]',
};

export function SeoKeywordGapTool({
  articles,
  categories = [],
  onRefresh,
  onOpenCompetitorsTab,
}: SeoKeywordGapToolProps) {
  const { authReady, isAuthorizedTeamMember, role } = useAuth();
  const canWrite = role === 'super_admin' || role === 'editor';

  const [viewTab, setViewTab] = useState<ViewTab>('recommendations');
  const [competitors, setCompetitors] = useState<SeoCompetitor[]>([]);
  const [competitorRankings, setCompetitorRankings] = useState<SeoCompetitorRanking[]>([]);
  const [savedGaps, setSavedGaps] = useState<SeoKeywordGap[]>([]);
  const [loadingData, setLoadingData] = useState(true);

  // Scan controls
  const [focusPillar, setFocusPillar] = useState('All Pillars');
  const [seedTopic, setSeedTopic] = useState('');
  const [targetCount, setTargetCount] = useState(14);
  const [scanning, setScanning] = useState(false);
  const [aiCandidates, setAiCandidates] = useState<EnrichedKeywordGapCandidate[]>([]);
  const [scanSummary, setScanSummary] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all');
  const [priorityFilter, setPriorityFilter] = useState<'all' | KeywordGapPriority>('all');
  const [intentFilter, setIntentFilter] = useState<'all' | KeywordGapIntent>('all');
  const [backlogStatusFilter, setBacklogStatusFilter] = useState<'all' | KeywordGapStatus>('all');

  // Action states
  const [copiedKw, setCopiedKw] = useState<string | null>(null);
  const [busyKeyword, setBusyKeyword] = useState<string | null>(null);
  const [assignTargetKw, setAssignTargetKw] = useState<{
    keyword: string;
    category: string;
    intent: KeywordGapIntent;
    priority: KeywordGapPriority;
    suggestedFormat: string;
    suggestedTitle: string;
    rationale: string;
    difficulty: number;
    opportunityScore: number;
    volumeLabel: string;
    source: 'ai' | 'competitor' | 'manual';
    existingGapId?: string;
  } | null>(null);
  const [selectedArticleId, setSelectedArticleId] = useState<string>(
    articles.find((a) => a.status === 'published')?.id || articles[0]?.id || ''
  );
  const [assigning, setAssigning] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<SeoKeywordGap | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadData = useCallback(async () => {
    if (!authReady || !isAuthorizedTeamMember) {
      setLoadingData(false);
      return;
    }
    setLoadingData(true);
    try {
      const [compList, rankList, gapList] = await Promise.all([
        fetchSeoCompetitors(50),
        fetchSeoCompetitorRankings(200),
        fetchSeoKeywordGaps(120),
      ]);
      setCompetitors(compList);
      setCompetitorRankings(rankList);
      setSavedGaps(gapList);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load saved keyword gaps.');
    } finally {
      setLoadingData(false);
    }
  }, [authReady, isAuthorizedTeamMember]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const publishedArticles = useMemo(
    () => articles.filter((a) => a.status === 'published'),
    [articles]
  );

  const siteFocusKeywords = useMemo(
    () => collectSiteFocusKeywords(articles),
    [articles]
  );

  const savedByKeyword = useMemo(() => {
    const map = new Map<string, SeoKeywordGap>();
    for (const g of savedGaps) {
      map.set(g.keyword.toLowerCase(), g);
    }
    return map;
  }, [savedGaps]);

  const competitorGaps = useMemo(
    () => extractCompetitorKeywordGaps(competitorRankings, articles),
    [competitorRankings, articles]
  );

  // Merge AI scan results + real logged competitor gaps, hiding dismissed keywords
  const allCandidates = useMemo(() => {
    const seen = new Set<string>();
    const out: EnrichedKeywordGapCandidate[] = [];
    for (const item of [...competitorGaps, ...aiCandidates]) {
      const key = item.keyword.toLowerCase();
      if (seen.has(key)) continue;
      const saved = savedByKeyword.get(key);
      if (saved?.status === 'dismissed') continue;
      seen.add(key);
      out.push(item);
    }
    return out.sort((a, b) => b.opportunityScore - a.opportunityScore);
  }, [competitorGaps, aiCandidates, savedByKeyword]);

  const filteredCandidates = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allCandidates.filter((item) => {
      if (sourceFilter !== 'all' && item.source !== sourceFilter) return false;
      if (priorityFilter !== 'all' && item.priority !== priorityFilter) return false;
      if (intentFilter !== 'all' && item.intent !== intentFilter) return false;
      if (!q) return true;
      return (
        item.keyword.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        item.suggestedTitle.toLowerCase().includes(q) ||
        item.rationale.toLowerCase().includes(q)
      );
    });
  }, [allCandidates, sourceFilter, priorityFilter, intentFilter, searchQuery]);

  const filteredBacklog = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return savedGaps.filter((item) => {
      if (backlogStatusFilter === 'all') {
        if (item.status === 'dismissed') return false;
      } else if (item.status !== backlogStatusFilter) {
        return false;
      }
      if (priorityFilter !== 'all' && item.priority !== priorityFilter) return false;
      if (intentFilter !== 'all' && item.intent !== intentFilter) return false;
      if (!q) return true;
      return (
        item.keyword.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        item.suggestedTitle.toLowerCase().includes(q) ||
        item.rationale.toLowerCase().includes(q)
      );
    });
  }, [savedGaps, backlogStatusFilter, priorityFilter, intentFilter, searchQuery]);

  const activeBacklogCount = useMemo(
    () => savedGaps.filter((g) => g.status !== 'dismissed').length,
    [savedGaps]
  );

  const categoryChartData = useMemo(() => {
    const map = new Map<string, { category: string; count: number; avgOpp: number; oppSum: number }>();
    const sourceRows = viewTab === 'backlog' ? filteredBacklog : allCandidates;
    for (const r of sourceRows) {
      const cat = r.category || 'Lifestyle';
      const entry = map.get(cat) || { category: cat, count: 0, avgOpp: 0, oppSum: 0 };
      entry.count += 1;
      entry.oppSum += r.opportunityScore;
      map.set(cat, entry);
    }
    return Array.from(map.values())
      .map((e) => ({
        category: e.category,
        Opportunities: e.count,
        AvgOpportunity: Math.round(e.oppSum / e.count),
      }))
      .sort((a, b) => b.Opportunities - a.Opportunities)
      .slice(0, 7);
  }, [viewTab, filteredBacklog, allCandidates]);

  const handleRunGapScan = async () => {
    if (!canWrite) return;
    setScanning(true);
    setError(null);
    setNotice(null);
    try {
      const excludedKeywords = [
        ...savedGaps.map((g) => g.keyword),
        ...aiCandidates.map((c) => c.keyword),
      ].slice(0, 150);

      const resp = await runAiKeywordGapScan({
        existingKeywords: siteFocusKeywords.slice(0, 150),
        existingTitles: publishedArticles.map((a) => a.title).slice(0, 100),
        categories: categories.map((c) => c.name).slice(0, 20),
        competitorDomains: competitors.map((c) => c.domain).slice(0, 20),
        excludedKeywords,
        focusPillar: focusPillar === 'All Pillars' ? undefined : focusPillar,
        seedTopic: seedTopic.trim() || undefined,
        count: targetCount,
      });

      const enriched: EnrichedKeywordGapCandidate[] = resp.recommendations.map((rec) => {
        const est = estimateKeywordMetrics(rec.keyword, articles);
        return {
          ...rec,
          difficulty: est?.difficulty ?? 42,
          difficultyLabel: est?.difficultyLabel ?? 'Moderate',
          volumeMin: est?.volumeMin ?? 0,
          volumeMax: est?.volumeMax ?? 0,
          volumeMid: est?.volumeMid ?? 0,
          volumeLabel: est?.volumeLabel ?? '—',
          opportunityScore: est?.opportunityScore ?? 70,
          source: 'ai',
        };
      });

      setAiCandidates((prev) => {
        const seen = new Set(enriched.map((e) => e.keyword.toLowerCase()));
        return [...enriched, ...prev.filter((p) => !seen.has(p.keyword.toLowerCase()))].slice(0, 60);
      });
      setScanSummary(
        resp.summary || `Discovered ${enriched.length} new feminine lifestyle keyword opportunities.`
      );
      setViewTab('recommendations');
      setNotice(
        `Added ${enriched.length} untargeted keyword recommendation${enriched.length === 1 ? '' : 's'} not currently covered on SoftLifePicks.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to run keyword gap analysis.');
    } finally {
      setScanning(false);
    }
  };

  const handleSaveCandidate = async (
    item: EnrichedKeywordGapCandidate,
    status: KeywordGapStatus = 'saved'
  ) => {
    if (!canWrite) return;
    setBusyKeyword(item.keyword);
    setError(null);
    setNotice(null);
    try {
      await saveSeoKeywordGap({
        keyword: item.keyword,
        category: item.category,
        intent: item.intent,
        priority: item.priority,
        suggestedFormat: item.suggestedFormat,
        suggestedTitle: item.suggestedTitle,
        rationale: item.rationale,
        status,
        source: item.source,
        difficulty: item.difficulty,
        opportunityScore: item.opportunityScore,
        volumeLabel: item.volumeLabel,
      });
      await loadData();
      setNotice(
        status === 'dismissed'
          ? `Dismissed "${item.keyword}" from future scans.`
          : `Saved "${item.keyword}" to your content backlog.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update keyword gap.');
    } finally {
      setBusyKeyword(null);
    }
  };

  const handleUpdateBacklogStatus = async (gap: SeoKeywordGap, status: KeywordGapStatus) => {
    if (!canWrite) return;
    setBusyKeyword(gap.keyword);
    setError(null);
    try {
      await updateSeoKeywordGapStatus(gap.id, status);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update backlog status.');
    } finally {
      setBusyKeyword(null);
    }
  };

  const handleConfirmAssign = async () => {
    if (!assignTargetKw || !selectedArticleId || !canWrite) return;
    const article = articles.find((a) => a.id === selectedArticleId);
    if (!article) return;
    setAssigning(true);
    setError(null);
    setNotice(null);
    try {
      const existing = (article.focusKeywords || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const merged = existing.some(
        (k) => k.toLowerCase() === assignTargetKw.keyword.toLowerCase()
      )
        ? existing
        : [assignTargetKw.keyword, ...existing];

      await saveArticle(
        { ...article, focusKeywords: merged.join(', ') },
        false,
        { skipRevision: true }
      );

      await saveSeoKeywordGap({
        id: assignTargetKw.existingGapId,
        keyword: assignTargetKw.keyword,
        category: assignTargetKw.category,
        intent: assignTargetKw.intent,
        priority: assignTargetKw.priority,
        suggestedFormat: assignTargetKw.suggestedFormat,
        suggestedTitle: assignTargetKw.suggestedTitle,
        rationale: assignTargetKw.rationale,
        status: 'assigned',
        source: assignTargetKw.source,
        difficulty: assignTargetKw.difficulty,
        opportunityScore: assignTargetKw.opportunityScore,
        volumeLabel: assignTargetKw.volumeLabel,
        assignedArticleId: article.id,
        assignedArticleTitle: article.title,
      });

      await Promise.all([onRefresh(), loadData()]);
      setNotice(`Assigned "${assignTargetKw.keyword}" to "${article.title}".`);
      setAssignTargetKw(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to assign keyword.');
    } finally {
      setAssigning(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!pendingDelete) return;
    setDeleting(true);
    setError(null);
    try {
      await deleteSeoKeywordGap(pendingDelete.id);
      setPendingDelete(null);
      await loadData();
      setNotice(`Deleted "${pendingDelete.keyword}" from your backlog.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete saved keyword.');
      setPendingDelete(null);
    } finally {
      setDeleting(false);
    }
  };

  const copyKeyword = async (kw: string) => {
    try {
      await navigator.clipboard.writeText(kw);
      setCopiedKw(kw);
      setTimeout(() => setCopiedKw(null), 1500);
    } catch {
      setCopiedKw(null);
    }
  };

  const handleExport = () => {
    if (viewTab === 'backlog') {
      exportKeywordGapsCsv(filteredBacklog);
    } else {
      exportKeywordGapsCsv(
        filteredCandidates.map((c) => ({
          ...c,
          status: savedByKeyword.get(c.keyword.toLowerCase())?.status || 'candidate',
        }))
      );
    }
  };

  if (loadingData) {
    return (
      <div className="bg-white border border-[#EAE1D8] rounded-xl p-10 text-center text-sm text-[#7B736C]">
        Loading keyword gap analyzer...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Scanner Header & Controls */}
      <section className="bg-white border border-[#EAE1D8] rounded-xl p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-[#A56572]" />
              <h2 className="font-serif text-2xl font-semibold text-[#34312F]">
                Automated Keyword Gap Analysis
              </h2>
            </div>
            <p className="text-xs text-[#6B645E] max-w-2xl leading-relaxed">
              Automatically compares your{' '}
              <span className="font-medium text-[#34312F]">
                {siteFocusKeywords.length} existing focus keyword{siteFocusKeywords.length === 1 ? '' : 's'}
              </span>{' '}
              and{' '}
              <span className="font-medium text-[#34312F]">
                {publishedArticles.length} published article{publishedArticles.length === 1 ? '' : 's'}
              </span>{' '}
              against tracked feminine lifestyle competitors to surface high-potential topics you aren&apos;t targeting yet.
            </p>
          </div>

          <button
            type="button"
            onClick={handleExport}
            disabled={viewTab === 'backlog' ? filteredBacklog.length === 0 : filteredCandidates.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white border border-[#DFD5CA] text-[#34312F] text-xs font-medium rounded-lg hover:bg-[#FAF7F4] disabled:opacity-50 cursor-pointer shrink-0 self-start"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>
        </div>

        {/* Controls */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 pt-1">
          <div className="md:col-span-3">
            <label className="block text-[11px] font-medium text-[#5E5751] mb-1">
              Lifestyle Pillar
            </label>
            <select
              value={focusPillar}
              onChange={(e) => setFocusPillar(e.target.value)}
              className="w-full px-3 py-2 bg-white border border-[#DFD5CA] rounded-lg text-xs"
            >
              {PILLAR_OPTIONS.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-5">
            <label className="block text-[11px] font-medium text-[#5E5751] mb-1">
              Optional Topic / Angle Focus
            </label>
            <input
              type="text"
              value={seedTopic}
              onChange={(e) => setSeedTopic(e.target.value)}
              placeholder="e.g., quiet luxury workwear, clean skincare dupes, small bedroom storage..."
              className="w-full px-3 py-2 bg-[#FAF7F4] border border-[#DFD5CA] rounded-lg text-xs focus:outline-none focus:border-[#A56572]"
            />
          </div>

          <div className="md:col-span-2">
            <label className="block text-[11px] font-medium text-[#5E5751] mb-1">
              Ideas per Scan
            </label>
            <select
              value={targetCount}
              onChange={(e) => setTargetCount(Number(e.target.value))}
              className="w-full px-3 py-2 bg-white border border-[#DFD5CA] rounded-lg text-xs"
            >
              <option value={10}>10 keywords</option>
              <option value={14}>14 keywords</option>
              <option value={18}>18 keywords</option>
            </select>
          </div>

          <div className="md:col-span-2 flex items-end">
            <button
              type="button"
              disabled={scanning || !canWrite}
              onClick={handleRunGapScan}
              className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-[#34312F] hover:bg-[#4B4643] text-white text-xs font-medium rounded-lg disabled:opacity-60 cursor-pointer"
            >
              {scanning ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Scanning...</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Find Gaps</span>
                </>
              )}
            </button>
          </div>
        </div>

        <div className="flex items-start gap-2 px-3.5 py-2.5 bg-[#FAF7F4] border border-[#EAE1D8] rounded-lg text-[11px] text-[#6B645E]">
          <Info className="w-3.5 h-3.5 text-[#A56572] shrink-0 mt-0.5" />
          <span>
            <strong className="text-[#34312F]">Competitor Gap</strong> rows come directly from your logged rankings against tracked publications.{' '}
            <strong className="text-[#34312F]">AI Opportunity</strong> rows are automatically filtered to exclude your existing focus keywords and article titles, paired with heuristic difficulty and monthly volume estimates—validate exact search demand in Google Search Console or Ahrefs.
          </span>
        </div>

        {scanSummary && (
          <div className="px-3.5 py-2.5 bg-[#FAF0F2] border border-[#E8CFD4] rounded-lg text-xs text-[#5E3A43]">
            {scanSummary}
          </div>
        )}
        {error && (
          <div className="p-3 bg-[#FDF2F2] border border-[#F1D5D5] rounded-lg text-xs text-[#9E3535]">
            {error}
          </div>
        )}
        {notice && (
          <div className="p-3 bg-[#F4F8F4] border border-[#D4E4D4] rounded-lg text-xs text-[#2D5F36]">
            {notice}
          </div>
        )}
      </section>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-[#EAE1D8] rounded-xl p-4 space-y-1">
          <p className="text-[11px] uppercase tracking-wider text-[#7B736C] font-medium">
            Site Keywords Targeted
          </p>
          <p className="font-serif text-3xl font-semibold text-[#34312F] tabular-nums">
            {siteFocusKeywords.length}
          </p>
          <p className="text-[11px] text-[#7B736C]">
            Across {publishedArticles.length} published post{publishedArticles.length === 1 ? '' : 's'}
          </p>
        </div>

        <div className="bg-white border border-[#EAE1D8] rounded-xl p-4 space-y-1">
          <p className="text-[11px] uppercase tracking-wider text-[#A56572] font-medium">
            New AI Opportunities
          </p>
          <p className="font-serif text-3xl font-semibold text-[#A56572] tabular-nums">
            {aiCandidates.filter((c) => savedByKeyword.get(c.keyword.toLowerCase())?.status !== 'dismissed').length}
          </p>
          <p className="text-[11px] text-[#7B736C]">
            Not yet targeted on site
          </p>
        </div>

        <div className="bg-white border border-[#EAE1D8] rounded-xl p-4 space-y-1">
          <p className="text-[11px] uppercase tracking-wider text-[#8B6524] font-medium">
            Competitor Gaps
          </p>
          <p className="font-serif text-3xl font-semibold text-[#8B6524] tabular-nums">
            {competitorGaps.length}
          </p>
          <p className="text-[11px] text-[#7B736C]">
            {competitors.length === 0 ? (
              onOpenCompetitorsTab ? (
                <button
                  type="button"
                  onClick={onOpenCompetitorsTab}
                  className="text-[#A56572] hover:underline cursor-pointer"
                >
                  Add competitors to compare
                </button>
              ) : (
                'No competitors logged yet'
              )
            ) : (
              `From ${competitors.length} tracked rival${competitors.length === 1 ? '' : 's'}`
            )}
          </p>
        </div>

        <div className="bg-white border border-[#EAE1D8] rounded-xl p-4 space-y-1">
          <p className="text-[11px] uppercase tracking-wider text-[#2D5F36] font-medium">
            Saved Content Backlog
          </p>
          <p className="font-serif text-3xl font-semibold text-[#2D5F36] tabular-nums">
            {activeBacklogCount}
          </p>
          <p className="text-[11px] text-[#7B736C]">
            Persisted across sessions
          </p>
        </div>
      </div>

      {/* Category Distribution Chart */}
      {categoryChartData.length > 0 && (
        <section className="bg-white border border-[#EAE1D8] rounded-xl p-6 space-y-3">
          <div>
            <h3 className="font-serif text-lg font-semibold text-[#34312F]">
              Opportunity Distribution by Lifestyle Category
            </h3>
            <p className="text-xs text-[#7B736C]">
              Shows where your largest untapped feminine lifestyle keyword clusters sit.
            </p>
          </div>
          <div className="h-52 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={categoryChartData} margin={{ top: 8, right: 12, left: -16, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#EFE8E1" />
                <XAxis
                  dataKey="category"
                  tick={{ fontSize: 11, fill: '#6B645E' }}
                  axisLine={{ stroke: '#EAE1D8' }}
                  tickLine={false}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fontSize: 11, fill: '#6B645E' }}
                  axisLine={{ stroke: '#EAE1D8' }}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#FFFDFA',
                    borderColor: '#EAE1D8',
                    borderRadius: '10px',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="Opportunities" fill="#A56572" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      )}

      {/* Main Results / Backlog Table */}
      <section className="bg-white border border-[#EAE1D8] rounded-xl overflow-hidden">
        <div className="p-5 border-b border-[#EFE8E1] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="inline-flex items-center gap-1 p-1 bg-[#FAF7F4] border border-[#EAE1D8] rounded-lg self-start">
            <button
              type="button"
              onClick={() => setViewTab('recommendations')}
              className={`px-3.5 py-1.5 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                viewTab === 'recommendations'
                  ? 'bg-white text-[#34312F] shadow-xs'
                  : 'text-[#6B645E] hover:text-[#34312F]'
              }`}
            >
              Gap Opportunities ({allCandidates.length})
            </button>
            <button
              type="button"
              onClick={() => setViewTab('backlog')}
              className={`px-3.5 py-1.5 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                viewTab === 'backlog'
                  ? 'bg-white text-[#34312F] shadow-xs'
                  : 'text-[#6B645E] hover:text-[#34312F]'
              }`}
            >
              Saved Backlog ({activeBacklogCount})
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#8A8078] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search keywords or titles..."
                className="pl-8 pr-3 py-1.5 bg-[#FAF7F4] border border-[#DFD5CA] rounded-lg text-xs"
              />
            </div>

            {viewTab === 'recommendations' ? (
              <select
                value={sourceFilter}
                onChange={(e) => setSourceFilter(e.target.value as SourceFilter)}
                aria-label="Filter by source"
                className="px-2.5 py-1.5 bg-white border border-[#DFD5CA] rounded-lg text-xs"
              >
                <option value="all">All Sources</option>
                <option value="competitor">Competitor Gaps</option>
                <option value="ai">AI Opportunities</option>
              </select>
            ) : (
              <select
                value={backlogStatusFilter}
                onChange={(e) =>
                  setBacklogStatusFilter(e.target.value as 'all' | KeywordGapStatus)
                }
                aria-label="Filter by status"
                className="px-2.5 py-1.5 bg-white border border-[#DFD5CA] rounded-lg text-xs"
              >
                <option value="all">Active (excl. dismissed)</option>
                <option value="saved">Saved</option>
                <option value="planned">Planned</option>
                <option value="assigned">Assigned</option>
                <option value="dismissed">Dismissed</option>
              </select>
            )}

            <select
              value={priorityFilter}
              onChange={(e) =>
                setPriorityFilter(e.target.value as 'all' | KeywordGapPriority)
              }
              aria-label="Filter by priority"
              className="px-2.5 py-1.5 bg-white border border-[#DFD5CA] rounded-lg text-xs"
            >
              <option value="all">All Priorities</option>
              <option value="High">High Priority</option>
              <option value="Medium">Medium Priority</option>
              <option value="Low">Low Priority</option>
            </select>

            <select
              value={intentFilter}
              onChange={(e) =>
                setIntentFilter(e.target.value as 'all' | KeywordGapIntent)
              }
              aria-label="Filter by intent"
              className="px-2.5 py-1.5 bg-white border border-[#DFD5CA] rounded-lg text-xs"
            >
              <option value="all">All Intents</option>
              <option value="Commercial">Commercial</option>
              <option value="Transactional">Transactional</option>
              <option value="Informational">Informational</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          {viewTab === 'recommendations' ? (
            <table className="w-full text-xs">
              <thead className="bg-[#FAF7F4] border-b border-[#EAE1D8] uppercase tracking-wider text-[#7B736C]">
                <tr>
                  <th className="text-left px-5 py-3 font-medium">Keyword &amp; Angle</th>
                  <th className="text-left px-3 py-3 font-medium">Source</th>
                  <th className="text-left px-3 py-3 font-medium">Category</th>
                  <th className="text-left px-3 py-3 font-medium">Intent</th>
                  <th className="text-left px-3 py-3 font-medium">Est. Difficulty</th>
                  <th className="text-left px-3 py-3 font-medium">Opportunity</th>
                  <th className="text-right px-5 py-3 font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F3ECE6]">
                {filteredCandidates.map((item) => {
                  const savedRecord = savedByKeyword.get(item.keyword.toLowerCase());
                  const isBusy = busyKeyword === item.keyword;
                  return (
                    <tr key={`${item.source}-${item.keyword}`} className="hover:bg-[#FAF7F4]/60 align-top">
                      <td className="px-5 py-3 max-w-[320px] space-y-1">
                        <div className="flex items-center gap-1.5">
                          <span className="font-semibold text-[#34312F]">{item.keyword}</span>
                          <span
                            className={`px-1.5 py-0.5 rounded border text-[10px] font-medium ${PRIORITY_BADGE[item.priority]}`}
                          >
                            {item.priority}
                          </span>
                        </div>
                        <p className="text-[11px] font-medium text-[#5E5751]">
                          {item.suggestedFormat}: {item.suggestedTitle}
                        </p>
                        <p className="text-[11px] text-[#7B736C] leading-snug">{item.rationale}</p>
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        {item.source === 'competitor' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded border bg-[#FFFBF2] border-[#EAD7B1] text-[#8B6524] text-[10px] font-medium">
                            <Trophy className="w-2.5 h-2.5" />
                            <span>{item.competitorHint || 'Competitor'}</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded border bg-[#FAF0F2] border-[#E8CFD4] text-[#7D4652] text-[10px] font-medium">
                            <Sparkles className="w-2.5 h-2.5" />
                            <span>AI Gap</span>
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-3 text-[#5E5751] whitespace-nowrap">{item.category}</td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        <span
                          className={`inline-block px-2 py-0.5 rounded border text-[10px] font-medium ${INTENT_BADGE[item.intent]}`}
                        >
                          {item.intent}
                        </span>
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap tabular-nums">
                        <p className="font-semibold text-[#34312F]">{item.difficulty}/100</p>
                        <p className="text-[10px] text-[#7B736C]">{item.volumeLabel}</p>
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap tabular-nums font-semibold text-[#2D5F36]">
                        {item.opportunityScore}/100
                      </td>
                      <td className="px-5 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => copyKeyword(item.keyword)}
                            title="Copy keyword"
                            className="p-1.5 text-[#7B736C] hover:text-[#34312F] rounded hover:bg-[#F3ECE6] cursor-pointer"
                          >
                            {copiedKw === item.keyword ? (
                              <Check className="w-3.5 h-3.5 text-[#2D5F36]" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                          {canWrite && (
                            <>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleSaveCandidate(item, 'saved')}
                                title={savedRecord ? 'Saved in backlog' : 'Save to backlog'}
                                className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] font-medium cursor-pointer disabled:opacity-50 ${
                                  savedRecord
                                    ? 'bg-[#F4F8F4] border-[#D4E4D4] text-[#2D5F36]'
                                    : 'bg-white border-[#DFD5CA] text-[#34312F] hover:bg-[#FAF7F4]'
                                }`}
                              >
                                {savedRecord ? (
                                  <BookmarkCheck className="w-3 h-3" />
                                ) : (
                                  <Bookmark className="w-3 h-3" />
                                )}
                                <span>{savedRecord ? 'Saved' : 'Save'}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setAssignTargetKw({
                                    ...item,
                                    existingGapId: savedRecord?.id,
                                  })
                                }
                                title="Assign to an existing article"
                                className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#34312F] text-white text-[11px] font-medium hover:bg-[#4B4643] cursor-pointer"
                              >
                                <Plus className="w-3 h-3" />
                                <span>Assign</span>
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleSaveCandidate(item, 'dismissed')}
                                title="Dismiss keyword"
                                className="p-1.5 text-[#8A8078] hover:text-[#9E3535] rounded hover:bg-[#FDF2F2] cursor-pointer disabled:opacity-50"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {filteredCandidates.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-5 py-10 text-center text-xs text-[#7B736C]">
                      {allCandidates.length === 0
                        ? 'Click "Find Gaps" above to run an automated keyword gap analysis across your published posts and discover high-potential feminine lifestyle keywords.'
                        : 'No gap recommendations match your current search or filter.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          ) : (
            <table className="w-full text-xs">
              <thead className="bg-[#FAF7F4] border-b border-[#EAE1D8] uppercase tracking-wider text-[#7B736C]">
                <tr>
                  <th className="text-left px-5 py-3 font-medium">Keyword &amp; Angle</th>
                  <th className="text-left px-3 py-3 font-medium">Category</th>
                  <th className="text-left px-3 py-3 font-medium">Opportunity</th>
                  <th className="text-left px-3 py-3 font-medium">Status</th>
                  <th className="text-right px-5 py-3 font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F3ECE6]">
                {filteredBacklog.map((gap) => (
                  <tr key={gap.id} className="hover:bg-[#FAF7F4]/60 align-top">
                    <td className="px-5 py-3 max-w-[360px] space-y-1">
                      <div className="flex items-center gap-1.5">
                        <span className="font-semibold text-[#34312F]">{gap.keyword}</span>
                        <span
                          className={`px-1.5 py-0.5 rounded border text-[10px] font-medium ${PRIORITY_BADGE[gap.priority]}`}
                        >
                          {gap.priority}
                        </span>
                      </div>
                      <p className="text-[11px] font-medium text-[#5E5751]">
                        {gap.suggestedFormat}: {gap.suggestedTitle}
                      </p>
                      <p className="text-[11px] text-[#7B736C]">{gap.rationale}</p>
                      {gap.assignedArticleTitle && (
                        <p className="text-[11px] text-[#2D5F36] font-medium">
                          Assigned to: {gap.assignedArticleTitle}
                        </p>
                      )}
                    </td>
                    <td className="px-3 py-3 text-[#5E5751] whitespace-nowrap">
                      <p>{gap.category}</p>
                      <p className="text-[10px] text-[#7B736C]">{gap.intent}</p>
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap tabular-nums">
                      <p className="font-semibold text-[#2D5F36]">{gap.opportunityScore}/100</p>
                      <p className="text-[10px] text-[#7B736C]">Diff: {gap.difficulty}/100</p>
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap">
                      {canWrite ? (
                        <select
                          value={gap.status}
                          disabled={busyKeyword === gap.keyword}
                          onChange={(e) =>
                            handleUpdateBacklogStatus(gap, e.target.value as KeywordGapStatus)
                          }
                          aria-label={`Status for ${gap.keyword}`}
                          className={`px-2 py-1 rounded border text-[11px] font-medium ${STATUS_BADGE[gap.status]}`}
                        >
                          <option value="saved">Saved</option>
                          <option value="planned">Planned</option>
                          <option value="assigned">Assigned</option>
                          <option value="dismissed">Dismissed</option>
                        </select>
                      ) : (
                        <span
                          className={`inline-block px-2 py-0.5 rounded border text-[10px] font-medium capitalize ${STATUS_BADGE[gap.status]}`}
                        >
                          {gap.status}
                        </span>
                      )}
                    </td>
                    <td className="px-5 py-3 text-right whitespace-nowrap space-x-2">
                      {canWrite && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              setAssignTargetKw({
                                keyword: gap.keyword,
                                category: gap.category,
                                intent: gap.intent,
                                priority: gap.priority,
                                suggestedFormat: gap.suggestedFormat,
                                suggestedTitle: gap.suggestedTitle,
                                rationale: gap.rationale,
                                difficulty: gap.difficulty,
                                opportunityScore: gap.opportunityScore,
                                volumeLabel: gap.volumeLabel,
                                source: gap.source,
                                existingGapId: gap.id,
                              })
                            }
                            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#34312F] text-white text-[11px] font-medium hover:bg-[#4B4643] cursor-pointer"
                          >
                            <Plus className="w-3 h-3" />
                            <span>Assign</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setPendingDelete(gap)}
                            aria-label={`Delete ${gap.keyword}`}
                            className="p-1.5 text-[#8A8078] hover:text-[#9E3535] rounded hover:bg-[#FDF2F2] cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
                {filteredBacklog.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-5 py-10 text-center text-xs text-[#7B736C]">
                      No saved keyword gaps match this view yet. Save promising ideas from the &ldquo;Gap Opportunities&rdquo; tab.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
        </div>
      </section>

      {/* Assign to Article Modal */}
      {assignTargetKw && (
        <div
          className="fixed inset-0 z-[70] bg-[#312D2A]/40 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-[#FFFDFA] border border-[#EAE1D6] rounded-2xl w-full max-w-md p-6 space-y-4 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-serif text-xl font-semibold text-[#34312F]">
                  Assign Focus Keyword
                </h3>
                <p className="text-xs text-[#6B645E] mt-1">
                  Add <span className="font-semibold text-[#34312F]">&ldquo;{assignTargetKw.keyword}&rdquo;</span> to an article&apos;s focus keywords and mark it assigned in your backlog.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAssignTargetKw(null)}
                className="p-1 text-[#7B736C] hover:text-[#34312F] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-[#5E5751] mb-1">
                Choose Article
              </label>
              <select
                value={selectedArticleId}
                onChange={(e) => setSelectedArticleId(e.target.value)}
                className="w-full px-3 py-2 bg-white border border-[#DFD5CA] rounded-lg text-xs"
              >
                {articles.map((art) => (
                  <option key={art.id} value={art.id}>
                    {art.title} ({art.status})
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setAssignTargetKw(null)}
                className="px-4 py-2 border border-[#DFD5CA] bg-white rounded-lg text-xs cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={assigning || !selectedArticleId}
                onClick={handleConfirmAssign}
                className="px-5 py-2 bg-[#34312F] text-white rounded-lg text-xs font-medium hover:bg-[#4B4643] disabled:opacity-60 cursor-pointer"
              >
                {assigning ? 'Assigning...' : 'Assign Keyword'}
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        title="Delete saved keyword gap?"
        description={`Remove "${pendingDelete?.keyword || ''}" from your saved keyword gap backlog?`}
        confirmLabel="Delete Keyword"
        busy={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setPendingDelete(null)}
      />
    </div>
  );
}
