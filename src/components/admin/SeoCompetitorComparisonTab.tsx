import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowUpDown,
  Check,
  Download,
  ExternalLink,
  Globe,
  Info,
  Pencil,
  Plus,
  Search,
  Trash2,
  TrendingDown,
  TrendingUp,
  Trophy,
  Upload,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { parseFocusKeywords } from '../../lib/seoAdvancedTools';
import { getArticleUrl } from '../../lib/seo';
import {
  buildCompetitorCsvTemplate,
  classifyRankingComparison,
  computeCompetitorSummary,
  deleteSeoCompetitor,
  deleteSeoCompetitorRanking,
  exportCompetitorRankingsCsv,
  fetchSeoCompetitorRankings,
  fetchSeoCompetitors,
  getPositionDelta,
  getTodayDateString,
  normalizeDomain,
  parseCompetitorRankingsCsv,
  PRESET_FEMININE_COMPETITORS,
  saveSeoCompetitor,
  saveSeoCompetitorRanking,
  type ComparisonOutcome,
  type CompetitorPreset,
  type SeoCompetitor,
  type SeoCompetitorRanking,
} from '../../lib/seoCompetitorTracker';
import type { Article } from '../../types/cms';
import { ConfirmDialog } from './ConfirmDialog';

interface SeoCompetitorComparisonTabProps {
  articles: Article[];
}

type OutcomeFilter = 'all' | ComparisonOutcome;
type SortKey = 'keyword' | 'ourPosition' | 'competitorPosition' | 'delta' | 'monthlyVolume' | 'checkedDate';
type SortDir = 'asc' | 'desc';

interface RankingFormState {
  id?: string;
  keyword: string;
  competitorId: string;
  ourPosition: string;
  competitorPosition: string;
  monthlyVolume: string;
  ourUrl: string;
  competitorUrl: string;
  checkedDate: string;
  notes: string;
}

const OUTCOME_META: Record<
  ComparisonOutcome,
  { label: string; className: string }
> = {
  winning: {
    label: 'Winning',
    className: 'bg-[#F4F8F4] text-[#2D5F36] border-[#D4E4D4]',
  },
  tied: {
    label: 'Tied',
    className: 'bg-[#FFFBF2] text-[#8B6524] border-[#EAD7B1]',
  },
  losing: {
    label: 'Behind',
    className: 'bg-[#FDF2F2] text-[#9E3535] border-[#F1D5D5]',
  },
  gap: {
    label: 'Content Gap',
    className: 'bg-[#FAF0F2] text-[#A56572] border-[#E8CFD4]',
  },
  unranked: {
    label: 'Unranked',
    className: 'bg-[#F3ECE6] text-[#6B645E] border-[#DFD5CA]',
  },
};

function downloadCsvFile(filename: string, csvText: string) {
  const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function emptyRankingForm(defaultCompetitorId = ''): RankingFormState {
  return {
    keyword: '',
    competitorId: defaultCompetitorId,
    ourPosition: '',
    competitorPosition: '',
    monthlyVolume: '',
    ourUrl: '',
    competitorUrl: '',
    checkedDate: getTodayDateString(),
    notes: '',
  };
}

function safeExternalHref(raw: string): string | null {
  const trimmed = (raw || '').trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('/')) return trimmed;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return null;
}

