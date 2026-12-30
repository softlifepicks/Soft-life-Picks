import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  ExternalLink,
  Eye,
  Flame,
  Globe,
  Layers,
  Loader2,
  Lock,
  Monitor,
  Palette,
  Pencil,
  Plus,
  Rocket,
  Save,
  Search,
  Settings2,
  Smartphone,
  Split,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import {
  buildLandingPagePath,
  buildLandingPageUrl,
  clearLandingPageHeatmapClicks,
  createDefaultLandingBlock,
  createEmptyLandingPage,
  deleteLandingPage,
  fetchLandingPageAbDailyStats,
  fetchLandingPageAbStat,
  fetchLandingPageAbStatsMap,
  fetchLandingPageHeatmapClicks,
  fetchLandingPagesLimited,
  makeBlockId,
  MAX_LANDING_BLOCKS,
  normalizeLandingSlug,
  resetLandingPageAbStats,
  saveLandingPage,
  toggleLandingPageStatus,
} from '../../lib/landingPageService';
import {
  buildVariantPageSnapshot,
  computeAbTestMetrics,
  formatPercent,
} from '../../lib/landingPageAbMath';
import { LandingPageRenderer } from '../../components/landing/LandingPageRenderer';
import {
  BLOCK_META,
  LandingPageBlockEditor,
} from '../../components/admin/LandingPageBlockEditor';
import { LandingPageAbTestPanel } from '../../components/admin/LandingPageAbTestPanel';
import { LandingPageImageInput } from '../../components/admin/LandingPageImageInput';
import { ConfirmDialog } from '../../components/admin/ConfirmDialog';
import type { AffiliateLink, MediaItem, Product } from '../../types/cms';
import type {
  LandingBlockType,
  LandingDateRangeFilter,
  LandingHeatmapDisplayMode,
  LandingPage,
  LandingPageAbDailyStat,
  LandingPageAbStat,
  LandingPageBlock,
  LandingPageHeatmapClick,
  LandingPageStatus,
  LandingPageTheme,
  LandingVariantKey,
} from '../../types/landingPage';
import {
  CAMPAIGN_CHANNEL_SUGGESTIONS,
  DEFAULT_LANDING_DISCLOSURE,
  LANDING_THEME_PRESETS,
} from '../../types/landingPage';

interface AdminLandingPagesViewProps {
  mediaItems: MediaItem[];
  products: Product[];
  affiliateLinks: AffiliateLink[];
  onRefreshGlobal?: () => void;
}

type EditorTab = 'content' | 'design' | 'ab' | 'settings';
type StatusFilter = 'all' | 'published' | 'draft';

const COLOR_FIELDS: Array<{
  key: 'bgColor' | 'surfaceColor' | 'textColor' | 'mutedTextColor' | 'accentColor' | 'accentTextColor';
  label: string;
}> = [
  { key: 'bgColor', label: 'Page Background' },
  { key: 'surfaceColor', label: 'Card / Surface' },
  { key: 'textColor', label: 'Primary Text' },
  { key: 'mutedTextColor', label: 'Secondary Text' },
  { key: 'accentColor', label: 'Accent & Buttons' },
  { key: 'accentTextColor', label: 'Button Text' },
];

