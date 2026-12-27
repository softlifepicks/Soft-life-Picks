import React, { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Info,
  Plus,
  Search,
  Sparkles,
  Target,
  Trash2,
} from 'lucide-react';
import {
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from 'recharts';
import { saveArticle } from '../../lib/cmsService';
import {
  collectSiteFocusKeywords,
  estimateKeywordBatch,
  exportKeywordEstimatesCsv,
  type DifficultyLabel,
  type KeywordEstimate,
  type KeywordIntent,
} from '../../lib/seoKeywordEstimator';
import type { Article } from '../../types/cms';

interface SeoKeywordResearchToolProps {
  articles: Article[];
  onRefresh: () => Promise<void>;
}

const DIFFICULTY_COLORS: Record<DifficultyLabel, string> = {
  'Very Easy': '#2D5F36',
  Easy: '#4E7A56',
  Moderate: '#B38746',
  Hard: '#B85C4E',
  'Very Hard': '#9E3535',
};

const DIFFICULTY_BADGE: Record<DifficultyLabel, string> = {
  'Very Easy': 'bg-[#F4F8F4] border-[#D4E4D4] text-[#2D5F36]',
  Easy: 'bg-[#F4F8F4] border-[#D4E4D4] text-[#2D5F36]',
  Moderate: 'bg-[#FFFBF2] border-[#EAD7B1] text-[#6B4F1D]',
  Hard: 'bg-[#FDF2F2] border-[#F1D5D5] text-[#9E3535]',
  'Very Hard': 'bg-[#FDF2F2] border-[#F1D5D5] text-[#9E3535]',
};

const INTENT_BADGE: Record<KeywordIntent, string> = {
  Commercial: 'bg-[#F6EDF0] border-[#E4CBD3] text-[#7D4652]',
  Transactional: 'bg-[#F4F8F4] border-[#D4E4D4] text-[#2D5F36]',
  Informational: 'bg-[#FAF7F4] border-[#DFD5CA] text-[#5E5751]',
  Navigational: 'bg-[#FFFBF2] border-[#EAD7B1] text-[#6B4F1D]',
};

type SortKey = 'opportunityScore' | 'difficulty' | 'volumeMid';

export function SeoKeywordResearchTool({
  articles,
  onRefresh,
}: SeoKeywordResearchToolProps) {
  const siteKeywords = useMemo(() => collectSiteFocusKeywords(articles), [articles]);
  const [inputText, setInputText] = useState('');
  const [trackedKeywords, setTrackedKeywords] = useState<string[]>(() =>
    siteKeywords.slice(0, 12)
  );
  const [selectedKeyword, setSelectedKeyword] = useState<string | null>(null);
  const [intentFilter, setIntentFilter] = useState<'all' | KeywordIntent>('all');
  const [sortBy, setSortBy] = useState<SortKey>('opportunityScore');
  const [copiedKw, setCopiedKw] = useState<string | null>(null);
  const [assignArticleId, setAssignArticleId] = useState<string>(
    articles.find((a) => a.status === 'published')?.id || articles[0]?.id || ''
  );
  const [assigning, setAssigning] = useState(false);
  const [assignNotice, setAssignNotice] = useState<string | null>(null);

  const estimates = useMemo(
    () => estimateKeywordBatch(trackedKeywords, articles),
    [trackedKeywords, articles]
  );

  const visibleRows = useMemo(() => {
    const filtered = estimates.filter(
      (r) => intentFilter === 'all' || r.intent === intentFilter
    );
    return [...filtered].sort((a, b) => {
      if (sortBy === 'difficulty') return a.difficulty - b.difficulty;
      if (sortBy === 'volumeMid') return b.volumeMid - a.volumeMid;
      return b.opportunityScore - a.opportunityScore;
    });
  }, [estimates, intentFilter, sortBy]);

  const activeEstimate: KeywordEstimate | null = useMemo(() => {
    if (!selectedKeyword) return visibleRows[0] || null;
    return estimates.find((e) => e.keyword === selectedKeyword) || visibleRows[0] || null;
  }, [selectedKeyword, estimates, visibleRows]);

  const quickWinCount = useMemo(
    () => estimates.filter((e) => e.difficulty <= 45 && e.opportunityScore >= 65).length,
    [estimates]
  );
  const avgDifficulty = useMemo(
    () =>
      estimates.length > 0
        ? Math.round(estimates.reduce((acc, e) => acc + e.difficulty, 0) / estimates.length)
        : 0,
    [estimates]
  );
  const gapCount = useMemo(
    () => estimates.filter((e) => e.siteCoverageCount === 0).length,
    [estimates]
  );

  const addKeywordsFromInput = (e: React.FormEvent) => {
    e.preventDefault();
    const parts = inputText
      .split(/[\n,;]+/)
      .map((s) => s.trim().toLowerCase().replace(/\s+/g, ' '))
      .filter((s) => s.length >= 2);
    if (parts.length === 0) return;
    setTrackedKeywords((prev) => {
      const merged = new Set([...parts, ...prev]);
      return Array.from(merged).slice(0, 60);
    });
    setSelectedKeyword(parts[0]);
    setInputText('');
  };

  const addSingleIdea = (idea: string) => {
    setTrackedKeywords((prev) => {
      if (prev.includes(idea)) return prev;
      return [idea, ...prev].slice(0, 60);
    });
    setSelectedKeyword(idea);
  };

  const removeKeyword = (kw: string) => {
    setTrackedKeywords((prev) => prev.filter((k) => k !== kw));
    if (selectedKeyword === kw) setSelectedKeyword(null);
  };

  const loadAllSiteKeywords = () => {
    if (siteKeywords.length === 0) return;
    setTrackedKeywords(siteKeywords.slice(0, 60));
    setSelectedKeyword(siteKeywords[0] || null);
  };

  const copyIdea = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKw(text);
      setTimeout(() => setCopiedKw(null), 1500);
    } catch {
      setCopiedKw(null);
    }
  };

  const handleAssignKeyword = async (kw: string) => {
    const target = articles.find((a) => a.id === assignArticleId);
    if (!target) return;
    setAssigning(true);
    setAssignNotice(null);
    try {
      const existing = (target.focusKeywords || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const nextList = existing.some((s) => s.toLowerCase() === kw.toLowerCase())
        ? existing
        : [kw, ...existing];
      await saveArticle(
        { ...target, focusKeywords: nextList.join(', ') },
        false,
        { skipRevision: true }
      );
      await onRefresh();
      setAssignNotice(`Added "${kw}" to "${target.title}".`);
    } catch (err) {
      setAssignNotice(err instanceof Error ? err.message : 'Unable to assign keyword.');
    } finally {
      setAssigning(false);
    }
  };

  const scatterData = useMemo(
    () =>
      visibleRows.map((row) => ({
        keyword: row.keyword,
        difficulty: row.difficulty,
        volumeMid: row.volumeMid,
        opportunityScore: row.opportunityScore,
        volumeLabel: row.volumeLabel,
        difficultyLabel: row.difficultyLabel,
        color: DIFFICULTY_COLORS[row.difficultyLabel],
      })),
    [visibleRows]
  );

  return (
    <div className="space-y-6">
      {/* Input & Controls */}
      <section className="bg-white border border-[#EAE1D8] rounded-xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Target className="w-5 h-5 text-[#A56572]" />
              <h2 className="font-serif text-xl font-semibold text-[#34312F]">
                Keyword Difficulty &amp; Volume Estimator
              </h2>
            </div>
            <p className="text-xs text-[#7B736C] mt-0.5">
              Analyze single keywords or paste a list (comma or line-separated) to score difficulty, monthly volume range, search intent, and ranking opportunity.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={loadAllSiteKeywords}
              disabled={siteKeywords.length === 0}
              className="px-3.5 py-2 border border-[#DFD5CA] bg-[#FAF7F4] hover:bg-[#F3ECE6] text-xs font-medium text-[#34312F] rounded-lg disabled:opacity-50 cursor-pointer"
            >
              Load Site Keywords ({siteKeywords.length})
            </button>
            <button
              type="button"
              onClick={() => exportKeywordEstimatesCsv(visibleRows)}
              disabled={visibleRows.length === 0}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-[#DFD5CA] bg-white hover:bg-[#FAF7F4] text-xs font-medium text-[#34312F] rounded-lg disabled:opacity-50 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </button>
          </div>
        </div>

        <form onSubmit={addKeywordsFromInput} className="flex flex-col sm:flex-row gap-2.5">
          <textarea
            rows={2}
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            placeholder="Enter keywords separated by commas or new lines (e.g. elf power grip primer review, minimalist living room lamp, quiet luxury jeans)..."
            className="flex-1 px-3.5 py-2.5 bg-[#FAF7F4] border border-[#DFD5CA] rounded-lg text-xs text-[#34312F] focus:outline-none focus:border-[#A56572]"
          />
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 bg-[#34312F] hover:bg-[#4B4643] text-white text-xs font-medium rounded-lg shrink-0 cursor-pointer"
          >
            <Search className="w-3.5 h-3.5" />
            <span>Analyze</span>
          </button>
        </form>

        <p className="text-[11px] text-[#7B736C] flex items-start gap-1.5">
          <Info className="w-3.5 h-3.5 text-[#A56572] shrink-0 mt-0.5" />
          <span>
            Built-in heuristic estimates calculated from term length, search intent, niche/brand competitiveness, and your existing site coverage. Use for editorial prioritization alongside Google Search Console performance data.
          </span>
        </p>
      </section>

      {/* Summary KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-[#EAE1D8] rounded-xl p-4">
          <p className="text-[11px] uppercase tracking-wider text-[#7B736C]">Keywords Analyzed</p>
          <p className="font-serif text-2xl font-semibold text-[#34312F] mt-1 tabular-nums">
            {estimates.length}
          </p>
        </div>
        <div className="bg-white border border-[#EAE1D8] rounded-xl p-4">
          <p className="text-[11px] uppercase tracking-wider text-[#7B736C]">Quick Wins</p>
          <p className="font-serif text-2xl font-semibold text-[#2D5F36] mt-1 tabular-nums">
            {quickWinCount}
          </p>
        </div>
        <div className="bg-white border border-[#EAE1D8] rounded-xl p-4">
          <p className="text-[11px] uppercase tracking-wider text-[#7B736C]">Avg Difficulty</p>
          <p className="font-serif text-2xl font-semibold text-[#6B4F1D] mt-1 tabular-nums">
            {avgDifficulty}/100
          </p>
        </div>
        <div className="bg-white border border-[#EAE1D8] rounded-xl p-4">
          <p className="text-[11px] uppercase tracking-wider text-[#7B736C]">Open Content Gaps</p>
          <p className="font-serif text-2xl font-semibold text-[#A56572] mt-1 tabular-nums">
            {gapCount}
          </p>
        </div>
      </div>

      {/* Chart + Selected Keyword Detail */}
      {visibleRows.length > 0 && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
          <section className="xl:col-span-7 bg-white border border-[#EAE1D8] rounded-xl p-6 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="font-serif text-lg font-semibold text-[#34312F]">
                  Opportunity Matrix
                </h3>
                <p className="text-xs text-[#7B736C]">
                  Top-left quadrant highlights lower difficulty with strong monthly search demand.
                </p>
              </div>
              <span className="text-[11px] text-[#7B736C]">Bubble size = Opportunity</span>
            </div>

            <div className="h-[270px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ScatterChart margin={{ top: 12, right: 16, bottom: 16, left: 6 }}>
                  <CartesianGrid stroke="#EFE8E1" strokeDasharray="3 3" />
                  <XAxis
                    type="number"
                    dataKey="difficulty"
                    domain={[0, 100]}
                    name="Difficulty"
                    tick={{ fontSize: 11, fill: '#7B736C' }}
                    label={{
                      value: 'Keyword Difficulty (lower is easier)',
                      position: 'insideBottom',
                      offset: -8,
                      fontSize: 11,
                      fill: '#6B645E',
                    }}
                  />
                  <YAxis
                    type="number"
                    dataKey="volumeMid"
                    name="Est. Volume"
                    tick={{ fontSize: 11, fill: '#7B736C' }}
                    tickFormatter={(v) =>
                      v >= 1000 ? `${(v / 1000).toFixed(v >= 10000 ? 0 : 1)}K` : String(v)
                    }
                  />
                  <ZAxis type="number" dataKey="opportunityScore" range={[70, 320]} />
                  <ReferenceLine x={45} stroke="#C9A98F" strokeDasharray="4 4" />
                  <Tooltip
                    cursor={{ strokeDasharray: '3 3', stroke: '#A56572' }}
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null;
                      const d = payload[0].payload as (typeof scatterData)[number];
                      return (
                        <div className="rounded-lg bg-white border border-[#EAE1D8] shadow-md px-3 py-2 text-xs space-y-0.5">
                          <p className="font-semibold text-[#34312F]">{d.keyword}</p>
                          <p className="text-[#5E5751]">
                            Difficulty: <strong>{d.difficulty}/100</strong> ({d.difficultyLabel})
                          </p>
                          <p className="text-[#5E5751]">
                            Est. Volume: <strong>{d.volumeLabel}</strong>
                          </p>
                          <p className="text-[#A56572] font-medium">
                            Opportunity: {d.opportunityScore}/100
                          </p>
                        </div>
                      );
                    }}
                  />
                  <Scatter
                    data={scatterData}
                    onClick={(point) => {
                      const kw = (point as { payload?: { keyword?: string } })?.payload?.keyword;
                      if (kw) setSelectedKeyword(kw);
                    }}
                  >
                    {scatterData.map((entry, idx) => (
                      <Cell
                        key={`${entry.keyword}-${idx}`}
                        fill={entry.color}
                        fillOpacity={activeEstimate?.keyword === entry.keyword ? 0.95 : 0.68}
                        stroke={activeEstimate?.keyword === entry.keyword ? '#34312F' : '#FFFFFF'}
                        strokeWidth={activeEstimate?.keyword === entry.keyword ? 2 : 1}
                        cursor="pointer"
                      />
                    ))}
                  </Scatter>
                </ScatterChart>
              </ResponsiveContainer>
            </div>
          </section>

          {/* Detail & Long-tail Panel */}
          <section className="xl:col-span-5 bg-white border border-[#EAE1D8] rounded-xl p-6 space-y-4">
            {activeEstimate ? (
              <>
                <div className="flex items-start justify-between gap-2 border-b border-[#EFE8E1] pb-3">
                  <div className="min-w-0">
                    <p className="text-[11px] uppercase tracking-wider text-[#A56572] font-medium">
                      Keyword Breakdown
                    </p>
                    <h3 className="font-serif text-lg font-semibold text-[#34312F] break-words">
                      {activeEstimate.keyword}
                    </h3>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold shrink-0 ${
                      DIFFICULTY_BADGE[activeEstimate.difficultyLabel]
                    }`}
                  >
                    {activeEstimate.difficultyLabel}
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2.5 text-center">
                  <div className="rounded-lg bg-[#FAF7F4] border border-[#EAE1D8] p-2.5">
                    <p className="text-[10px] uppercase text-[#7B736C]">Difficulty</p>
                    <p className="font-serif text-lg font-semibold text-[#34312F] tabular-nums">
                      {activeEstimate.difficulty}
                    </p>
                  </div>
                  <div className="rounded-lg bg-[#FAF7F4] border border-[#EAE1D8] p-2.5">
                    <p className="text-[10px] uppercase text-[#7B736C]">Opportunity</p>
                    <p className="font-serif text-lg font-semibold text-[#2D5F36] tabular-nums">
                      {activeEstimate.opportunityScore}
                    </p>
                  </div>
                  <div className="rounded-lg bg-[#FAF7F4] border border-[#EAE1D8] p-2.5">
                    <p className="text-[10px] uppercase text-[#7B736C]">Est. CPC</p>
                    <p className="font-serif text-lg font-semibold text-[#34312F] tabular-nums">
                      {activeEstimate.cpcEstimate}
                    </p>
                  </div>
                </div>

                <ul className="space-y-1.5 text-xs text-[#5E5751]">
                  {activeEstimate.signals.map((sig, i) => (
                    <li key={i} className="flex items-start gap-2">
                      <Sparkles className="w-3.5 h-3.5 text-[#A56572] shrink-0 mt-0.5" />
                      <span>{sig}</span>
                    </li>
                  ))}
                </ul>

                {/* Assign Keyword to Post */}
                <div className="pt-3 border-t border-[#EFE8E1] space-y-2">
                  <label className="block text-[11px] font-medium text-[#5E5751]">
                    Assign as focus keyword on a post
                  </label>
                  <div className="flex items-center gap-2">
                    <select
                      value={assignArticleId}
                      onChange={(e) => setAssignArticleId(e.target.value)}
                      className="flex-1 min-w-0 px-2.5 py-1.5 bg-[#FAF7F4] border border-[#DFD5CA] rounded-lg text-xs"
                    >
                      {articles.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.title}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={assigning || !assignArticleId}
                      onClick={() => handleAssignKeyword(activeEstimate.keyword)}
                      className="px-3 py-1.5 bg-[#34312F] text-white text-xs font-medium rounded-lg hover:bg-[#4B4643] disabled:opacity-60 shrink-0 cursor-pointer"
                    >
                      {assigning ? 'Saving...' : 'Assign'}
                    </button>
                  </div>
                  {assignNotice && (
                    <p className="text-[11px] text-[#2D5F36]">{assignNotice}</p>
                  )}
                </div>

                {/* Related Long-Tail Ideas */}
                <div className="pt-3 border-t border-[#EFE8E1] space-y-2">
                  <p className="text-[11px] uppercase tracking-wider font-medium text-[#7B736C]">
                    Related Long-Tail Ideas
                  </p>
                  <div className="space-y-1.5">
                    {activeEstimate.relatedIdeas.map((idea) => (
                      <div
                        key={idea}
                        className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-[#FAF7F4] border border-[#EFE8E1] text-xs"
                      >
                        <span className="text-[#34312F] truncate">{idea}</span>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => copyIdea(idea)}
                            title="Copy keyword"
                            className="p-1 text-[#7B736C] hover:text-[#34312F] cursor-pointer"
                          >
                            {copiedKw === idea ? (
                              <Check className="w-3.5 h-3.5 text-[#2D5F36]" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => addSingleIdea(idea)}
                            title="Analyze keyword"
                            className="inline-flex items-center gap-0.5 text-[11px] font-medium text-[#A56572] hover:underline cursor-pointer"
                          >
                            <Plus className="w-3 h-3" />
                            <span>Test</span>
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </>
            ) : null}
          </section>
        </div>
      )}

      {/* Results Table */}
      <section className="bg-white border border-[#EAE1D8] rounded-xl overflow-hidden">
        <div className="p-5 border-b border-[#EFE8E1] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h3 className="font-serif text-lg font-semibold text-[#34312F]">
            Keyword Estimates ({visibleRows.length})
          </h3>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={intentFilter}
              onChange={(e) => setIntentFilter(e.target.value as 'all' | KeywordIntent)}
              aria-label="Filter by intent"
              className="px-2.5 py-1.5 bg-white border border-[#DFD5CA] rounded-lg text-xs"
            >
              <option value="all">All Intents</option>
              <option value="Commercial">Commercial</option>
              <option value="Transactional">Transactional</option>
              <option value="Informational">Informational</option>
              <option value="Navigational">Navigational</option>
            </select>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortKey)}
              aria-label="Sort keywords"
              className="px-2.5 py-1.5 bg-white border border-[#DFD5CA] rounded-lg text-xs"
            >
              <option value="opportunityScore">Sort: Opportunity</option>
              <option value="difficulty">Sort: Easiest First</option>
              <option value="volumeMid">Sort: Highest Volume</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-[#FAF7F4] border-b border-[#EAE1D8] uppercase tracking-wider text-[#7B736C]">
              <tr>
                <th className="text-left px-5 py-3 font-medium">Keyword</th>
                <th className="text-left px-3 py-3 font-medium">Difficulty</th>
                <th className="text-left px-3 py-3 font-medium">Est. Volume</th>
                <th className="text-left px-3 py-3 font-medium">Intent</th>
                <th className="text-left px-3 py-3 font-medium">Opportunity</th>
                <th className="text-left px-3 py-3 font-medium">Site Coverage</th>
                <th className="text-right px-5 py-3 font-medium">Remove</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F3ECE6]">
              {visibleRows.map((row) => {
                const isActive = activeEstimate?.keyword === row.keyword;
                return (
                  <tr
                    key={row.keyword}
                    onClick={() => setSelectedKeyword(row.keyword)}
                    className={`cursor-pointer transition-colors ${
                      isActive ? 'bg-[#FAF7F4]' : 'hover:bg-[#FAF7F4]/60'
                    }`}
                  >
                    <td className="px-5 py-3 font-medium text-[#34312F]">{row.keyword}</td>
                    <td className="px-3 py-3 whitespace-nowrap">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold tabular-nums w-6">{row.difficulty}</span>
                        <div className="w-16 h-1.5 rounded-full bg-[#EFE8E1] overflow-hidden">
                          <div
                            className="h-full"
                            style={{
                              width: `${row.difficulty}%`,
                              backgroundColor: DIFFICULTY_COLORS[row.difficultyLabel],
                            }}
                          />
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-3 tabular-nums text-[#5E5751] whitespace-nowrap">
                      {row.volumeLabel}
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap">
                      <span
                        className={`inline-block px-2 py-0.5 rounded border text-[10px] font-medium ${
                          INTENT_BADGE[row.intent]
                        }`}
                      >
                        {row.intent}
                      </span>
                    </td>
                    <td className="px-3 py-3 tabular-nums font-semibold text-[#2D5F36]">
                      {row.opportunityScore}/100
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap text-[#5E5751]">
                      {row.siteCoverageCount === 0 ? (
                        <span className="text-[#A56572] font-medium">Open gap</span>
                      ) : (
                        `${row.siteCoverageCount} post${row.siteCoverageCount === 1 ? '' : 's'}`
                      )}
                    </td>
                    <td className="px-5 py-3 text-right">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          removeKeyword(row.keyword);
                        }}
                        aria-label={`Remove keyword ${row.keyword}`}
                        className="text-[#8A8078] hover:text-[#9E3535] cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })}
              {visibleRows.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-5 py-10 text-center text-[#7B736C]">
                    Paste one or more keywords above (or click &ldquo;Load Site Keywords&rdquo;) to estimate difficulty and monthly search volume.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