export function SeoCompetitorComparisonTab({ articles }: SeoCompetitorComparisonTabProps) {
  const { authReady, isAuthorizedTeamMember, role } = useAuth();
  const canWrite = role === 'super_admin' || role === 'editor';

  const [competitors, setCompetitors] = useState<SeoCompetitor[]>([]);
  const [rankings, setRankings] = useState<SeoCompetitorRanking[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Competitor management UI
  const [showAddCompetitor, setShowAddCompetitor] = useState(false);
  const [compName, setCompName] = useState('');
  const [compDomain, setCompDomain] = useState('');
  const [compNiche, setCompNiche] = useState('');
  const [savingCompetitor, setSavingCompetitor] = useState(false);
  const [addingPresetDomain, setAddingPresetDomain] = useState<string | null>(null);
  const [pendingDeleteCompetitor, setPendingDeleteCompetitor] = useState<SeoCompetitor | null>(null);
  const [deletingCompetitor, setDeletingCompetitor] = useState(false);

  // Ranking form UI
  const [showRankingForm, setShowRankingForm] = useState(false);
  const [rankingForm, setRankingForm] = useState<RankingFormState>(emptyRankingForm());
  const [savingRanking, setSavingRanking] = useState(false);
  const [pendingDeleteRanking, setPendingDeleteRanking] = useState<SeoCompetitorRanking | null>(null);
  const [deletingRanking, setDeletingRanking] = useState(false);

  // CSV Import UI
  const [showImportPanel, setShowImportPanel] = useState(false);
  const [csvText, setCsvText] = useState('');
  const [importingCsv, setImportingCsv] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Table filter & sort state
  const [searchQuery, setSearchQuery] = useState('');
  const [competitorFilter, setCompetitorFilter] = useState<string>('all');
  const [outcomeFilter, setOutcomeFilter] = useState<OutcomeFilter>('all');
  const [sortKey, setSortKey] = useState<SortKey>('delta');
  const [sortDir, setSortDir] = useState<SortDir>('asc');

  const loadData = useCallback(async () => {
    if (!authReady || !isAuthorizedTeamMember) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [compList, rankList] = await Promise.all([
        fetchSeoCompetitors(50),
        fetchSeoCompetitorRankings(200),
      ]);
      setCompetitors(compList);
      setRankings(rankList);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to load competitor keyword data.'
      );
    } finally {
      setLoading(false);
    }
  }, [authReady, isAuthorizedTeamMember]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const summary = useMemo(
    () => computeCompetitorSummary(competitors, rankings),
    [competitors, rankings]
  );

  const trackedDomainSet = useMemo(
    () => new Set(competitors.map((c) => normalizeDomain(c.domain))),
    [competitors]
  );

  // Extract real published focus keywords -> article URL mapping for quick-fill
  const focusKeywordSuggestions = useMemo(() => {
    const map = new Map<string, { keyword: string; url: string; title: string }>();
    const published = articles.filter((a) => a.status === 'published');
    for (const art of published) {
      const kws = parseFocusKeywords(art.focusKeywords);
      const artPath = getArticleUrl(art);
      const fullUrl = artPath.startsWith('http') ? artPath : `https://softlifepicks.com${artPath}`;
      for (const kw of kws) {
        const lower = kw.toLowerCase();
        if (!map.has(lower)) {
          map.set(lower, { keyword: kw, url: fullUrl, title: art.title });
        }
      }
    }
    return Array.from(map.values()).sort((a, b) => a.keyword.localeCompare(b.keyword));
  }, [articles]);

  const positionChartData = useMemo(
    () =>
      summary.byCompetitor
        .filter((c) => c.ourAvgPosition !== null || c.competitorAvgPosition !== null)
        .map((c) => ({
          name: c.competitorName,
          SoftLifePicks: c.ourAvgPosition ?? 0,
          Competitor: c.competitorAvgPosition ?? 0,
        })),
    [summary.byCompetitor]
  );

  const breakdownChartData = useMemo(
    () =>
      summary.byCompetitor
        .filter((c) => c.trackedCount > 0)
        .map((c) => ({
          name: c.competitorName,
          Winning: c.winning,
          Tied: c.tied,
          Behind: c.losing,
          'Content Gap': c.gap,
        })),
    [summary.byCompetitor]
  );

  const filteredRankings = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = rankings
      .map((r) => ({
        row: r,
        outcome: classifyRankingComparison(r.ourPosition, r.competitorPosition),
        delta: getPositionDelta(r.ourPosition, r.competitorPosition),
      }))
      .filter(({ row, outcome }) => {
        if (competitorFilter !== 'all' && row.competitorId !== competitorFilter) return false;
        if (outcomeFilter !== 'all' && outcome !== outcomeFilter) return false;
        if (!q) return true;
        return (
          row.keyword.toLowerCase().includes(q) ||
          row.competitorName.toLowerCase().includes(q) ||
          row.competitorDomain.toLowerCase().includes(q) ||
          row.notes.toLowerCase().includes(q)
        );
      });

    list.sort((a, b) => {
      const mul = sortDir === 'asc' ? 1 : -1;
      switch (sortKey) {
        case 'keyword':
          return a.row.keyword.localeCompare(b.row.keyword) * mul;
        case 'ourPosition': {
          const av = a.row.ourPosition > 0 ? a.row.ourPosition : 999;
          const bv = b.row.ourPosition > 0 ? b.row.ourPosition : 999;
          return (av - bv) * mul;
        }
        case 'competitorPosition': {
          const av = a.row.competitorPosition > 0 ? a.row.competitorPosition : 999;
          const bv = b.row.competitorPosition > 0 ? b.row.competitorPosition : 999;
          return (av - bv) * mul;
        }
        case 'delta': {
          const av = a.delta === null ? -999 : a.delta;
          const bv = b.delta === null ? -999 : b.delta;
          return (av - bv) * mul;
        }
        case 'monthlyVolume':
          return (a.row.monthlyVolume - b.row.monthlyVolume) * mul;
        case 'checkedDate':
          return a.row.checkedDate.localeCompare(b.row.checkedDate) * mul;
        default:
          return 0;
      }
    });

    return list;
  }, [rankings, searchQuery, competitorFilter, outcomeFilter, sortKey, sortDir]);

  const toggleSort = (nextKey: SortKey) => {
    if (sortKey === nextKey) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(nextKey);
      setSortDir(nextKey === 'monthlyVolume' || nextKey === 'checkedDate' ? 'desc' : 'asc');
    }
  };

  const handleQuickAddPreset = async (preset: CompetitorPreset) => {
    if (!canWrite || trackedDomainSet.has(normalizeDomain(preset.domain))) return;
    setAddingPresetDomain(preset.domain);
    setError(null);
    setNotice(null);
    try {
      await saveSeoCompetitor({
        name: preset.name,
        domain: preset.domain,
        niche: preset.niche,
      });
      await loadData();
      setNotice(`Added ${preset.name} (${preset.domain}) to your tracked competitors.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add preset competitor.');
    } finally {
      setAddingPresetDomain(null);
    }
  };

  const handleSaveCompetitor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWrite) return;
    setSavingCompetitor(true);
    setError(null);
    setNotice(null);
    try {
      const saved = await saveSeoCompetitor({
        name: compName,
        domain: compDomain,
        niche: compNiche,
      });
      setCompName('');
      setCompDomain('');
      setCompNiche('');
      setShowAddCompetitor(false);
      await loadData();
      setNotice(`Added competitor ${saved.name} (${saved.domain}).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save competitor.');
    } finally {
      setSavingCompetitor(false);
    }
  };

  const handleConfirmDeleteCompetitor = async () => {
    if (!pendingDeleteCompetitor) return;
    setDeletingCompetitor(true);
    setError(null);
    setNotice(null);
    try {
      const target = pendingDeleteCompetitor;
      await deleteSeoCompetitor(target.id);
      const linked = rankings.filter((r) => r.competitorId === target.id);
      for (const item of linked) {
        await deleteSeoCompetitorRanking(item.id);
      }
      setPendingDeleteCompetitor(null);
      if (competitorFilter === target.id) setCompetitorFilter('all');
      await loadData();
      setNotice(
        `Removed ${target.name}${linked.length > 0 ? ` and ${linked.length} linked ranking row(s)` : ''}.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete competitor.');
      setPendingDeleteCompetitor(null);
    } finally {
      setDeletingCompetitor(false);
    }
  };

  const openNewRankingForm = () => {
    setRankingForm(emptyRankingForm(competitors[0]?.id || ''));
    setShowRankingForm(true);
    setShowImportPanel(false);
    setError(null);
    setNotice(null);
  };

  const openEditRankingForm = (row: SeoCompetitorRanking) => {
    setRankingForm({
      id: row.id,
      keyword: row.keyword,
      competitorId: row.competitorId,
      ourPosition: row.ourPosition > 0 ? String(row.ourPosition) : '',
      competitorPosition: row.competitorPosition > 0 ? String(row.competitorPosition) : '',
      monthlyVolume: row.monthlyVolume > 0 ? String(row.monthlyVolume) : '',
      ourUrl: row.ourUrl,
      competitorUrl: row.competitorUrl,
      checkedDate: row.checkedDate,
      notes: row.notes,
    });
    setShowRankingForm(true);
    setShowImportPanel(false);
    setError(null);
    setNotice(null);
  };

  const handleKeywordChange = (value: string) => {
    const match = focusKeywordSuggestions.find(
      (item) => item.keyword.toLowerCase() === value.trim().toLowerCase()
    );
    setRankingForm((prev) => ({
      ...prev,
      keyword: value,
      ourUrl: prev.ourUrl || (match ? match.url : ''),
    }));
  };

  const handleSaveRanking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWrite) return;
    const comp = competitors.find((c) => c.id === rankingForm.competitorId);
    if (!comp) {
      setError('Select or add a competitor before logging keyword rankings.');
      return;
    }

    setSavingRanking(true);
    setError(null);
    setNotice(null);
    try {
      await saveSeoCompetitorRanking({
        id: rankingForm.id,
        keyword: rankingForm.keyword,
        competitorId: comp.id,
        competitorName: comp.name,
        competitorDomain: comp.domain,
        ourPosition: rankingForm.ourPosition ? Number(rankingForm.ourPosition) : 0,
        competitorPosition: rankingForm.competitorPosition
          ? Number(rankingForm.competitorPosition)
          : 0,
        monthlyVolume: rankingForm.monthlyVolume ? Number(rankingForm.monthlyVolume) : 0,
        ourUrl: rankingForm.ourUrl,
        competitorUrl: rankingForm.competitorUrl,
        checkedDate: rankingForm.checkedDate,
        notes: rankingForm.notes,
      });
      await loadData();
      setNotice(
        `${rankingForm.id ? 'Updated' : 'Logged'} ranking comparison for "${rankingForm.keyword}" vs. ${comp.name}.`
      );
      setShowRankingForm(false);
      setRankingForm(emptyRankingForm(competitors[0]?.id || ''));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save keyword comparison.');
    } finally {
      setSavingRanking(false);
    }
  };

  const handleConfirmDeleteRanking = async () => {
    if (!pendingDeleteRanking) return;
    setDeletingRanking(true);
    setError(null);
    setNotice(null);
    try {
      await deleteSeoCompetitorRanking(pendingDeleteRanking.id);
      setPendingDeleteRanking(null);
      await loadData();
      setNotice(`Deleted ranking comparison for "${pendingDeleteRanking.keyword}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete ranking row.');
      setPendingDeleteRanking(null);
    } finally {
      setDeletingRanking(false);
    }
  };

  const handleCsvFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setCsvText(text);
    e.target.value = '';
  };

  const handleImportCsv = async () => {
    if (!canWrite || !csvText.trim()) return;
    setImportingCsv(true);
    setError(null);
    setNotice(null);
    try {
      const { entries, newCompetitors, skippedRows } = parseCompetitorRankingsCsv(
        csvText,
        competitors
      );
      if (entries.length === 0) {
        setError(
          'No valid rows found. Ensure headers include "keyword" and "competitor_domain" (download the template for an example).'
        );
        return;
      }

      for (const comp of newCompetitors) {
        await saveSeoCompetitor(comp);
      }
      for (const entry of entries) {
        await saveSeoCompetitorRanking(entry);
      }

      await loadData();
      setCsvText('');
      setShowImportPanel(false);
      setNotice(
        `Imported ${entries.length} keyword comparison row(s)${
          newCompetitors.length > 0 ? ` and added ${newCompetitors.length} new competitor(s)` : ''
        }${skippedRows > 0 ? ` (${skippedRows} skipped)` : ''}.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to import CSV data.');
    } finally {
      setImportingCsv(false);
    }
  };

  const handleExportCsv = () => {
    const csv = exportCompetitorRankingsCsv(filteredRankings.map((item) => item.row));
    downloadCsvFile(`softlifepicks-competitor-rankings-${getTodayDateString()}.csv`, csv);
  };

  if (loading) {
    return (
      <div className="bg-white border border-[#EAE1D8] rounded-xl p-10 text-center text-sm text-[#7B736C]">
        Loading competitor keyword tracker...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header & Honest Data Notice */}
      <section className="bg-white border border-[#EAE1D8] rounded-xl p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <Trophy className="w-5 h-5 text-[#A56572]" />
              <h2 className="font-serif text-2xl font-semibold text-[#34312F]">
                Competitor Keyword Comparison
              </h2>
            </div>
            <p className="text-xs text-[#6B645E] max-w-2xl leading-relaxed">
              Track how <span className="font-medium text-[#34312F]">softlifepicks.com</span>{' '}
              ranks head-to-head against top feminine lifestyle publications across your target keywords.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {canWrite && (
              <>
                <button
                  type="button"
                  onClick={openNewRankingForm}
                  disabled={competitors.length === 0}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#34312F] text-white text-xs font-medium rounded-lg hover:bg-[#4B4643] disabled:opacity-50 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Log Ranking</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowImportPanel((v) => !v);
                    setShowRankingForm(false);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white border border-[#DFD5CA] text-[#34312F] text-xs font-medium rounded-lg hover:bg-[#FAF7F4] cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Import CSV</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={filteredRankings.length === 0}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white border border-[#DFD5CA] text-[#34312F] text-xs font-medium rounded-lg hover:bg-[#FAF7F4] disabled:opacity-50 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </button>
          </div>
        </div>

        <div className="flex items-start gap-2 px-3.5 py-2.5 bg-[#FAF7F4] border border-[#EAE1D8] rounded-lg text-[11px] text-[#6B645E]">
          <Info className="w-3.5 h-3.5 text-[#A56572] shrink-0 mt-0.5" />
          <span>
            No simulated rankings or automated SERP scraping are used. Quick-add buttons only register real competitor domains — log positions manually or import CSV exports from Google Search Console, Ahrefs, or Semrush. Use <span className="font-medium text-[#34312F]">0</span> or leave blank if a site does not rank in the top 100.
          </span>
        </div>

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
            Tracked Competitors
          </p>
          <p className="font-serif text-3xl font-semibold text-[#34312F] tabular-nums">
            {summary.totalCompetitors}
          </p>
          <p className="text-[11px] text-[#7B736C]">
            {summary.totalTracked} keyword comparison{summary.totalTracked === 1 ? '' : 's'}
          </p>
        </div>

        <div className="bg-white border border-[#EAE1D8] rounded-xl p-4 space-y-1">
          <p className="text-[11px] uppercase tracking-wider text-[#2D5F36] font-medium">
            Winning Keywords
          </p>
          <p className="font-serif text-3xl font-semibold text-[#2D5F36] tabular-nums">
            {summary.winningCount}
          </p>
          <p className="text-[11px] text-[#7B736C]">
            {summary.ourAvgPosition !== null
              ? `Our avg. pos: #${summary.ourAvgPosition}`
              : 'Log positions to compare'}
          </p>
        </div>

        <div className="bg-white border border-[#EAE1D8] rounded-xl p-4 space-y-1">
          <p className="text-[11px] uppercase tracking-wider text-[#9E3535] font-medium">
            Behind Competitor
          </p>
          <p className="font-serif text-3xl font-semibold text-[#9E3535] tabular-nums">
            {summary.losingCount}
          </p>
          <p className="text-[11px] text-[#7B736C]">
            {summary.competitorAvgPosition !== null
              ? `Rival avg. pos: #${summary.competitorAvgPosition}`
              : 'Needs refresh or update'}
          </p>
        </div>

        <div className="bg-white border border-[#EAE1D8] rounded-xl p-4 space-y-1">
          <p className="text-[11px] uppercase tracking-wider text-[#A56572] font-medium">
            Content Gaps
          </p>
          <p className="font-serif text-3xl font-semibold text-[#A56572] tabular-nums">
            {summary.gapCount}
          </p>
          <p className="text-[11px] text-[#7B736C]">
            Competitor ranks, we don&apos;t yet
          </p>
        </div>
      </div>

      {/* Competitor Management & Quick-Add Presets */}
      <section className="bg-white border border-[#EAE1D8] rounded-xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="font-serif text-lg font-semibold text-[#34312F]">
              Tracked Feminine Lifestyle Competitors
            </h3>
            <p className="text-xs text-[#7B736C]">
              Quick-add well-known publications or register a custom domain to benchmark against.
            </p>
          </div>
          {canWrite && (
            <button
              type="button"
              onClick={() => setShowAddCompetitor((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#FAF7F4] border border-[#DFD5CA] text-[#34312F] text-xs font-medium rounded-lg hover:bg-[#F3ECE6] cursor-pointer shrink-0"
            >
              {showAddCompetitor ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
              <span>{showAddCompetitor ? 'Cancel' : 'Add Custom Competitor'}</span>
            </button>
          )}
        </div>

        {canWrite && (
          <div className="space-y-2">
            <p className="text-[11px] uppercase tracking-wider text-[#7B736C] font-medium">
              Quick-Add Publication Domains
            </p>
            <div className="flex flex-wrap gap-2">
              {PRESET_FEMININE_COMPETITORS.map((preset) => {
                const added = trackedDomainSet.has(normalizeDomain(preset.domain));
                const busy = addingPresetDomain === preset.domain;
                return (
                  <button
                    key={preset.domain}
                    type="button"
                    disabled={added || busy}
                    onClick={() => handleQuickAddPreset(preset)}
                    title={preset.niche}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs transition-colors ${
                      added
                        ? 'bg-[#F4F8F4] border-[#D4E4D4] text-[#2D5F36] cursor-default'
                        : 'bg-white border-[#DFD5CA] text-[#34312F] hover:border-[#A56572] hover:bg-[#FAF7F4] cursor-pointer'
                    }`}
                  >
                    {added ? (
                      <Check className="w-3 h-3" />
                    ) : (
                      <Plus className="w-3 h-3 text-[#A56572]" />
                    )}
                    <span className="font-medium">{preset.name}</span>
                    <span className="text-[11px] text-[#7B736C]">{preset.domain}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {showAddCompetitor && canWrite && (
          <form
            onSubmit={handleSaveCompetitor}
            className="bg-[#FAF7F4] border border-[#EAE1D8] rounded-xl p-4 grid grid-cols-1 sm:grid-cols-12 gap-3 items-end"
          >
            <div className="sm:col-span-4">
              <label className="block text-[11px] font-medium text-[#5E5751] mb-1">
                Publication Name
              </label>
              <input
                type="text"
                required
                value={compName}
                onChange={(e) => setCompName(e.target.value)}
                placeholder="e.g., Coveteur"
                className="w-full px-3 py-2 bg-white border border-[#DFD5CA] rounded-lg text-xs"
              />
            </div>
            <div className="sm:col-span-4">
              <label className="block text-[11px] font-medium text-[#5E5751] mb-1">
                Domain
              </label>
              <input
                type="text"
                required
                value={compDomain}
                onChange={(e) => setCompDomain(e.target.value)}
                placeholder="e.g., coveteur.com"
                className="w-full px-3 py-2 bg-white border border-[#DFD5CA] rounded-lg text-xs font-mono"
              />
            </div>
            <div className="sm:col-span-3">
              <label className="block text-[11px] font-medium text-[#5E5751] mb-1">
                Niche (optional)
              </label>
              <input
                type="text"
                value={compNiche}
                onChange={(e) => setCompNiche(e.target.value)}
                placeholder="Fashion & beauty"
                className="w-full px-3 py-2 bg-white border border-[#DFD5CA] rounded-lg text-xs"
              />
            </div>
            <div className="sm:col-span-1">
              <button
                type="submit"
                disabled={savingCompetitor}
                className="w-full px-3 py-2 bg-[#34312F] text-white text-xs font-medium rounded-lg hover:bg-[#4B4643] disabled:opacity-60 cursor-pointer"
              >
                {savingCompetitor ? '...' : 'Add'}
              </button>
            </div>
          </form>
        )}

        {competitors.length === 0 ? (
          <div className="border border-dashed border-[#DFD5CA] rounded-xl p-6 text-center text-xs text-[#7B736C]">
            No competitors tracked yet. Click one of the feminine lifestyle publications above or add a custom domain to start tracking keyword comparisons.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {competitors.map((comp) => {
              const stat = summary.byCompetitor.find((b) => b.competitorId === comp.id);
              return (
                <div
                  key={comp.id}
                  className="bg-[#FAF7F4]/70 border border-[#EAE1D8] rounded-xl p-3.5 flex items-start justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-1.5">
                      <Globe className="w-3.5 h-3.5 text-[#A56572] shrink-0" />
                      <p className="text-sm font-medium text-[#34312F] truncate">{comp.name}</p>
                    </div>
                    <a
                      href={`https://${comp.domain}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] text-[#6B645E] hover:text-[#A56572] font-mono"
                    >
                      <span className="truncate">{comp.domain}</span>
                      <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                    </a>
                    {comp.niche && (
                      <p className="text-[11px] text-[#7B736C] truncate">{comp.niche}</p>
                    )}
                    <div className="flex items-center gap-3 pt-1 text-[11px] tabular-nums">
                      <span className="text-[#34312F] font-medium">
                        {stat?.trackedCount || 0} kw
                      </span>
                      <span className="text-[#2D5F36]">{stat?.winning || 0} W</span>
                      <span className="text-[#9E3535]">{stat?.losing || 0} L</span>
                      <span className="text-[#A56572]">{stat?.gap || 0} gap</span>
                    </div>
                  </div>
                  {canWrite && (
                    <button
                      type="button"
                      onClick={() => setPendingDeleteCompetitor(comp)}
                      aria-label={`Remove ${comp.name}`}
                      className="p-1.5 text-[#8A8078] hover:text-[#9E3535] hover:bg-[#FDF2F2] rounded-lg cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* CSV Import Panel */}
      {showImportPanel && canWrite && (
        <section className="bg-white border border-[#EAE1D8] rounded-xl p-6 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="font-serif text-lg font-semibold text-[#34312F]">
                Import Competitor Rankings CSV
              </h3>
              <p className="text-xs text-[#7B736C] mt-0.5">
                Upload or paste CSV rows exported from Search Console, Ahrefs, or Semrush. New competitor domains are registered automatically.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowImportPanel(false)}
              className="p-1.5 text-[#7B736C] hover:text-[#34312F] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,text/csv"
              onChange={handleCsvFileSelected}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#FAF7F4] border border-[#DFD5CA] rounded-lg text-xs font-medium text-[#34312F] hover:bg-[#F3ECE6] cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Choose CSV File</span>
            </button>
            <button
              type="button"
              onClick={() =>
                downloadCsvFile('competitor-rankings-template.csv', buildCompetitorCsvTemplate())
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white border border-[#DFD5CA] rounded-lg text-xs text-[#5E5751] hover:text-[#34312F] cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download Template</span>
            </button>
          </div>

          <textarea
            rows={5}
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            placeholder="keyword,competitor_name,competitor_domain,our_position,competitor_position,monthly_volume,our_url,competitor_url,checked_date,notes"
            className="w-full px-3.5 py-2.5 bg-[#FAF7F4] border border-[#DFD5CA] rounded-lg text-xs font-mono"
          />

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setCsvText('');
                setShowImportPanel(false);
              }}
              className="px-4 py-2 border border-[#DFD5CA] bg-white rounded-lg text-xs cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={importingCsv || !csvText.trim()}
              onClick={handleImportCsv}
              className="px-4 py-2 bg-[#34312F] text-white rounded-lg text-xs font-medium hover:bg-[#4B4643] disabled:opacity-60 cursor-pointer"
            >
              {importingCsv ? 'Importing...' : 'Import Rows'}
            </button>
          </div>
        </section>
      )}

      {/* Add / Edit Ranking Comparison Form */}
      {showRankingForm && canWrite && (
        <form
          onSubmit={handleSaveRanking}
          className="bg-white border border-[#EAE1D8] rounded-xl p-6 space-y-4"
        >
          <div className="flex items-center justify-between gap-3">
            <div>
              <h3 className="font-serif text-lg font-semibold text-[#34312F]">
                {rankingForm.id ? 'Edit Keyword Comparison' : 'Log Head-to-Head Keyword Ranking'}
              </h3>
              <p className="text-xs text-[#7B736C]">
                Start typing a keyword to pick from your published articles&apos; focus keywords and auto-fill your URL.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowRankingForm(false)}
              className="p-1.5 text-[#7B736C] hover:text-[#34312F] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="lg:col-span-2">
              <label className="block text-[11px] font-medium text-[#5E5751] mb-1">
                Target Keyword *
              </label>
              <input
                type="text"
                required
                list="softlifepicks-focus-keywords"
                value={rankingForm.keyword}
                onChange={(e) => handleKeywordChange(e.target.value)}
                placeholder="e.g., best silk pillowcase"
                className="w-full px-3 py-2 bg-[#FAF7F4] border border-[#DFD5CA] rounded-lg text-xs"
              />
              <datalist id="softlifepicks-focus-keywords">
                {focusKeywordSuggestions.map((item) => (
                  <option key={item.keyword} value={item.keyword}>
                    {item.title}
                  </option>
                ))}
              </datalist>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-[#5E5751] mb-1">
                Competitor *
              </label>
              <select
                required
                value={rankingForm.competitorId}
                onChange={(e) =>
                  setRankingForm((prev) => ({ ...prev, competitorId: e.target.value }))
                }
                className="w-full px-3 py-2 bg-white border border-[#DFD5CA] rounded-lg text-xs"
              >
                <option value="">Select competitor...</option>
                {competitors.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.domain})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-[#5E5751] mb-1">
                Checked Date
              </label>
              <input
                type="date"
                value={rankingForm.checkedDate}
                onChange={(e) =>
                  setRankingForm((prev) => ({ ...prev, checkedDate: e.target.value }))
                }
                className="w-full px-3 py-2 bg-white border border-[#DFD5CA] rounded-lg text-xs"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-[#5E5751] mb-1">
                SoftLifePicks Position (0 = unranked)
              </label>
              <input
                type="number"
                min={0}
                max={100}
                step="0.1"
                value={rankingForm.ourPosition}
                onChange={(e) =>
                  setRankingForm((prev) => ({ ...prev, ourPosition: e.target.value }))
                }
                placeholder="e.g., 8"
                className="w-full px-3 py-2 bg-white border border-[#DFD5CA] rounded-lg text-xs tabular-nums"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-[#5E5751] mb-1">
                Competitor Position (0 = unranked)
              </label>
              <input
                type="number"
                min={0}
                max={100}
                step="0.1"
                value={rankingForm.competitorPosition}
                onChange={(e) =>
                  setRankingForm((prev) => ({ ...prev, competitorPosition: e.target.value }))
                }
                placeholder="e.g., 3"
                className="w-full px-3 py-2 bg-white border border-[#DFD5CA] rounded-lg text-xs tabular-nums"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-[#5E5751] mb-1">
                Monthly Search Volume
              </label>
              <input
                type="number"
                min={0}
                max={10000000}
                value={rankingForm.monthlyVolume}
                onChange={(e) =>
                  setRankingForm((prev) => ({ ...prev, monthlyVolume: e.target.value }))
                }
                placeholder="e.g., 4400"
                className="w-full px-3 py-2 bg-white border border-[#DFD5CA] rounded-lg text-xs tabular-nums"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-[#5E5751] mb-1">
                Notes (optional)
              </label>
              <input
                type="text"
                maxLength={300}
                value={rankingForm.notes}
                onChange={(e) => setRankingForm((prev) => ({ ...prev, notes: e.target.value }))}
                placeholder="e.g., Add FAQ section to catch #3"
                className="w-full px-3 py-2 bg-white border border-[#DFD5CA] rounded-lg text-xs"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-[11px] font-medium text-[#5E5751] mb-1">
                SoftLifePicks URL (optional)
              </label>
              <input
                type="text"
                value={rankingForm.ourUrl}
                onChange={(e) => setRankingForm((prev) => ({ ...prev, ourUrl: e.target.value }))}
                placeholder="https://softlifepicks.com/reviews/..."
                className="w-full px-3 py-2 bg-white border border-[#DFD5CA] rounded-lg text-xs font-mono"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-[11px] font-medium text-[#5E5751] mb-1">
                Competitor URL (optional)
              </label>
              <input
                type="text"
                value={rankingForm.competitorUrl}
                onChange={(e) =>
                  setRankingForm((prev) => ({ ...prev, competitorUrl: e.target.value }))
                }
                placeholder="https://www.byrdie.com/..."
                className="w-full px-3 py-2 bg-white border border-[#DFD5CA] rounded-lg text-xs font-mono"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setShowRankingForm(false)}
              className="px-4 py-2 border border-[#DFD5CA] bg-white rounded-lg text-xs cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingRanking}
              className="px-5 py-2 bg-[#34312F] text-white rounded-lg text-xs font-medium hover:bg-[#4B4643] disabled:opacity-60 cursor-pointer"
            >
              {savingRanking ? 'Saving...' : rankingForm.id ? 'Update Entry' : 'Save Comparison'}
            </button>
          </div>
        </form>
      )}

      {/* Visual Comparison Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white border border-[#EAE1D8] rounded-xl p-6 space-y-3">
          <div>
            <h3 className="font-serif text-lg font-semibold text-[#34312F]">
              Head-to-Head Avg. Ranking Position
            </h3>
            <p className="text-xs text-[#7B736C]">
              Lower position number is better (#1 beats #10). Based on ranked entries only.
            </p>
          </div>
          {positionChartData.length === 0 ? (
            <div className="h-56 flex items-center justify-center border border-dashed border-[#DFD5CA] rounded-xl text-xs text-[#7B736C] px-6 text-center">
              Log keyword positions or import a CSV to compare average Google rankings side by side.
            </div>
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={positionChartData} margin={{ top: 8, right: 12, left: -12, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#EFE8E1" />
                  <XAxis
                    dataKey="name"
                    tick={{ fontSize: 11, fill: '#6B645E' }}
                    axisLine={{ stroke: '#EAE1D8' }}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: '#6B645E' }}
                    axisLine={{ stroke: '#EAE1D8' }}
                    tickLine={false}
                    allowDecimals={false}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#FFFDFA',
                      borderColor: '#EAE1D8',
                      borderRadius: '10px',
                      fontSize: '12px',
                    }}
                    formatter={(val: unknown) => [`#${val}`, 'Avg. Position']}
                  />
                  <Legend wrapperStyle={{ fontSize: '11px' }} />
                  <Bar dataKey="SoftLifePicks" fill="#A56572" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="Competitor" fill="#8E7F74" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        <section className="bg-white border border-[#EAE1D8] rounded-xl p-6 space-y-3">
          <div>
            <h3 className="font-serif text-lg font-semibold text-[#34312F]">
              Win / Tie / Loss / Gap Breakdown
            </h3>
            <p className="text-xs text-[#7B736C]">
              Keyword outcomes per tracked feminine lifestyle publication.
            </p>
          </div>
          {breakdownChartData.length === 0 ? (
            <div className="h-56 flex items-center justify-center border border-dashed border-[#DFD5CA] rounded-xl text-xs text-[#7B736C] px-6 text-center">
              Outcome breakdown bars appear once at least one keyword comparison is saved.
            </div>
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={breakdownChartData} margin={{ top: 8, right: 12, left: -12, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#EFE8E1" />
                  <XAxis
                    dataKey="name"
                    tick={{ fontSize: 11, fill: '#6B645E' }}
                    axisLine={{ stroke: '#EAE1D8' }}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: '#6B645E' }}
                    axisLine={{ stroke: '#EAE1D8' }}
                    tickLine={false}
                    allowDecimals={false}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#FFFDFA',
                      borderColor: '#EAE1D8',
                      borderRadius: '10px',
                      fontSize: '12px',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '11px' }} />
                  <Bar dataKey="Winning" stackId="a" fill="#2D5F36" />
                  <Bar dataKey="Tied" stackId="a" fill="#B38746" />
                  <Bar dataKey="Behind" stackId="a" fill="#9E3535" />
                  <Bar dataKey="Content Gap" stackId="a" fill="#A56572" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>
      </div>

      {/* Comparison Gap Table */}
      <section className="bg-white border border-[#EAE1D8] rounded-xl overflow-hidden">
        <div className="p-5 border-b border-[#EFE8E1] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h3 className="font-serif text-xl font-semibold text-[#34312F]">
              Keyword Gap Table ({filteredRankings.length}/{rankings.length})
            </h3>
            <p className="text-xs text-[#7B736C] mt-0.5">
              Spot content gaps and keywords where competitors outrank SoftLifePicks.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#8A8078] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search keyword or site..."
                className="pl-8 pr-3 py-1.5 bg-[#FAF7F4] border border-[#DFD5CA] rounded-lg text-xs"
              />
            </div>
            <select
              value={competitorFilter}
              onChange={(e) => setCompetitorFilter(e.target.value)}
              aria-label="Filter by competitor"
              className="px-3 py-1.5 bg-white border border-[#DFD5CA] rounded-lg text-xs"
            >
              <option value="all">All Competitors</option>
              {competitors.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <select
              value={outcomeFilter}
              onChange={(e) => setOutcomeFilter(e.target.value as OutcomeFilter)}
              aria-label="Filter by outcome"
              className="px-3 py-1.5 bg-white border border-[#DFD5CA] rounded-lg text-xs"
            >
              <option value="all">All Outcomes</option>
              <option value="winning">Winning</option>
              <option value="losing">Behind</option>
              <option value="gap">Content Gap</option>
              <option value="tied">Tied</option>
              <option value="unranked">Unranked</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-[#FAF7F4] border-b border-[#EAE1D8] uppercase tracking-wider text-[#7B736C]">
              <tr>
                <th className="text-left px-5 py-3 font-medium">
                  <button
                    type="button"
                    onClick={() => toggleSort('keyword')}
                    className="inline-flex items-center gap-1 hover:text-[#34312F] cursor-pointer"
                  >
                    <span>Keyword</span>
                    <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="text-left px-3 py-3 font-medium">Competitor</th>
                <th className="text-left px-3 py-3 font-medium">
                  <button
                    type="button"
                    onClick={() => toggleSort('ourPosition')}
                    className="inline-flex items-center gap-1 hover:text-[#34312F] cursor-pointer"
                  >
                    <span>SoftLifePicks</span>
                    <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="text-left px-3 py-3 font-medium">
                  <button
                    type="button"
                    onClick={() => toggleSort('competitorPosition')}
                    className="inline-flex items-center gap-1 hover:text-[#34312F] cursor-pointer"
                  >
                    <span>Rival Pos</span>
                    <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="text-left px-3 py-3 font-medium">
                  <button
                    type="button"
                    onClick={() => toggleSort('delta')}
                    className="inline-flex items-center gap-1 hover:text-[#34312F] cursor-pointer"
                  >
                    <span>Delta</span>
                    <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="text-left px-3 py-3 font-medium">Outcome</th>
                <th className="text-left px-3 py-3 font-medium">
                  <button
                    type="button"
                    onClick={() => toggleSort('monthlyVolume')}
                    className="inline-flex items-center gap-1 hover:text-[#34312F] cursor-pointer"
                  >
                    <span>Volume</span>
                    <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="text-left px-3 py-3 font-medium">
                  <button
                    type="button"
                    onClick={() => toggleSort('checkedDate')}
                    className="inline-flex items-center gap-1 hover:text-[#34312F] cursor-pointer"
                  >
                    <span>Checked</span>
                    <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                {canWrite && <th className="text-right px-5 py-3 font-medium">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F3ECE6]">
              {filteredRankings.map(({ row, outcome, delta }) => {
                const badge = OUTCOME_META[outcome];
                const ourHref = safeExternalHref(row.ourUrl);
                const compHref = safeExternalHref(row.competitorUrl);
                return (
                  <tr key={row.id} className="hover:bg-[#FAF7F4]/60">
                    <td className="px-5 py-3 max-w-[230px]">
                      <p className="font-medium text-[#34312F] truncate">{row.keyword}</p>
                      {row.notes && (
                        <p className="text-[11px] text-[#7B736C] truncate mt-0.5">{row.notes}</p>
                      )}
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap">
                      <p className="font-medium text-[#34312F]">{row.competitorName}</p>
                      <p className="text-[11px] text-[#7B736C] font-mono">{row.competitorDomain}</p>
                    </td>
                    <td className="px-3 py-3 tabular-nums whitespace-nowrap">
                      {row.ourPosition > 0 ? (
                        ourHref ? (
                          <a
                            href={ourHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-semibold text-[#34312F] hover:text-[#A56572]"
                          >
                            <span>#{row.ourPosition}</span>
                            <ExternalLink className="w-2.5 h-2.5" />
                          </a>
                        ) : (
                          <span className="font-semibold text-[#34312F]">#{row.ourPosition}</span>
                        )
                      ) : (
                        <span className="text-[#8A8078]">Not ranked</span>
                      )}
                    </td>
                    <td className="px-3 py-3 tabular-nums whitespace-nowrap">
                      {row.competitorPosition > 0 ? (
                        compHref ? (
                          <a
                            href={compHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-semibold text-[#5E5751] hover:text-[#A56572]"
                          >
                            <span>#{row.competitorPosition}</span>
                            <ExternalLink className="w-2.5 h-2.5" />
                          </a>
                        ) : (
                          <span className="font-semibold text-[#5E5751]">
                            #{row.competitorPosition}
                          </span>
                        )
                      ) : (
                        <span className="text-[#8A8078]">Not ranked</span>
                      )}
                    </td>
                    <td className="px-3 py-3 tabular-nums whitespace-nowrap">
                      {delta === null ? (
                        <span className="text-[#8A8078]">—</span>
                      ) : delta > 0 ? (
                        <span className="inline-flex items-center gap-1 text-[#2D5F36] font-semibold">
                          <TrendingUp className="w-3 h-3" />+{delta}
                        </span>
                      ) : delta < 0 ? (
                        <span className="inline-flex items-center gap-1 text-[#9E3535] font-semibold">
                          <TrendingDown className="w-3 h-3" />
                          {delta}
                        </span>
                      ) : (
                        <span className="text-[#8B6524] font-semibold">0</span>
                      )}
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap">
                      <span
                        className={`inline-block px-2 py-0.5 rounded border text-[11px] font-medium ${badge.className}`}
                      >
                        {badge.label}
                      </span>
                    </td>
                    <td className="px-3 py-3 tabular-nums text-[#5E5751] whitespace-nowrap">
                      {row.monthlyVolume > 0 ? row.monthlyVolume.toLocaleString() : '—'}
                    </td>
                    <td className="px-3 py-3 tabular-nums text-[#6B645E] whitespace-nowrap">
                      {row.checkedDate}
                    </td>
                    {canWrite && (
                      <td className="px-5 py-3 text-right whitespace-nowrap space-x-2">
                        <button
                          type="button"
                          onClick={() => openEditRankingForm(row)}
                          aria-label={`Edit ${row.keyword}`}
                          className="p-1 text-[#6B645E] hover:text-[#34312F] cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setPendingDeleteRanking(row)}
                          aria-label={`Delete ${row.keyword}`}
                          className="p-1 text-[#6B645E] hover:text-[#9E3535] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })}

              {filteredRankings.length === 0 && (
                <tr>
                  <td
                    colSpan={canWrite ? 9 : 8}
                    className="px-5 py-8 text-center text-xs text-[#7B736C]"
                  >
                    {rankings.length === 0
                      ? 'No keyword comparisons logged yet. Add a competitor above, then click "Log Ranking" or "Import CSV".'
                      : 'No keyword comparisons match your current search or filter.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <ConfirmDialog
        open={Boolean(pendingDeleteCompetitor)}
        title="Remove competitor?"
        description={`Remove ${pendingDeleteCompetitor?.name || ''} (${pendingDeleteCompetitor?.domain || ''}) and any keyword comparison rows logged under it?`}
        confirmLabel="Remove Competitor"
        busy={deletingCompetitor}
        onConfirm={handleConfirmDeleteCompetitor}
        onCancel={() => setPendingDeleteCompetitor(null)}
      />

      <ConfirmDialog
        open={Boolean(pendingDeleteRanking)}
        title="Delete keyword comparison?"
        description={`Delete the ranking comparison for "${pendingDeleteRanking?.keyword || ''}" vs. ${pendingDeleteRanking?.competitorName || ''}?`}
        confirmLabel="Delete Row"
        busy={deletingRanking}
        onConfirm={handleConfirmDeleteRanking}
        onCancel={() => setPendingDeleteRanking(null)}
      />
    </div>
  );
}