export function AdminLandingPagesView({
  mediaItems,
  products,
  affiliateLinks,
  onRefreshGlobal,
}: AdminLandingPagesViewProps) {
  const { cmsUser } = useAuth();
  const [pages, setPages] = useState<LandingPage[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  // List filters
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');

  // Editor state
  const [editing, setEditing] = useState<LandingPage | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [originalSlug, setOriginalSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [editorTab, setEditorTab] = useState<EditorTab>('content');
  const [showPreview, setShowPreview] = useState(true);
  const [previewDevice, setPreviewDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [addBlockOpen, setAddBlockOpen] = useState(false);

  // A/B testing state
  const [abStatsMap, setAbStatsMap] = useState<Record<string, LandingPageAbStat>>({});
  const [abDailyStats, setAbDailyStats] = useState<LandingPageAbDailyStat[]>([]);
  const [dateRange, setDateRange] = useState<LandingDateRangeFilter>({
    preset: 'all',
    startDate: '',
    endDate: '',
  });
  const [activeVariant, setActiveVariant] = useState<LandingVariantKey>('A');
  const [loadingAbStat, setLoadingAbStat] = useState(false);

  // Click-tracking heatmap state
  const [heatmapClicks, setHeatmapClicks] = useState<LandingPageHeatmapClick[]>([]);
  const [filteredHeatmapA, setFilteredHeatmapA] = useState<LandingPageHeatmapClick[] | null>(null);
  const [filteredHeatmapB, setFilteredHeatmapB] = useState<LandingPageHeatmapClick[] | null>(null);
  const [loadingHeatmap, setLoadingHeatmap] = useState(false);
  const [heatmapVisible, setHeatmapVisible] = useState(false);
  const [heatmapMode, setHeatmapMode] = useState<LandingHeatmapDisplayMode>('heat');
  const [heatmapOpacity, setHeatmapOpacity] = useState(0.72);

  // Copy feedback
  const [copiedSlug, setCopiedSlug] = useState<string | null>(null);

  // Delete confirmation
  const [pendingDelete, setPendingDelete] = useState<LandingPage | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadPages = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const [list, abMap] = await Promise.all([
        fetchLandingPagesLimited(),
        fetchLandingPageAbStatsMap(),
      ]);
      setPages(list);
      setAbStatsMap(abMap);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to load landing pages.');
    } finally {
      setLoading(false);
    }
  }, []);

  const refreshSingleAbStat = useCallback(async (slug: string) => {
    if (!slug) return;
    setLoadingAbStat(true);
    try {
      const [stat, daily] = await Promise.all([
        fetchLandingPageAbStat(slug),
        fetchLandingPageAbDailyStats(slug),
      ]);
      setAbStatsMap((prev) => {
        if (!stat) {
          const next = { ...prev };
          delete next[slug];
          return next;
        }
        return { ...prev, [slug]: stat };
      });
      setAbDailyStats(daily);
    } finally {
      setLoadingAbStat(false);
    }
  }, []);

  const refreshHeatmapClicks = useCallback(async (slug: string) => {
    if (!slug) return;
    setLoadingHeatmap(true);
    try {
      const rows = await fetchLandingPageHeatmapClicks(slug);
      setHeatmapClicks(rows);
    } finally {
      setLoadingHeatmap(false);
    }
  }, []);

  const handleFilteredHeatmapChange = useCallback(
    (varA: LandingPageHeatmapClick[], varB: LandingPageHeatmapClick[]) => {
      setFilteredHeatmapA(varA);
      setFilteredHeatmapB(varB);
    },
    []
  );

  useEffect(() => {
    void loadPages();
  }, [loadPages]);

  const handleCopyUrl = async (slug: string) => {
    const url = buildLandingPageUrl(slug);
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      const input = document.createElement('input');
      input.value = url;
      document.body.appendChild(input);
      input.select();
      document.execCommand('copy');
      input.remove();
    }
    setCopiedSlug(slug);
    window.setTimeout(() => {
      setCopiedSlug((curr) => (curr === slug ? null : curr));
    }, 2000);
  };

  const stats = useMemo(() => {
    const published = pages.filter((p) => p.status === 'published').length;
    return {
      total: pages.length,
      published,
      drafts: pages.length - published,
    };
  }, [pages]);

  const filteredPages = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return pages.filter((page) => {
      if (statusFilter !== 'all' && page.status !== statusFilter) return false;
      if (!q) return true;
      return (
        page.title.toLowerCase().includes(q) ||
        page.slug.toLowerCase().includes(q) ||
        (page.campaignLabel || '').toLowerCase().includes(q)
      );
    });
  }, [pages, searchQuery, statusFilter]);

  const openNew = () => {
    const fresh = createEmptyLandingPage(cmsUser?.uid || '');
    setEditing(fresh);
    setIsNew(true);
    setOriginalSlug('');
    setSlugTouched(false);
    setEditorTab('content');
    setActiveVariant('A');
    setSaveMessage(null);
    setAddBlockOpen(false);
    setHeatmapClicks([]);
    setFilteredHeatmapA(null);
    setFilteredHeatmapB(null);
    setHeatmapVisible(false);
    setAbDailyStats([]);
    setDateRange({ preset: 'all', startDate: '', endDate: '' });
  };

  const openEdit = (page: LandingPage) => {
    setEditing(JSON.parse(JSON.stringify(page)) as LandingPage);
    setIsNew(false);
    setOriginalSlug(page.slug);
    setSlugTouched(true);
    setEditorTab('content');
    setActiveVariant('A');
    setSaveMessage(null);
    setAddBlockOpen(false);
    setHeatmapClicks([]);
    setFilteredHeatmapA(null);
    setFilteredHeatmapB(null);
    setHeatmapVisible(false);
    setAbDailyStats([]);
    setDateRange({ preset: 'all', startDate: '', endDate: '' });
    if (page.abTest) {
      void refreshSingleAbStat(page.slug);
      void refreshHeatmapClicks(page.slug);
    }
  };

  const handleDuplicate = (page: LandingPage) => {
    const copySlug = normalizeLandingSlug(`${page.slug}-copy-${Date.now().toString(36).slice(-3)}`);
    const copy: LandingPage = {
      ...(JSON.parse(JSON.stringify(page)) as LandingPage),
      id: copySlug,
      slug: copySlug,
      title: `${page.title} (Copy)`,
      status: 'draft',
      updatedBy: cmsUser?.uid || '',
    };
    setEditing(copy);
    setIsNew(true);
    setOriginalSlug('');
    setSlugTouched(true);
    setEditorTab('settings');
    setSaveMessage({
      type: 'ok',
      text: 'Duplicated as a draft. Customize the URL slug and save when ready.',
    });
  };

  const handleSave = async (nextStatus?: LandingPageStatus) => {
    if (!editing) return;
    setSaving(true);
    setSaveMessage(null);
    try {
      const target: LandingPage = nextStatus ? { ...editing, status: nextStatus } : editing;
      const saved = await saveLandingPage(target, {
        isNew,
        originalSlug: isNew ? undefined : originalSlug,
      });
      setEditing(saved);
      setIsNew(false);
      setOriginalSlug(saved.slug);
      setSlugTouched(true);
      await loadPages();
      setSaveMessage({
        type: 'ok',
        text:
          saved.status === 'published'
            ? `Live at ${buildLandingPagePath(saved.slug)} — copy the link to share!`
            : `Draft saved at ${buildLandingPagePath(saved.slug)}.`,
      });
    } catch (err) {
      setSaveMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not save landing page.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleQuickToggleStatus = async (page: LandingPage) => {
    const next: LandingPageStatus = page.status === 'published' ? 'draft' : 'published';
    try {
      await toggleLandingPageStatus(page, next);
      await loadPages();
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to update status.');
    }
  };

  const handleConfirmDelete = async () => {
    if (!pendingDelete) return;
    setDeleting(true);
    try {
      await deleteLandingPage(pendingDelete);
      if (editing && editing.slug === pendingDelete.slug) {
        setEditing(null);
      }
      setPendingDelete(null);
      await loadPages();
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to delete landing page.');
    } finally {
      setDeleting(false);
    }
  };

  const isEditingB = Boolean(editing?.abTest && activeVariant === 'B');

  const mutateActiveBlocks = (updater: (blocks: LandingPageBlock[]) => LandingPageBlock[]) => {
    setEditing((prev) => {
      if (!prev) return prev;
      if (activeVariant === 'B' && prev.abTest) {
        return {
          ...prev,
          abTest: {
            ...prev.abTest,
            blocksB: updater(prev.abTest.blocksB),
          },
        };
      }
      return { ...prev, blocks: updater(prev.blocks) };
    });
  };

  const updateActiveTheme = (nextTheme: LandingPageTheme) => {
    setEditing((prev) => {
      if (!prev) return prev;
      if (activeVariant === 'B' && prev.abTest) {
        return {
          ...prev,
          abTest: {
            ...prev.abTest,
            themeB: nextTheme,
          },
        };
      }
      return { ...prev, theme: nextTheme };
    });
  };

  const updateBlock = (id: string, next: LandingPageBlock) => {
    mutateActiveBlocks((blocks) => blocks.map((b) => (b.id === id ? next : b)));
  };

  const moveBlock = (index: number, direction: 'up' | 'down') => {
    mutateActiveBlocks((blocks) => {
      const target = direction === 'up' ? index - 1 : index + 1;
      if (target < 0 || target >= blocks.length) return blocks;
      const next = [...blocks];
      const [item] = next.splice(index, 1);
      next.splice(target, 0, item);
      return next;
    });
  };

  const duplicateBlock = (index: number) => {
    mutateActiveBlocks((blocks) => {
      if (blocks.length >= MAX_LANDING_BLOCKS) return blocks;
      const clone = JSON.parse(JSON.stringify(blocks[index])) as LandingPageBlock;
      clone.id = makeBlockId(clone.type);
      const next = [...blocks];
      next.splice(index + 1, 0, clone);
      return next;
    });
  };

  const removeBlock = (id: string) => {
    mutateActiveBlocks((blocks) => blocks.filter((b) => b.id !== id));
  };

  const addBlock = (type: LandingBlockType) => {
    mutateActiveBlocks((blocks) => {
      if (blocks.length >= MAX_LANDING_BLOCKS) return blocks;
      return [...blocks, createDefaultLandingBlock(type)];
    });
    setAddBlockOpen(false);
  };

  // =========================================================================
  // EDITOR MODE
  // =========================================================================
  if (editing) {
    const shareUrl = buildLandingPageUrl(editing.slug || 'draft');
    const isCopied = copiedSlug === editing.slug;
    const effectiveVariant: LandingVariantKey = editing.abTest ? activeVariant : 'A';
    const activeBlocks =
      effectiveVariant === 'B' && editing.abTest ? editing.abTest.blocksB : editing.blocks;
    const activeTheme =
      effectiveVariant === 'B' && editing.abTest ? editing.abTest.themeB : editing.theme;
    const previewPage = buildVariantPageSnapshot(editing, effectiveVariant);
    const activeAbStat = abStatsMap[editing.slug] || null;
    const previewHeatmapClicks =
      effectiveVariant === 'B'
        ? filteredHeatmapB ?? heatmapClicks.filter((c) => c.variant === 'B')
        : filteredHeatmapA ?? heatmapClicks.filter((c) => c.variant === 'A');

    return (
      <div className="space-y-5">
        {/* Top Builder Header */}
        <div className="sticky top-0 z-20 bg-[#FAF7F4]/95 backdrop-blur-sm border-b border-[#EAE1D8] -mx-4 sm:-mx-6 lg:-mx-8 px-4 sm:px-6 lg:px-8 py-3.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-[#DFD5CA] bg-white text-xs font-medium text-[#5E5751] hover:text-[#34312F] cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                All Pages
              </button>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h2 className="font-serif text-lg sm:text-xl font-semibold text-[#34312F] truncate">
                    {editing.title || 'Untitled Landing Page'}
                  </h2>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wide shrink-0 ${
                      editing.status === 'published'
                        ? 'bg-[#E9F3EC] text-[#2D5F36]'
                        : 'bg-[#F5EFE6] text-[#6B4F1D]'
                    }`}
                  >
                    {editing.status}
                  </span>
                </div>
                <p className="text-[11px] text-[#7B736C] truncate">
                  Direct link only: <span className="font-mono">{buildLandingPagePath(editing.slug)}</span>
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleCopyUrl(editing.slug)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-[#DFD5CA] bg-white text-xs font-medium text-[#34312F] hover:bg-[#F5EFE9] cursor-pointer"
              >
                {isCopied ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[#2D5F36]" />
                    Copied!
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    Copy URL
                  </>
                )}
              </button>
              {!isNew && (
                <a
                  href={buildLandingPagePath(editing.slug)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-[#DFD5CA] bg-white text-xs font-medium text-[#34312F] hover:bg-[#F5EFE9]"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Open Page
                </a>
              )}
              <button
                type="button"
                onClick={() => setShowPreview((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-medium cursor-pointer ${
                  showPreview
                    ? 'border-[#A56572] bg-[#F4E8E5] text-[#7A3F4B]'
                    : 'border-[#DFD5CA] bg-white text-[#5E5751]'
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                Preview
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSave('draft')}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border border-[#34312F] text-xs font-medium text-[#34312F] hover:bg-[#F5EFE9] disabled:opacity-60 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                Save Draft
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSave('published')}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-[#A56572] hover:bg-[#8E535F] text-white text-xs font-medium disabled:opacity-60 cursor-pointer"
              >
                {saving ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Rocket className="w-3.5 h-3.5" />
                )}
                {editing.status === 'published' ? 'Update Live' : 'Publish'}
              </button>
            </div>
          </div>

          {saveMessage && (
            <div
              className={`mt-2.5 px-3.5 py-2 rounded-xl text-xs flex items-center justify-between gap-2 ${
                saveMessage.type === 'ok'
                  ? 'bg-[#E9F3EC] text-[#2D5F36] border border-[#C6E1CE]'
                  : 'bg-[#FDF2F2] text-[#9E3535] border border-[#F0CECE]'
              }`}
            >
              <span>{saveMessage.text}</span>
              {saveMessage.type === 'ok' && editing.status === 'published' && (
                <button
                  type="button"
                  onClick={() => void handleCopyUrl(editing.slug)}
                  className="underline font-semibold cursor-pointer shrink-0"
                >
                  Copy share link
                </button>
              )}
            </div>
          )}
        </div>

        {/* Main Split Workspace */}
        <div
          className={`grid gap-6 ${
            showPreview ? 'grid-cols-1 xl:grid-cols-12' : 'grid-cols-1 max-w-4xl'
          }`}
        >
          {/* Left Controls */}
          <div className={showPreview ? 'xl:col-span-5 space-y-4' : 'space-y-4'}>
            {/* Editor Tabs */}
            <div className="bg-white border border-[#EAE1D8] rounded-full p-1 inline-flex flex-wrap gap-1 w-full">
              {(
                [
                  { id: 'content', label: 'Content & Layout', icon: Layers },
                  { id: 'design', label: 'Design & Theme', icon: Palette },
                  { id: 'ab', label: 'A/B Testing', icon: Split },
                  { id: 'settings', label: 'Settings & URL', icon: Settings2 },
                ] as const
              ).map(({ id, label, icon: TabIcon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setEditorTab(id)}
                  className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition-colors cursor-pointer ${
                    editorTab === id
                      ? 'bg-[#34312F] text-white'
                      : 'text-[#5E5751] hover:text-[#34312F]'
                  }`}
                >
                  <TabIcon className="w-3.5 h-3.5" />
                  <span className="truncate">{label}</span>
                  {id === 'ab' && editing.abTest?.enabled && editing.abTest.status === 'running' && (
                    <span className="w-1.5 h-1.5 rounded-full bg-[#3A8F52] shrink-0" />
                  )}
                </button>
              ))}
            </div>

            {/* Active Variation Switcher when A/B Testing is enabled */}
            {editing.abTest && (editorTab === 'content' || editorTab === 'design') && (
              <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-xl bg-white border border-[#EAE1D8]">
                <span className="text-[11px] font-medium text-[#5E5751]">
                  Editing layout for:
                </span>
                <div className="inline-flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setActiveVariant('A')}
                    className={`px-3 py-1 rounded-full text-[11px] font-semibold cursor-pointer ${
                      effectiveVariant === 'A'
                        ? 'bg-[#34312F] text-white'
                        : 'bg-[#FAF7F4] text-[#5E5751] hover:text-[#34312F]'
                    }`}
                  >
                    A · {editing.abTest.labelA}
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveVariant('B')}
                    className={`px-3 py-1 rounded-full text-[11px] font-semibold cursor-pointer ${
                      effectiveVariant === 'B'
                        ? 'bg-[#A56572] text-white'
                        : 'bg-[#FAF7F4] text-[#5E5751] hover:text-[#34312F]'
                    }`}
                  >
                    B · {editing.abTest.labelB}
                  </button>
                </div>
              </div>
            )}

            {/* CONTENT & LAYOUT TAB */}
            {editorTab === 'content' && (
              <div className="space-y-3">
                {activeBlocks.length === 0 ? (
                  <div className="bg-white border border-dashed border-[#DFD5CA] rounded-2xl p-8 text-center text-xs text-[#7B736C]">
                    No sections in Variation {effectiveVariant} yet. Click “Add Section” below to start building.
                  </div>
                ) : (
                  activeBlocks.map((block, idx) => (
                    <LandingPageBlockEditor
                      key={block.id}
                      block={block}
                      index={idx}
                      total={activeBlocks.length}
                      mediaItems={mediaItems}
                      products={products}
                      affiliateLinks={affiliateLinks}
                      onChange={(next) => updateBlock(block.id, next)}
                      onMove={(dir) => moveBlock(idx, dir)}
                      onDuplicate={() => duplicateBlock(idx)}
                      onDelete={() => removeBlock(block.id)}
                      onMediaUploaded={onRefreshGlobal}
                    />
                  ))
                )}

                <div className="relative">
                  <button
                    type="button"
                    disabled={activeBlocks.length >= MAX_LANDING_BLOCKS}
                    onClick={() => setAddBlockOpen((v) => !v)}
                    className="w-full py-3 rounded-2xl border-2 border-dashed border-[#D8CBBF] bg-[#FCF9F6] hover:border-[#A56572] hover:bg-[#FAF0F2] text-xs font-semibold text-[#5E5751] hover:text-[#7A3F4B] inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-40"
                  >
                    <Plus className="w-4 h-4" />
                    Add Section to {isEditingB ? 'Variation B' : 'Variation A'} ({activeBlocks.length}/{MAX_LANDING_BLOCKS})
                  </button>
                  {addBlockOpen && (
                    <div className="mt-2 bg-white border border-[#EAE1D8] rounded-2xl p-3 grid grid-cols-2 sm:grid-cols-3 gap-2 shadow-sm">
                      {(Object.keys(BLOCK_META) as LandingBlockType[]).map((type) => {
                        const meta = BLOCK_META[type];
                        const BIcon = meta.icon;
                        return (
                          <button
                            key={type}
                            type="button"
                            onClick={() => addBlock(type)}
                            className="flex items-center gap-2 px-3 py-2.5 rounded-xl border border-[#EAE1D8] hover:border-[#A56572] hover:bg-[#FAF0F2] text-left text-xs font-medium text-[#34312F] cursor-pointer"
                          >
                            <BIcon className="w-3.5 h-3.5 text-[#A56572] shrink-0" />
                            <span className="truncate">{meta.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* DESIGN & THEME TAB */}
            {editorTab === 'design' && (
              <div className="bg-white border border-[#EAE1D8] rounded-2xl p-5 space-y-5">
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[#7B736C] mb-3">
                    Quick Theme Presets {isEditingB ? '(Variation B)' : ''}
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {LANDING_THEME_PRESETS.map((preset) => {
                      const active =
                        activeTheme.bgColor === preset.theme.bgColor &&
                        activeTheme.accentColor === preset.theme.accentColor;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => updateActiveTheme({ ...preset.theme })}
                          className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                            active
                              ? 'border-[#A56572] bg-[#FAF0F2]'
                              : 'border-[#EAE1D8] hover:border-[#C5B8AC] bg-white'
                          }`}
                        >
                          <div className="flex items-center gap-2 mb-1">
                            <span
                              className="w-4 h-4 rounded-full border border-black/10"
                              style={{ backgroundColor: preset.theme.bgColor }}
                            />
                            <span
                              className="w-4 h-4 rounded-full border border-black/10"
                              style={{ backgroundColor: preset.theme.accentColor }}
                            />
                            <span className="text-xs font-semibold text-[#34312F]">
                              {preset.name}
                            </span>
                          </div>
                          <p className="text-[11px] text-[#7B736C]">{preset.description}</p>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="pt-2 border-t border-[#EAE1D8]">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[#7B736C] mb-3">
                    Custom Colors
                  </h3>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    {COLOR_FIELDS.map(({ key, label }) => (
                      <div key={key} className="space-y-1">
                        <label className="block text-[11px] text-[#5E5751]">{label}</label>
                        <div className="flex items-center gap-2 px-2 py-1.5 rounded-lg border border-[#DFD5CA] bg-white">
                          <input
                            type="color"
                            value={activeTheme[key]}
                            onChange={(e) =>
                              updateActiveTheme({
                                ...activeTheme,
                                [key]: e.target.value.toUpperCase(),
                              })
                            }
                            className="w-6 h-6 rounded border-0 bg-transparent cursor-pointer p-0"
                          />
                          <input
                            type="text"
                            value={activeTheme[key]}
                            onChange={(e) =>
                              updateActiveTheme({
                                ...activeTheme,
                                [key]: e.target.value,
                              })
                            }
                            maxLength={7}
                            className="w-full text-[11px] font-mono uppercase text-[#34312F] focus:outline-none"
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="pt-2 border-t border-[#EAE1D8] grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-medium text-[#5E5751] mb-1">
                      Typography
                    </label>
                    <select
                      value={activeTheme.fontStyle}
                      onChange={(e) =>
                        updateActiveTheme({
                          ...activeTheme,
                          fontStyle: e.target.value as typeof activeTheme.fontStyle,
                        })
                      }
                      className="w-full px-3 py-1.5 text-xs bg-white border border-[#DFD5CA] rounded-lg"
                    >
                      <option value="editorial">Editorial Serif</option>
                      <option value="modern">Modern Sans</option>
                      <option value="minimal">Crisp Minimal</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[#5E5751] mb-1">
                      Page Width
                    </label>
                    <select
                      value={activeTheme.containerWidth}
                      onChange={(e) =>
                        updateActiveTheme({
                          ...activeTheme,
                          containerWidth: e.target.value as typeof activeTheme.containerWidth,
                        })
                      }
                      className="w-full px-3 py-1.5 text-xs bg-white border border-[#DFD5CA] rounded-lg"
                    >
                      <option value="narrow">Narrow (Focused)</option>
                      <option value="standard">Standard</option>
                      <option value="wide">Wide</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[#5E5751] mb-1">
                      Button & Card Corners
                    </label>
                    <select
                      value={activeTheme.buttonStyle}
                      onChange={(e) =>
                        updateActiveTheme({
                          ...activeTheme,
                          buttonStyle: e.target.value as typeof activeTheme.buttonStyle,
                        })
                      }
                      className="w-full px-3 py-1.5 text-xs bg-white border border-[#DFD5CA] rounded-lg"
                    >
                      <option value="pill">Pill / Soft</option>
                      <option value="rounded">Rounded</option>
                      <option value="square">Sharp Square</option>
                    </select>
                  </div>
                </div>
              </div>
            )}

            {/* A/B TESTING TAB */}
            {editorTab === 'ab' && (
              <LandingPageAbTestPanel
                page={editing}
                stat={activeAbStat}
                dailyStats={abDailyStats}
                dateRange={dateRange}
                onChangeDateRange={setDateRange}
                loadingStat={loadingAbStat}
                isNew={isNew}
                activeVariant={effectiveVariant}
                onSelectVariant={(variant) => setActiveVariant(variant)}
                onChangePage={(next) => setEditing(next)}
                onRefreshStat={() => void refreshSingleAbStat(editing.slug)}
                onResetStat={async () => {
                  await resetLandingPageAbStats(editing.slug);
                  await refreshSingleAbStat(editing.slug);
                }}
                heatmapClicks={heatmapClicks}
                loadingHeatmap={loadingHeatmap}
                heatmapVisible={heatmapVisible}
                heatmapMode={heatmapMode}
                heatmapOpacity={heatmapOpacity}
                onToggleHeatmap={(visible) => {
                  setHeatmapVisible(visible);
                  if (visible && !showPreview) setShowPreview(true);
                }}
                onChangeHeatmapMode={setHeatmapMode}
                onChangeHeatmapOpacity={setHeatmapOpacity}
                onRefreshHeatmap={() => void refreshHeatmapClicks(editing.slug)}
                onClearHeatmap={async (variant) => {
                  await clearLandingPageHeatmapClicks(editing.slug, { variant });
                  await refreshHeatmapClicks(editing.slug);
                }}
                onFilteredHeatmapChange={handleFilteredHeatmapChange}
              />
            )}

            {/* SETTINGS & URL TAB */}
            {editorTab === 'settings' && (
              <div className="bg-white border border-[#EAE1D8] rounded-2xl p-5 space-y-4">
                <div className="p-3.5 rounded-xl bg-[#FAF7F4] border border-[#EAE1D8] space-y-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[#34312F]">
                    <Lock className="w-3.5 h-3.5 text-[#A56572]" />
                    Private Shareable Campaign URL
                  </div>
                  <p className="text-[11px] text-[#6E665F] leading-relaxed">
                    Shareable links always use your custom domain (<strong className="text-[#34312F]">softlifepicks.com</strong>) and stay hidden from navigation, homepage, search, and sitemaps with <code className="text-[10px] bg-white px-1 py-0.5 rounded border border-[#EAE1D8]">noindex, nofollow</code>. Use <strong>Open Page</strong> above to preview on your current host before publishing your domain.
                  </p>
                  <div className="flex items-center gap-2">
                    <code className="flex-1 px-3 py-2 rounded-lg bg-white border border-[#DFD5CA] text-[11px] text-[#34312F] truncate">
                      {shareUrl}
                    </code>
                    <button
                      type="button"
                      onClick={() => void handleCopyUrl(editing.slug)}
                      className="px-3 py-2 rounded-lg bg-[#34312F] text-white text-xs font-medium inline-flex items-center gap-1.5 shrink-0 cursor-pointer hover:bg-[#4B4643]"
                    >
                      {isCopied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      {isCopied ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-[#5E5751] mb-1">
                    Landing Page Title
                  </label>
                  <input
                    type="text"
                    value={editing.title}
                    onChange={(e) => {
                      const nextTitle = e.target.value;
                      setEditing({
                        ...editing,
                        title: nextTitle,
                        slug:
                          isNew && !slugTouched
                            ? normalizeLandingSlug(nextTitle) || editing.slug
                            : editing.slug,
                      });
                    }}
                    maxLength={180}
                    placeholder="Spring Skincare Routine Edit"
                    className="w-full px-3 py-2 text-xs bg-white border border-[#DFD5CA] rounded-lg focus:outline-none focus:border-[#A56572]"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-[#5E5751] mb-1">
                    Unique URL Slug
                  </label>
                  <div className="flex items-center rounded-lg border border-[#DFD5CA] bg-white overflow-hidden focus-within:border-[#A56572]">
                    <span className="px-2.5 py-2 text-xs text-[#7B736C] bg-[#FAF7F4] border-r border-[#EAE1D8] font-mono">
                      /lp/
                    </span>
                    <input
                      type="text"
                      value={editing.slug}
                      onChange={(e) => {
                        setSlugTouched(true);
                        setEditing({
                          ...editing,
                          slug: normalizeLandingSlug(e.target.value),
                        });
                      }}
                      placeholder="spring-skincare-edit"
                      className="flex-1 px-3 py-2 text-xs font-mono text-[#34312F] focus:outline-none"
                    />
                  </div>
                  {!isNew && originalSlug && originalSlug !== editing.slug && (
                    <p className="mt-1 text-[11px] text-[#6B4F1D]">
                      Saving will move this page from /lp/{originalSlug} to /lp/{editing.slug}. Previously shared links to the old URL will stop working.
                    </p>
                  )}
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-[#5E5751] mb-1">
                    Marketing Channel Tag
                  </label>
                  <input
                    type="text"
                    value={editing.campaignLabel}
                    onChange={(e) => setEditing({ ...editing, campaignLabel: e.target.value })}
                    list="lp-channel-options"
                    maxLength={80}
                    placeholder="e.g. Instagram Ads, Email, TikTok"
                    className="w-full px-3 py-2 text-xs bg-white border border-[#DFD5CA] rounded-lg focus:outline-none focus:border-[#A56572]"
                  />
                  <datalist id="lp-channel-options">
                    {CAMPAIGN_CHANNEL_SUGGESTIONS.map((c) => (
                      <option key={c} value={c} />
                    ))}
                  </datalist>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-[#5E5751] mb-1">
                    Share Preview Description (social / messaging cards)
                  </label>
                  <textarea
                    rows={2}
                    value={editing.metaDescription}
                    onChange={(e) => setEditing({ ...editing, metaDescription: e.target.value })}
                    maxLength={320}
                    placeholder="Short summary shown when you paste this link into email or social apps..."
                    className="w-full px-3 py-2 text-xs bg-white border border-[#DFD5CA] rounded-lg focus:outline-none focus:border-[#A56572]"
                  />
                </div>

                <LandingPageImageInput
                  label="Social Share Image (optional)"
                  imageUrl={editing.ogImage || ''}
                  mediaItems={mediaItems}
                  showAlt={false}
                  onChangeUrl={(url) => setEditing({ ...editing, ogImage: url })}
                  onMediaUploaded={onRefreshGlobal}
                />

                <div className="pt-3 border-t border-[#EAE1D8] space-y-3">
                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={editing.hideSiteChrome}
                      onChange={(e) =>
                        setEditing({ ...editing, hideSiteChrome: e.target.checked })
                      }
                      className="mt-0.5 accent-[#A56572]"
                    />
                    <div>
                      <div className="text-xs font-medium text-[#34312F]">
                        Standalone campaign mode (recommended)
                      </div>
                      <div className="text-[11px] text-[#7B736C]">
                        Hides the main website header, navigation, and footer for higher campaign focus.
                      </div>
                    </div>
                  </label>

                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={editing.showDisclosure}
                      onChange={(e) =>
                        setEditing({ ...editing, showDisclosure: e.target.checked })
                      }
                      className="mt-0.5 accent-[#A56572]"
                    />
                    <div>
                      <div className="text-xs font-medium text-[#34312F]">
                        Show affiliate disclosure footer
                      </div>
                      <div className="text-[11px] text-[#7B736C]">
                        Recommended whenever a campaign page contains affiliate links.
                      </div>
                    </div>
                  </label>

                  {editing.showDisclosure && (
                    <textarea
                      rows={2}
                      value={editing.disclosureText ?? DEFAULT_LANDING_DISCLOSURE}
                      onChange={(e) =>
                        setEditing({ ...editing, disclosureText: e.target.value })
                      }
                      maxLength={320}
                      className="w-full px-3 py-2 text-xs bg-white border border-[#DFD5CA] rounded-lg"
                    />
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Right Live Preview Pane */}
          {showPreview && (
            <div className="xl:col-span-7">
              <div className="sticky top-[104px] bg-white border border-[#EAE1D8] rounded-2xl overflow-hidden shadow-sm flex flex-col max-h-[calc(100vh-124px)]">
                <div className="px-4 py-2.5 border-b border-[#EAE1D8] bg-[#FCF9F6] flex flex-wrap items-center justify-between gap-2 shrink-0">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-[11px] font-semibold text-[#5E5751]">
                      Live Preview
                    </span>
                    <span className="text-[10px] font-mono text-[#7B736C] bg-white px-2 py-0.5 rounded border border-[#EAE1D8] truncate">
                      {buildLandingPagePath(editing.slug)}
                    </span>
                    {editing.abTest && (
                      <div className="inline-flex items-center gap-0.5 p-0.5 rounded-full border border-[#DFD5CA] bg-white">
                        <button
                          type="button"
                          onClick={() => setActiveVariant('A')}
                          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold cursor-pointer ${
                            effectiveVariant === 'A'
                              ? 'bg-[#34312F] text-white'
                              : 'text-[#7B736C] hover:text-[#34312F]'
                          }`}
                        >
                          A
                        </button>
                        <button
                          type="button"
                          onClick={() => setActiveVariant('B')}
                          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold cursor-pointer ${
                            effectiveVariant === 'B'
                              ? 'bg-[#A56572] text-white'
                              : 'text-[#7B736C] hover:text-[#34312F]'
                          }`}
                        >
                          B
                        </button>
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    {editing.abTest && !isNew && (
                      <button
                        type="button"
                        onClick={() => {
                          const next = !heatmapVisible;
                          setHeatmapVisible(next);
                          if (next && heatmapClicks.length === 0 && !loadingHeatmap) {
                            void refreshHeatmapClicks(editing.slug);
                          }
                        }}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-[10px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          heatmapVisible
                            ? 'bg-[#34312F] text-white border-[#34312F]'
                            : 'bg-white text-[#5E5751] border-[#DFD5CA] hover:text-[#34312F]'
                        }`}
                      >
                        <Flame className="w-3 h-3" />
                        Heatmap{heatmapVisible ? ` (${previewHeatmapClicks.length})` : ''}
                      </button>
                    )}
                    <div className="inline-flex items-center gap-1 p-0.5 rounded-full border border-[#DFD5CA] bg-white">
                      <button
                        type="button"
                        onClick={() => setPreviewDevice('desktop')}
                        aria-label="Desktop preview"
                        className={`p-1.5 rounded-full cursor-pointer ${
                          previewDevice === 'desktop'
                            ? 'bg-[#34312F] text-white'
                            : 'text-[#7B736C] hover:text-[#34312F]'
                        }`}
                      >
                        <Monitor className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreviewDevice('mobile')}
                        aria-label="Mobile preview"
                        className={`p-1.5 rounded-full cursor-pointer ${
                          previewDevice === 'mobile'
                            ? 'bg-[#34312F] text-white'
                            : 'text-[#7B736C] hover:text-[#34312F]'
                        }`}
                      >
                        <Smartphone className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>

                <div className="p-3 bg-[#EFEAE4] flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain scroll-smooth touch-pan-y [-webkit-overflow-scrolling:touch] will-change-scroll">
                  <div
                    className={`w-full mx-auto h-fit transition-[max-width] overflow-hidden rounded-xl shadow-md border border-black/10 touch-pan-y ${
                      previewDevice === 'mobile' ? 'max-w-[375px]' : 'max-w-full'
                    }`}
                  >
                    <LandingPageRenderer
                      page={previewPage}
                      previewMode
                      forceCompact={previewDevice === 'mobile'}
                      heatmapOverlay={
                        editing.abTest
                          ? {
                              clicks: previewHeatmapClicks,
                              visible: heatmapVisible,
                              opacity: heatmapOpacity,
                              mode: heatmapMode,
                            }
                          : undefined
                      }
                    />
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  // =========================================================================
  // LIST / MANAGEMENT MODE
  // =========================================================================
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-serif text-2xl sm:text-3xl font-semibold text-[#34312F]">
            Landing Pages
          </h1>
          <p className="text-sm text-[#6E665F] mt-1 max-w-2xl">
            Build dedicated campaign pages with unique, direct-only shareable URLs. These pages stay completely hidden from your public navigation, homepage, search, and sitemap.
          </p>
        </div>
        <button
          type="button"
          onClick={openNew}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#A56572] hover:bg-[#8E535F] text-white text-xs font-medium shadow-sm transition-colors cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          New Landing Page
        </button>
      </div>

      {/* Isolation notice + KPI summary */}
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3.5">
        <div className="bg-white border border-[#EAE1D8] rounded-2xl p-4">
          <div className="text-[11px] uppercase tracking-wider text-[#7B736C] font-medium">
            Total Pages
          </div>
          <div className="font-serif text-3xl font-semibold text-[#34312F] mt-1 tabular-nums">
            {stats.total}
          </div>
        </div>
        <div className="bg-white border border-[#EAE1D8] rounded-2xl p-4">
          <div className="text-[11px] uppercase tracking-wider text-[#7B736C] font-medium">
            Live & Shareable
          </div>
          <div className="font-serif text-3xl font-semibold text-[#2D5F36] mt-1 tabular-nums">
            {stats.published}
          </div>
        </div>
        <div className="bg-white border border-[#EAE1D8] rounded-2xl p-4">
          <div className="text-[11px] uppercase tracking-wider text-[#7B736C] font-medium">
            Drafts
          </div>
          <div className="font-serif text-3xl font-semibold text-[#6B4F1D] mt-1 tabular-nums">
            {stats.drafts}
          </div>
        </div>
        <div className="bg-[#FAF0F2] border border-[#EBCFD6] rounded-2xl p-4 flex items-start gap-2.5">
          <Lock className="w-4 h-4 text-[#A56572] shrink-0 mt-0.5" />
          <div className="text-xs text-[#6E4450] leading-relaxed">
            <span className="font-semibold block">Direct-Link Only</span>
            Not shown in nav, listings, search, or Google sitemap.
          </div>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-sm">
          <Search className="w-4 h-4 text-[#7B736C] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by title, slug, or channel..."
            className="w-full pl-9 pr-3 py-2 text-xs bg-white border border-[#DFD5CA] rounded-full focus:outline-none focus:border-[#A56572]"
          />
        </div>

        <div className="inline-flex items-center gap-1 bg-white border border-[#EAE1D8] rounded-full p-1">
          {(
            [
              { id: 'all', label: `All (${stats.total})` },
              { id: 'published', label: `Published (${stats.published})` },
              { id: 'draft', label: `Drafts (${stats.drafts})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`px-3 py-1 rounded-full text-xs font-medium transition-colors cursor-pointer ${
                statusFilter === tab.id
                  ? 'bg-[#34312F] text-white'
                  : 'text-[#5E5751] hover:text-[#34312F]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {loadError && (
        <div className="p-3.5 rounded-xl bg-[#FDF2F2] border border-[#F0CECE] text-xs text-[#9E3535]">
          {loadError}
        </div>
      )}

      {loading ? (
        <div className="bg-white border border-[#EAE1D8] rounded-2xl p-12 flex items-center justify-center">
          <Loader2 className="w-5 h-5 animate-spin text-[#A56572]" />
        </div>
      ) : filteredPages.length === 0 ? (
        <div className="bg-white border border-dashed border-[#DFD5CA] rounded-2xl p-12 text-center space-y-3">
          <div className="w-11 h-11 rounded-full bg-[#F4E8E5] text-[#A56572] flex items-center justify-center mx-auto">
            <Rocket className="w-5 h-5" />
          </div>
          <h3 className="font-serif text-xl font-semibold text-[#34312F]">
            {pages.length === 0 ? 'Create your first campaign landing page' : 'No matching landing pages'}
          </h3>
          <p className="text-xs text-[#7B736C] max-w-md mx-auto">
            {pages.length === 0
              ? 'Design a focused page with custom colors, images, buttons, and affiliate links, then copy its private URL to share in ads, emails, or social campaigns.'
              : 'Try adjusting your search query or status filter.'}
          </p>
          {pages.length === 0 && (
            <button
              type="button"
              onClick={openNew}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#34312F] text-white text-xs font-medium hover:bg-[#4B4643] cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Create Landing Page
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3.5">
          {filteredPages.map((page) => {
            const url = buildLandingPageUrl(page.slug);
            const path = buildLandingPagePath(page.slug);
            const copied = copiedSlug === page.slug;
            return (
              <div
                key={page.slug}
                className="bg-white border border-[#EAE1D8] rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:border-[#D3C6B8] transition-colors"
              >
                <div className="flex items-start gap-3.5 min-w-0">
                  <div
                    className="w-11 h-11 rounded-xl border border-black/10 shrink-0 flex items-center justify-center"
                    style={{ backgroundColor: page.theme.bgColor }}
                  >
                    <span
                      className="w-4 h-4 rounded-full"
                      style={{ backgroundColor: page.theme.accentColor }}
                    />
                  </div>
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-serif text-lg font-semibold text-[#34312F] truncate">
                        {page.title}
                      </h3>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wide ${
                          page.status === 'published'
                            ? 'bg-[#E9F3EC] text-[#2D5F36]'
                            : 'bg-[#F5EFE6] text-[#6B4F1D]'
                        }`}
                      >
                        {page.status}
                      </span>
                      {page.campaignLabel && (
                        <span className="px-2 py-0.5 rounded-full bg-[#FAF7F4] border border-[#EAE1D8] text-[10px] font-medium text-[#5E5751]">
                          {page.campaignLabel}
                        </span>
                      )}
                      {page.abTest?.enabled && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#FAF0F2] border border-[#EBCFD6] text-[10px] font-semibold text-[#7A3F4B]">
                          <Split className="w-2.5 h-2.5" />
                          {page.abTest.status === 'running'
                            ? `A/B ${100 - page.abTest.splitPercentB}/${page.abTest.splitPercentB}`
                            : page.abTest.status === 'winner_a'
                            ? 'Winner: A'
                            : page.abTest.status === 'winner_b'
                            ? 'Winner: B'
                            : 'A/B Paused'}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#6E665F]">
                      <span className="font-mono bg-[#FAF7F4] px-2 py-0.5 rounded border border-[#EAE1D8] text-[11px] truncate max-w-[340px]" title={url}>
                        {url.replace(/^https?:\/\//i, '')}
                      </span>
                      <span className="text-[11px] text-[#7B736C]">
                        {page.blocks.length} section{page.blocks.length === 1 ? '' : 's'}
                      </span>
                      <span className="text-[11px] text-[#7B736C]">
                        {page.hideSiteChrome ? 'Standalone layout' : 'Includes site header/footer'}
                      </span>
                      {page.abTest && abStatsMap[page.slug] && (() => {
                        const m = computeAbTestMetrics(abStatsMap[page.slug]);
                        if (m.totalViews === 0) return null;
                        return (
                          <span className="text-[11px] font-medium text-[#34312F] tabular-nums">
                            A: {formatPercent(m.cvrA)} ({m.viewsA}) · B: {formatPercent(m.cvrB)} ({m.viewsB})
                          </span>
                        );
                      })()}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void handleCopyUrl(page.slug)}
                    title={`Copy ${url}`}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-medium cursor-pointer transition-colors ${
                      copied
                        ? 'border-[#C6E1CE] bg-[#E9F3EC] text-[#2D5F36]'
                        : 'border-[#DFD5CA] bg-white text-[#34312F] hover:bg-[#FAF7F4]'
                    }`}
                  >
                    {copied ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        Copied Link
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        Copy Link
                      </>
                    )}
                  </button>

                  <a
                    href={path}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-[#DFD5CA] bg-white text-xs font-medium text-[#5E5751] hover:text-[#34312F] hover:bg-[#FAF7F4]"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    {page.status === 'published' ? 'Open' : 'Preview'}
                  </a>

                  <button
                    type="button"
                    onClick={() => void handleQuickToggleStatus(page)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-[#DFD5CA] bg-white text-xs font-medium text-[#5E5751] hover:text-[#34312F] hover:bg-[#FAF7F4] cursor-pointer"
                  >
                    <Globe className="w-3.5 h-3.5" />
                    {page.status === 'published' ? 'Unpublish' : 'Publish'}
                  </button>

                  <button
                    type="button"
                    onClick={() => openEdit(page)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#34312F] text-white text-xs font-medium hover:bg-[#4B4643] cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    Edit
                  </button>

                  <button
                    type="button"
                    onClick={() => handleDuplicate(page)}
                    title="Duplicate landing page"
                    aria-label="Duplicate landing page"
                    className="p-2 rounded-full border border-[#DFD5CA] text-[#5E5751] hover:text-[#34312F] hover:bg-[#FAF7F4] cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setPendingDelete(page)}
                    title="Delete landing page"
                    aria-label="Delete landing page"
                    className="p-2 rounded-full border border-[#F0CECE] text-[#9E3535] hover:bg-[#FDF2F2] cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        title="Delete Landing Page?"
        description={
          pendingDelete
            ? `This will permanently delete "${pendingDelete.title}" and deactivate its shareable link (/lp/${pendingDelete.slug}).`
            : ''
        }
        confirmLabel="Delete Page"
        destructive
        busy={deleting}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => {
          if (!deleting) setPendingDelete(null);
        }}
      />
    </div>
  );
}
